/**
 * dsh-task-discovery-probe：阶段 0 探针（宿主半，纯 JS，不构建）。
 *
 * apply 时不跑任何探针，只写 /tmp/td-probe/ready.json；之后每 2 秒检查 /tmp/td-probe/request.json，
 * 存在就读入、删除、按顺序执行其中的探针；每个探针结束立刻合并写进 /tmp/td-probe/results.json（原子写），
 * 过程日志追加到 /tmp/td-probe/log.txt。
 *
 * 安全：所有 DSH 包都在探针内部动态 import；每个探针 try/catch + 总超时（AbortController）；
 * 定时器回调与 apply 不向外抛错；所有 Promise 都接了 catch。
 */
import { createRequire } from 'node:module'
import { randomUUID } from 'node:crypto'
import {
  DEFAULT_TIMEOUT_MS, READY, REQUEST, RESULTS, ROOT, WS, STATE,
  atomicWriteJson, ensureRoot, errInfo, log, mergeResult, patchResult, readJson, readFile, rm, mkdir, safeJson, service, sleep, raceAbort, Recorder,
} from './lib/util.js'
import sideSession from './probes/side-session.js'
import presetRegister from './probes/preset-register.js'
import toolRegistry from './probes/tool-registry.js'
import storageDomain from './probes/storage-domain.js'
import configVolatile, { detectRestart } from './probes/config-volatile.js'
import sandboxSpawn from './probes/sandbox-spawn.js'
import modelList from './probes/model-list.js'
import clientNav from './probes/client-nav.js'
import sseRoute from './probes/sse-route.js'
import approvalQuiet from './probes/approval-quiet.js'

export const name = 'dsh-task-discovery-probe'

/** 探针名固定，按此顺序执行 "all"。 */
const PROBES = {
  'model-list': modelList,
  'client-nav': clientNav,
  'storage-domain': storageDomain,
  'sandbox-spawn': sandboxSpawn,
  'sse-route': sseRoute,
  'approval-quiet': approvalQuiet,
  'preset-register': presetRegister,
  'tool-registry': toolRegistry,
  'side-session': sideSession,
  'config-volatile': configVolatile,
}

const SERVICES = [
  'agents', 'agentPresets', 'agentDefaultModel', 'sessionController', 'sessions', 'sessionQuery', 'approval',
  'permissionPresets', 'sandbox', 'sandboxPolicy', 'subprocess', 'webServer', 'storageDomain', 'configEditor',
  'llm', 'tools', 'systemPrompt', 'workspaceRegistry', 'loader', 'subagentModelSelection',
]

// ---- Config：schemastery 动态加载；加载失败则不导出 Config（插件仍可激活）----
const schemaState = { schemasteryLoaded: false, configExported: false, schemasteryError: undefined }
let ConfigSchema
try {
  const mod = await import('@deepseek-ai/schemastery')
  const z = mod.default ?? mod
  ConfigSchema = z.object({
    /** volatile 数字：探针 config-volatile 会改它 */
    probeNumber: z.number().default(1).volatile(),
    /** 普通字符串：探针不改（改了会重启插件） */
    probeLabel: z.string().default('td-probe'),
    /** volatile 对象：验证 {provider, model} 能否整体 volatile */
    probeModel: z.object({ provider: z.string().default(''), model: z.string().default('') }).volatile(),
  })
  schemaState.schemasteryLoaded = true
  schemaState.configExported = true
} catch (error) {
  schemaState.schemasteryError = String(error?.message ?? error)
  ConfigSchema = undefined
}
export const Config = ConfigSchema

let applyCounter = 0

export function apply(ctx, config) {
  const state = {
    ...schemaState,
    applyId: `${Date.now()}-${++applyCounter}-${randomUUID().slice(0, 8)}`,
    running: false,
    disposed: false,
    controllers: new Set(),
    cleanups: [],
    sseRegistered: undefined,
  }
  try {
    ctx.effect(() => () => {
      state.disposed = true
      for (const c of state.controllers) { try { c.abort(new Error('插件被卸载')) } catch { /* ignore */ } }
      for (const fn of state.cleanups.splice(0).reverse()) { try { fn() } catch { /* ignore */ } }
      void log('插件 dispose，applyId', state.applyId)
    }, 'td-probe:lifecycle')

    ctx.effect(() => {
      const handle = setInterval(() => { tick(ctx, config, state).catch(error => { void log('tick 异常', errInfo(error)) }) }, 2000)
      return () => clearInterval(handle)
    }, 'td-probe:poll')

    writeReady(ctx, state)
      .then(() => detectRestart(state, patchResult))
      .catch(error => { void log('写 ready.json 失败', errInfo(error)) })
  } catch (error) {
    void log('apply 内部异常（已吞掉，插件仍激活）', errInfo(error))
  }
}

async function writeReady(ctx, state) {
  await ensureRoot()
  await mkdir(WS, { recursive: true })
  await mkdir(STATE, { recursive: true })
  const present = []
  const missing = []
  for (const s of SERVICES) (service(ctx, s) === undefined ? missing : present).push(s)
  let dshVersion
  try { dshVersion = createRequire(import.meta.url)('@deepseek-ai/dsh-agent/package.json').version } catch (e) { dshVersion = `未知（${String(e?.message ?? e)}）` }
  const ready = {
    time: new Date().toISOString(),
    applyId: state.applyId,
    dshVersion,
    node: process.version,
    pid: process.pid,
    packageDir: new URL('.', import.meta.url).pathname,
    servicesPresent: present,
    servicesMissing: missing,
    config: { schemasteryLoaded: state.schemasteryLoaded, configExported: state.configExported, schemasteryError: state.schemasteryError },
    probes: Object.keys(PROBES),
    usage: `写 ${REQUEST}：{"probes": "all" 或 ["side-session", ...], "model": {"provider": "...", "model": "..."}}`,
  }
  await atomicWriteJson(READY, ready)
  await log('ready', { applyId: state.applyId, missing })
}

async function tick(ctx, config, state) {
  if (state.running || state.disposed) return
  let raw
  try { raw = await readFile(REQUEST, 'utf8') } catch { return }
  state.running = true
  try {
    await rm(REQUEST, { force: true })
    let request
    try { request = JSON.parse(raw) } catch (error) {
      await log('request.json 不是合法 JSON', errInfo(error))
      await mergeResult('_request', { ok: false, error: 'request.json 不是合法 JSON', at: new Date().toISOString() })
      return
    }
    // "all" 不含 config-volatile：它会经 configEditor 写入 profile 的 cordis.patch.yml，必须显式点名
    const wanted = request.probes === 'all' || request.probes === undefined
      ? Object.keys(PROBES).filter(n => n !== 'config-volatile')
      : [].concat(request.probes)
    const timeoutMs = Number.isFinite(request.timeoutMs) ? Math.min(Math.max(request.timeoutMs, 5000), 600_000) : DEFAULT_TIMEOUT_MS
    await log('收到请求', { probes: wanted, model: request.model, timeoutMs })
    for (const name of wanted) {
      if (state.disposed) break
      if (!(name in PROBES)) {
        await mergeResult(name, { ok: false, startedAt: new Date().toISOString(), finishedAt: new Date().toISOString(), steps: [], conclusion: '未知探针名', error: `可用：${Object.keys(PROBES).join(', ')}` })
        continue
      }
      await runProbe(ctx, config, state, name, request, timeoutMs)
    }
    await log('请求处理完毕')
  } finally {
    state.running = false
  }
}

async function runProbe(ctx, config, state, name, request, timeoutMs) {
  const rec = new Recorder(name)
  const controller = new AbortController()
  state.controllers.add(controller)
  const timer = setTimeout(() => controller.abort(new Error(`探针总超时 ${timeoutMs}ms`)), timeoutMs)
  const pc = {
    ctx, config, request, state, rec,
    signal: controller.signal,
    residue: text => rec.leftover(text),
  }
  await mergeResult(name, { ok: false, startedAt: rec.startedAt, steps: [], conclusion: '运行中…（若一直停在这里，说明宿主中途卸载/重启了本插件）' })
  await log(`=== 开始 ${name}`)
  let outcome
  let error
  const work = Promise.resolve().then(() => PROBES[name](pc))
  work.catch(() => undefined)
  try {
    outcome = await raceAbort(work, controller.signal)
  } catch (e) {
    error = e
    if (controller.signal.aborted) {
      // 给探针自己的 finally（dispose / 注销）最多 15 秒收尾
      await Promise.race([work.then(() => undefined, () => undefined), sleep(15_000)])
    }
  } finally {
    clearTimeout(timer)
    state.controllers.delete(controller)
  }
  const result = {
    ok: error === undefined && outcome?.ok === true,
    startedAt: rec.startedAt,
    finishedAt: new Date().toISOString(),
    steps: rec.steps,
    conclusion: outcome?.conclusion ?? (error ? `探针异常结束：${String(error?.message ?? error)}` : '无结论'),
    ...(error === undefined ? {} : { error: safeJson(errInfo(error)) }),
    ...(rec.residue.length > 0 ? { residue: rec.residue } : {}),
    ...(Object.keys(rec.notes).length > 0 ? { notes: rec.notes } : {}),
  }
  // sse-route 的 hits 由处理器后续写入，这里保留已有 hits
  if (name === 'sse-route') {
    const prev = (await readJson(RESULTS, {}))[name]
    if (prev?.hits) result.hits = prev.hits
  }
  await mergeResult(name, result)
  await log(`=== 结束 ${name}：${result.ok ? '通过' : '失败'}`, result.error ?? '')
}


// reload marker 1796396849
