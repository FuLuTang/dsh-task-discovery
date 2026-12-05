/**
 * Agent 相关的共用助手：选模型、选预设、建 side 会话、跑一轮、读工具表、读会话日志。
 * 出处（均在 DSH 0.2.3-alpha.3 安装根 node_modules/@deepseek-ai/ 下核对）：
 * - CreateAgentOptions / ResumeAgentOptions / AgentHandle：dsh-agent/src/index.ts:65-175
 * - 取最终回答与 turn/end：dsh-headless/src/index.ts:90-104、:379-416
 * - ctx.tools.getAll(agent)（Agent 本身就是 ScopeKey）：dsh-tools/src/step.ts:31、dsh-cordis-host-runner/src/inspect-providers.ts:92
 * - installModelSelection：dsh-agent/src/model-selection.ts:160（控制器 composeAgent 也调用它：dsh-api-session-controller/src/agent.ts:263-276）
 */
import { WS, mkdir, probeSessionId, raceAbort, textOf, tryImport, service, withDeadline, sleep } from './util.js'

/** 官方做法：建 agent 前先等 Loader 树稳定（dsh-headless/src/index.ts:297）。 */
export async function awaitLoader(ctx, signal) {
  const loader = service(ctx, 'loader')
  if (loader?.await) await raceAbort(Promise.resolve(loader.await()), withDeadline(signal, 30_000))
}

/** 请求里的模型优先，否则用默认模型。返回 {selection, source, available}。 */
export async function pickModel(pc) {
  const { ctx, request } = pc
  let selection
  let source
  if (request?.model && typeof request.model.provider === 'string' && typeof request.model.model === 'string') {
    selection = { provider: request.model.provider, model: request.model.model }
    if (typeof request.model.reasoningEffort === 'string') selection.reasoningEffort = request.model.reasoningEffort
    source = 'request.json'
  } else {
    const def = service(ctx, 'agentDefaultModel')
    selection = def?.currentSelection?.()
    source = 'agentDefaultModel.currentSelection()'
  }
  let available
  try {
    const llm = service(ctx, 'llm')
    if (selection && llm?.isModelInCatalog) available = await llm.isModelInCatalog(selection.provider, selection.model)
  } catch (error) {
    available = `检查失败：${String(error?.message ?? error)}`
  }
  return { selection, source, available }
}

/** 解析一个官方预设 id（优先 wanted，失败则用默认）。 */
export async function resolvePreset(ctx, wanted = 'minimal') {
  const presets = service(ctx, 'agentPresets')
  if (presets === undefined) return { presets: undefined, id: undefined, note: '无 agentPresets 服务' }
  try {
    const p = await presets.resolve(wanted)
    return { presets, id: p.id, note: `resolve('${wanted}')` }
  } catch (error) {
    const p = await presets.resolve()
    return { presets, id: p.id, note: `resolve('${wanted}') 失败（${String(error?.message ?? error)}），改用默认 ${p.id}` }
  }
}

/** 建一个 side 会话（origin:'side'，不带 parentSession），在 setup 里挂预设。 */
export async function createSideAgent(pc, tag, { presetId, agentOptions, onSetup } = {}) {
  const { ctx, signal } = pc
  const agents = service(ctx, 'agents')
  const presets = service(ctx, 'agentPresets')
  if (agents === undefined) throw new Error('缺少 agents 服务')
  await mkdir(WS, { recursive: true })
  const ms = await tryImport('@deepseek-ai/dsh-agent')
  const installModelSelection = ms.mod?.installModelSelection
  const sessionId = probeSessionId(tag)
  const counter = { setup: 0 }
  const setup = async (agentCtx, agent) => {
    counter.setup++
    if (typeof installModelSelection === 'function') installModelSelection(agentCtx)
    if (presets !== undefined && presetId !== undefined) await presets.mount(agentCtx, presetId)
    if (onSetup) await onSetup(agentCtx, agent, counter.setup)
  }
  const handle = await agents.create({
    sessionId,
    meta: { cwd: WS, origin: 'side', ...(presetId === undefined ? {} : { agentPreset: presetId }) },
    ...(agentOptions === undefined ? {} : { agentOptions }),
    signal: withDeadline(signal, 60_000),
    setup,
  })
  return { handle, sessionId, setup, counter, installModelSelectionLoaded: typeof installModelSelection === 'function' }
}

/**
 * 发一条消息跑一轮，按 session/event 取最终回答和 turn/end。
 * 以 session id 过滤（resume 后 Session 对象会换新）。
 */
export async function runTurn(pc, agent, text, { timeoutMs = 60_000 } = {}) {
  const { ctx, signal } = pc
  const llm = await tryImport('@deepseek-ai/dsh-llm')
  if (llm.error) throw llm.error
  const { createUserMessage } = llm.mod
  const firstSeq = agent.session.seq
  const out = { firstSeq, started: false, text: '', reason: undefined, usage: undefined, eventTypes: [] }
  let resolveEnd
  const ended = new Promise(resolve => { resolveEnd = resolve })
  const off = ctx.on('session/event', (session, event) => {
    try {
      if (session?.id !== agent.id || event.seq < firstSeq) return
      out.eventTypes.push(event.type)
      if (event.type === 'turn/start') out.started = true
      if (event.type === 'assistant/message') {
        const t = textOf(event.data?.message?.content)
        if (t) out.text = t
        if (event.data?.usage) out.usage = event.data.usage
      }
      if (event.type === 'turn/end') { out.reason = event.data?.reason; resolveEnd() }
    } catch { /* 监听器不得抛 */ }
  })
  const deadline = withDeadline(signal, timeoutMs)
  try {
    agent.followup(createUserMessage({ content: [{ type: 'text', text }], source: { kind: 'td-probe' } }))
    await raceAbort(ended, deadline)
    await raceAbort(agent.whenIdle(), withDeadline(signal, 10_000)).catch(() => undefined)
  } catch (error) {
    try { agent.cancel({ kind: 'hook', reason: 'td-probe timeout' }) } catch { /* ignore */ }
    out.error = String(error?.message ?? error)
    throw Object.assign(new Error(`回合未在 ${timeoutMs}ms 内结束：${out.error}`), { partial: out })
  } finally {
    off()
  }
  return out
}

/** 当前工具名列表：ctx.tools.getAll(agent)。PTC 根下只会列出 run_code。 */
export function toolNames(ctx, agent) {
  const tools = service(ctx, 'tools')
  if (tools === undefined) throw new Error('缺少 tools 服务')
  return tools.getAll(agent).map(t => t.name)
}

/** 读整个会话日志的事件类型统计。 */
export async function sessionEventStats(ctx, sessionId) {
  const query = service(ctx, 'sessionQuery')
  if (query === undefined) throw new Error('缺少 sessionQuery 服务')
  const snap = await query.readSession(sessionId)
  const counts = {}
  for (const e of snap.events) counts[e.type] = (counts[e.type] ?? 0) + 1
  const userTexts = snap.events.filter(e => e.type === 'user/message').map(e => textOf(e.data?.content)).slice(-5)
  const assistantTexts = snap.events.filter(e => e.type === 'assistant/message').map(e => textOf(e.data?.message?.content)).slice(-5)
  return { total: snap.events.length, counts, header: snap.session, userTexts, assistantTexts }
}

/** 监听某会话追加的事件，返回 {events, stop}。 */
export function captureEvents(ctx, sessionId) {
  const events = []
  const stop = ctx.on('session/event', (session, event) => {
    try {
      if (session?.id !== sessionId) return
      events.push({ seq: event.seq, type: event.type, data: event.data })
    } catch { /* ignore */ }
  })
  return { events, stop }
}

/** dispose 并忽略错误；记录到 rec。 */
export async function disposeQuietly(rec, label, handle) {
  if (!handle) return
  await rec.try(`dispose ${label}`, async () => { await handle.dispose(); return 'ok' })
}

export { sleep }
