/**
 * 探针 1：side-session
 * ctx.agents.create({ sessionId, meta:{cwd, origin:'side'} 不带 parentSession, agentOptions, setup 挂官方预设 })
 * → 设只读沙箱 + 审批 never（底层 setter，不注入通知）→ followup 跑一轮 → 压缩 → 侧栏列表 → dispose → resume 再跑一轮。
 *
 * 源码出处：
 * - origin 校验允许无 parentSession：dsh-session/src/validation.ts:47
 * - setSandboxMode：dsh-sandbox-policy/src/session-mode.ts:53（index.ts:37 导出）
 * - setApprovalPolicy：dsh-user-approval/src/index.ts:118（只 append 'approval/policy'，不 inject）
 * - serviceFor(agent,'compaction')：dsh-agent-preset-registry/src/index.ts:351
 * - compactNow(agent, signal)：dsh-compaction/src/index.ts（Service 目录签名）
 * - sessionController.list 返回含 origin 的条目：dsh-api-session-controller/src/list.ts:341-347；侧栏隐藏 side：dsh-client-ui-workspace/src/client/tree.ts:255
 */
import { awaitLoader, createSideAgent, pickModel, resolvePreset, runTurn, sessionEventStats, disposeQuietly, toolNames } from '../lib/agents.js'
import { service, tryImport, withDeadline, raceAbort } from '../lib/util.js'

export default async function sideSession(pc) {
  const { ctx, rec, signal } = pc
  await awaitLoader(ctx, signal)
  const model = await pickModel(pc)
  rec.note('使用的模型', model)
  if (!model.selection) throw new Error('拿不到模型（请求未给 model，且 agentDefaultModel 不可用）')
  if (model.available === false) throw new Error(`模型 ${model.selection.provider}/${model.selection.model} 不在当前可用目录里`)
  const agentOptions = model.selection
  const preset = await resolvePreset(ctx, 'minimal')
  rec.note('挂载的官方预设', preset)

  const policyMods = {
    sandbox: await tryImport('@deepseek-ai/dsh-sandbox-policy'),
    approval: await tryImport('@deepseek-ai/dsh-user-approval'),
  }
  rec.check('import dsh-sandbox-policy / dsh-user-approval', !policyMods.sandbox.error && !policyMods.approval.error, {
    sandbox: policyMods.sandbox.error ? String(policyMods.sandbox.error) : Object.keys(policyMods.sandbox.mod).filter(k => /Sandbox|SANDBOX/.test(k)),
    approval: policyMods.approval.error ? String(policyMods.approval.error) : Object.keys(policyMods.approval.mod).filter(k => /pprov|APPROV/.test(k)),
  })

  let side
  let handle2
  let ok = true
  try {
    const created = await rec.try('ctx.agents.create(origin:side, 无 parentSession)', async () => {
      side = await createSideAgent(pc, 'side', { presetId: preset.id, agentOptions })
      const a = side.handle.agent
      return { sessionId: side.sessionId, header: a.session.header, setupCount: side.counter.setup, status: a.status, installModelSelection: side.installModelSelectionLoaded }
    })
    if (!created.ok) return { ok: false, conclusion: 'origin:side 且无 parentSession 的会话创建失败；退路：改为专用工作区里的普通会话（侧栏可见）。' }
    pc.residue(`会话日志 ${side.sessionId}（DSH 无删除会话日志的 API）`)
    const agent = side.handle.agent

    await rec.try('当前工具名（ctx.tools.getAll(agent)）', async () => toolNames(ctx, agent))

    await rec.try('设只读沙箱 + 审批 never（底层 setter）', async () => {
      const { setSandboxMode } = policyMods.sandbox.mod
      const { setApprovalPolicy } = policyMods.approval.mod
      const before = agent.session.seq
      setSandboxMode(agent.session, 'read-only')
      setApprovalPolicy(agent.session, 'never')
      const approval = service(ctx, 'approval')
      const sandboxPolicy = service(ctx, 'sandboxPolicy')
      return {
        appendedEvents: agent.session.seq - before,
        approvalOverride: approval?.overrideOf?.(agent.session),
        sandboxOverride: sandboxPolicy?.overrideOf?.(agent.session),
      }
    })

    const turn1 = await rec.try('第一轮 followup（Reply with the single word OK.）', async () =>
      runTurn(pc, agent, 'Reply with the single word OK.', { timeoutMs: 60_000 }))
    const t1 = turn1.value
    ok = rec.check('第一轮拿到 turn/end 与回答', turn1.ok && t1?.reason?.kind === 'completed' && t1.text.length > 0, t1 && { text: t1.text, reason: t1.reason, usage: t1.usage }) && ok

    await rec.try('压缩：serviceFor(agent,"compaction").compactNow(agent, signal)', async () => {
      const presets = service(ctx, 'agentPresets')
      const svc = presets?.serviceFor?.(agent, 'compaction')
      if (svc === undefined) return { service: '未找到（预设里没有隔离的 compaction 组？）' }
      const r = await raceAbort(svc.compactNow(agent, withDeadline(signal, 60_000)), signal)
      return { serviceFound: true, returned: r === null ? null : r }
    })

    await rec.try('sessionController.list 中该会话的条目', async () => {
      const sc = service(ctx, 'sessionController')
      if (sc === undefined) return '无 sessionController'
      const { items } = await sc.list({}, withDeadline(signal, 30_000))
      const item = items.find(i => i.sessionId === side.sessionId)
      return {
        presentInList: item !== undefined,
        origin: item?.origin ?? null,
        parentSessionId: item?.parentSessionId ?? null,
        blank: item?.blank,
        totalItems: items.length,
        note: '侧栏在客户端按 origin 过滤 side/subagent（tree.ts:255），列表接口本身不滤',
      }
    })

    const before = await rec.try('dispose 前会话日志统计', async () => sessionEventStats(ctx, side.sessionId))
    await rec.try('flush + dispose', async () => {
      await service(ctx, 'sessions')?.flush?.(agent.session)
      await side.handle.dispose()
      return { liveAfterDispose: service(ctx, 'agents')?.get(side.sessionId) !== undefined }
    })

    const resumed = await rec.try('ctx.agents.resume 恢复（setup 应重新执行）', async () => {
      const agents = service(ctx, 'agents')
      handle2 = await agents.resume({ resumeSessionId: side.sessionId, agentOptions, setup: side.setup, signal: withDeadline(signal, 60_000) })
      const presets = service(ctx, 'agentPresets')
      return {
        setupCount: side.counter.setup,
        composedPreset: presets?.composedPreset?.(handle2.agent.ctx),
        presetForSession: presets?.presetForSession?.(handle2.agent.session),
        header: handle2.agent.session.header,
        seq: handle2.agent.session.seq,
        approvalOverride: service(ctx, 'approval')?.overrideOf?.(handle2.agent.session),
      }
    })
    ok = rec.check('setup 在 resume 时重新执行', resumed.ok && side.counter.setup === 2, { setupCount: side.counter.setup }) && ok

    if (resumed.ok) {
      const a2 = handle2.agent
      const stats = await rec.try('resume 后历史仍在（读会话日志）', async () => sessionEventStats(ctx, side.sessionId))
      rec.check('历史事件数未减少', stats.ok && before.ok && stats.value.total >= before.value.total, { before: before.value?.total, after: stats.value?.total })
      const turn2 = await rec.try('第二轮（检验模型可见历史）', async () =>
        runTurn(pc, a2, 'What single word did you reply with last time? Reply with just that word.', { timeoutMs: 60_000 }))
      ok = rec.check('第二轮拿到 turn/end', turn2.ok && turn2.value?.reason?.kind === 'completed', turn2.value && { text: turn2.value.text, reason: turn2.value.reason }) && ok
    }
  } finally {
    if (handle2) await disposeQuietly(rec, 'resumed agent', handle2)
    else if (side?.handle && service(ctx, 'agents')?.get(side.sessionId) !== undefined) await disposeQuietly(rec, 'agent', side.handle)
  }

  return {
    ok,
    conclusion: ok
      ? 'origin:side 且无 parentSession 的会话可创建、跑轮、压缩（短会话见压缩返回值）、dispose 后 resume（setup 重跑、历史保留）。'
      : '有步骤失败，见 steps；若创建/跑轮失败，退路为专用工作区里的普通会话。',
  }
}
