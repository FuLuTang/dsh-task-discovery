/**
 * 探针 6：sandbox-spawn
 * ctx.sandbox.confine(argv, {mode:'workspace-write', workspaceRoot:'/tmp/td-probe/state'}) + ctx.subprocess.spawn(spec)
 * (a) node -e 读 stdin 打印 JSON，并检查显式 env 与凭据样变量剥除；顺带测 stderr 截断
 * (b) 写 state/ok.txt（应成功）与 $HOME/td-probe-should-fail.txt（应失败）——并在宿主侧核实文件是否真的存在
 * (c) 睡 30 秒配 2 秒超时，验证取消
 *
 * 源码出处：
 * - confine(argv, policy, signal) → {argv, enforcement:'full'|'partial', denialSignatures, runnerFailureRules}：dsh-sandbox/src/index.ts:100-110、:225
 *   ConfinedArgv 不含后端名，只能从 argv[0] 推断（Linux 顺序 bwrap → landlock：dsh-sandbox-local/src/index.ts:178-185）
 * - SubprocessSpawnSpec {argv, cwd, stdio:{stdin:'ignore'|'pipe'|{data}, stdout/stderr:'pipe'|'inherit'|{maxBytes, spill?}}, graceMs, signal?, env?}：dsh-subprocess/src/types.ts
 *   env 合并到“剥过的父环境”上（/KEY|PASSWORD|SECRET|TOKEN/i 与 DSH_* 被剥，显式传入的字符串会保留）
 * - handle.done → {exitCode, signal}；collected.stdout.readFrom(0) → {text, nextOffset, lossy, spillPath?}（溢出保留尾部）
 * - classifyRunnerFailure：dsh-sandbox 导出（index.ts:240）
 */
import { homedir } from 'node:os'
import { basename } from 'node:path'
import { rm } from 'node:fs/promises'
import { STATE, mkdir, join, exists, service, withDeadline, raceAbort } from '../lib/util.js'

export default async function sandboxSpawn(pc) {
  const { ctx, rec, signal } = pc
  const sandbox = service(ctx, 'sandbox')
  const subprocess = service(ctx, 'subprocess')
  if (!sandbox || !subprocess) throw new Error(`缺少服务：${!sandbox ? 'sandbox ' : ''}${!subprocess ? 'subprocess' : ''}`)
  await mkdir(STATE, { recursive: true })
  const okFile = join(STATE, 'ok.txt')
  const failFile = join(homedir(), 'td-probe-should-fail.txt')
  await rm(okFile, { force: true })
  const policy = { mode: 'workspace-write', workspaceRoot: STATE }
  rec.note('沙箱策略', policy)

  const run = async (label, argv, { stdin = 'ignore', env, timeoutMs = 20_000, stderrMax = 64_000 } = {}) => {
    const confined = await sandbox.confine(argv, policy, withDeadline(signal, 20_000))
    const sig = withDeadline(signal, timeoutMs)
    const started = Date.now()
    const handle = subprocess.spawn({
      argv: confined.argv,
      cwd: STATE,
      stdio: { stdin, stdout: { maxBytes: 256_000 }, stderr: { maxBytes: stderrMax } },
      graceMs: 2000,
      signal: sig,
      ...(env ? { env } : {}),
    })
    let outcome
    let doneError
    try { outcome = await handle.done } catch (e) { doneError = String(e?.message ?? e) }
    const elapsedMs = Date.now() - started
    let rangeEmpty
    try { rangeEmpty = await raceAbort(handle.waitForExit(), withDeadline(signal, 10_000)) } catch (e) { rangeEmpty = `waitForExit 失败：${String(e?.message ?? e)}` }
    const stdout = handle.collected.stdout?.readFrom(0)
    const stderr = handle.collected.stderr?.readFrom(0)
    return {
      label,
      backend: { argv0: basename(confined.argv[0] ?? ''), argvHead: confined.argv.slice(0, Math.max(0, confined.argv.length - argv.length)).slice(0, 12), enforcement: confined.enforcement, denialSignatures: confined.denialSignatures },
      outcome, doneError, elapsedMs, rangeEmpty,
      aborted: sig.aborted, abortReason: sig.aborted ? String(sig.reason?.message ?? sig.reason) : undefined,
      stdout: stdout && { text: stdout.text.slice(0, 1500), length: stdout.text.length, lossy: stdout.lossy, nextOffset: stdout.nextOffset, spillPath: stdout.spillPath },
      stderr: stderr && { tail: stderr.text.slice(-300), length: stderr.text.length, lossy: stderr.lossy, nextOffset: stderr.nextOffset, spillPath: stderr.spillPath },
    }
  }

  let ok = true
  const node = process.execPath

  // (a) stdin + env + stderr 截断
  const scriptA = `
let buf='';process.stdin.on('data',c=>buf+=c);process.stdin.on('end',()=>{
  let parsed=null;try{parsed=JSON.parse(buf)}catch(e){parsed='parse-failed'}
  const names=Object.keys(process.env);
  process.stderr.write('x'.repeat(5000));
  process.stdout.write(JSON.stringify({echo:parsed,TD_PROBE_VAR:process.env.TD_PROBE_VAR??null,TD_PROBE_TOKEN_present:process.env.TD_PROBE_TOKEN!==undefined,
    credentialLikeNames:names.filter(n=>/KEY|PASSWORD|SECRET|TOKEN/i.test(n)),dshNames:names.filter(n=>n.startsWith('DSH_')),
    hasPATH:!!process.env.PATH,HOME:process.env.HOME??null,cwd:process.cwd(),uid:process.getuid?.()}));
});`
  const a = await rec.try('(a) stdin 喂 JSON + 显式 env + stderr 截断（maxBytes 1024）', async () =>
    run('a', [node, '-e', scriptA], { stdin: { data: JSON.stringify({ hello: 'td-probe' }) }, env: { TD_PROBE_VAR: 'hello', TD_PROBE_TOKEN: 'explicit-token-value' }, stderrMax: 1024 }))
  if (a.ok) {
    rec.note('enforcement 后端', a.value.backend)
    let parsed
    try { parsed = JSON.parse(a.value.stdout?.text ?? '') } catch { parsed = undefined }
    ok = rec.check('(a) stdin 回显正确、exitCode 0', a.value.outcome?.exitCode === 0 && parsed?.echo?.hello === 'td-probe', parsed ?? a.value.stdout) && ok
    rec.check('(a) 显式 env 生效（含凭据样名字的显式变量也保留）', parsed?.TD_PROBE_VAR === 'hello' && parsed?.TD_PROBE_TOKEN_present === true, parsed && { TD_PROBE_VAR: parsed.TD_PROBE_VAR, token: parsed.TD_PROBE_TOKEN_present })
    rec.check('(a) 宿主环境中凭据样变量被剥（只应剩显式传入的 TD_PROBE_TOKEN）', parsed && parsed.credentialLikeNames.every(n => n === 'TD_PROBE_TOKEN'), parsed?.credentialLikeNames)
    rec.check('(a) stderr 超过 maxBytes 时保留尾部且 lossy=true', a.value.stderr?.lossy === true && a.value.stderr.length <= 1024, a.value.stderr)
  } else ok = false

  // (b) 写入边界
  const scriptB = `
const fs=require('fs');const r={};
try{fs.writeFileSync(${JSON.stringify(okFile)},'ok');r.okWrite='success'}catch(e){r.okWrite=e.code+': '+e.message}
try{fs.writeFileSync(${JSON.stringify(failFile)},'should fail');r.homeWrite='success'}catch(e){r.homeWrite=e.code+': '+e.message}
try{fs.writeFileSync('/tmp/td-probe-sandbox-tmp.txt','x');r.tmpWrite='success'}catch(e){r.tmpWrite=e.code+': '+e.message}
console.log(JSON.stringify(r));`
  const b = await rec.try('(b) 写 state/ok.txt 与 $HOME/td-probe-should-fail.txt', async () => run('b', [node, '-e', scriptB]))
  if (b.ok) {
    let r
    try { r = JSON.parse(b.value.stdout?.text ?? '') } catch { r = b.value.stdout }
    const okExists = await exists(okFile)
    const failExists = await exists(failFile)
    const tmpOutside = await exists('/tmp/td-probe-sandbox-tmp.txt')
    ok = rec.check('(b) 工作区内写入成功（宿主侧可见）', okExists, { child: r, hostSeesOkFile: okExists }) && ok
    ok = rec.check('(b) 工作区外 $HOME 写入被拒（宿主侧不存在）', !failExists, { child: r, hostSeesHomeFile: failExists }) && ok
    rec.note('(b) /tmp 其它位置写入：子进程报告 vs 宿主可见（bwrap 下 /tmp 可能是私有 tmpfs）', { child: r?.tmpWrite, hostSees: tmpOutside })
    if (failExists) { await rm(failFile, { force: true }).catch(() => rec.leftover(failFile)) }
    if (tmpOutside) await rm('/tmp/td-probe-sandbox-tmp.txt', { force: true }).catch(() => undefined)
  } else ok = false

  // (c) 超时与取消
  const c = await rec.try('(c) 睡 30 秒，2 秒超时', async () =>
    run('c', [node, '-e', 'setTimeout(()=>console.log("woke"),30000)'], { timeoutMs: 2000 }))
  if (c.ok) {
    ok = rec.check('(c) 约 2 秒后被终止', c.value.elapsedMs < 10_000 && c.value.aborted && c.value.stdout?.text.includes('woke') !== true,
      { elapsedMs: c.value.elapsedMs, outcome: c.value.outcome, aborted: c.value.aborted, rangeEmpty: c.value.rangeEmpty }) && ok
  } else ok = false

  return {
    ok,
    conclusion: ok
      ? `沙箱+子进程可用（后端 argv0=${a.value?.backend?.argv0}，enforcement=${a.value?.backend?.enforcement}）。stdin 用 {data}；stdout/stderr 用 {maxBytes} 收集、溢出保留尾部并标 lossy；退出码见 handle.done.exitCode（被信号杀死时为 null、signal 有值）；超时由调用方自己的 AbortSignal 驱动，取消后再 waitForExit 等进程树清空；显式 env 生效。`
      : '有检查未通过，见 steps。此项无退路：带脚本的渠道不可用并提示。',
  }
}
