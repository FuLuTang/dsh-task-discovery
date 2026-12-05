/**
 * 探针 3：tool-registry
 * sessionController.create 建普通会话（主 Agent 路线）→ AgentToolRegistry + agent/created 给它单独挂工具与 systemPrompt.context。
 * 检查：(a) 主会话工具表有；(b) 对照会话没有；(c) dispose 后 sessionController.resolveAgent 冷恢复，工具与 context 仍在。
 *
 * 源码出处：
 * - AgentToolRegistry（set(agent, names)，未 set 的 Agent 看不到）：dsh-tools/src/agent-tools.ts；从 '@deepseek-ai/dsh-tools/pipeline' 导出
 * - 官方用法 ctx.tools.include(registry) + ctx.on('agent/created') + 补挂 ctx.agents.list()：dsh-tool-web/src/readiness.ts
 * - 读当前工具名：ctx.tools.getAll(agent)（Agent 即 ScopeKey）：dsh-tools/src/step.ts:31
 * - systemPrompt.context({name, order, text, interpolate, required})：dsh-system-prompt/src/index.ts:113-124
 * - 读 context 是否生效：agent.ctx.systemPrompt.assemble({scope: agent}).contexts（同 dsh-cua-mcp/src/server.ts:195 的读法）
 * - sessionController.create({cwd, sessionId, agentPreset})：dsh-api-session-controller/src/commands.ts:120-157；
 *   控制器建的 agent 不返回 handle（agent.ts:395-410 只取 .agent），插件无法 dispose 它。
 * - resolveAgent 冷恢复：按 header.agentPreset/agent-preset/selected 重新 mount 预设（agent.ts:300-320、:484-489）
 */
import { awaitLoader, resolvePreset, toolNames, disposeQuietly } from '../lib/agents.js'
import { WS, mkdir, probeSessionId, service, tryImport, withDeadline } from '../lib/util.js'

const TOOL = 'td_probe_echo'
const CONTEXT = 'td-probe-notes'

export default async function toolRegistry(pc) {
  const { ctx, rec, signal } = pc
  const sc = service(ctx, 'sessionController')
  const tools = service(ctx, 'tools')
  const agents = service(ctx, 'agents')
  if (!sc || !tools || !agents) throw new Error('缺少 sessionController / tools / agents 服务')
  await awaitLoader(ctx, signal)
  await mkdir(WS, { recursive: true })

  const pipeline = await tryImport('@deepseek-ai/dsh-tools/pipeline')
  const core = await tryImport('@deepseek-ai/dsh-tools')
  rec.check('import @deepseek-ai/dsh-tools/pipeline 与 @deepseek-ai/dsh-tools', !pipeline.error && !core.error, {
    pipeline: pipeline.error ? String(pipeline.error) : typeof pipeline.mod.AgentToolRegistry,
    core: core.error ? String(core.error) : typeof core.mod.defineTool,
  })
  if (pipeline.error || core.error) throw pipeline.error ?? core.error

  const preset = await resolvePreset(ctx, 'minimal')
  rec.note('会话使用的预设（避免 PTC 根只列 run_code）', preset)

  const { AgentToolRegistry } = pipeline.mod
  const { defineTool } = core.mod
  const registry = new AgentToolRegistry()
  const tool = defineTool({
    name: TOOL,
    description: 'Probe tool registered by dsh-task-discovery-probe. Echoes the given text.',
    parameters: { text: { type: 'string', required: true, description: 'Text to echo' } },
    output: { schema: { type: 'string' }, render: (_args, value) => [{ type: 'text', text: value }] },
    async execute(args) { return String(args.text) },
  })

  const disposers = []
  const armed = new Set()
  const createdCount = new Map()
  const contextDisposers = []
  const arm = (agent) => {
    if (!armed.has(agent.id)) return
    createdCount.set(agent.id, (createdCount.get(agent.id) ?? 0) + 1)
    try { registry.set(agent, [TOOL]) } catch (e) { void rec.check(`registry.set 失败 ${agent.id}`, false, String(e)) }
    try {
      contextDisposers.push(agent.ctx.systemPrompt.context({
        name: CONTEXT, order: 950, required: true, interpolate: false,
        text: () => 'td-probe context: this line is injected by the probe plugin.',
      }))
    } catch (e) { void rec.check(`systemPrompt.context 失败 ${agent.id}`, false, String(e)) }
  }

  const ids = { main: probeSessionId('main'), control: probeSessionId('ctl'), cold: probeSessionId('cold') }
  armed.add(ids.main)
  armed.add(ids.cold)
  let coldHandle
  let ok = true

  const inspect = async (agent) => {
    const names = toolNames(ctx, agent)
    let contexts
    let assembledTools
    try {
      const assembly = await agent.ctx.systemPrompt.assemble({ scope: agent })
      contexts = assembly.contexts.map(c => c.name)
      assembledTools = assembly.tools.map(t => t.name)
    } catch (e) { contexts = `assemble 失败：${String(e?.message ?? e)}` }
    return {
      hasTool: names.includes(TOOL),
      registryGet: registry.get(TOOL, agent) !== undefined,
      hasContext: Array.isArray(contexts) ? contexts.includes(CONTEXT) : contexts,
      toolCount: names.length,
      assembledHasTool: Array.isArray(assembledTools) ? assembledTools.includes(TOOL) : undefined,
      agentCreatedCount: createdCount.get(agent.id) ?? 0,
    }
  }

  try {
    disposers.push(registry.register(tool))
    disposers.push(tools.include(registry))
    disposers.push(ctx.on('agent/created', ({ agent }) => { arm(agent) }))
    for (const a of agents.list()) arm(a)

    // (a) 主会话
    const main = await rec.try('sessionController.create（主会话）', async () =>
      sc.create({ cwd: WS, sessionId: ids.main, ...(preset.id ? { agentPreset: preset.id } : {}) }))
    if (main.ok) {
      rec.leftover(`控制器会话 ${main.value.sessionId}（空白，侧栏不显示；agent 保持常驻直到宿主重启——控制器不给 handle）`)
      rec.check('create 返回的 sessionId 与请求一致', main.value.sessionId === ids.main, main.value)
      const r = await rec.try('resolveAgent(主会话)', async () => sc.resolveAgent(main.value.sessionId))
      const mainAgent = r.value?.agent
      if (mainAgent) {
        const info = await rec.try('(a) 主会话工具与 context', async () => inspect(mainAgent))
        ok = rec.check('(a) 主会话有工具且有 context', info.ok && info.value.hasTool && info.value.hasContext === true, info.value) && ok
      } else ok = rec.check('resolveAgent 返回 agent', false, r.value?.error ?? r.error) && ok
    } else ok = false

    // (b) 对照会话
    const ctl = await rec.try('sessionController.create（对照会话）', async () =>
      sc.create({ cwd: WS, sessionId: ids.control, ...(preset.id ? { agentPreset: preset.id } : {}) }))
    if (ctl.ok) {
      rec.leftover(`控制器会话 ${ctl.value.sessionId}（空白，常驻到重启）`)
      const r = await sc.resolveAgent(ctl.value.sessionId)
      if (r.agent) {
        const info = await rec.try('(b) 对照会话工具与 context', async () => inspect(r.agent))
        ok = rec.check('(b) 对照会话没有工具也没有 context', info.ok && !info.value.hasTool && info.value.hasContext === false, info.value) && ok
      }
    } else ok = false

    // 控制器建的 agent 能否 dispose？
    rec.note('控制器会话能否 dispose', 'sessionController.create/resolveAgent 只返回 Agent，不返回 AgentHandle；插件拿不到 dispose（agent.ts:395-410）。所以 (c) 改用 ctx.agents.create 建一个普通（非 side）会话来模拟“冷启动”。')

    // (c) 冷恢复
    const cold = await rec.try('ctx.agents.create 普通会话（meta.agentPreset 记录预设）', async () => {
      const ms = await tryImport('@deepseek-ai/dsh-agent')
      const presets = service(ctx, 'agentPresets')
      coldHandle = await agents.create({
        sessionId: ids.cold,
        meta: { cwd: WS, ...(preset.id ? { agentPreset: preset.id } : {}) },
        signal: withDeadline(signal, 60_000),
        setup: async (agentCtx) => {
          ms.mod?.installModelSelection?.(agentCtx)
          if (presets && preset.id) await presets.mount(agentCtx, preset.id)
        },
      })
      return { sessionId: ids.cold }
    })
    if (cold.ok) {
      rec.leftover(`会话 ${ids.cold}（空白；冷恢复后由控制器持有，常驻到重启）`)
      const before = await rec.try('(c) dispose 前', async () => inspect(coldHandle.agent))
      await rec.try('(c) dispose', async () => {
        await coldHandle.dispose()
        coldHandle = undefined
        return { live: agents.get(ids.cold) !== undefined }
      })
      const r = await rec.try('(c) sessionController.resolveAgent 冷恢复', async () => {
        const res = await sc.resolveAgent(ids.cold)
        if (!res.agent) throw new Error(`resolveAgent 返回错误：${String(res.error?.message ?? res.error)}`)
        return { composedPreset: service(ctx, 'agentPresets')?.composedPreset?.(res.agent.ctx) }
      })
      if (r.ok) {
        const after = await rec.try('(c) 冷恢复后工具与 context', async () => inspect(agents.get(ids.cold)))
        ok = rec.check('(c) 冷恢复后工具与 context 仍在（agent/created 重新触发）',
          after.ok && after.value.hasTool && after.value.hasContext === true && after.value.agentCreatedCount >= 2,
          { before: before.value, after: after.value }) && ok
      } else ok = false
    } else ok = false
  } finally {
    if (coldHandle) await disposeQuietly(rec, 'cold agent', coldHandle)
    for (const a of agents.list()) {
      if (armed.has(a.id)) { try { registry.set(a, []) } catch { /* ignore */ } }
    }
    for (const d of contextDisposers.reverse()) { try { d() } catch { /* ignore */ } }
    for (const d of disposers.reverse()) { try { d() } catch { /* ignore */ } }
    rec.check('清理：注销工具、include、监听器与 context', true, { contexts: contextDisposers.length })
  }
  return {
    ok,
    conclusion: ok
      ? `AgentToolRegistry + agent/created 可只对指定会话挂工具与 context，冷恢复后自动重挂。读工具名用 ctx.tools.getAll(agent).map(t => t.name)（PTC 根只会列 run_code，可改用 registry.get(name, agent) 判断）。控制器建的会话拿不到 dispose。`
      : '有检查未通过，见 steps。退路：在 agent/created 里直接 agent.ctx.tools.register 到会话作用域。',
  }
}
