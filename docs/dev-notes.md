# 开发笔记

## 阶段 0：API 不确定点验证

探针 bundle 在 `probe/`（用法见 `probe/README.md`），结果写在 `/tmp/td-probe/results.json`。下表“实测结论”一栏在跑完探针后填写。

探针原始输出（原 `docs/research/probe-results.json`）含本机路径、环境变量和会话内容，发布前已从仓库删除；下表“实测结论”一栏即依据该输出整理，是这些结论的唯一留存。

| # | 待验证 | 探针名 | 判定通过的标准 | 退路 | 实测结论 |
|---|---|---|---|---|---|
| 1 | `origin: 'side'` 且无父会话：创建、跑一轮、压缩、重启恢复 | `side-session` | 创建成功；followup 后收到 `turn/end`（`completed`）和回答；`compactNow` 不抛（短会话返回 `null`）；`sessionController.list` 中 origin 为 `side`；dispose 后 `ctx.agents.resume` 成功、setup 计数为 2、日志事件数不减、第二轮完成 | 改为专用工作区里的普通会话（侧栏可见） | **通过**（2026-12-04 实测，deepseek-flash）。创建、跑两轮、压缩（短会话返回 null）、dispose 后 resume（setup 重跑、历史保留）都正常。`sessionController.list` 仍会返回它，侧栏是客户端按 origin 过滤的。 |
| 2 | 用代码注册预设并带摘要模型配置 | `preset-register` | `register` 返回注销函数；`list()` 里出现；用它建的 agent 有 `read`、无 `write`/`edit`/`bash`；`serviceFor(agent,'compaction')` 存在；注销后从 `list()` 消失 | 在 bundle 补丁里静态声明预设（片段见探针 `STATIC_PATCH`；缺点：摘要模型写死，不能随配置变） | **通过**。代码注册可行，注销函数可用；摘要模型写在 compaction-basic 行的 `summarizationProvider` / `summarizationModel`（必须成对）。预设会出现在用户的预设列表里。注意：挂了最小预设的 agent 仍继承宿主层全部工具（本机 203 个），渠道 agent 必须靠 `tools.restrict` 才能瘦身。 |
| 3 | `AgentToolRegistry` 工具在冷恢复后仍只对主会话可见 | `tool-registry` | 主会话 `ctx.tools.getAll(agent)` 含工具且 assemble 的 contexts 含注入段；对照会话两者皆无；dispose 后 `resolveAgent` 冷恢复，两者仍在且 `agent/created` 计数 ≥ 2 | 在 `agent/created` 里直接往会话作用域注册 | **通过**。`AgentToolRegistry` + `agent/created` 只对目标会话生效，冷恢复后自动重挂。读工具名用 `ctx.tools.getAll(agent)`。`sessionController.create` 建的会话拿不到 dispose。 |
| 4 | 第三方 bundle 能解析并使用 `dsh-storage-domain` | `storage-domain` | 三个动态 import 都成功；`td_probe` 域 open/put/update/global/读回正确；`domain/changed` ≥ 3 条；数据文件位置明确并已删除 | 自己在 DSH 数据目录下用原子写的 JSON 文件 | **通过**。可解析可用；域名只能是 `^[a-z][a-z0-9_]*$`。数据落在 `~/.dsh/storages/<name>.json`。**决定**：正式插件仍用自带的 JSON 文件后端（事件按月分桶、日志追加写，比单文件域更适合只增不减的墓碑），不接 storageDomain。 |
| 5 | 纯 JS 插件的可热更新 Config 与 `configEditor` | `config-volatile`（需显式点名，不在 `all` 里） | `edit` 改 volatile 字段后，同一 `config` 引用 `.get()` 读到新值；收到 `loader/volatile-update`；applyId 不变、无 `restartDetected`；对象字段同样生效 | 配置也放进库 | **未通过**。`configEditor.edit` 在本插件的定时器回调里抛 `HMR transactions cannot be nested`（插件经热重载启动后，其异步上下文被视为处于 HMR 事务内）。**采用退路：配置放进插件自己的库。** |
| 6 | 沙箱加子进程在本机可用 | `sandbox-spawn` | stdin 回显正确、exitCode 0；显式 env 生效；`state/ok.txt` 宿主可见；`$HOME/td-probe-should-fail.txt` 不存在；30 秒脚本约 2 秒被终止 | 无退路：带脚本的渠道不可用并提示 | **通过**。本机后端是 `landlock-run`，enforcement=full（不是 bwrap，所以 `/tmp` 是真实的、可写的）。stdin、显式 env、输出上限、超时取消都正常；工作区外写入被拒。 |
| 7 | 可选模型列表的宿主接口 | `model-list` | `sessionController.modelCatalog()` 返回非空 groups；`llm.isModelInCatalog` 对真模型 true、假模型 false | 管理页改为手填 provider 和 model | **通过**。列表用 `ctx.sessionController.modelCatalog()`，校验用 `ctx.llm.isModelInCatalog(provider, model)`。 |
| 8 | 前端跳转到插件详情页的接口 | `client-nav`（读源码） | 找到并给出出处与示例 | 跳到插件面板首页 | 已查清：`ctx.get('pluginNavigation')?.openBundle(包名)`（需判空）；会话用 `ctx.get('uiWorkspace')?.openSession(id)`。待前端阶段实测 |
| 9 | 在 webServer 处理器里做 SSE | `sse-route` | 注册成功；浏览器访问 `/td-probe/ping` 得 JSON、`/td-probe/stream` 逐秒收到 3 条后结束；`hits` 记录 req/res 为原生对象、有 Peer | 轮询 | **注册通过**，浏览器访问待在正式插件上验证。处理器拿到的是原生 Node req/res。 |
| 10 | 不注入通知消息的底层审批设置 | `approval-quiet` | `setApprovalPolicy` 两次各只追加 1 条 `approval/policy`；`approval.setPolicy` 额外出现 `agent/inbox/spliced`；overrideOf 随之变化；agent 不被唤醒 | 接受每个无人值守回合多两条通知 | **通过**。用 `@deepseek-ai/dsh-user-approval` 的 `setApprovalPolicy(session, ...)` 只追加一条 `approval/policy` 事件，不注入通知；`ctx.approval.setPolicy` 会多注入一条用户消息，不用它。 |

## 安装运行中发现的事实（2026-12-04）

- **外链安装的 bundle 解析不到 DSH 自带的包**，除非在 `package.json` 的 `peerDependencies` 里声明（可标 optional）。声明后立刻生效，不需要重装。npm 安装到 profile 里的包靠祖先目录查找也能解析，但为了本地开发和发布两种形态一致，正式插件把所有 import 的 DSH 包都列进可选 peer。因为同时写了 `engines.dsh`，peer 范围不参与版本判定。
- `plugin_manager set_plugin` 的目标是 Loader 条目 id，形如 `include:<补丁行 id>`，不是包名。用 `cordis_inspect` 的 `Config.listConfigs` 按包名查。
- 只改 `package.json` 不会触发插件重新 apply；要改动 JS 文件后再 `set_plugin enabled:true`。
- 宿主层全局工具有 200 多个（MCP、邮件、搜索等），任何 agent 默认全部继承。主 Agent 保留它们有利于找渠道；渠道 agent 的白名单为空（不限制）时每次调用都带着这 200 多个工具的定义，工具描述里要把这个代价告诉主 Agent。
- 探针留下的残留：若干以 `session-tdprobe-` 开头的空白会话日志（DSH 没有删除接口），3 个由控制器持有的空白 agent 常驻到宿主重启。

## 读源码时发现的与调查报告不符（或报告未提及、会影响设计）之处

出处路径均相对 `@deepseek-ai/dsh/node_modules/@deepseek-ai/`。

1. **storage-domain 域名不能带连字符。** `defineDomain` 用 `/^[a-z][a-z0-9_]*$/` 校验（`dsh-storage/src/backend.ts:10`，已在普通 node 里实测 `'td-probe'` 被拒）。`research/session-store.md` §5 示例 `name: 'task-discovery'` 会在模块加载时抛错。主插件应改用 `task_discovery`。
2. **`sessionController.create` 建的会话拿不到 dispose。** 控制器内部 `ctx.agents.create(...)` 后只取 `.agent`（`dsh-api-session-controller/src/agent.ts:395-410`），`create`/`resolveAgent` 都只返回 Agent。主 Agent 一旦激活会常驻内存到宿主重启，插件无法主动卸下或“冷恢复”它。报告只提到“拿不到 setup 钩子”。
3. **读工具表：`ctx.tools.getAll(agent)`，Agent 本身就是 ScopeKey**（`dsh-tools/src/step.ts:31`）。但 PTC 根下只会列出 `run_code`——本机默认预设是 `ptc`，所以主会话若不显式指定预设，工具检查会失真，模型也只能经 `run_code` 调插件工具。主会话应显式用插件自带预设。判断单个工具可用 `registry.get(name, agent)`。
4. **`agentPresets.register` 激活失败不抛错。** 只有空 id 和重复 id 会抛；行解析/挂载失败记在内部 `broken`，要靠 `list()` 的诊断或 `mount` 时才暴露（`dsh-agent-preset-registry/src/index.ts:107-147`）。重复 id 抛错意味着热重载时必须先用返回的注销函数撤掉旧注册（放进 `ctx.effect`）。另外注释要求不要在 Host 行自身激活期间调用会触发诊断的方法（`list()` 会 `await loader.await()`），所以别在 `apply` 里同步等 `list()`。
5. **静态补丁声明的预设无法跟随配置里的模型变化。** compaction-basic 的 `summarizationProvider`/`summarizationModel` 必须成对出现（`dsh-compaction-basic/src/config.ts:306-317`），写进补丁就是常量。PLAN 第 6 节“随模型配置变化重注册”只能靠代码注册实现。
6. **`approval.setPolicy` 在新旧值相同时什么也不做**，不同时才 `setApprovalPolicy` + `agent.inject`（`dsh-user-approval/src/index.ts:212-223`）。`permissionPresets.set` 内部直接用 `setApprovalPolicy`，不注入（`dsh-permission-presets/src/index.ts:470-490`）。底层 setter 从 `@deepseek-ai/dsh-user-approval` 与 `@deepseek-ai/dsh-sandbox-policy` 根入口导出。
7. **`ConfinedArgv` 不含后端名**，只有 `argv`、`enforcement`、`denialSignatures`、`runnerFailureRules`（`dsh-sandbox/src/index.ts:100-110`），后端只能从 `argv[0]` 推断。`subprocess.spawn` 不做任何默认：`stdio` 三项、`graceMs`、`cwd` 必须全给；超时完全由调用方的 `AbortSignal` 驱动；显式传入的 env 字符串即使名字像凭据也会保留（`dsh-subprocess/src/types.ts`）。
8. **模型列表有现成的宿主接口**：`ctx.sessionController.modelCatalog()`（GUI 下拉同源，含 provider 与模型显示名、reasoning efforts、失败 provider），校验用 `ctx.llm.isModelInCatalog(provider, model)`（`dsh-api-session-controller/src/catalog.ts:19-92`）。报告未给出。
9. **前端跳到 bundle 详情页有官方服务**：`pluginNavigation.openBundle(packageName)` / `openList()`（`dsh-client-ui-plugin-manager/src/client/index.ts:53-63,164-177`）。它是运行时 `reflect.provide` 的，只在插件面板可访问时存在、不在 Client Service 目录里，需 `ctx.get` 判空。报告写“宿主侧未找到”，没提前端有。
10. **volatile 的结构限制**：volatile 字段必须在固定对象路径上、外层不能再有 volatile、不能在数组或字典里（`schemastery/src/index.ts:488-509`）。`{provider, model}` 整体作为 volatile 对象可以（已在普通 node 里用 DSH 自带 schemastery 构造验证），但“渠道列表”这类数组/字典不能做成 volatile 配置——印证 PLAN 把运行时数据放库的决定。用 `configEditor.edit` 改配置会写进 profile 的 `cordis.patch.yml`（本行的覆盖），卸载插件后会残留。
11. **webServer 认证取值**：`'anonymous' | 'required' | 'deny'` 或同步函数；缺省 `required`，没有活 Peer 时返回 **503**（不是 401）；`deny` 恒 403（`dsh-host-webserver/src/index.ts:94-108,780-795`）。宿主可选开 gzip（默认关），开启时 SSE 需要 `res.flush?.()`。同 (kind, path) 重复注册会抛错。
12. **`ctx.agents.create` 的会话若不调用 `installModelSelection(agentCtx)`**，换模型时不会插入“模型切换”提示（`dsh-agent/src/model-selection.ts:160`）；控制器和 headless 都在 setup 里调用它，渠道 agent 的 setup 也应照做。
13. **`resolveAgent` 冷恢复要求会话头有 `cwd`**，否则当作不存在（`agent.ts:304`）；只拒绝 `origin:'subagent'`，`side` 会话也能被它恢复。预设从头里的 `agentPreset` 或 `agent-preset/selected` 事件取（`dsh-agent-preset-registry/src/session.ts:40`），所以 `ctx.agents.create` 时在 `meta.agentPreset` 写上预设即可让后续控制器恢复挂对预设。

## 修订 3 第一步：官方子代理真机试验（2026-12-04，deepseek-flash）

环境：用户的主对话 `session-9773284b…` 已被用户归档（他在测试“主对话失效”），在它下面建的第一个测试子代理（`td-exp-3c9b`）首轮被 DSH 的 archive-admission pre-step 拒绝（`turn/end blocked`，`stopReason: refusal`，0 次调用）——这个子代理记录会一直留在那个归档对话的目录里。之后按 lead 的决定在插件工作区新建临时主对话 `session-5c92f34c…`（主预设），全部试验在它下面用一个子代理 `td-exp-5838` 完成。试验代码在 `host/experiments.js`（仅 debug）。

| # | 问题 | 结论 | 证据 |
|---|---|---|---|
| 1 | `agent/created` 能否收到官方子 Agent，能否改沙箱/审批 | **能**。首次创建 `source: 'startup'`，之后每次唤醒 `source: 'resume'`；回调时 agent idle、收件箱为空（输入被扣住）。头里 `cwd` 是父会话的 cwd，但 `sandboxPolicy.resolve` 给出的 `workspaceRoot` 已是 `startActivation` 的 `cwd`（渠道状态目录）。委派写入 `sandbox/mode workspace-write`、`approval/policy never`（`source: 'delegation'`，因父会话的覆盖是 workspace-write；permission preset 为 custom）；插件随后写的 `setSandboxMode` / `setApprovalPolicy` 排在其后生效。 | 子会话 seq 3–8 |
| 2 | 插件直接调 `subagents.prompt` | **可行**（不经网关；包在 `agents.withoutInitiator` 里）。子会话里的来源是 `{kind:'user', rpcId:<插件生成>}`，没有 `principal`，现有 `isOwnerMessage` **会误判为用户本人** → 改为排除插件前缀的 `rpcId`（插件用 `td-wake-` 前缀）。`requestId` 无格式校验。未知子会话返回 `RemoteError subagent/not-resumable`。 | 子会话 seq 28/32 |
| 3 | 完成通知唤醒主对话 | 来源 `{kind:'subagent-settled', form:'notice', summary, stopReason, senderSessionId}`。在主会话的 `agent/pre-step`（step 1，消息里含该来源）里调 `setApprovalPolicy(never)`：**来得及且可靠**，`approval/policy never` 落在 `step/start` 之前；`turn/end` 后推迟一拍恢复 `ask` 成功。两次试验一致。 | 主会话 seq 6–22、46–56 |
| 4 | 主预设加 `tool-subagent-control` | **只对新建（或重新恢复）的主 Agent 生效**：已在内存里的主 Agent（控制器持有，插件无法卸下）重注册预设后工具表里仍没有 `send_message`；新建的主对话立即有 `list_agents / wait_agent / send_message`。主 Agent 用 `send_message` 提问 → 子代理在 steer 下开新回合 → 主 Agent 调 `wait_agent` → 子代理的完成通知以 steer 并进**同一个主回合**（下一步），主 Agent 当回合拿到答案。共主 3 次 + 子 1 次调用。 | 主会话 seq 23–45 |
| 5 | 多个子代理几乎同时完成 | 只建一个子代理，未直接测。已实测“主回合进行中到达的通知 steer 进同一回合、不另开回合”（第 4 点）；源码（`S/manager.ts:1324-1346`）表明父空闲时第一条通知 followup 开回合，其余 steer 并入。 | — |
| 6 | 热重载后唤醒 | 重载后（插件模块全换）直接 `prompt` 子代理：子代理被冷恢复（`agent/created source:resume`）、跑完、通知唤醒主对话，全通。主对话在内存里（控制器常驻），所以没测到“主对话不在线”；源码给出的形状是 `subagent/delivery-unavailable`（`CONTINUATION_UNAVAILABLE` 包装）。对父会话已归档的子代理 `prompt` 会被接受（拿到 messageId），随后那一步被 archive gate 拒绝，不调模型。 | — |
| 7 | 唤醒时在装配阶段先压缩 | **不行**：在 `agent/created` 里调 `compactNow` 抛 `ManualCompactionError code:'busy'`（"requires an idle agent with no waking queued work"）。退路：只依赖渠道预设的自动压缩，把 compaction-basic 的 `thresholdRatio` 调低（只有比例参数，无绝对值）。 | created 记录 |

其他：
- 首轮登记（`delivery:'caller'`）实际 **1 次调用**，输入约 5.5 万 token（测试子代理未加白名单，带着 207 个工具）；结果只经 `activation.result` 返回，主对话没被唤醒。首轮消息在子会话里的来源是 `{kind:'agent-message', form:'relay', senderSessionId: 主对话}`，正文前缀 `Agent lead sent a message:`。
- 子代理目录数据（`subagents.listDescendants(主对话)`）：`{mode:'continuable', label:'TD experiment (delete me)', id, name:'td-exp-5838', kind:'child', parentId, depth:1, path:'td-exp-5838', activity:'inactive', hasChildren:false}`。分栏标题取 `label`。
- 并发：`capacityOf(主 Agent)` = `{running:0, limit:12}`；满额未实测，源码形状：`startActivation` 同步抛 `SubagentError ACTIVATION_LIMIT_REACHED`，经 `prompt` 为 `RemoteError subagent/delivery-unavailable`。
- `agent.model.select` 切主对话模型只写本会话 `model/selection`，全局默认模型（`agentDefaultModel.currentSelection()`）保持 `claude/claude-opus-5-5`。

## 第四轮实测（2026-12-05，deepseek-flash，临时主对话 ce903ba0 与 0534ad37，均已归档）

- **渠道对话**：经管理页新建的渠道当场得到一个普通对话。
  - 标题「渠道 · R4测试」，登记在插件工作区里。
  - 日志依次是 `session/title`（用户来源，标题钉住）、`workspace-root/change`（cwd 改为渠道状态目录）、`approval never`、`model/selection`。
- **定时唤醒与回传**：脚本新条目唤醒渠道对话，回合结束后以 `task-discovery notice` 的形式 steer 进主对话，主对话开启一个无人值守回合（审批 never，结束后恢复 ask）。
  - 用户在渠道对话里手动发的消息照样回传，`started="user"`。
  - 主对话正在运行时，回传在下一步插入（inbox `next-step`）。
- **错误回传**：把渠道模型改成不存在的名字，回合以 `error` 结束；回传带 `ended="error: INVALID_REQUEST: …"`，正文为空。
- **停用拦截**：停用后用户发消息，回合以 `blocked` 结束，0 次调用，用户那条消息没有写进会话。
  - 可选的 `inject` 提示只是在收件箱 next-step 留一条，不唤醒、不写入消息，界面上是否可见无法确认；它还会混进重新启用后的下一轮，所以默认关闭，重新启用时插件主动把它删掉。
  - 结论：默认只拦截，不另加提示。
- **冻结与排队**：归档临时主对话后，`/status` 显示 `frozen: true`，`/run` 返回 `main-missing`。期间用户手动发给渠道的消息照常运行，回传进了 `pendingRelays`；新建主对话（已有渠道文案）后，这条回传随开始配置消息一起交付，队列清空。
- **提问**：`askChannel` 拿到答案「1」，主对话里的回传数量不变（没有重复回传）。
- **渠道对话失效后重建**：归档渠道对话后，手动自查时自动新建了一个对话（标题相同）并绑定。
- **合并与删除**：脚本连同进度（`{n: 2}`）移到 B；带 `mergeInto` 删除时归档了对话、删掉了目录，带锚点的事件改归 B。标题里的 `dsh://session/…` 链接校验通过。
- **未确认**：插件 pre-step 与压缩 pre-step 谁先执行（上下文太小，没有触发压缩）。
- **事故**：
  - 临时主对话的 flash 主 Agent 在 02:27 覆写了共享的主 Agent 笔记。已从用户主对话日志里最后一次 `td_notes_write` 的参数原样写回（1060 字）。
  - 第一次 `temp-main` 失败时，模型切换已经同步到了用户主对话（写入了一对 flash/opus 的 `model/selection`），随即改回 Opus，没有产生调用。

## DSH 冷重启恢复实测（2026-12-05）

用户在 DSH 外执行 `systemctl restart dsh-web`（04:22:20 UTC 生效）。重启前后对照（插件 HTTP 接口快照 + 存储文件 + 主对话日志）：

- `/status` 仍为 ok、未冻结、无 problems；主对话绑定不变；5 个渠道仍各自绑定原渠道对话（状态 ok），没有新建对话。
- 配置、队列、墓碑、`/items` 与重启前逐字节一致；用量记录未丢。
- 定时：下一轮脚本原定 04:23:20，重启后在 04:23:39 只跑了一轮，`nextScriptRoundAt` 顺延一小时，没有重复补跑。
- 端到端：该轮 GitHub 脚本出新条目 → 唤醒渠道对话 → 回合结束自动回传，以插话方式唤醒主对话（04:23:48）；主对话在无人值守回合里审批切为 never，回合结束（04:24:52）立即恢复为 ask，`approvalRestore` 清空；`pendingRelays`、`kickoffPending` 为空，无丢失或重复。
- 重启后主对话按新预设加载，日志中没有 send_message / list_agents / wait_agent 的任何引用。
- 主对话空闲 50 分钟的插件压缩在重启前（03:24）正常执行过一次。
