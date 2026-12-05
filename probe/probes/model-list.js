/**
 * 探针 7：model-list
 * 列出当前可用模型（provider + model + 显示名）并校验 {provider, model} 是否可用。
 *
 * 源码出处：
 * - sessionController.modelCatalog() → {default, routableProviders, groups:[{id,name,models:[{id,name,description?,reasoning?,badge?}]}], failures}
 *   dsh-api-session-controller/src/index.ts（@Remote('modelCatalog')）、catalog.ts:19-80、types.ts:83-133
 *   内部实现 = llm.listProviders() + llm.listModels(provider) + llm.resolveModelInfo()
 * - 校验：llm.isModelInCatalog(provider, model)（GUI 的 modelAvailable 就是它：catalog.ts:85-92；发消息前 requireModel 用它：commands.ts:439）
 * - 默认模型：agentDefaultModel.currentSelection()
 * - 子代理允许的路线：subagentModelSelection.allowedRoutes()
 */
import { service, withDeadline, raceAbort } from '../lib/util.js'

export default async function modelList(pc) {
  const { ctx, rec, signal, request } = pc
  const sc = service(ctx, 'sessionController')
  const llm = service(ctx, 'llm')
  let ok = true
  const flat = []
  const catalog = await rec.try('sessionController.modelCatalog()', async () => {
    if (!sc?.modelCatalog) throw new Error('无 sessionController.modelCatalog')
    const c = await raceAbort(sc.modelCatalog(), withDeadline(signal, 60_000))
    for (const g of c.groups) for (const m of g.models) flat.push({ provider: g.id, providerName: g.name, model: m.id, name: m.name, efforts: m.reasoning?.efforts?.map(e => e.id) })
    return { default: c.default, routableProviders: c.routableProviders, failures: c.failures, totalModels: flat.length, first20: flat.slice(0, 20) }
  })
  if (!catalog.ok) ok = false

  await rec.try('llm.listProviders()（同步、仅已注册 provider）', async () => llm?.listProviders?.())
  await rec.try('agentDefaultModel.currentSelection()', async () => service(ctx, 'agentDefaultModel')?.currentSelection?.())
  await rec.try('subagentModelSelection.allowedRoutes()', async () => service(ctx, 'subagentModelSelection')?.allowedRoutes?.() ?? '无此服务')

  const probe = request?.model ?? flat[0]
  if (probe && llm?.isModelInCatalog) {
    const yes = await rec.try(`llm.isModelInCatalog('${probe.provider}', '${probe.model}')`, async () => llm.isModelInCatalog(probe.provider, probe.model))
    const no = await rec.try("llm.isModelInCatalog(同 provider, 'td-probe-no-such-model')", async () => llm.isModelInCatalog(probe.provider, 'td-probe-no-such-model'))
    ok = rec.check('校验方法区分可用/不可用', yes.value === true && no.value === false, { yes: yes.value, no: no.value }) && ok
  } else ok = rec.check('有可校验的模型与 llm.isModelInCatalog', false, { probe, hasLlm: llm !== undefined }) && ok

  return {
    ok,
    conclusion: ok
      ? '列表用 ctx.sessionController.modelCatalog()（与 GUI 模型下拉同源，含 provider 显示名与模型显示名、reasoning efforts、失败 provider）；校验用 ctx.llm.isModelInCatalog(provider, model)。'
      : '未能列出或校验模型；退路：管理页改为手填 provider 和 model。',
  }
}
