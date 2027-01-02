# Agent 运行时说明（阶段 4、5）

路径缩写 `N` = DSH 安装根下 `node_modules/@deepseek-ai`。

## 1. 文件

| 文件 | 内容 |
|---|---|
| `host/agents.js` | `createAgentRuntime(deps)`：CONTRACT 第 7 节全部方法，另加 `askChannel`、`releaseChannel`、`ownSessionIds`、`channelDirs`、`facts`、`language` 和几个诊断方法 |
| `host/presets.js` | 两个预设的定义（纯函数）与注册管理（先注销再注册，串行，失败记错误） |
| `host/prompts.js` | 角色段落、渠道说明、笔记 context、唤醒消息渲染、输出语言判定（纯函数） |
| `host/turns.js` | 回合记账、失控保护、WakeResult、白名单过滤、插件回合/用户回合判定（纯函数） |
| `host/models.js` | 模型目录（`sessionController.modelCatalog()`，缓存 60 秒，同步可用性判断） |
| `host/tools-main.js` / `host/tools-channel.js` | 工具定义（普通对象，`agents.js` 用 `defineTool` 包装） |
| `host/ops.js` 新增 | `writeNotesOp`、`patchChannelRuntimeOp`、`patchStateRuntimeOp`、`appendReportOp`、`recordUsageOp`（后四个 silent，不涨 rev） |
| `host/routes.js` 新增 | `POST /dev/agent/:action`（仅 `debug`）：`ensure-main` `deliver` `wake-channel` `compact` `status` `tools` `approval` `presets` |
| `index.js` | 创建运行时并 `start()`，接 `openMain` `openChannel` `listModels` `devAgent` 钩子与 `facts()`；卸载时 `stop()` |

## 2. 实现要点（均已在本机 DSH 实测）

- **预设**：`agentPresets.register` 注册 `task-discovery-main` / `task-discovery-channel`，摘要模型取配置的渠道模型；渠道模型变化时先注销再注册。`dsh-tool-fs-search` 的 `sampleOverCapGlobResults` 是必填项（不填时预设 `broken`，且 `register` 不抛错），已补上。注册后 5 秒用 `list()` 审计 `broken`，结果进 `preset-failed`。不在 apply 期间调 `list()`。
- **主会话**：`workspace/` 目录 → `workspaceRegistry.resolveByPath`/`create(dir, '任务发现'|'Task discovery')` → `sessionController.create({workspaceId, agentPreset})` → `rename`。会话被归档、找不到、或工作区被删除时重建（能重新挂回原会话就先挂回）。模型用 `agent.model.select()`（不用 `sessionController.selectModel`，那个会改用户的默认模型）。
- **主 Agent 工具与提示词**：一个 `AgentToolRegistry` 在插件 ctx 上 `tools.include`；`agent/created` 时只对主会话 `set`，并挂 `systemPrompt.section`（角色）和 `systemPrompt.context`（笔记，文本函数读库）。启动时对已存在的 agent 补挂；建出新主会话后显式补挂（因为 `agent/created` 先于会话 id 入库）。
- **审批**：插件回合前若有效策略不是 `never`，用 `setApprovalPolicy(session,'never')`，结束后写回原有效值。会话日志里只多 `approval/policy` 事件，无通知消息。注意：原来没有覆盖时，恢复后会留下一条与默认值相同的覆盖（有效值不变）。
- **插件回合与用户回合**：插件发起的回合登记在内存 `turns` 表里（按会话 id），主会话的唤醒来源另存。工具调用时据此给出 `turnSource`；`feedback` 唤醒记为 `report`（`TdLogEntry.turnSource` 没有 feedback 这一项）。用户回合不记账、不设保护、不改审批。
- **用户最后发消息时间**：监听主会话 `user/message` 且 `source.kind === 'user'`；启动时从 live 会话的 `snapshotEvents()` 或 `sessionQuery.readSession` 补一次。插件自己的消息 `source.kind = 'task-discovery'`。
- **记账与保护**：按插件回合实际 token 记份量，新读（含写入缓存）×1、写出×4、缓存读×0.1，压缩也记账。用量时区本地午夜换日。每日上限只拦新自动轮，越额不提示收尾、不中断。单轮达到 `guardCalls` 或 `guardMin` 仍会被独立保护取消。
- **渠道 Agent（装配与主会话同一机制）**：渠道会话按会话 id 识别（渠道记录的 `sessionId`），在 `agent/created` 里装配，不管实例是谁建的——插件自己、会话控制器（用户在界面里点开）、宿主重启后的冷恢复。装配内容：在 agent 作用域 `tools.register` 汇报工具（对话渠道另加两个读会话工具）、角色 section、渠道说明 context（文本函数读库）、按白名单 `restrict`、沙箱 `workspace-write`、审批 `never`、额外可写目录、模型。唤醒时先找活实例（`ctx.agents.get`），没有再 `ctx.agents.resume`，从未有过会话才 `ctx.agents.create({meta:{cwd: 状态目录, origin:'side', agentPreset}})`；插件自己的 setup 只做 `installModelSelection` 和 `presets.mount`。每次唤醒前重新应用白名单（先撤旧限制，再用 `tools.getAll(agent)` 过滤不存在的名字；自己注册的工具不受限制所以不放进 allow；`shell:false` 时 deny `bash` `pwsh` `terminal_*`）、可写目录和模型。渠道停用、删除或插件卸载时撤掉插件挂上的东西；实例是插件建的或恢复的才 `dispose()`，控制器持有的实例留给控制器。
- **沙箱**：DSH 会话级沙箱只有模式（`setSandboxMode`），工作区根固定为会话的 cwd（`dsh-sandbox-policy/src/index.ts:230`），没有“指定根目录”的参数。所以用“把渠道会话的 cwd 设为状态目录”实现根目录。额外可写目录用 `sandboxPolicy.registerWritableRoot(session, dir)`，这是运行时登记、不写日志，resume 后要重登，且执行时会拒绝不存在的目录，所以只登记已存在的目录。Windows 上进程沙箱忽略额外目录（仅文件工具遵守）。
- **压缩**：`agentPresets.serviceFor(agent,'compaction').compactNow()`。DSH 的手动压缩对两三轮的会话也会真的压缩，所以运行时自己加了两道门：上次压缩后没有新活动 → 不压；`tokenMeter.contextPressure` 低于 `compactMinTokens` → 不压。两种都返回 `{ok:true, compacted:false}`。注意 `contextPressure` 是最近一次请求的提示长度，压缩后要等下一次请求才更新。
- **输出语言**：插件明选优先。`auto` 先读 `settings.describe()` 的 `locale.preference`，没有则用创建或在场同步保存的 `state.uiLocale`，两者都没有才用英文。桌面端自动使用系统语言时也能跟随当前界面。已有标题不改。
- **节约时段**：调度器放慢需要模型的自动检查，不要求 Agent 自行等待或更换模型；首配、手动检查和已标急件不因此延后。
- **模型**：`/models` 用 `sessionController.modelCatalog()`；`isModelAvailable` 同步读缓存，没加载过视为可用，列举失败的 provider 视为未知（可用）。

## 3. 与 PLAN / CONTRACT 的差异

1. 工具合并：`channel_set_enabled` 并入 `td_channel_upsert`（`enabled` 字段）；`config_get`/`config_set` 合并为 `td_config`（带 `patch` 即修改）。共 17 个工具。
2. `wakeChannel`/`deliverToMain` 之外，运行时自己写：渠道 `sessionId`、`lastActivityAt`、`lastCompactedAt`，state 的 `mainSessionId`、`mainWorkspaceId`、`mainLastActivityAt`、`mainLastCompactedAt`（均 silent）。`lastWakeAt`、`mainLastWakeAt`、队列清理仍归调度器。
3. `td_channel_ask` 回合里的 `td_report` 不进 `reportQueue`，而是和最终回答一起返回给主 Agent。
4. （已改）笔记修改记入日志，`turnSource` 增加 `feedback`。
5. 主 Agent 的工具对主会话里的所有回合都可用（包括用户自己发起的回合），变更日志按回合来源区分（`user` / `report` / `feedback` / `discovery`）。
6. 笔记修改记入变更日志（target `notes`，摘要只记字数）。

## 4. 接线（已完成）

`index.js` 在库就绪后依次创建：`createScriptRunner` → `createConversationSource`（debug 下可调静默阈值）→ `createAgentRuntime` → `createScheduler`；`agents.start()` 完成后才 `scheduler.start()`。钩子：`openMain` `openChannel` `listModels` `runNow` `runChannel` `devAgent`。`facts()` 合入运行时的 `presetFailed` / `modelAvailable`、沙箱可用性（启动时与每 5 分钟查一次 `runScript.available()`）和 `roundRunning`。卸载顺序：先 `scheduler.stop()`（等脚本和回合收尾），再 `agents.stop()`。对话渠道排除插件会话：`conversation.js` 自己从库里取主会话和渠道会话 id，与 `agents.ownSessionIds()` 相同。

调试接口 `POST /dev/agent/:action`（仅 `debug`）：`ensure-main` `deliver` `wake-channel` `compact` `status` `tools` `approval` `presets` `resolve-session`（像界面那样经会话控制器恢复会话）`clear-queues` `set-state`（发现与时间戳记账）`tick` `override`（静默阈值）`user-prompt`（以用户身份发消息）`create-session` `archive-session` `ws-restore`。

## 5. 风险

- 主 Agent 继承宿主 200 多个工具：首轮约 6 万 token 未缓存输入（实测），之后主要是缓存命中。
- 渠道白名单为 null 时同样带全部工具；工具描述里已写明代价。
- 插件热重载会释放渠道 agent，主会话留在控制器里（插件拿不到 dispose），重载后重新挂工具。
- 插件发起的回合正在跑时用户在主会话发消息，会并进同一回合并被计入插件用量。
- 实测在用户 DSH 里留下：主会话 `session-9773284b-…`（保留）、测试渠道 `ch_qm7l1peaemnx` 的 side 会话（渠道已标记删除），`reportQueue` 里有一条自测汇报（调度器接上后会被投递一次）。

## 6. 审查后的修改（第四批）

- **并发**：唤醒、`td_channel_ask`、压缩在第一个 await 之前同步占位（键 `main` / `ch:<id>`），只释放自己的占位；回合表只删自己写入的记录。`mainStatus`/`channelStatus` 的 `idle` 把占位算作忙。DSH 的手动压缩走 `agent.runMaintenance`，期间 agent 显示 idle、后来的输入被扣住到压缩结束，所以压缩也占位。
- **派生会话记账**：会话事件里按 `header.parentSession` 逐层向上找，祖先正在跑插件回合时，子会话的 `assistant/message` 记到该回合（计入用量和失控保护，触发时同时取消根回合和越线的子会话）；回合结束后仍在工作的子会话只计用量。核实：本机两类 agent 的工具表里都没有派生类工具（`subagent`、`workflow` 属于 standard 预设的 delegation 组，不是宿主层全局工具；主会话 230 个、渠道 209 个工具里只有 `mnemon_subagent_result`），所以只做了假 DSH 的单元测试，未能真机实测。
- **子代理继承**（读 `dsh-subagent/src/child-agent.ts`）：子会话的组合来自父的预设（`composeFrom`），**不继承**父 agent 作用域上的 `tools.restrict`；审批被钉为 never，父会话的沙箱模式覆盖会复制，cwd 相同，运行时登记的额外可写目录不继承。因此 `shell:false` 的渠道原本能借子代理跑 bash。现在 `agent/created` 里对渠道会话的所有后代套用同一白名单 / shell 限制（失败则取消该子会话）。
- **待处理内容**：调度器每次唤醒只取前 `PENDING_ITEMS_MAX`（50）条交付，成功后只清这些，其余留到下次。
- **审批恢复**：切换前把 `{sessionId, policy, hadOverride}` 写进 state 的 `approvalRestore`，回合结束后恢复并清除；插件启动时主会话一出现就恢复遗留的设置。DSH 没有“清除单独设置”的写法，原来没有单独设置时写回默认值（生效值相同，日志里多一条 `approval/policy`）。
- **队列上限**：汇报 50、反馈 100，超出丢最旧并累计 `reportsDropped` / `feedbackDropped`，下一次投递时作为事实告诉主 Agent，投递成功后清零。渲染时汇报最多 50 条、每条 4000 字。
- **`td_config`**：非用户回合拒绝修改 `budgetUnits` `guardCalls` `guardMin` `intensity` `investigationsPerDay` `debug`。
- **提示词**：角色段补齐状态含义、不过期、`verified` 刷新、显示事实、反馈字段、外部数据；输出语言和显示条数放进常驻 context（与笔记同一段）；唤醒消息说明触发和失败渠道，不向模型透露额度，事件时间改为相对时长，零值省略，排除类工作区合并一行；汇报和待处理内容用 `<report …>…</report>`、`<item …>…</item>` 包住并转义闭合标记；脚本约定只写在 `td_channel_upsert.scripts` 一处；`td_event_search` 默认 10 条、提示词截到 200 字；`td_channel_list` 默认每渠道一行，带 `id` 才给完整设置。
- **对话渠道**：默认白名单 `[]`。
- **热重载**：dispose 时先注销预设、关 API，然后依次停调度器、运行时，最后关 store；完成的 Promise 挂在 `globalThis[Symbol.for('dsh-task-discovery.shutdown')]`，新实例 load store 前等它（最多 60 秒）。init 的每个 await 后检查是否已 dispose。
- **开发令牌**：只接受来自回环地址且没有转发头的请求；`/dev/agent` 的会话类动作只能操作插件自己的会话，删除了 `create-session`。

### 对外形状变化（供同步 CONTRACT）

- `TdLogEntry.turnSource` 增加 `'feedback'`；`target` 增加 `'notes'`。
- `TdState` 新增：`approvalRestore: {sessionId, policy, hadOverride}|null`、`reportsDropped`、`feedbackDropped`。
- `problems[].code` 新增 `sandbox-partial`（不改变 state）。
- `GET /channels` 每项新增 `warnings: string[]`（目前只有 `writable-paths-ignored-by-scripts`，Windows 上出现）。
- `POST /run` 返回调度器的真实结果：`{started:false, reason}` 或 `{started:true}`。`HEAD /stream` 只回头部。
- 脚本 `timeoutSec` 上限 600（原 3600），超出时校验拒绝；已存的值在运行时截到 600。
- 内置对话渠道默认 `tools: []`。
- `MainWakeContext` 新增 `dropped: {reports, feedback}`。
- `createAgentRuntime` 返回值新增 `stopPresets()`；`deps.dshModules`（测试注入）。`createScriptRunner` 返回值新增 `enforcement()`。`createConversationSource` 新增可选 `quietMs`。

## 7. 复核后的修改（第五批）

- **插件回合的认定（`host/turn-tracker.js`）**：插件回合 = 接纳了插件自己那条消息（按消息 id）的那个回合，绑定其回合号；只有该回合号的 `assistant/message` 计量，只有它的 `turn/end` 结束插件回合。等待超时不再结束插件回合，记录一直保留到它自己的 `turn/end`（期间仍计量、仍受失控保护、仍算忙）。每个会话还记录当前打开回合的来源（插件 / 用户 / 其他），由回合里第一条被接纳的输入决定。
- **发送前同步复查**：`runTurn` 在同一个同步块里复查空闲（`status === 'idle'` 且没有打开的回合、没有插件回合记录）、执行准备动作（主会话切审批为 never）、调 `followup`。复查不通过返回 `busy`，已持久化的审批记录回滚。
- **审批恢复**绑在插件回合的 `turn/end` 上（用 `setTimeout(0)` 推迟到事件发布结束之后：DSH 会话在发布事件期间不能追加，直接在监听器里写审批会失败）。主会话被换掉时先在旧会话上恢复遗留记录再写新会话；`hadOverride` 删掉。
- **`td_config`** 受限键只在“当前打开的回合由用户自己的消息开启”时放行；没有打开的回合或来源不明一律拒绝。
- **派生会话**：只计 `origin === 'subagent'`、创建时间不早于插件回合开始、且能沿父链（活会话头或 `sessionPersistence.list()` 的持久化会话头，缓存 30 秒，深度 16）追到该插件会话的后代；插件回合结束时取消仍在运行的后代。渠道会话后代的工具限制用同一套父链查找（冷的中间层会先刷新一次索引）。
- **热重载交接（`host/lifecycle.js`）**：`globalThis` 上的完成信号用 `chainShutdown` 串起来，A→B→C 时 C 仍等到 A 关好库；等待 60 秒仍未完成时不打开库，进入 `store-failed`，原因写明需要重新启用插件。
- **时钟**：不再处理时钟回拨（心跳不夹紧未来时间戳，`core/due.js` 也不特判）。两次压缩之间必须有真实的新活动（`lastActivityAt > lastCompactedAt`）。
- **外部内容定界**：标记属性值转义 `& " < >`、换行和控制字符；失败渠道只在渠道行上标 `(failing)`，不再单独一行。
- **工作区维护**：主对话首次配置时分类，之后内置对话渠道按读到的实际用途补齐或纠正类型与说明。只有它与主对话共享 `td_workspace_list`、`td_workspace_set`。旧记录没有 `setBy` 时可改；`user` 对应的类型只能在设置页改，内部工作区只读。
- **工具返回**：所有列表（列表读取、检索、会话变化、会话尾部、渠道完整视图的脚本、试跑结果、工作区）按整个元素截断，返回 `omitted` 和 `more`（怎么取其余部分）；不再截断 JSON 字符串。
- **丢弃计数**：投递成功后只减去这次唤醒数据里报告过的数量。
- **核实 I**：`setApprovalPolicy` 只追加一条 `approval/policy` 事件；审批判定在每次询问时读该会话的投影（`dsh-user-approval/src/index.ts` 中 `decide` 调 `effectivePolicy` → `overrideOf` → 投影 `stateOf`），所以空闲时写入、随后由 followup 开启的回合一定已生效。“排到下一步生效”的是给模型看的那句策略说明（system prompt context，下一次组装请求时更新）和 `approval.setPolicy` 额外注入的通知消息，不影响判定。唯一不生效的路径是在会话发布事件期间写入（会抛错）——本批已把回合结束时的恢复推迟到发布之后。

### 对外形状变化

- `TdState.approvalRestore` 去掉 `hadOverride`，只剩 `{sessionId, policy}`。
- `td_*` 工具返回：列表类改为 `{…, items/events/…, omitted?, more?}`；`td_workspace_list` 有省略时返回对象 `{workspaces, omitted, more}`，否则仍是数组。
- `createAgentRuntime` 依赖新增可选 `sessionPersistence` 服务（冷会话父链）；导出几个 `*ForTest` 钩子。
- 唤醒消息里不再有 “Failing channels” 一行。

## 8. 第三轮复核（未被接纳的消息、归属、回合来源）

- **未被接纳的插件消息的了结**（`turn-tracker.js` 的 `abandon`）：满足任一条就撤回记录（只精确移除自己那条消息，不清收件箱）、结束插件回合（触发审批恢复、释放占位），唤醒返回 `the plugin message was not run: …`：
  1. 出现一个 `turn/end` 而该消息未被接纳（例如 pre-step 钩子拒绝：DSH 先认领消息再以 `blocked` 结束回合，没有 `user/message`）；
  2. agent 空闲、没有打开的回合、消息已不在收件箱（用户删掉、别人清空收件箱），持续 3 秒（每 15 秒检查一次）；
  3. 等待达到上限；
  4. 插件卸载。
- 插件自己的取消一律带 `keepInbox: true`。
- **审批恢复的所有路径**：正常结束、被取消（`turn/end` aborted）、未被接纳、插件卸载（被结束的回合走同一个推迟的结束钩子）、宿主崩溃后重启（持久化记录，该会话的 agent 出现时恢复）。代码里只有两处恢复：回合结束（`turnEnded`）和 agent 出现（`agent/created` 或启动时已在内存）。每条路径都有测试，且都只恢复一次。
- **派生会话归属**在 `agent/created` 时确定：只有 `origin === 'subagent'`、创建时间不早于插件回合开始、且**直接父会话**就是该插件回合的会话或一个已归属该回合的会话，才归属；不穿过未归属的中间层。已归属的后代在插件回合结束后才第一次调模型时，计入用量并被取消。
- **回合来源**按回合里实际接纳的消息判定：含插件自己的消息 → 插件回合；否则含用户本人的消息 → 用户回合；否则 → 其他。用户本人的消息标识是 `source.kind === 'user'` 且没有 `principal`（`dsh-api-session-controller/src/index.ts` 的 `prompt`：只有调用者不是所有者时才写 `principal`）。
- **热重载超时文案**：说明新实例没有读写插件数据，并要求重启 DSH（重新启用插件停不掉旧实例）。
- **截断**：`fitList` 先对单个元素做有界处理（逐级截短其中的长文本字段并标 `truncated`，仍过大则只留说明），总大小有界。`td_list_get` 省略或截短的事件给出 `td_event_search` 的 `ids` 调用（按 id 返回完整提示词）；`td_sessions_changed` 新增 `before` 参数，省略时给出指向更早会话的 `before` 值。
- 调试接口新增：`deliver-async` / `last-result`、`inbox`（查看或移除插件自己排队的消息）、`deliver-and-retract`、`deliver-rejected`（一次性让 pre-step 拒绝插件消息所在的那一步）。

实测（本机 DSH）：
- pre-step 拒绝：唤醒返回 `not run: turn 18 ended without admitting the plugin message`；日志 `approval never → spliced → turn/end blocked → approval ask`；`approvalRestore` 清空，用量不变（83）；紧接着的下一次唤醒成功（1 次调用）。
- “发出后立即从收件箱移除”在真机上无法构造：空闲 agent 会在 followup 时同步认领消息，监听器拿到 splice 时已不在收件箱，因此这条路径只有单元测试。
- 用户在主对话里发消息让主 Agent 把 `budgetDaily` 改成 250：成功，变更日志 `main-agent user config changed budgetDaily, intensity`；该用户回合未计入用量。已改回默认值。

对外形状变化：`td_event_search` 新增 `ids` 参数；`td_sessions_changed` 新增 `before` 参数，省略时 `more` 给出下一页的 `before`；列表元素可能带 `truncated: true` / `promptTruncated: true`；唤醒结果的新错误文本 `the plugin message was not run: …`。

## 复核第三遍之后的补丁

- `idleNow` 另外要求收件箱为空（`nextTurn` 与 `nextStep` 都没有消息）。DSH 在维护阶段（例如自动压缩）时 `status` 仍报 `idle`，此时若已有用户消息在排队，插件消息会排在它后面，并在用户那一回合结束时被判为“没被接纳”而记成失败。现在这种情况直接返回 `busy`。测试：`test/agents-runtime.test.js` 末尾一条。
- 复核者留下的两个不影响发布的边界：`td_sessions_changed` 的 `before` 分页会跳过与本页最旧一条时间完全相同的会话，且只能翻到最新的 1000 条；用户点“重试”产生的回合来源是 `retry`，在这种回合里主 Agent 改不了受限的配置键。

## 9. 修订 3：渠道改为主对话下的官方子代理

规格见 docs/REVISION-3.md；真机试验结论见 docs/dev-notes.md「修订 3 第一步」。

**主对话绑定**（`agents.js` 的 `mainBinding` / `refreshBinding`）
- 状态取值：`ok`、`never-created`、`archived`、`workspace-missing`、`log-missing`。
  - 归档：读 `archivedSessionIds`。
  - 工作区：`registry.get(mainWorkspaceId)`。
  - 日志：`sessionPersistence.stat` 返回 `undefined`。
- 以下时刻都会重查：`workspace/session-archived`、`workspace/session-unarchiving`、`domain/changed`（workspace），以及每 60 秒一次。
- 状态不为 `ok` 时：问题码 `main-missing`，插件状态为「未配置」，不跑脚本、不唤醒。
- 自动重建、自动恢复工作区的代码已删除。
- `createMain()`（`POST /main/create`）：
  1. 在插件工作区新建会话（主预设）；
  2. 绑定该会话，并清空所有渠道的子代理记录；
  3. 为现存渠道逐个建子代理。

**渠道子代理**
- 渠道记录新增 `agentName`、`agentParentId`；`sessionId` 改为子会话 id。
  - 只有 `agentParentId` 等于当前主对话时才算「有子代理」，换主对话后旧子代理自然作废。
- 创建（`ensureChannelAgent`，按渠道串行；总开关关闭时不建）：
  1. 先把预生成的子会话 id 和名字写进渠道记录，再调 `subagents.startActivation`；
  2. 参数：`provider: 'spawn'`、渠道预设、`cwd` 为状态目录、`delivery: 'caller'`、`label` 为渠道名；
  3. 名字为渠道名的 slug 加 4 位后缀（不合规时用 `ch-xxxx`），重名时最多重试 4 次。
- 装配：仍在 `agent/created` 里按会话 id 完成（白名单、沙箱、审批、可写目录），之后才跑登记轮；登记轮花 1 次调用。
- 唤醒（`wakeChannel`）：
  1. 同步占位（同一渠道不会被并发唤醒两次）；
  2. 确保主对话在线，再调 `subagents.prompt({requestId: 'td-wake-…', delivery: 'queue'})`；
  3. 按 `rpcId` 认定插件回合，等它自己的 `turn/end`；
  4. `subagent/delivery-unavailable`（名额满、根不在线）按 busy 处理，不排队，留到下次心跳。
- 计量：
  - 渠道子代理的回合，只要不是用户本人开启的，一律按会话计量并受失控保护（`tracker.adopt`）；
  - 渠道子代理不计入、也不会被「插件回合结束时取消后代」波及（`exempt`）。
- `td_report`、汇报队列、`td_channel_ask` 已删除。渠道的最终回答经官方完成通知送达主 Agent。
- 压缩：插件不再压缩渠道。渠道预设的自动压缩阈值为 `CHANNEL_COMPACTION_THRESHOLD_RATIO = 0.25`。

**主对话的无人值守回合**
- 在 `agent/pre-step` 里判定：回合里没有用户本人的消息就 `adopt`。
  - 在第一步之前持久化恢复记录，再把审批切为 never；
  - 计量并受失控保护；`turnSource` 为 `report`；受限键被拒；
  - 回合结束后恢复审批；
  - 若用户本人的消息进入该回合，记录立即结束、审批恢复，回合归用户。
- 「用户本人的消息」：`source.kind === 'user'`，没有 `principal`，且 `rpcId` 不以 `td-wake-` 开头。

**常驻上下文**
- 状态块（全局列表、工作区索引、渠道及其子代理名），取代唤醒消息里的这些数据。
- 状态块按存储变化去抖重算。

**模型同步**
- 设置改主模型：对活的主 Agent 调 `agent.model.select`。
- 设置改渠道模型：活的子代理用 `agent.model.select`，冷的用 `subagents.selectModel(…, {kind: 'user'})`；失败时在下次装配时切换。
- 反向：会话里出现插件没打过标记的 `model/selection` 时，写回配置（主对话写主模型，子代理写该渠道的 `model`）。
- 「每次唤醒都重选模型」已删除。

**删除与迁移**
- 首发前存档用的迁移（`migrateRevision3Op` / `migrateRevision4Op`）已删除。

**对外形状变化**
- 主 Agent 工具：删除 `td_channel_ask`；`td_channel_upsert` 创建时返回 `agentName`（失败时带 `agentError`）；`td_channel_list` 每行带 `subagent=<名字>`，完整视图带 `agentName`。
- 内部接口：`createAgentRuntime` 新增 `mainBinding`、`refreshBinding`、`openMain`、`createMain`、`openChannel`、`ensureChannelAgent`、`ensureAllChannelAgents`；删除 `ensureMain`、`askChannel`、`resolveViaController`；`compact()` 只接受 `'main'`。
- 调度器新增 `wakeNow(channelId)`；`TdState.feedbackDropped` 保留。

### 9.1 修订 3 复核后的修改

- **已删除渠道的子代理**：`channelOfSession` 包括已删除的渠道。
  - 这类子代理照常装配，沿用删除时的白名单、shell 设置和可写目录；照常计量，受失控保护，也不归属给主 Agent 的插件回合。
  - 渠道说明里写明「这个渠道已被删除」。
  - 定时唤醒和手动自查都不发给它。
  - 渠道设置变化时，对活着的子代理当场重新装配，不再在停用或删除时卸掉装配。
- **记录一致性**：
  - 创建任务按「渠道@主对话」区分，为旧主对话发起的创建不会被复用。
  - 子代理记录只在主对话没变时写入；创建完成时主对话已变，则报 `main-changed`。
  - `verifyChannelAgents()` 用 `subagents.listDescendants` 核对记录，记录指向目录里不存在的子代理就清掉并重建；正在创建的渠道跳过。以下三种时刻触发：启动时、唤醒收到 `subagent/not-resumable` 时、主对话从失效恢复为有效时。
  - `stop()` 最多等 15 秒，让进行中的创建完成。
- **重建主对话的限制**：`createMain` 在主对话有效时报 `main-exists`，路由返回 409。
- **取消归档后的复查**：0.2、1、3 秒各查一次，之后由每分钟的定时检查接手。
- **模型同步**：插件只选配置里的模型，它引起的 `model/selection` 与配置相同，写回前的等值判断即可挡住；原先的「插件自己的选择」标记（60 秒过期）已删除。
- **常驻上下文**：
  - 时间只写日期；去掉待处理条数；失败渠道只标 `failing`；
  - 引号内的值一律转义；
  - 工作区按最近活跃排序，最多 40 个，超出时写明省略了多少、用 `td_workspace_list` 取全量；
  - 0.7 不向模型展示额度块。
- **用户本人的回合**：
  - 用户本人的消息包括 `source.kind === 'retry'`（界面「重试」，不带 `principal`）。
  - 热重载时如果主对话或渠道子代理正处在一个回合中，用 `openTurnFromLog(session.snapshotEvents())` 重建该回合的来源；读不到就不切审批、不计量。
  - 恢复记录已存在时，不再用当前的 never 覆盖它。
- **清理**：`wake.js` 删除汇报队列的死代码（`reports`、`renderMainWakeContext`、`makeReport`、`TdReport`）；主 Agent 提示词里「向渠道提问」改为陈述事实。
- **调试接口新增**：`set-agent-record`、`verify-agents`、`rebind-main`。

### 9.2 创建主对话后自动开始配置（REVISION-3 第 8 节）

- `createMain()` 在绑定事务里写入持久化标记 `state.kickoffPending = {mainSessionId, first: !firstDiscoveryDone, at, channels}`。它先逐个建好现存渠道的子代理（只等官方接收，不等登记轮），再把各渠道及其子代理名字写进标记。
- `scheduler.kickoff()`：立即投递，走 `deliverToMain({source: 'discovery', kickoff, ignoreDailyCap: true, onSent})`。
  - 消息一进主对话就返回 `'started'`；没送进去返回 `'deferred'`；没有欠着的配置请求返回 `'none'`。
  - `POST /main/create` 返回 `{sessionId, kickoff}`。
- 消息内容（`prompts.kickoffRequest`）：
  - 从未配置过：完整的首次配置目标。
  - 重新创建：列出各渠道及其新子代理名字，目标是核对现有渠道、找新来源、补全未分类的工作区。
- 这一回合：
  - 首次配置不受每日份量上限阻挡；所有在途轮均不受每日上限打断；
  - 不受用户活跃让路限制，失控保护照常生效；
  - 计入用量，`turnSource` 为 discovery。
- 标记的了结规则：
  - 回合真正跑过（完成，或花了调用之后被中止，包括被失控保护中止）→ 清除标记，写 `lastDiscoveryAt`；首次配置还写 `firstDiscoveryDone`。被失控保护中止也不重试，以免反复烧同样的调用。
  - 没送进去（主对话忙、投递出错且没有任何调用）→ 保留标记，下次心跳由主对话任务优先重试。
  - 标记对应的主对话已失效或被替换 → 丢弃。
- 标记存在期间，渠道子代理的定时唤醒一律让路。登记轮用 `delivery: 'caller'`，结果不送达主对话。

### 9.3 建议队列与零模型工作不依赖主对话（REVISION-3 第 9 节）

- `GET /items` 只在总开关关闭或存储失败时不返回条目（`showsItems`）；主对话缺失、模型未选或不可用时照常返回，点击和 × 照常生效。
- 心跳：
  - 总开关打开、存储正常就跑脚本轮（含对话渠道的零模型探测和锚点记账）；
  - 唤醒、投递、压缩仍要求插件状态为 ok。
- `POST /run` 在状态不是 ok 时仍跑脚本，立即返回 `{started: true, wakes: false, reason}`。
- `/status.nextScriptRoundAt` 按「脚本是否会跑」计算。

## 10. 第四轮：渠道改为登记对话（REVISION-4）

- **渠道对话**：每个渠道对应插件工作区里的一个普通对话。
  - 建立：`ensureChannelSession`（按渠道串行）。记录里的对话可用就直接用；已归档或日志不存在就新建：`sessionController.create({workspaceId, agentPreset: 渠道预设})`。
  - 新建后依次：`sessionController.rename`（标题「渠道 · 名字」，只设这一次；与主对话同一写法）→ `workingDirectory.set(状态目录)`（沙箱根随之移到状态目录）→ `model.select(渠道模型)`。
  - 装配：仍在 `agent/created` 里按会话 id 完成（白名单、沙箱、审批、可写目录）。
  - 何时建：创建渠道时立即建；重载、新建主对话或主对话恢复时，为从没有过对话的启用渠道补建；对话失效的渠道，下次轮到它时再重建。
- **唤醒与提问**：
  - `channelTurn` 用 `followup` 投递（来源 `task-discovery`），按消息 id 认领回合；计量、失控保护、未接纳消息的了结与第二到四轮的做法相同。
  - 同一渠道同步占位，不会被并发唤醒。
  - `askChannel` 把该轮全部正文作为答案返回。
  - 停用渠道、冻结期间都不发。
- **回传（`host/relay.js`）**：
  - 按会话记录本轮各条 `assistant/message` 的文字块（`extractTextContent`），在 `turn/end` 时组装一条。
  - 以下回合不回传：`blocked`，以及 `td_channel_ask` 发起的回合（`rec.meta.source === 'ask'`）。
  - 回合是本实例启动前开始的，就从会话日志补读正文。
  - 除配置过程中试跑的直接交付外，报告先入 `state.pendingRelays`。普通报告按主对话工作段成批处理，背景和静默报告不单独唤醒，结构化急件可提前处理。
  - 主对话忙碌、用户正在交互或份量用完时等待；只确认处理成功的报告。
  - 反馈区分预填、打开标题链接和发送；后续跳过不抹去打开记录。
- **停用渠道**：插件的 `agent/pre-step` 对该对话返回 `reject`，回合以 `blocked` 结束，不调用模型。可见提示（`inject` 一条通知）由 `setDisabledNotice('inject')` 打开，默认关闭；是否采用以实测为准。
- **删除**：`deleteChannel` 依次取消进行中的回合、`archiveSession({stopActivity: true})`、`deleteChannelOp`（转墓碑；带 `mergeInto` 时迁移事件）、删除 `workspace/channels/<id>`（id 经白名单校验，路径限定在 channels 目录内）。
- **合并脚本**：`moveScripts` 把脚本连同进度、最近结果和待处理条目搬到目标渠道。脚本 argv 里指向源渠道目录内的文件复制到目标渠道的相同位置，绝对路径改写为新位置。
- **冻结**：主对话不是 `ok` 时心跳直接返回（撤回第 9.3 节的脚本照跑），`/run` 与 `/wake` 返回 `main-missing`；条目照常显示（第 9.3 节的显示部分保留）。
- **空闲判定**：收件箱 `nextStep` 里只有上下文类消息（working-directory、runtime-context、time-context、task-discovery 通知）时仍算空闲，否则新建对话后的工作目录通知会让第一次唤醒一直报忙。
- **开关来源**：`updateChannelOp` 在 `enabled` 变化时记录 `enabledBy`（`actor === 'ui'` 为 user，其余为 agent）。
- **预设**：主预设去掉 `tool-subagent-control`；主对话标题「主对话」。
- **列表**：属于已分类专用工作区的条目放该工作区，否则放 `global`，即使有通用工作区也是如此。创建、更新指定目标和设置列表均拒绝不显示自身列表的工作区。更新可指定 `scope` 移动条目。唤醒与回顾会列出放错的旧条目和 `pushGlobal` 标记，交由主对话调整，不自动迁移。
- **标题链接**：有对应对话就用 `dsh://session/<id>` 链接到它，同工作区也适用，不链接插件自己的主对话和渠道对话。与 http(s) 链接用同一套解析和长度规则（可见文字计长度）。
- **关停不留写盘**：
  - `index.js` 的关停函数返回关停链 promise，宿主或测试可以等它结束。
  - `store.close()` 一开始就拒绝新事务，先等已排队的事务写完。原先这里有竞态：close 等待队尾的同时又有事务入队，会在 close 之后才写盘。index.test 偶发的 ENOTEMPTY 和随后挂起就是这个原因。
- **实测：主 Agent 可见的工具集**：主对话可见 232 个工具（全局工具加 19 个 `td_` 工具），所以主 Agent 本来就看得到其他插件和 MCP 的工具；`td_tools_list` 把它们分组列出，供填写渠道白名单时核对名字。渠道对话可见的只有自己白名单里的工具。

## 11. 第五轮：信息来源、跨渠道串联、提醒

- 主预设挂载 `dsh-tool-schedule`。在 DSH web-app 里，这个插件也是挂在 standard / ptc 等预设上，不是全局挂载，所以插件自己的主预设要单独加。渠道拿不到 schedule 工具；`td_tools_list` 和 `unknownTools` 都用 `MAIN_ONLY_TOOL_RE = /^(td_|schedule_)/` 把这些工具排除掉。
- 提醒投递的形式：DSH schedule 投递到主对话的消息来源是 `{kind: 'schedule'}`，不是用户本人发的消息，所以 `onMainPreStep` 会把这一轮当作无人值守回合接管，并记 `meta.source = 'schedule'`；`turnSourceOf` 把这类回合识别为 `'schedule'`。
- 提示词只陈述目标与事实，`MAIN_ROLE_SECTION` 作为缓存前缀一次改到位。笔记里该记什么（项目、计划、分工、期限、出处、核实日期）写在 Notes 那一条事实里，不另设项目档案存储。
