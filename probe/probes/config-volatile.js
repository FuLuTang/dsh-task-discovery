/**
 * 探针 5：config-volatile
 * 本 bundle 的 Config（见 index.js）声明：probeNumber（数字，volatile）、probeLabel（字符串，普通）、probeModel（对象 {provider, model}，volatile）。
 * 用 configEditor.edit(ctx.fiber.entry, change) 改 volatile 字段，确认插件不重启就能读到新值；不改普通字段。
 *
 * 源码出处：
 * - Schema.prototype.volatile：schemastery/src/index.ts:480；volatile 只能出现在“固定对象路径、外层没有 volatile”上（:488-509），
 *   所以 dict 键下的对象整体可以 volatile，但不能放在数组/字典里，也不能嵌套 volatile
 * - Volatile<T>.get()：cosmokit/src/volatile.ts:9-12
 * - 只改 volatile 时 Loader 原地提交并发 'loader/volatile-update'(paths)，不重挂：cordis-plugin-loader/src/config/entry.ts:159-205、src/index.ts:34
 * - configEditor.edit：dsh-config-editor/src/index.ts:101-106（会写入 profile 的 cordis.patch.yml 本行覆盖）
 */
import { atomicWriteJson, ROOT, join, readJson, rm, service, withDeadline, raceAbort, sleep } from '../lib/util.js'

const MARK = join(ROOT, 'config-volatile-mark.json')

const read = (config, key) => {
  const v = config?.[key]
  if (v && typeof v === 'object' && typeof v.get === 'function') return { kind: 'Volatile(.get())', value: v.get() }
  return { kind: typeof v, value: v }
}

export default async function configVolatile(pc) {
  const { ctx, rec, config, signal, state } = pc
  rec.note('Config 导出情况', { schemasteryLoaded: state.schemasteryLoaded, configExported: state.configExported, schemasteryError: state.schemasteryError })
  rec.note('apply 时收到的 config', {
    probeNumber: read(config, 'probeNumber'), probeLabel: read(config, 'probeLabel'), probeModel: read(config, 'probeModel'),
  })
  if (!state.configExported) return { ok: false, conclusion: '未能导出 Config（schemastery 解析失败），无法验证；退路：配置放进库。' }
  const editor = service(ctx, 'configEditor')
  const entry = ctx.fiber?.entry
  rec.check('configEditor 与 ctx.fiber.entry 可用', editor !== undefined && entry !== undefined, { editor: editor !== undefined, entry: entry?.options?.id })
  if (!editor || !entry) return { ok: false, conclusion: '缺少 configEditor 或 fiber.entry；退路：配置放进库。' }

  // 标记：若插件因改配置被重启，新的 apply 会看到这个标记并在 results 里写明“被重启”
  const applyId = state.applyId
  await atomicWriteJson(MARK, { applyId, at: new Date().toISOString() })
  const updates = []
  const off = ctx.on('loader/volatile-update', (paths) => { try { updates.push(paths) } catch { /* ignore */ } })
  let ok = true
  const original = { probeNumber: read(config, 'probeNumber').value, probeModel: read(config, 'probeModel').value }
  try {
    const nextNumber = (Number(original.probeNumber) || 0) + 1
    const nextModel = { provider: 'td-probe-provider', model: `td-probe-model-${nextNumber}` }
    const edited = await rec.try('configEditor.edit 改 probeNumber 与 probeModel（均 volatile）', async () => {
      await raceAbort(editor.edit(entry, current => ({ ...current, probeNumber: nextNumber, probeModel: nextModel })), withDeadline(signal, 30_000))
      return { nextNumber, nextModel }
    })
    if (edited.ok) {
      await sleep(300, signal).catch(() => undefined)
      const now = { probeNumber: read(config, 'probeNumber'), probeModel: read(config, 'probeModel') }
      ok = rec.check('同一个 config 引用上 .get() 读到新值（未重启）', now.probeNumber.value === nextNumber && now.probeModel.value?.model === nextModel.model, now) && ok
      ok = rec.check('收到 loader/volatile-update 事件', updates.length > 0, updates) && ok
      rec.check('插件未被重启（applyId 不变）', state.applyId === applyId && !state.disposed, { applyId, current: state.applyId, disposed: state.disposed })
    } else ok = false
  } finally {
    // 尽量改回原值（仍是 volatile 字段，不会重启）
    await rec.try('改回原值', async () => {
      await raceAbort(editor.edit(entry, current => {
        const next = { ...current }
        if (original.probeNumber === undefined) delete next.probeNumber; else next.probeNumber = original.probeNumber
        if (original.probeModel === undefined) delete next.probeModel; else next.probeModel = original.probeModel
        return next
      }), withDeadline(signal, 30_000))
      return 'ok'
    })
    off()
    rec.leftover('profile 的 cordis.patch.yml 里可能留下本行（dsh-task-discovery-probe）的 config 覆盖；卸载本 bundle 后可手动删')
  }
  // 本实例未被重启就删掉标记，避免以后正常重载被误报
  if (!state.disposed && state.applyId === applyId) await rm(MARK, { force: true }).catch(() => undefined)
  return {
    ok,
    conclusion: ok
      ? '纯 JS 无构建插件可用 schemastery 声明 volatile 字段（数字与 {provider, model} 对象都行），configEditor.edit 后原地生效，读取方式为 config.x.get()（同时会收到 loader/volatile-update）。'
      : '热更新未按预期生效（或插件被重启），见 steps；退路：配置也放进库。',
  }
}

/** apply 时调用：若上一次 config-volatile 写了标记且 applyId 不同，说明插件被重启。 */
export async function detectRestart(state, patchResult) {
  const mark = await readJson(MARK, null)
  if (mark && mark.applyId !== state.applyId && !mark.reported) {
    await patchResult('config-volatile', {
      restartDetected: true,
      restartNote: `插件在 ${mark.at} 改配置后被重新 apply（旧 applyId ${mark.applyId}，新 ${state.applyId}）——说明该次修改没有走 volatile 原地更新。`,
    })
    await atomicWriteJson(MARK, { ...mark, reported: true })
  }
}
