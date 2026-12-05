/**
 * 探针 10：approval-quiet
 * 用一个 side 会话（不跑模型）对比两种把审批设为 never 再改回 ask 的做法各自往会话日志追加了什么事件：
 *   A. ctx.approval.setPolicy(agent, policy)
 *   B. setApprovalPolicy(session, policy)（来自 @deepseek-ai/dsh-user-approval）
 *
 * 源码出处：
 * - ApprovalService.setPolicy：dsh-user-approval/src/index.ts:212-223
 *   先比较 effectivePolicy，相同则什么也不做；否则 setApprovalPolicy + agent.inject(用户消息 "The user changed the approval policy from … to …"，source.kind 'user-approval')
 * - setApprovalPolicy：同文件 :118-123，只 session.append('approval/policy', {policy})
 * - agent.inject 立即记 'agent/inbox/spliced'，不唤醒，消息进入下一次被接纳的步骤：dsh-agent-loop/src/agent.ts:184、inbox.ts:309；practices.md
 * - permissionPresets.set 内部也走 setApprovalPolicy（不 inject）：dsh-permission-presets/src/index.ts:470-490
 */
import { awaitLoader, captureEvents, createSideAgent, resolvePreset, disposeQuietly, sleep } from '../lib/agents.js'
import { service, tryImport } from '../lib/util.js'

export default async function approvalQuiet(pc) {
  const { ctx, rec, signal } = pc
  const approval = service(ctx, 'approval')
  if (approval === undefined) throw new Error('缺少 approval 服务')
  const ua = await tryImport('@deepseek-ai/dsh-user-approval')
  rec.check("import('@deepseek-ai/dsh-user-approval').setApprovalPolicy", typeof ua.mod?.setApprovalPolicy === 'function', ua.error ? String(ua.error) : 'ok')
  if (ua.error) throw ua.error
  await awaitLoader(ctx, signal)
  const preset = await resolvePreset(ctx, 'minimal')
  let side
  let ok = true
  try {
    side = await createSideAgent(pc, 'approval', { presetId: preset.id })
    rec.leftover(`会话日志 ${side.sessionId}（空白 side 会话，未跑模型；A 做法留下的 inject 消息停在收件箱里）`)
    const agent = side.handle.agent
    const summarize = list => list.map(e => ({
      type: e.type,
      ...(e.type === 'approval/policy' ? { policy: e.data?.policy } : {}),
      ...(e.type === 'agent/inbox/spliced' ? { splice: briefSplice(e.data) } : {}),
    }))
    const phase = async (label, fn) => {
      const cap = captureEvents(ctx, side.sessionId)
      const seqBefore = agent.session.seq
      try { fn() } finally { await sleep(200).catch(() => undefined); cap.stop() }
      return { label, appended: agent.session.seq - seqBefore, events: summarize(cap.events), override: approval.overrideOf(agent.session), status: agent.status }
    }
    const initial = { override: approval.overrideOf(agent.session) }
    rec.note('初始 overrideOf', initial)
    const a1 = await rec.try('A1 approval.setPolicy(agent, "never")', async () => phase('A never', () => approval.setPolicy(agent, 'never')))
    const a2 = await rec.try('A2 approval.setPolicy(agent, "ask")', async () => phase('A ask', () => approval.setPolicy(agent, 'ask')))
    const b1 = await rec.try('B1 setApprovalPolicy(session, "never")', async () => phase('B never', () => ua.mod.setApprovalPolicy(agent.session, 'never')))
    const b2 = await rec.try('B2 setApprovalPolicy(session, "ask")', async () => phase('B ask', () => ua.mod.setApprovalPolicy(agent.session, 'ask')))
    const aInjects = [a1, a2].some(r => r.value?.events.some(e => e.type === 'agent/inbox/spliced'))
    const bQuiet = [b1, b2].every(r => r.ok && r.value.events.every(e => e.type === 'approval/policy'))
    ok = rec.check('A 有注入（inbox 事件），B 只有 approval/policy', aInjects && bQuiet, { aInjects, bQuiet }) && ok
    ok = rec.check('B 设置后 overrideOf 生效', b1.value?.override === 'never' && b2.value?.override === 'ask', { b1: b1.value?.override, b2: b2.value?.override }) && ok
    rec.check('agent 始终未被唤醒（status idle）', [a1, a2, b1, b2].every(r => r.value?.status === 'idle'), [a1, a2, b1, b2].map(r => r.value?.status))
  } finally {
    if (side?.handle) await disposeQuietly(rec, 'approval agent', side.handle)
  }
  return {
    ok,
    conclusion: ok
      ? "直接用 setApprovalPolicy(agent.session, 'never'|'ask')（@deepseek-ai/dsh-user-approval）只追加一条 approval/policy 事件、不注入通知；ctx.approval.setPolicy 会额外 inject 一条“用户改了审批策略”的用户消息。"
      : '结果与预期不符，见 steps；退路：接受每个无人值守回合多两条通知。',
  }
}

function briefSplice(data) {
  try {
    const s = JSON.stringify(data)
    return s.length > 400 ? s.slice(0, 400) + '…' : s
  } catch { return String(data) }
}
