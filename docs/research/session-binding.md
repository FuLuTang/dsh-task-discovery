# 调查报告：session-binding

> 只读调查的原始结论（DSH 0.2.3-alpha.3），未实测项以真机试验结果为准。

## DSH 会话绑定只读调查结论（0.2.3-alpha.3）

全程只读：没有改文件、没有装或重载插件、没有重启进程，也没有调用任何会改运行状态的接口。下文 `P/` 指 DSH 安装目录下的 `node_modules/@deepseek-ai/`，不带前缀的路径在插件仓库里。

**1. 「删除会话」是什么**
- 这个版本没有「删除会话」。侧栏会话菜单只有：置顶、重命名、标已读/未读、分叉、复制 ID、归档（`P/dsh-client-ui-workspace/src/client/session-actions/context-menus.tsx:48-85`）。宿主也没有删日志的接口，持久化层只有 `stat/list/open`。
- **归档**：`workspaceRegistry.archiveSession(id, {stopActivity?})`（`P/dsh-workspace/src/index.ts:390-417`）。
  - 只是把 id 记进全局归档集，日志和工作区记账都不动。
  - 之后该会话的每一步都会被拒绝（`P/dsh-api-session-controller/src/archived-session-gate.ts:29-31`）。
  - 选「停止并归档」会取消正在跑的回合，并清掉排队的输入（`P/dsh-agent/src/archive-admission.ts:22-34`）。
  - 可撤销：toast 里的「撤销」，或在筛选里取消归档（`P/dsh-client-ui-workspace/src/client/index.ts:309`）。
- **删除工作区**：`registry.delete(id)`（`index.ts:335`）只删工作区这条登记。文件夹和会话日志都保留，会话落到「未分组」（`locales.ts:66`）。
  - 不能撤销：同一路径重新建的工作区，`sessionIds` 是空的，旧会话不会自动回来（`index.ts:551-555`）。
- 「移出工作区」「移到别的工作区」都没有界面入口。只能在同一工作区内调顺序（`P/dsh-api-workspace-controller/src/commands.ts:133`）。

**2. 怎样判定「主对话仍然有效」**

| 状态 | 判定方法 | 冷会话可判 | 变化事件 |
|---|---|---|---|
| 日志不存在 | `sessionPersistence.stat(id)` 返回 `undefined`（异步，`P/dsh-session-persistence/src/index.ts:226`） | 是 | 未找到 |
| 已归档 | `registry.archivedSessionIds.includes(id)`（同步） | 是 | `workspace/session-archived` / `workspace/session-unarchiving`，参数 `{sessionId}`（`index.ts:157,164`） |
| 不在任何工作区 | `registry.list().some(w => w.sessionIds.includes(id))`（同步） | 是 | `domain/changed`，`domain === 'workspace'` |
| 所在工作区被删 | `registry.get(wsId) === undefined`（同步） | 是 | 同上 |
| 预设被换 | 头里的 `agentPreset` 加上 `agent-preset/selected` 事件 | 冷会话要读日志 | `agent-preset/selected(sessionId, preset)`（`P/dsh-agent-preset-registry/src/index.ts:76`） |
| 被别处占用 | 只能靠 `sessionController.resolveAgent` 返回的错误码：`session/writer-held`、`session/agent-busy`、`session/not-found`（`P/dsh-api-session-controller/src/agent.ts:189,201`） | — | 无事件 |

- 预设只能在会话还没开始第一轮时换，之后会报 `agent-preset/locked`（`index.ts:380-384`）。
- 可选做法：插件监听 `workspace/session-activity`，加上自己的活动项。这样用户归档主对话时会先弹「停止并归档」确认框（需要实测，见文末）。

**3. 当场切换现有会话的模型**
- **正确做法**：拿到活的 Agent 后调用 `agent.model.select({provider, model, reasoningEffort?})`。
  - 它会往日志追加一条 `model/selection` 事件，所以会持久化，宿主重启后恢复的仍是新模型（`P/dsh-agent/src/model-selection.ts:113-116`）。
  - 从下一个还没准备的步骤起生效，正在跑的回合里也会切（`P/dsh-agent/README.zh.md:52`）。
- **不要用 `sessionController.selectModel`**：它会顺带调用 `agentDefaultModel.saveSelection`，把用户的全局默认模型也改掉（`P/dsh-api-session-controller/src/commands.ts:180`）。
- 冷会话不能直接写，必须先 `resolveAgent` 激活。激活后 Agent 会常驻到宿主重启。
- 界面的模型显示读的是 `modelSelection` 投影（`P/dsh-client-ui-conversation/src/client/input/hub.ts:160`），推测会随之刷新。
- **用户在主对话里手动换模型**：插件能从 `session/event`（`event.type === 'model/selection'`）感知到，但事件里不带操作者。两种取舍：
  - 以插件配置为准：现状就是每次唤醒都重选一次（`host/agents.js:545`），会默默盖掉用户的选择。
  - 以会话为准：监听这个事件、回写插件配置；插件自己切换时先打一个标记，用来区分是不是自己改的。
- **子代理换模型**：`ctx.subagents.selectModel(childId, sel, {kind:'user'}, signal)`（`P/dsh-subagent/src/index.ts:427-434`）。
  - 前置条件：树根（主对话）必须在线；子代理不能有待处理的输入。
  - 冷子代理会以维护方式恢复一下，不占并发名额（`P/dsh-subagent/README.zh.md:85-87`）。

**4. 从插件页跳到主对话和子代理对话**
- 没有地址栏路由。统一用 `uiWorkspace.openSession(target)`，参数是 `SessionId` 或 `{parentSessionId, childSessionId, mode}`（`P/dsh-api-session-controller/src/client/contract/sessions.ts:22`）。它会关掉当前面板并切到该对话（`P/dsh-client-ui-workspace/src/client/navigation.ts:552-575`）。
- 只传子代理 id 字符串时，前端必须已经加载过父会话的子代理目录，否则会同步抛出 `unknown session`（`P/dsh-api-session-controller/src/client/sessions/manager.ts:142-147`）。
- 也可以在右侧栏打开子代理对话：`sidebarRight.openResource('dsh-resource://subagentchat/session/<child>?parent=<parent>&mode=continuable', {kind:'subagentchat', preferNewPane:true})`（`P/dsh-client-ui-subagent/src/client/index.ts:65-74`）。
- 插件现在的写法只传字符串，也没有 try/catch（`client/src/index.jsx:69-74`）。改法：`/channels/:id/open` 返回完整地址，前端传对象并捕获异常。

**5. 子代理在主对话界面里的呈现**
- 「子智能体」分栏每行：状态点、标题（取创建时的 `label`，没有再用 `name`）、耗时。悬停卡片再加上名字、模式和 token 总数。
- 不显示模型，也不能显示图标。可以把渠道名写进 `label`。
- 子代理目录只增不减（`P/dsh-subagent/src/catalog.ts:134-136`）：空闲的常驻子代理会一直列着，已删除渠道的子代理也会永久留着。
- 默认只显示 5 行，其余折叠成「显示其余 N 个」（`P/dsh-client-ui-subagent/src/client/SubagentsSection.tsx:22`），运行中的排在最前。
- 用户能做的操作：在主区或右侧栏打开、发消息、Stop、用输入栏的模型选择器换模型（`P/dsh-client-ui-model-selection/src/client/service.ts:78-81`）。不能单独改名、归档或删除某个子代理。

**6. 专用工作区与可见性**
- 主对话的 cwd 写在会话头里，改不了，所以「移到别的工作区」不会发生。
- 工作区被删后，`mainWorkspaceId` 失效。现在的 `doEnsureMain` 会在同一路径悄悄新建一个 id 不同的工作区，再把会话挂回去（`host/agents.js:469-481`），等于撤销了用户的删除操作。
- 会话被归档后，现在的代码会直接新建一个主对话（`host/agents.js:472-492`），这正是需求 A 要改掉的地方。
- 工作区不能被归档，只有会话能归档。
- 内部工作区按路径识别（`index.js:304`），路径不变就不受影响。

**7. 手动触发渠道自查的接线点**
- 现在的触发链：心跳 `tick` → 到点后 `startRound({manual:false})` → `runRound` 跑完脚本后调用 `queueWake` → `selectChannelsToWake` 选出要唤醒的渠道 → `wakeChannel(id, reason, {signal, manual})`（`host/scheduler.js:381-415, 421-466`）。
  - 原因由 `channelWakeReason` 决定：没有待处理条目、并且安静超过 `quietWakeHours` 时，有脚本给 `self-check`，没脚本给 `no-script`（`host/core/due.js:60-73`）。
  - 传给 agents 时 `self-check` 被改写成 `quiet`（`scheduler.js:399`）。
- 每日上限只在 `canStartWake` 里检查，`manual: true` 直接放行（`host/core/budget.js:148-152`）。
- 失控保护在 `runTurn` 的 `tracker.register` 里（`host/agents.js:370`），和是否手动无关，仍然生效。
- 目标正忙时，`wakeChannel` 返回 `{busy: true}`。
- 需要加三处：

```js
// scheduler.js 返回对象内
async wakeNow(channelId) {
  if (stopped) return { started: false, reason: 'stopped' }
  const st = pluginState(); if (st !== 'ok') return { started: false, reason: st }
  const ch = store.getChannel(channelId)
  if (!ch || ch.deleted || !ch.enabled) return { started: false, reason: 'gone' }
  const reason = ch.pending.length ? 'pending' : ch.scripts.length ? 'self-check' : 'no-script'
  const res = await track(wakeChannel(channelId, reason, { signal: lifetime.signal, manual: true }), `manual wake ${channelId}`)
  if (res?.busy) return { started: false, reason: 'busy' }
  if (res?.skipped) return { started: false, reason: res.skipped }
  return { started: true, ok: !!res?.ok, error: res?.error ?? null }
}
// routes.js：仿照 /channels/:id/run（:486）加 POST /^\/channels\/([^/]+)\/wake$/，
//   ServiceHooks 补 wakeChannel；照 /run（:555-570）用 300ms 竞速，返回 {started, reason?}
// index.js:284 之后：hooks.wakeChannel = (ch) => scheduler.wakeNow(ch.id)
```

内置的「对话」渠道没有安静唤醒这个原因，建议对它返回 `reason: 'unsupported'`。

**8. 插件配置变更的通知**
- `config.subscribe`（`host/config.js:96-99`）目前只有 `host/agents.js:1212-1223` 一个使用者。它只在模型变化时重新同步预设和刷新模型列表，没有改现有会话。
- 主 Agent 模型、渠道默认模型：就在这个回调里加。`changed.includes('mainModel')` 时，取活的主对话 Agent 调 `select`（冷会话需要先 `resolveAgent`）；`channelModel` 变化时，对没有单独设模型的渠道逐个调 `subagents.selectModel`。
- 单个渠道的 `ch.model` 存在渠道记录里，不走配置通知，要在 `store.subscribe`（`host/agents.js:1288`）里接。这里要自己缓存旧值来比对，因为变更通知只带渠道 id。

---

**① 与用户预期不符、需要用户知情的事实**
- 界面上没有「删除会话」。用户看到的「删除」只可能是归档（可撤销）或删除工作区（会话仍然有效，进入「未分组」）。需要和用户确定：哪些状态算「需要重新配置」。
- 用户在主对话里手动换模型，会同时改掉自己的全局默认模型。
- 冷的主对话要换模型，必须先激活，激活后会常驻内存到宿主重启。
- 子代理列表只增不减，没有图标和模型显示，只露出 5 行；已删除渠道的子代理会永远留着。
- 换子代理模型、给子代理发消息，都要求主对话在线。
- 在设置里改默认预设，会顺带改掉当前新任务页上的空白会话。插件刚建好、还没跑过第一轮的主对话可能因此被换掉预设。

**② 必须先在真实 DSH 上试一下才能确认的点**
- 宿主侧 `agent.model.select` 之后，已打开的界面上模型显示是否立刻更新。
- `select` 时 `session/event` 是否同步触发，能不能靠「打标记」区分插件自己的修改。
- 从插件面板用 `openSession` 传子代理地址对象（前端尚未加载目录时）能否打开；`ctx.get('sidebarRight')` 能否拿到。
- 插件在 `workspace/session-activity` 里报自定义活动项时，归档确认框的实际显示效果。
- 主对话处于冷状态时，`subagents.selectModel({kind:'user'})` 的行为。
- 手动删掉日志文件后，`stat` 和已经活着的 Agent 各是什么表现。
