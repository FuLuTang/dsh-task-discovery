# 调查报告：sandbox-exec

> 只读调查的原始结论（DSH 0.2.3-alpha.3）。标注“未实测/未验证”的条目以阶段 0 探针结果为准，见 ../dev-notes.md。

**sandbox-exec 调查结果**（只读完成，没有改文件、没有跑实验）

路径缩写：`P` = `…/@deepseek-ai/dsh/node_modules/@deepseek-ai`，`D` = `…/dsh/docs`

**1. 四个服务的分工和调用链**
- `ctx.sandbox.confine(argv, policy, signal?) → {argv, enforcement, denialSignatures, runnerFailureRules}`：只负责把 argv 包一层沙箱，不负责启动进程（`P/dsh-sandbox/src/index.ts:225`）。
- `ctx.subprocess`：`resolveExecutable(cmd, env?, signal?)`、`terminalEnvironment()`、`spawn(spec)`（同步返回句柄，不做 shell 解释，不给默认值）。`spawnTerminal` 用于 PTY，这里用不上（`P/dsh-subprocess/src/index.ts:140-169`，`types.ts:77-107`）。
- `ctx.shell`：`resolve(req) → spec`，再 `execute(spec) → handle`，最后 `handle.result()`（`P/dsh-shell/src/index.ts:84-93`）。Linux/macOS 上实现是 bash-sandbox，内部是 `confine(['bash','-c',cmd])` 后交给 subprocess（`P/dsh-bash-sandbox/src/index.ts:85-133,187`）。**Windows 上换成 pwsh-sandbox，命令按 PowerShell 解释**（`P/dsh-base/cordis.patch.yml:259-267`）。
- `ctx.sandboxPolicy.resolve({session?, mode?})`：按“显式模式 > 会话模式 > 部署默认”解析，返回一个普通对象（`P/dsh-sandbox-policy/src/index.ts:212-224`）。
- 最正统的调用链是 `ctx.shell`：
```ts
// inject: ['shell']
const spec = ctx.shell.resolve({
  command: 'gh api notifications', workdir: stateDir,
  timeoutMs: 30_000,          // 最多 maxTimeoutMs，默认 600s
  stdoutMaxBytes: 256_000,    // stderr 固定用执行器 maxOutputBytes，默认 64k
  signal: ac.signal,          // 取消
  env: { GH_TOKEN: token },   // 名字像凭据的变量默认会被剥掉
  sandboxPolicy: { mode: 'workspace-write', workspaceRoot: stateDir },
})
const r = await (await ctx.shell.execute(spec)).result()
// r.exitCode r.stdout.{text,truncated} r.stderr r.timedOut r.aborted r.sandbox
// 失败时会 throw SandboxUnavailableError（code SANDBOX_UNAVAILABLE）
```
- 想用 argv 形式、跨平台一致，可以这样（要自己做超时和沙箱 runner 故障判定，`classifyRunnerFailure` 由 dsh-sandbox 导出）：
```ts
const sig = AbortSignal.any([ac.signal, AbortSignal.timeout(30_000)])
const { argv } = await ctx.sandbox.confine([process.execPath, script], policy, sig)
const h = ctx.subprocess.spawn({ argv, cwd: stateDir, graceMs: 3000, signal: sig,
  stdio: { stdin: 'ignore', stdout: { maxBytes: 256_000 }, stderr: { maxBytes: 64_000 } } })
const { exitCode } = await h.done
const out = h.collected.stdout!.readFrom(0)   // {text, lossy}
```

**2. 沙箱模式**
- 只有三种：`read-only`（只能写 /dev/null）、`workspace-write`（可写 workspaceRoot、额外目录、/tmp）、`danger-full-access`（不包沙箱）（`D/subsystems/sandbox.zh.md:11-23`）。
- 模式只管文件，不管网络。bwrap 的参数里没有 `--unshare-net`，Seatbelt 是 `(allow default)`（`P/dsh-sandbox-local/src/profiles.ts:16-22,53-60`）；Windows ACL 后端源码注明网络不受限（`P/dsh-sandbox-windows-acl/src/index.ts:27`）。所以 **read-only 下也能联网**。
- read-only 下 `additionalWritableRoots` 完全无效（`P/dsh-sandbox/src/index.ts:53-60`）。要“只能写一个目录”，就用 `workspace-write` 并把 `workspaceRoot` 设成状态目录。
- 策略**不绑定会话**：`SandboxPolicy` 是普通对象，provider 收到什么就按什么执行（`P/dsh-sandbox/src/index.ts:79-89`），没有 session 时 `sessionId` 可以不填（`:61-68`）。插件可以直接自己构造，不需要借用 agent 的会话。

**3. 各平台后端**
- 选择顺序：Linux 先 bwrap、再 Landlock，两者都做功能探测；macOS 只有 Seatbelt；Windows 只有 windows-acl，不探测（`P/dsh-sandbox-local/src/index.ts:178-185`）。
- 后端不可用时一律报错拒绝执行，不会静默不加沙箱跑：抛 `SandboxUnavailableError`，或者 runner 自己拒绝（`P/dsh-sandbox/src/index.ts:148-161`，`D/subsystems/sandbox.zh.md:164`）。
- Windows 的强制程度是 `partial`：读取不受限、硬链接是缺口（`P/dsh-sandbox-local/src/index.ts:206`）。
- 本机：`/usr/bin/bwrap` 0.9.0，内核 7.0.0-oracle。按顺序理应选 bwrap，但功能探测是否通过我没有验证（任务规定不做实验）。

**4. 模型 bash 工具的参考实现（最值得照抄的三处）**
- `P/dsh-tool-bash/src/index.ts:251-259` 和 `536-571`：用 `sandboxPolicy.resolve({session})` 得到策略，用 `ctx.shellEnv.collect(exec)` 得到 dshEnv，然后 `ctx.shell.resolve` → `execute` → `result()`。
- `P/dsh-bash-sandbox/src/index.ts:85-133`：包沙箱，以及判定是被沙箱拒绝还是 runner 本身失败。
- `P/dsh-bash-local/src/index.ts:100-106,122-172,216`：默认值（超时 120s、上限 600s、输出 64000 字节，DSH 基础配置把 bash 超时改成 60s）、`collect` 截断时保留尾部并落盘完整输出、超时和取消合成一个 deadline。

**5. 环境变量与 PATH**
- 子进程继承 **DSH 宿主进程自己的 env**，先剥掉名字匹配 `/KEY|PASSWORD|SECRET|TOKEN/i` 的变量和所有 `DSH_*`，保留 PATH 和代理变量（`P/dsh-subprocess/src/index.ts:54,73-87`）。不是登录 shell 的 env。
- `terminalEnvironment()` 只返回 `{platform, defaultShell}`（`types.ts:206-211`），不提供环境变量。
- `resolveExecutable` 用的就是上面剥过的 PATH，再叠加你显式传的 env，只接受绝对路径或裸命令名（`index.ts:129-144`）。
- `DSH_NODE_EXECUTABLE` 只在模型 bash 调用时由 `shellEnv.collect` 注入，值就是 `process.execPath`；以 SEA 单文件方式运行时不注入（`P/dsh-shell-env/src/index.ts:171-172`）。插件直接用 `process.execPath` 即可。

**6. 直接用 `child_process`**
- practices.md、host-plugin.md、tool-design.md 都**没找到**禁止或劝阻的条款。最接近的只有原则 3“框架驱动、插件计算”（`practices.md:9`）。
- 本机 profile 里的第三方插件（dsh-git-push、aurabot-qq、video-storyboard 等）大量直接用 `child_process`，没有一个用 `ctx.shell`。
- 也**没找到**带 monitor/watch/cron 名字、在宿主侧自己轮询执行命令的插件。
- 审核或信任机制方面**未找到**相关文档。直接 spawn 的缺点是得不到沙箱，也得不到 SSH 远端执行环境的统一处理。

**7. `ctx.jobs`**
`JobSpec.owner` 是可选的，不填就是任何会话都能看到的无主任务（`P/dsh-jobs/src/types.ts:193-196`）。但它定位是给 agent 收集后台输出的注册表，`start` 还要求有 controller 接管（`index.ts:191`）。周期性探测不需要这些，自己用 timer 加 `ctx.shell` 更简单。

**有坑 / 与预期不符**
- 不传 `sandboxPolicy` 时，会回落到部署默认：`workspace-write`，根目录是 DSH 进程的 `process.cwd()`（`P/dsh-base/cordis.patch.yml:253-257`）。可写范围会比预期大。
- `ctx.shell` 的 `command` 在 Windows 上按 PowerShell 解释，同一条命令字符串没法跨平台。
- `GH_TOKEN`、`*_TOKEN` 这类变量会被剥掉，需要通过 `env` 显式传入。
- bwrap 在 read-only 下没有可写的 /tmp；workspace-write 下 /tmp 是临时 tmpfs。`gh`、`npx` 写缓存可能失败。
- 超时最多 600s，stderr 上限固定是执行器配置值，单次调用改不了。
- Windows 沙箱只拦写入（`partial`），而且忽略额外的可写目录。

**推荐方案**：`inject: ['sandbox', 'subprocess']`，由插件自己构造 `{mode: 'workspace-write', workspaceRoot: 状态目录}`，用 argv 形式走 `confine` 再 `spawn`，配合 `AbortSignal.timeout` 和 `collect.maxBytes`；后端不可用时向用户报错、拒绝运行，不退回无沙箱执行。
