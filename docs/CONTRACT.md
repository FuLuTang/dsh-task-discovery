# 接口约定（实现各部分时共同遵守）

本文件是并行开发的唯一接口依据。规格来源是 [PLAN.md](PLAN.md)；DSH API 事实在 [research/](research/)；探针实测结论在 [dev-notes.md](dev-notes.md)（与 research 冲突时以 dev-notes 为准）。

改动本文件里的任何形状之前，先告诉负责集成的人（lead），不要各自改。

## 1. 仓库布局与归属

```
package.json  cordis.patch.yml  .gitignore        lead 维护，其他人不改
index.js                    Host 入口，只做装配
host/core/*.js              纯逻辑：不 import 任何 DSH 包、不碰文件系统和时钟（时间由参数传入）
host/store.js               持久化（后端可换）
host/config.js routes.js scheduler.js probe.js conversation.js agents.js
host/presets.js prompts.js tools-main.js tools-channel.js host/core/budget.js
client/src/**               前端源码（JSX）
client.js                   esbuild 产物，随包发布，不手改
scripts/build-client.mjs    前端构建
scripts/gen-icons.mjs       生成 Lucide 子集
locale/en.json zh.json      bundle 显示元数据（meta.title / meta.description / meta.detail）
icon.svg  docs/DETAIL.md  docs/DETAIL.zh.md  docs/preview.svg
test/*.test.js              node --test
```

- 包名与 Client 模块 id：`dsh-task-discovery`。
- Host 半：纯 ESM JavaScript，不构建，用 JSDoc 写类型。代码注释、工具描述、agent 提示词用英文；`docs/` 下的开发文档用中文。
- 时间一律用 epoch 毫秒（number）。id 一律字符串。

## 2. 数据形状

```js
/** @typedef {'active'|'skipped'|'clicked'|'invalid'} EventStatus   后三种是墓碑 */
/** @typedef {'anchor-closed'|'closed-by-agent'|'closed-by-user'|'workspace-removed'|null} StatusReason   clicked / skipped 时为 null */

/** @typedef {object} TdEvent
 * @property {string} id                 'ev_' + 随机串
 * @property {string} title              前端那一行，短描述
 * @property {string} prompt             点击后填进输入框的完整提示词（写明核实日期）
 * @property {string} channelId
 * @property {string|null} icon          内置图标名或任意 emoji；null 或认不出的值用渠道图标
 * @property {{externalId:string,url:string|null}|null} anchor
 * @property {number} createdAt
 * @property {number} verifiedAt
 * @property {number|null} firstShownAt  首次被 /items 返回给前端的时间
 * @property {number|null} lastShownAt
 * @property {number} shownDays          被显示过的本地自然日天数
 * @property {EventStatus} status
 * @property {StatusReason} statusReason
 * @property {number|null} statusAt
 */

/** @typedef {'dedicated'|'general'|'excluded'} WorkspaceType   专用 / 万能 / 排除 */

/** @typedef {object} TdWorkspace
 * @property {string} id                 DSH workspace id
 * @property {WorkspaceType} type        未分类时为 'general'
 * @property {string} description
 * @property {boolean} classified
 * @property {string[]} eventIds         有序，只含 active 事件
 */

/** @typedef {object} TdLists
 * @property {string[]} global           有序，只含 active 事件
 * @property {Record<string,TdWorkspace>} workspaces
 */

/** @typedef {object} TdScript
 * @property {string} id
 * @property {string[]} argv             argv[0]==='node' 时替换为宿主 Node
 * @property {'json'|'snapshot'} mode
 * @property {string} description
 * @property {number} timeoutSec         默认 60
 * @property {unknown} progress          json 模式：脚本自己返回的水位线；snapshot 模式：{hash}
 * @property {number|null} lastRunAt
 * @property {string|null} lastError
 */

/** @typedef {object} TdPendingItem     脚本产出、等渠道 agent 处理的内容
 * @property {string} scriptId
 * @property {number} at
 * @property {string|null} externalId
 * @property {string|null} url
 * @property {number|null} time          外部对象的时间
 * @property {string} text
 */

/** @typedef {object} TdChannel
 * @property {string} id                 'ch_' + 随机串；内置对话渠道固定为 'conversation'
 * @property {string} name
 * @property {string} icon               内置图标名或任意 emoji
 * @property {string} instructions       每次唤醒注入的说明
 * @property {string} [howToUse]         给其他所有对话看的一行：这个来源有什么、怎么取（≤300 字符，空白折成一个空格）
 * @property {TdScript[]} scripts
 * @property {string[]|null} tools       工具白名单（DSH 工具名）；null 表示不限制
 * @property {boolean} shell             是否放行 bash
 * @property {string[]} passEnv          需要透传给脚本的环境变量名
 * @property {string[]} writablePaths    额外可写目录（绝对路径）；agent 与脚本都适用
 * @property {{provider:string,model:string}|null} model   null 用配置的渠道模型
 * @property {number} minWakeIntervalMin 普通渠道 0；内置对话渠道忽略此值，取配置 conversationWakeHours
 * @property {boolean} enabled
 * @property {boolean} deleted
 * @property {'conversation'|null} builtin
 * @property {string|null} sessionId
 * @property {number|null} lastWakeAt
 * @property {number|null} lastActivityAt
 * @property {number|null} lastCompactedAt
 * @property {number} failStreak
 * @property {TdPendingItem[]} pending
 * @property {unknown} [progress]        仅内置对话渠道：零模型探测的水位线，不经 HTTP 暴露
 * @property {number} createdAt
 */

/** @typedef {object} TdReport          渠道 agent 通过 td_report 交的一份汇报
 * @property {string} channelId
 * @property {number} at
 * @property {string} text               自由文本
 */

/** @typedef {object} TdFeedback        用户操作，攒着等主 Agent
 * @property {number} at
 * @property {'clicked'|'skipped'} kind
 * @property {string} eventId
 * @property {string} title
 * @property {'global'|string} scope     事件当时所在的列表
 * @property {string|null} workspaceId   操作发生的会话所属工作区
 */

/** @typedef {object} TdState          单例
 * @property {TdLists} lists
 * @property {string} notes            主 Agent 笔记
 * @property {string|null} mainSessionId
 * @property {string|null} mainWorkspaceId
 * @property {number|null} lastScriptRoundAt
 * @property {number|null} lastDiscoveryAt
 * @property {boolean} firstDiscoveryDone
 * @property {number|null} mainLastWakeAt   主 Agent 上次被插件唤醒的时间
 * @property {number|null} mainLastActivityAt
 * @property {number|null} mainLastCompactedAt
 * @property {TdReport[]} reportQueue  待投递给主 Agent 的汇报
 * @property {TdFeedback[]} feedbackQueue  待投递给主 Agent 的用户反馈
 * @property {Record<string,{calls:number,inputTokens:number,outputTokens:number,cacheReadTokens:number}>} usage  键为本地日期 'YYYY-MM-DD'，至少保留 30 天
 * @property {number} rev              任何影响前端显示的变更都 +1
 */

/** @typedef {object} TdLogEntry       变更日志
 * @property {number} at
 * @property {'ui'|'main-agent'|'system'} actor
 * @property {'user'|'report'|'feedback'|'discovery'|null} turnSource   actor 为 main-agent 时所在回合的来源
 * @property {'channel'|'workspace'|'config'|'event'|'tombstone'|'notes'} target
 * @property {string} targetId
 * @property {string} action          如 'create' 'update' 'enable' 'disable' 'delete' 'purge'
 * @property {string} summary
 */
```

### 配置（DSH 插件 Config；键名即 HTTP 里的字段名）

| 键 | 类型 | 默认 |
|---|---|---|
| `enabled` | boolean | `true`（总开关） |
| `mainModel` / `channelModel` | `{provider,model}` 或 `null` | `null`（任一为 null 即「未配置」） |
| `intensity` | `'frugal'\|'balanced'\|'active'\|'custom'` | `'balanced'` |
| `scriptIntervalMin` | number | 60 |
| `quietWakeHours` | number | 6 |
| `conversationWakeHours` | number | 6 |
| `feedbackWakeHours` | number | 6 |
| `discoveryIntervalDays` | number | 3（0 关闭） |
| `budgetDaily` | number | 300 |
| `idleCompactMin` / `compactMinTokens` | number | 50 / 8000 |
| `userActiveWindowMin` | number | 15 |
| `maxItems` / `listCap` | number | 3 / 6 |
| `scriptConcurrency` / `agentConcurrency` | number | 4 / 2 |
| `guardCalls` / `guardMin` | number | 100 / 40（单回合失控保护） |
| `outputLanguage` | `'auto'\|'zh'\|'en'` | `'auto'` |
| `debug` | boolean | `false`（打开才提供 `/dev/*` 接口） |

强度预设管六个键：

| 键 | frugal | balanced | active |
|---|---|---|---|
| `scriptIntervalMin` | 120 | 60 | 30 |
| `quietWakeHours` | 12 | 6 | 3 |
| `conversationWakeHours` | 12 | 6 | 2 |
| `feedbackWakeHours` | 12 | 6 | 2 |
| `discoveryIntervalDays` | 7 | 3 | 1 |
| `budgetDaily` | 120 | 300 | 800 |

更新规则：补丁里带 `intensity` 且为前三档之一 → 同时写入该档的六个值（补丁里同时给出的这六个键被忽略）。补丁里不带 `intensity` 但改了六个键中的任何一个 → `intensity` 变为 `'custom'`。

## 3. 显示规则（由宿主计算，前端不复制）

输入：会话 id（可空）、配置、TdState、全部 active 事件。

- 插件状态不是 `ok` → 不返回条目。
- 会话属于 `excluded` 工作区 → 空。
- `dedicated`：先取该工作区列表，不足 `maxItems` 用全局列表补（去重）。
- `general`、未分类、会话不属于任何工作区、没有会话 → 只取全局列表。
- 只返回 `status==='active'` 的事件。
- 实际返回给某个会话的事件要记显示事实：首次显示时间、最近显示时间、显示过的天数。这次写入不增加 `rev`。

## 4. HTTP 接口

前缀 `/task-discovery/api`，默认要求登录。请求和响应体都是 JSON（UTF-8）。失败时返回 4xx/5xx 加 `{ error: { code, message } }`。前端用 `new URL('task-discovery/api/...', document.baseURI)` 拼地址，`credentials: 'same-origin'`。

### 前端显示用

| 方法与路径 | 请求 | 响应 |
|---|---|---|
| GET `/items?sessionId=` | | `ItemsResponse` |
| POST `/items/:id/click?sessionId=` | | `{ ok: true }`（幂等：已是墓碑也回 200） |
| POST `/items/:id/skip?sessionId=` | | `{ ok: true }`（幂等） |
| GET `/stream` | SSE | 事件 `changed`，data 为 `{ rev }`；连上先发一次；每 25 秒发注释行保活 |

```js
/** @typedef {object} ItemsResponse
 * @property {'ok'|'unconfigured'|'error'|'disabled'} state
 * @property {{code:string,message:string}[]} problems   state 为 unconfigured / error 时非空
 * @property {number} rev
 * @property {number} max
 * @property {{id:string,title:string,prompt:string,icon:string,channelName:string,url:string|null,verifiedAt:number}[]} items
 */
```

`problems[].code` 取值：`no-main-model`、`no-channel-model`、`model-unavailable`、`sandbox-unavailable`、`preset-failed`、`store-failed`。`message` 是英文兜底文本，前端按 code 取本地化文案。

### 管理页用

| 方法与路径 | 请求 | 响应 |
|---|---|---|
| GET `/status` | | `StatusResponse` |
| GET `/config` | | 第 2 节配置表的全部键 |
| PUT `/config` | 部分键 | 更新后的完整配置 |
| GET `/models` | | `{ models: {provider,model,label}[] }` |
| GET `/workspaces` | | `{ workspaces: {id,path,title,type,description,classified,internal}[] }`（`internal` 标记插件自己的工作区） |
| PUT `/workspaces/:id` | `{type?,description?}` | 更新后的那一项 |
| GET `/channels` | | `{ channels: TdChannel[] }`（不含 `deleted`；`pending` 只给条数 `pendingCount`） |
| POST `/channels` | TdChannel 的可编辑字段 | 新建的渠道 |
| PUT `/channels/:id` | 可编辑字段的子集 | 更新后的渠道 |
| DELETE `/channels/:id` | | `{ ok: true }`（标记删除） |
| POST `/channels/:id/run` | | `{ results: {scriptId,ok,error,itemCount,durationMs}[] }` |
| GET `/queue` | | `{ global: TdEvent[], workspaces: Record<string,TdEvent[]> }` |
| PUT `/queue` | `{ scope:'global'\|workspaceId, eventIds:string[] }` | `{ ok: true }` |
| POST `/events/:id/close` | | `{ ok: true }`（管理页手动关闭有效条目） |
| GET `/tombstones?q=&offset=&limit=` | | `{ total, items: TdEvent[] }` |
| POST `/tombstones/purge` | `{ before:number }` | `{ removed:number }` |
| GET `/usage` | | `{ today:{date,calls,inputTokens,outputTokens,cacheReadTokens,limit}, days:{date,calls,inputTokens,outputTokens,cacheReadTokens}[] }`（近 30 天，含没有用量的日期，旧的在前） |
| GET `/log?offset=&limit=` | | `{ total, items: TdLogEntry[] }`（新的在前） |
| POST `/run` | | `{ started: true }`（立即跑一轮脚本轮，不受每日上限阻挡） |
| POST `/main/open` | | `{ sessionId }`（确保主会话存在并返回 id，前端自己跳转） |
| POST `/channels/:id/open` | | `{ sessionId }` 或 404（渠道还没有会话） |
| POST `/dev/events` | `{ scope, title, prompt, channelId?, icon?, anchor? }` | 新事件；仅 `debug` 打开时可用，否则 404 |

渠道可编辑字段：`name icon instructions howToUse scripts tools shell passEnv writablePaths model minWakeIntervalMin enabled`。

`/items` 的 `sessionId` 用来确定工作区；轮询退路会不带 `sessionId` 调用，必须便宜且不报错。事件和渠道里的链接只接受 http 和 https，其他一律拒绝。

```js
/** @typedef {object} StatusResponse
 * @property {'ok'|'unconfigured'|'error'|'disabled'} state
 * @property {{code:string,message:string}[]} problems
 * @property {boolean} budgetExhausted
 * @property {string|null} mainSessionId
 * @property {number|null} lastScriptRoundAt
 * @property {number|null} nextScriptRoundAt
 * @property {number|null} lastDiscoveryAt
 * @property {boolean} roundRunning
 * @property {string} version
 */
```

## 5. 事件状态机与建事件的规则（`host/core/events.js` 必须保证）

原则：代码只执行行为规则，不替主 Agent 做判断。除下面两条外，建事件一律成功，并在返回里给出相关事实。

- `active → clicked`（用户点击）、`active → skipped`（用户点 ×）、`active → invalid`（锚点结束 / 主 Agent 关闭 / 用户在管理页关闭 / 所在工作区被删除）。
- 墓碑不会回到 `active`，也不会被自动删除。
- 进入墓碑状态时同时从所有列表移除，`rev` +1。点击和 × 另外往 `feedbackQueue` 追加一条。
- 没有过期，没有相似度判断。

建事件：
1. 目标列表已满 `listCap` → 拒绝，原因码 `list-full`，附当前列表。
2. 有锚点且同 `externalId` 已有 active 事件 → 不新建，把传入的字段更新到那一条（保留它所在的列表和位置），返回 `{ event, updated: true }`。
3. 其余情况照常创建，返回 `{ event, updated: false, relatedTombstones }`：
   - 有锚点：同 `externalId` 的全部墓碑（状态、原因、时间、标题）。
   - 无锚点：同渠道最近 10 条墓碑（同上字段）。

核实：锚点报告 open，或主 Agent 更新事件时 → `verifiedAt = now`。

DSH 里删除工作区：该工作区的 active 事件转 `invalid`，原因 `workspace-removed`，不迁移到全局列表。

## 6. 脚本输入输出（`host/core/script-io.js` 负责解析与校验）

stdin（JSON）：`{ progress, anchors: {externalId,url}[], now }`。

json 模式 stdout：

```json
{ "items": [{ "externalId": "…", "url": "…", "time": 1733300000000, "text": "…" }],
  "anchors": { "<externalId>": "open" },
  "progress": {} }
```

- `items` 可省略或为空（无变化）；`anchors` 可省略；值只能是 `open` / `closed` / `unknown`。
- `progress` 省略则保持原值。
- 失败（不推进 progress）：非零退出、超时、输出超 256 KB、JSON 不合法、形状不对。

snapshot 模式：stdout 原文算 SHA-256，与 `progress.hash` 不同即有变化，产出一条 `TdPendingItem`（`text` 截到 16 KB）。首次运行只记哈希、不算变化。

## 7. 宿主内部接口（调度与 agent 两部分之间）

两部分由不同的人实现，只通过下面的接口互相调用。入口 `index.js` 负责把它们接起来。

### `host/agents.js`：`createAgentRuntime(deps) → AgentRuntime`

```js
/** @typedef {object} WakeResult
 * @property {boolean} ok                 回合正常结束
 * @property {number} calls               本回合的模型调用次数
 * @property {number} inputTokens         不含缓存命中
 * @property {number} outputTokens
 * @property {number} cacheReadTokens
 * @property {number} durationMs
 * @property {null|'guard'|'aborted'|'error'|'busy'} stopped   非正常结束的原因
 * @property {string} [error]
 */

/** @typedef {object} AgentRuntime
 * @property {() => Promise<void>} start            注册预设、专属工具、监听；不主动创建或恢复任何会话
 * @property {() => Promise<void>} stop
 * @property {() => {code:string,message:string}[]} problems   'preset-failed' / 'model-unavailable'
 * @property {() => Promise<{provider:string,model:string,label:string}[]>} listModels
 * @property {(sel:{provider:string,model:string}) => boolean} isModelAvailable
 * @property {() => Promise<{sessionId:string}>} ensureMain     建主工作区目录、登记工作区、建主会话（已有则直接返回）
 * @property {() => {exists:boolean, live:boolean, idle:boolean, lastUserMessageAt:number|null}} mainStatus
 * @property {(channelId:string) => {sessionId:string|null, live:boolean, idle:boolean}} channelStatus
 * @property {(channelId:string, input:ChannelWakeInput) => Promise<WakeResult>} wakeChannel
 * @property {(input:MainWakeInput) => Promise<WakeResult>} deliverToMain
 * @property {(target:'main'|string) => Promise<{ok:boolean, compacted:boolean}>} compact
 * @property {(target:'main'|string) => number|null} contextTokens   当前上下文占用，取不到为 null
 */

/** @typedef {object} ChannelWakeInput
 * @property {'pending'|'quiet'|'no-script'} reason
 * @property {import('./core/types.js').TdPendingItem[]} pending
 * @property {{externalId:string,url:string|null,title:string}[]} anchors   该渠道在用的锚点
 * @property {number} remainingBudget     当日剩余调用次数
 * @property {AbortSignal} [signal]
 */

/** @typedef {object} MainWakeInput
 * @property {'feedback'|'discovery'} source
 * @property {object} wakeContext         host/core/wake.js 生成的结构化数据（反馈、反馈涉及的工作区列表、丢弃计数；列表、渠道和额度在常驻上下文里）
 * @property {boolean} firstDiscovery     source 为 discovery 且是首次时为 true
 * @property {object} [kickoff]           开始配置：{mode, channels, relays, dropped, afterFreeze}，同时带 ignoreDailyCap、onSent
 * @property {AbortSignal} [signal]
 */
```

约定：
- `wakeChannel` / `deliverToMain` 各跑一个回合并等它结束。渠道 agent 调 `td_report` 时由 agent 运行时把汇报追加进 `reportQueue`。主 Agent 的工具直接调用 `host/ops.js`。
- 用量由 agent 运行时在回合进行中记入库（只记插件发起的回合和压缩）；失控保护也由它执行，触发时 `stopped: 'guard'`。目标正忙时不排队，返回 `stopped: 'busy'`。
- 调度方在 `deliverToMain` 返回 `ok` 后才把这次投递的汇报和反馈从队列里删掉，并写 `mainLastWakeAt`；`wakeChannel` 返回 `ok` 后才清空该渠道的 `pending`、写 `lastWakeAt`。失败则累加 `failStreak`，内容留到下次。
- `deps` 至少包含：`ctx`、`store`、`config`、`logger`、`dataDir`、`now`，以及调度方提供的 `runChannelScripts(channelId)`（给主 Agent 的试跑工具用）和 `conversation`（见下）。

### `host/scheduler.js`：`createScheduler(deps) → { start(), stop(), runNow(), runChannelScripts(channelId), isRoundRunning(), nextScriptRoundAt() }`

每分钟一次心跳，按 PLAN 第 5 节的顺序判断并执行。`deps` 至少包含 `store`、`config`、`agents`（上面的 `AgentRuntime`）、`runScript`（`host/probe.js`）、`conversation`、`logger`、`now`、`setInterval/clearInterval`（可注入，便于测试）。

### `host/probe.js`：`createScriptRunner({ ctx, logger }) → { available(): Promise<boolean>, run(spec): Promise<RunOutput> }`

`spec`：`{ argv, stdin, cwd, writableRoots, env, timeoutMs, maxBytes, signal }`；`RunOutput`：`{ ok, exitCode, stdout, stderr, truncated, timedOut, durationMs, error? }`。沙箱不可用时 `available()` 为 false，`run` 直接返回失败，不退回无沙箱执行。

### `host/conversation.js`：`createConversationSource({ ctx, store, config, logger, now }) → { detect(): Promise<TdPendingItem[]>, anchorStates(anchors), changedSessions(sinceMs), sessionTail(sessionId, turns), workspaceActivity(): Promise<Record<string, number|null>> }`

`detect` 是内置对话渠道的零模型探测，由调度方在脚本轮里、持渠道锁调用（因此自身不再做单飞），结果并入 `conversation` 渠道的 `pending`。「用户本人发的消息」与 host/turns.js 的 `isOwnerMessage` 同一规则（source.kind 为 user 或 retry 且无 principal）。另外三个函数给会话工具和工作区索引用。

### 用量字段

`inputTokens` 不含缓存命中；缓存命中记在 `cacheReadTokens`。

### `ItemsResponse.items[]` 追加可选字段

`channelIcon`：来源渠道的图标，事件自己的 `icon` 为空或认不出时前端用它。

## 8. 实现过程中确定的补充（与前文冲突时以本节为准）

- `TdState` 另有：`approvalRestore: {sessionId, policy, hadOverride}|null`（插件回合期间切换审批前的原值，崩溃后启动时据此恢复）、`reportsDropped` / `feedbackDropped`（队列溢出丢弃的条数，下次投递时告诉主 Agent 后清零）。
- 队列上限：`reportQueue` 50、`feedbackQueue` 100，超出丢最旧。一次唤醒最多交付 50 条待处理内容，成功后只清掉已交付的。
- `problems[].code` 另有 `sandbox-partial`：沙箱强制程度不完整的提示，不改变 `state`。`state` 为 `ok` 时 `problems` 也可能非空。
- `GET /channels` 每项另有 `warnings: {code, message}[]`。目前只有 `writable-paths-ignored-by-scripts`。
- `POST /run` 返回 `{ started: true }` 或 `{ started: false, reason }`。
- 脚本 `timeoutSec` 上限 600。
- 内置对话渠道默认 `tools: []`（只有插件提供的读会话工具和汇报工具）。`tools: null` 表示不限制。
- 主 Agent 的配置工具在不是用户发起的回合里拒绝修改 `budgetDaily`、`guardCalls`、`guardMin`、`intensity`、`debug`。
- 插件回合期间，由该会话派生的子会话（逐层）的模型调用计入该回合的用量和失控保护；渠道会话的后代沿用该渠道的工具限制。
- 开发令牌：只对来自回环地址、不带转发头的请求生效；`/dev/*` 只在 `debug` 打开时存在，会话类动作只能操作插件自己的会话。
- 配置存在插件自己的库里，不走 DSH 的插件 Config（阶段 0 第 5 项的退路）。存储用自带的 JSON 文件后端，位于 DSH 数据目录下 `dsh-task-discovery/store/`。

## 9. 第三轮修订

渠道 agent 改为官方子代理后的接口与数据变化见 [REVISION-3.md](REVISION-3.md) 第 4.9 节，与前文冲突时以它为准。宿主内部接口（第 7 节）里与汇报队列、`td_report`、渠道独立会话相关的部分随之作废，实现后在此补记最终形状。

### 修订 3 实现后的最终形状

- `GET /status` 另有 `main: { sessionId, state }`，`state` 取 `ok / never-created / archived / workspace-missing / log-missing`。主对话不是 `ok` 时插件状态为 `unconfigured`，`problems` 里有 `main-missing`（带 `reason`）。
- `POST /main/open`：只返回现有主对话的 id；缺失时 404 `main-missing`。
- `POST /main/create`：创建并绑定主对话，再为现存渠道各建一个子代理，随后立即投递一条「开始配置」消息（不计入每日上限、不受让位限制，失控保护照常）；返回 `{sessionId, kickoff: 'started'|'deferred'|'none'}`，`deferred` 时留有持久化标记，稍后自动重试；主对话仍有效时 409 `main-exists`。
- `POST /channels/:id/wake`：立即唤醒该渠道做一次自查，返回 `{ started, reason? }`。
- `POST /channels/:id/open`：返回 `{ parentSessionId, childSessionId, mode: 'continuable' }`；渠道还没有子代理时 404。
- `POST /run` 与 `/wake` 没启动时的 `reason` 取值：`running`、`busy`、`unconfigured`、`disabled`、`error`、`main-missing`、`nothing`、`gone`、`unsupported`、`stopped`。
- 渠道记录：`sessionId` 是子代理的会话 id；另有 `agentName`、`agentParentId`（所属主对话）、`agentRecordedAt`；`lastCompactedAt` 删除。已删除的渠道保留这些字段，它的子代理照常受工具限制并计入用量。
- 单例状态：`reportQueue`、`reportsDropped` 删除。
- 主 Agent 的工具：`td_channel_ask` 删除（改用 DSH 自带的 `send_message` / `list_agents` / `wait_agent`）；`td_channel_upsert` 创建时返回 `agentName`（失败时带 `agentError`）；`td_channel_list` 每项带子代理名字。渠道 agent 不再有 `td_report`。
- 第 7 节里 `wakeChannel` 的语义改为：经官方接口唤醒该渠道的子代理并等这一回合结束；结果由官方完成通知送达主对话。`deliverToMain` 只用于反馈和找新渠道。`compact` 只对主对话有效。

## 10. 第四轮修订（以本节为准，取代第 9 节中与渠道子代理有关的条目）

规格见 `docs/REVISION-4.md`。

### HTTP
- `GET /status` 新增 `frozen: boolean`：主对话不是 `ok` 时为 true。冻结期间不跑脚本、不唤醒任何 agent、不发开始配置；条目照常显示可点。
- `GET /items`：`items[]` 删除 `url`。链接只能写在 `title` 里，格式为 `[文字](http(s)://…)`，可以有多个。
- `GET /channels` 每项：
  - 删除 `agentName`、`agentParentId`、`agentRecordedAt`；
  - 新增 `enabledBy: 'user'|'agent'|null`（最后一次开关是谁改的，只记录不锁定）、`title`（渠道对话创建时的标题）、`session: {state: 'ok'|'archived'|'missing'|'none'}`；
  - `sessionId` 是渠道对话的会话 id（插件工作区里的普通对话）。
- `PATCH /channels/:id`（与 PUT 同义，都是部分更新）：改 `enabled` 时记 `enabledBy: 'user'`。
- `DELETE /channels/:id`：停止并归档渠道对话，删除脚本与渠道目录，保留只含 id 与名称的墓碑。
  - 返回 `{ ok, archived, filesRemoved }`；
  - 内置渠道返回 400 `builtin-channel`；不存在的渠道返回 404。
- `POST /channels/:id/open`：先确保渠道对话存在（失效则新建），再返回 `{ sessionId }`；建不出来时返回 409 `no-session`。
- `POST /run` 与 `POST /channels/:id/wake`：主对话缺失时返回 `{started: false, reason: 'main-missing'}`（第 9 节里「脚本照跑」那一半撤回）。
- `POST /main/create`：
  - 新主对话标题为「主对话」；
  - 不重建渠道；从没有过对话的启用渠道当场建对话；
  - `kickoff` 形状不变。开始配置消息分两种：完全初始化（没有非内置渠道）和已有渠道（列出启用、停用、`enabledBy` 和对话状态）。冻结期间排队的渠道回传随这条消息一起交付。

### 数据
- 渠道记录新增 `enabledBy`、`sessionTitle`，墓碑另有 `deletedAt`；删除 `agentName`、`agentParentId`、`agentRecordedAt`。
- 单例状态：
  - 新增 `pendingRelays: TdRelay[]`（上限 50，超出丢最旧）、`pendingRelaysDropped`；
  - `kickoffPending` 改为 `{mainSessionId, mode: 'init'|'existing', at}`。
- `TdRelay = {id, channelId, name, at, text, error: string|null, origin: 'plugin'|'user'|'other'}`。
- 事件 `title` 最多 200 个可见字符（链接文字计入，链接地址不计），原始长度最多 2000 字符。`anchor.url` 只交给脚本，不再显示给用户。
- 第三、四轮的数据迁移只用于首发前的存档，已删除；0.1.0 起的存档直接是本节的形状。

### 主 Agent 的工具
- `td_channel_list`：
  - 停用渠道照常列出；每行带启用状态、`(by user|agent)`、`conversation=<状态> "<标题>"`；
  - 完整视图带 `enabledBy`、`conversation: {state, sessionId, title}`。
- `td_channel_upsert`：
  - 新建默认启用，并当场建对话（失败时结果里带 `conversationError`）；
  - 改 `enabled` 时记 `enabledBy: 'agent'`。
- `td_channel_delete({channelId, mergeInto?})`：与管理页删除同义；带 `mergeInto` 时，被删渠道的有效事件连同锚点改归目标渠道。
- 新增 `td_channel_scripts_move({from, to, scriptIds})`：
  - 脚本连同进度和最近结果一起移动，这些脚本找到的待处理条目随行；
  - 脚本引用的、位于源渠道目录内的文件复制到目标渠道的相同位置。
- 恢复 `td_channel_ask({channelId, question})`：
  - 在同一轮里等答案，答案作为工具结果返回（该轮全部正文），不再回传；
  - 停用渠道报错。
- 删除 DSH 的 `send_message`、`list_agents`、`wait_agent`（主预设去掉了 `tool-subagent-control`）。

### 内部接口（`createAgentRuntime`）
- 新增：
  - `ensureChannelSession(id) → {sessionId, agent, created}`：按渠道串行。新建时依次 `sessionController.create({workspaceId, agentPreset})`、`sessionController.rename`、`workingDirectory.set(状态目录)`、`model.select`。
  - `channelSessionState(id)`、`deleteChannel(id, {mergeInto, actor})`、`moveScripts`、`askChannel`、`flushPendingRelays`、`ensureMissingSessions`。
- `start()` 先一次性检查所需的 DSH 模块导出（`defineTool`、`AgentToolRegistry`、`createUserMessage`、`extractTextContent`、`setApprovalPolicy`、`setSandboxMode`）和服务（`agents`、`tools`、`sessionController`、`sessionPersistence`、`workspaceRegistry`、`approval`、`sandboxPolicy`、`agentPresets`、`workingDirectory`）；缺任何一项就把缺的名字写进 `preset-failed` 问题，运行时不启动（不装配任何会话），之后的代码直接使用这些模块和服务，不再逐处判空。`settings`、`tokenMeter`、`sessionQuery` 是可选的。
- 插件回合的等待结果另带 `endKind`（DSH 回合结束原因的 kind）和 `stillRunning`（超过等待上限仍在跑，继续按插件回合计量和守护）。等待上限只有一个：失控保护的时间上限加一段宽限。渠道回合以 `blocked` 结束且渠道已停用时，唤醒算成功（`code: 'ok'`）。
- 审批恢复只有两处：插件回合结束时（`turnEnded`，含插件卸载时被结束的回合），和会话的 agent 出现时（`agent/created`，或启动时已在内存）——后者覆盖崩溃后的遗留记录，包括被替换掉的旧主会话。
- 模型同步：插件只会选配置里的模型，它触发的 `model/selection` 与配置相同，在写回前的等值判断处就结束，不再另做「插件自己的选择」标记。
- 删除：`ensureChannelAgent`、`ensureAllChannelAgents`、`verifyChannelAgents`。
- `openChannel(ch)` 改为异步，返回 `{sessionId}|null`。
- 回传（`host/relay.js`）：
  - 每个渠道回合结束时，取该回合全部可见正文与错误结局（`error` / `interrupted` / `max-tokens` / `aborted`）。
  - 以下情况不回传：`blocked` 回合、`td_channel_ask` 发起的回合。
  - 投递到主对话：用 `steer`；当日额度用完或回合被失控保护中止时用 `inject`（不唤醒）；主对话无效时进 `pendingRelays`。
  - 回传不受用户活跃让路限制。
- 停用渠道：插件的 `agent/pre-step` 对该对话返回 `reject`，在任何模型调用之前拦住。
- 事件标题的文内链接目标有两种：`http(s)://…`，以及 `dsh://session/<sessionId>`（sessionId 只能含 `[A-Za-z0-9_-]`，最长 128 个字符），后者打开对应的 DSH 对话（只能定位到对话，不能定位到消息）。其他 scheme 按原文显示。宿主不检查该对话是否存在。解析函数为 `host/core/events.js` 的 `parseTitleLinks` 和 `dshSessionOf`。
- 提示词审查后的补充：
  - 新增只读工具 `td_tools_list({query?, group?})`：列出可写进渠道白名单的工具（取自主对话可见的工具集，排除 `td_` 工具），按 MCP 服务器（`mcp:<server>`）或名称前缀分组，每个工具附一句描述，最多返回 120 个。
  - `td_channel_upsert` 的结果在白名单里有不存在的名字时带 `unknownTools: string[]`。`enabled: false` 新建的渠道不当场建对话。
  - `td_channel_delete` 和 `td_channel_ask` 的参数名统一为 `id`，仍兼容 `channelId`。
  - `kickoffPending` 可带 `afterFreeze: true`（新建时已有过主对话）；此时开始配置消息开头会说明冻结期间脚本没跑、也没有唤醒任何渠道。
  - 发给模型的文字一律英文，回传无正文时写「The turn ended without any text.」；只有通知摘要本地化。
- 第四轮已删除 `isOwnerMessage` / `isUserTypedMessage` 里的 `td-wake-` 判定，以及跟踪器的 `rpcId` 路径。

### 10.x `GET /items` 的 `scope`（2026-12-05）
每条 item 新增 `scope: 'workspace' | 'global'`：该条在当前会话所在工作区里来自它自己的列表（`workspace`，仅专属工作区）还是全局列表（`global`）。没有会话 id 时一律 `global`。

## 11. 第五轮修订（规格见 `docs/REVISION-5.md`）

- 主预设 `task-discovery-main` 增加插件 `@deepseek-ai/dsh-tool-schedule`，提供 `schedule_create`、`schedule_list`、`schedule_view`、`schedule_edit` 四个工具；渠道预设不加。`package.json` 增加对应的可选 peer 依赖 `^0.2.3-alpha.3`。
- `td_tools_list` 和 `unknownTools` 的可用工具集都排除主对话独有的 `td_*` 与 `schedule_*`（`MAIN_ONLY_TOOL_RE`）。
- 定时任务投递到主对话的回合（消息来源 kind 为 `schedule`，不是用户本人发的消息），由 `onMainPreStep` 按无人值守回合接管：计量、失控保护、审批临时改为 never，结束后恢复。变更日志里这类回合的 `turnSource` 记为 `'schedule'`（取值新增 `'schedule'`，界面可加文案 `turn.schedule`，没有文案时显示原值）。
- 提示词要点：
  - 主角色：
    - 目标：了解用户手上的事（项目、计划、分工、期限及各自出处），推荐真正该做的事；多来源对得上、有缺口、期限将到的事优先，单一来源的简单通知也可以；每条推荐用文内链接注明出处。
    - Channel：用户工作与生活中的一个信息来源（邮件、通知、代码仓库、文档、笔记、记忆、任务表、聊天记录、未闭环的对话等），通常对应一个账号或一个存储；脚本定时发现变化，渠道对话用便宜模型读懂内容、回传变化及其含义、回答提问；项目在主对话里理解，新项目不新建渠道。
    - Notes：记项目、计划、分工、期限，每条带出处与最后核实日期（上限 2 万字）。
    - 跨渠道：回传可能与其他渠道已知的内容相关，也可能暴露缺口或期限；读资料是渠道的事，主 Agent 用 `td_channel_ask` 拿带出处的结论。
    - Reminders：用户已授权为跟踪的期限创建只投递到本对话的一次性提醒（`schedule_create`，target `this_session`），`schedule_list` 可查看；投递目标为已归档主对话的提醒不会生效，需删除或重建；不为其他对话创建定时任务。
  - 渠道角色：理解这个来源；回传讲清变了什么、对用户意味着什么、相关的计划与期限；回答提问时附出处与读取时间；可以在状态目录里记自己的笔记；保留只读探测要求。
  - 发现与开始配置：「sources of news」改为「sources of information about the user's work and life」；逐类过一遍来源（消息通知、代码与任务表、文档、笔记、记忆、聊天记录）；没有通知机制的来源，脚本可以只查修改时间；总结列出放弃的来源及原因；不点名任何具体工具或服务（测试中有禁词检查）。

- 开始配置之后立即跑一轮脚本：`runKickoff` 这一轮跑完（或花过调用后被中止）就调 `roundSoon()`。没有轮次在跑就立即 `startRound({manual:false})`；正在跑就记一个 `roundAgain` 标记，等那一轮结束后再跑一轮。这样配置期间试跑得到的待处理条目，以及新建的渠道，不必等到下一个整点轮次。唤醒仍走 `runRound` → `queueWake`（`channelWakeReason`）这条原路径，当日额度规则照常生效。
- `channelWakeReason`：没有脚本、而且从没被唤醒过（`lastWakeAt === null`）的渠道，原因直接为 `'no-script'`，在下一轮就第一次被唤醒；之后才按 quietWakeHours 计时。有脚本的渠道不变，静默时间仍从 createdAt 起算。
- 提示词：DISCOVERY_REACH 补充「记着计划、项目、资料的地方（记忆、知识库、笔记、文档）也是来源，不能以『是资料不是待办』为由放弃」；READ_ONLY_PROBING（渠道角色和发现请求共用）与主角色都补充「不读取凭据、令牌、密钥类文件」。
- 渠道唤醒不再让路：只在主对话缺失（调用方先查插件状态，返回 `main-missing`）或欠着开始配置（`wakeChannel` 返回 `busy`）时挡住唤醒；主对话正忙、用户 userActiveWindowMin 内在主对话发过消息，都不再挡（回传本来就以 steer 插入）。`agentConcurrency`、主对话步数上限、每日额度和失控保护照旧。插件自己投递给主对话的消息（反馈、发现）仍按原规则等待主对话空闲、用户不活跃。
- `td_channel_run_scripts({id, wake?})`：`wake: true` 时，脚本跑完立即唤醒该渠道去处理待处理条目（没有脚本的渠道就自己查一次来源），不等这一轮结束；这一轮的结果照常作为回传送到主对话。返回值带 `wake: {woken: true, reason, note}` 或 `{woken: false, reason, why}`，reason 取值：stopped、main-missing、disabled、gone、budget、busy、nothing。实现为 `scheduler.trialWake(id)`：走现有的 wakeChannel 路径，每日额度照旧（不按手动处理）；与脚本轮的唤醒共用一个按 agentConcurrency 限流的队列（满了就排队，不再拒绝）；在开始配置那一轮里也允许（`wakeChannel` 的 `duringKickoff`）。手动唤醒（`wakeNow`）不排这个队。
- 开始配置那一轮的消息送达之后（`kickoffTurnRunning`），渠道回传直接 steer 进这一轮，不再排到开始配置消息后面；只有消息还没送达时才排队。
- `td_channel_ask`：渠道还没有对话、或对话已归档时，先新建对话再提问（`ensureChannelSession`，已有行为，补了测试）。
- 主角色提示词新增一条事实：写好或改好渠道的脚本后，运行一次，并让渠道对话处理脚本找到的内容，再看它回传的报告，以此确认渠道能用、能告诉主 Agent 什么。
- 外部软件状态守卫（`host/state-guard.js`）：插件通过 DSH 的 `tools.guard`（在 pre-execute 之后、工具执行之前检查，只能拒绝）挂在主对话和每个渠道对话上，渠道派生的子代理也继承。
  - email_mark、email_folder_create/delete/purge/rename、email_send、email_reply、email_draft、email_schedule 一律拒绝；
  - email_read 只在 `markRead === false` 时放行，前提是邮件插件的 email_read 参数里声明了 markRead；没声明的旧版本一律拒绝，并提示改用 email_list 或 email_search。
  - 拒绝理由写给模型看：说明为什么不行、可以改用什么。
- 主角色提示词：「Equipping a channel」说明渠道只能用给它的工具，要按它的内容配齐（PDF、Office、图片、压缩包、网页、格式转换、JSON/HTML 解析），读文件的工具只读文本；「Trying a channel」扩到改了脚本、说明或工具之后都要再试一次。td_channel_upsert 的 tools、shell 参数说明同步补充。
- td_channel_run_scripts：并发已满时，描述与返回值都写明渠道保留找到的内容，下一轮脚本时被唤醒；回传会自己插进当前这一轮，不必等待（不要 sleep）。
- 命令白名单（`host/core/cli-allow.js`、`host/core/script-check.js`、`host/state-guard.js`）：
  - 规则存在单例状态 `cliRules: {id, pattern, source: 'builtin'|'agent'|'user', reason, addedAt}[]`；内置规则（`BUILTIN_CLI_RULES`）只写入一次（`cliBuiltinSeen`），用户删掉的内置规则不会再加回来；规则最多 200 条；每次增删记一条变更日志（target `cli`）。
  - 守卫：主对话和渠道对话上，`bash` 与 `pwsh` 的命令先按未加引号的 `;`、`&&`、`||`、`|`、`&` 和换行拆开，每一段去掉无害的重定向（`2>&1`、`>/dev/null`、输入重定向）和开头的变量赋值后，必须与某条规则整段匹配（`^(?:pattern)$`）。`$(…)`、反引号（双引号里也算）、进程替换、子 shell、`{ … }`、here-document、引号不配对、重定向到绝对路径或含 `..` 的路径、`eval`/`source`/`exec`/`xargs`/`env`/`sh -c`/`node -e` 这类会执行别的命令的写法，一律拒绝。拒绝理由给出被拒的那一段和原因；渠道被拒时提示「在汇报里请主对话放行」，主对话被拒时提示「确认不改外部状态就用 td_cli_allow」。
  - 主 Agent 工具：`td_cli_list({query?})`、`td_cli_allow({pattern, reason})`（来源记为 agent）。新规则必须能编译、足够窄（`.*`、能匹配无关命令的一律拒绝），并且写明理由。主对话可以为渠道的请求加，也可以为自己加，不需要用户批准；用户事后在管理页查看和撤销。
  - HTTP：`GET /cli-rules` 返回 `{rules}`；`POST /cli-rules {pattern, reason}` 返回 `{rule, added}`（来源记为 user）；`DELETE /cli-rules/:id` 返回 `{ok}`。
  - 脚本：td_channel_upsert 写入脚本时只看 argv（`scriptRunner` 一个判定）：argv[0] 是 node 或 Python（含 python3.11 这类带版本号的写法）时交给运行时守卫，它启动的每条命令在运行时检查，写入时不扫描脚本文件；argv[0] 是 bash、ruby 等其他解释器时直接拒绝；其余情况把 argv 当成一条命令，按白名单精确检查，被拒就报错。管理页由用户写的脚本不检查。（2026-12-10：删掉了按正则扫描脚本源码和 `scriptWarnings`，它只认 JS 写法，和运行时守卫重复。）
  - `git fetch` 不在内置规则里，原因写在 `GIT_FETCH_NOTE`。
  - 提示词：READ_ONLY_PROBING（渠道角色、发现请求、开始配置消息共用）说明服务器端的状态改变、只用确定不改状态的读法、一读就清零的内容只看未读数、命令受白名单约束；主角色写明白名单与 td_cli_allow 的使用条件；渠道角色写明被拒后可以请主对话放行。
- 脚本运行时守卫（`host/script-guard.js`、`host/runtime-guard/`）：每次运行渠道脚本前，把当前白名单写到 `workspace/.td-guard/rules.json`，并在 `workspace/.td-guard/bin/` 生成 PATH 替身（覆盖白名单规则开头点名的程序，以及 curl、wget 等网络工具；Windows 上不生成）。脚本的环境变量里注入 `NODE_OPTIONS=--require …/preload.cjs`、`PYTHONPATH=…/python`（sitecustomize）、`PATH=<bin>:…`，以及 `TD_GUARD_RULES`、`TD_GUARD_NODE`、`TD_GUARD_DIR`。
  - Node：child_process 的 spawn/spawnSync/execFile/execFileSync/exec/execSync 逐条检查，程序名取 basename；带 shell 选项的按整条命令字符串检查；fork 的子进程同样受守卫。fetch、http.request、https.request 只放行 GET 和 HEAD。
  - Python：subprocess.Popen（run、call、check_output 都经过它）、os.system、os.popen、os.exec*、os.spawn*、os.posix_spawn* 通过 `node check.cjs` 检查；http.client.HTTPConnection.putrequest 只放行 GET 和 HEAD。urllib、urllib3 2.x、requests 均已实测被覆盖。同目录下系统原有的 sitecustomize 会接着执行。
  - 替身：先检查完整命令，再用绝对路径执行真实程序；被拒时先结束父进程（shell 脚本否则会继续往下跑）。
  - 已放行命令的子进程带 `TD_GUARD_TRUSTED=1`，它们自己的辅助进程（比如 Python 程序内部调用的 ldconfig）不再检查；fork 出来的 Node 子进程仍受守卫。
  - 被拒：stderr 写一行 `TD-BLOCKED: <命令或请求> — <原因>…`，进程以 97 退出。`evaluateRun` 只要在 stderr 里看到 `TD-BLOCKED:`，不论退出码，这次运行都判为失败，错误为 `blocked by the command allowlist: …`。
  - 挡不住的：绝对路径调用、改 PATH、自己设置 TD_GUARD_* 或 TD_GUARD_TRUSTED（shell 等非 Node、非 Python 脚本）；`python -I` 或 `-S`；原始 socket 和其他客户端库；本身就改状态的 GET。
- 提示词：READ_ONLY_PROBING 补充：脚本可以用任何语言写；运行时它启动的每条命令和每个非 GET/HEAD 请求都要检查，被拒就以错误结束；GET 也可能改状态，只用确定不改状态的接口。
- 内置规则的全局选项：git 允许 `-C <dir>`、`--no-pager`、`--literal-pathspecs`、`--git-dir=`、`--work-tree=`，`-c` 只允许显示类配置（color.*、core.quotepath、column.ui、i18n.logOutputEncoding、log.showSignature、safe.directory）。core.sshCommand、core.pager、core.fsmonitor、diff.external、credential.helper 等会让 git 运行别的程序，所以不允许。gh 允许 `-R/--repo`。bili 允许 `--compact`、`--pretty`、`--raw`（只改变输出格式）；`--dry-run`、`--wait` 只跟写操作有关，不在内。已存的内置规则如果 pattern 或 reason 与新版本不同，启动时就地更新（记一条 update 日志）；用户删掉的不会加回来。
- 脚本被白名单拦下时通知主对话：脚本结果记录完之后，`evaluateRun` 返回的 `blocked`（拦截原因，不带错误前缀）不为空、且这次的错误与该脚本上次的 `lastError` 不同，才通知一次；同一原因反复被拦不再通知，跑通一次（lastError 清空）或换了被拦的命令会再通知。不再使用 `state.blockedNotices`。通知调用 `agents.notifyScriptBlocked({channelId, scriptId, error})`（error 即拦截原因），生成一条 `kind: 'script-blocked'` 的回传记录，投递方式与渠道回传相同（steer、inject，或排队等下一次开始配置），在主对话里显示为 `<script-blocked channel name at>` 块。
- 主角色提示词新增「Blocked scripts」一条，说明会收到这类通知、由主 Agent 判断放行还是改脚本。

## 12. 彩色图标与品牌图标（2026-12-05）

条目和渠道的 `icon` 字段写法不变（字符串，最长 64），多了一种写法，并且前端会把常见图标画成彩色。宿主的 `isValidIcon` 不用改。

### `icon` 的写法与前端的解析顺序

1. `brand:<slug>`：品牌 logo（Simple Icons，品牌原色）。`slug` 只能是 `assets/brand-icons.json` 里有的键（小写字母和数字）。没有这个 slug 时，前端按「同名 Lucide 图标 → 下一个候选（渠道图标）→ 默认图标」回退。和品牌同名的普通名称 `github`、`gitlab`、`rss` 也按品牌处理。
2. 单个 emoji：画成 Twemoji 彩色图标。`color-icons.json` 收录全部 Twemoji（肤色变体除外，前端去掉肤色修饰后按默认肤色请求）。前端从不画系统 emoji（系统字体缺字时会显示空方框）：彩色图标取到之前或没有这个 emoji 时，显示下一个候选（渠道图标）的线条图标，否则默认线条图标。
3. Lucide 名称（只认内置名称，不猜别名；认不出的退到渠道图标，再退到默认图标）：`color-icons.json` 的 `lucide` 表里有映射的，画成对应的 Twemoji（如 `calendar` → 📅、`mail` → 📧）；没有映射的仍是线条图标，并按类别上色（如 `git-pull-request`、`git-merge`、`git-branch` 用代码类的颜色，彼此形状仍不同）。
4. 以上都不是：默认图标 `lightbulb`（映射为 💡）。

先显示线条图标，彩色图标取到后再替换；取不到时保持线条图标。

### 数据文件（`scripts/gen-icon-assets.mjs` 生成，提交进仓库，可重复运行）

- `assets/brand-icons.json`：`{ version, source, license: "CC0-1.0", viewBox: "0 0 24 24", icons: { <slug>: { title, hex, path } } }`。`hex` 为 6 位大写十六进制（无 `#`），`path` 为单个 SVG path 的 `d`。共 46 个。
- `assets/color-icons.json`：`{ version, source, license: "CC-BY-4.0", viewBox: "0 0 36 36", icons: { <key>: { name, body } }, lucide: { <lucideName>: <key> } }`。`key` 是 emoji 的码位：小写十六进制、用 `-` 连接、去掉 `fe0f`（如 📅 → `1f4c5`，⚠️ → `26a0`）。`body` 是 `<svg>` 内部的标记（只含 path/circle 等图形元素，无脚本、无外链）。共 1943 个（全部 Twemoji，不含肤色变体；约 3.4 MB，gzip 后约 1.1 MB），`lucide` 映射 55 个。
- 两个文件的 `version` 相同（如 `si16.39.0-tw1.2.5-23ecf40d`，末尾是所收图标清单的哈希，清单一变缓存就失效），也写进 `client/src/ui/icon-assets.generated.js` 的 `ICON_ASSETS_VERSION`，前端用它作 localStorage 缓存键的一部分。

### HTTP（只读，都要登录 Cookie，和其他接口一样）

- `GET /task-discovery/api/brand-icon/:slug` → `{ slug, title, hex, path }`。`slug` 不在 `brand-icons.json` 里 → 404 `not-found`。
- `GET /task-discovery/api/icon/:key` → `{ key, viewBox, body }`。`key` 依次按以下方式查：`icons[key]`；`lucide[key]` 映射到的 `icons[...]`（这时返回的 `key` 仍是请求的 key）。都没有 → 404 `not-found`。只接受 `^[a-z0-9-]{1,64}$`，其他 → 404。
- 两条路由的成功响应头：`Content-Type: application/json; charset=utf-8`、`Cache-Control: public, max-age=604800, immutable`、`ETag: "<version>-<key>"`，带 `If-None-Match` 且一致时回 304。需要路由表允许单条路由覆盖统一的 `no-store`（其他路由不变）。404 仍是 `no-store`。
- 数据文件在插件启动时读一次进内存；读不到时两条路由都回 404（前端一直用线条图标），不影响插件其他部分。

### 主 Agent 的工具说明（只写事实）

- `td_event_create` / `td_event_update` 的 `icon`、`td_channel_upsert` 的 `icon` 说明补充：「也可以写 `brand:<slug>` 使用来源的品牌 logo，可用的 slug：<从 brand-icons.json 生成的列表>。emoji 和常见图标名会显示为彩色图标。」

### 许可

Twemoji 为 CC BY 4.0，必须署名；Simple Icons 为 CC0 1.0。见 `THIRD_PARTY_NOTICES.md`；管理页底部有一行署名。发布包要包含 `assets/` 和 `THIRD_PARTY_NOTICES.md`。

- 主对话创建时自动置顶：`doCreateMain`（首次「创建主对话并开始」和重新创建）在改名之后调用 `workspaceRegistry.pinSession(sid)` 一次，和删除渠道时调用 archiveSession 用的是同一个服务（DSH 的 workspace-controller 的 pinSession 也是调这个）。失败或服务不可用时只记一条 warn，不影响创建流程。之后用户取消置顶，插件不会改回去，启动时也不检查。渠道对话不置顶。
- 渠道回传的篇幅：提示词要求回传带上内容本身（谁说了什么、要求、条件、数字、原文摘录、链接和 ID），篇幅随内容而定，不为节省 token 压短。沿用已有的上限，不另加新上限：单次回传 RELAY_TEXT_MAX = 16,000 字符（relay.js，超出部分截断，并注明全文在渠道对话里）；td_channel_ask 的回答 TOOL_RESULT_MAX = 24,000 字符；主对话的一条回传消息合并上限 RELAY_BATCH_CHARS = 32,000。这几个上限同时写进了渠道提示词，让渠道知道多长会被截断。理由：16k 字符约合 4–5k token，足够放下几封邮件或一份文档的关键段落；再长通常就是原文照搬，应该交给 td_channel_ask 按需追问。

## 13. 两种跳过：临时跳过与不感兴趣（2026-12-05）

- 接口：`POST /task-discovery/api/items/:id/skip`（就是原来的 ×），新增可选 JSON body `{ "reason": "skip" | "not-interested" }`。不带 body、body 为空、或 `reason` 为 `"skip"`，都按临时跳过处理（旧前端照常可用）；`"not-interested"` 表示不感兴趣；其他值回 400 `invalid-input`。`?sessionId=` 照旧。两种都和原来一样：条目移出所有列表、留下墓碑、反馈进队列，重复调用幂等。
- 墓碑：`status` 都是 `skipped`。不感兴趣的墓碑 `statusReason` 为 `'not-interested'`，临时跳过的为 `null`。管理页的墓碑列表（`GET /tombstones` 等返回的 `statusReason`）可以据此区分，例如显示成「临时跳过」/「不感兴趣」。
- 反馈记录（TdFeedback）：`kind: 'skipped'` 的记录新增 `reason: 'skip' | 'not-interested'`；旧记录没有这个字段，按 `skip` 处理。
- 发给主对话的反馈行：临时跳过显示为 `skipped`，不感兴趣显示为 `not-interested`。对应的说明只写事实：skipped = 用户这次把它移开了；not-interested = 用户明确表示不想看这类推荐。原来「× 不一定是不感兴趣……」的解释已去掉；点击的说明保留。主 Agent 的墓碑查询结果里，不感兴趣的会带 `reason: "not-interested"`。
- 变更日志：点击和跳过本来就不写变更日志（只有关闭条目才写），所以不用改。
- 补充（2026-12-05）：not-interested 的事实说明后面加了一句：一次信号还看不出到底是哪个方面不想要（主题、来源、任务类型、时间点……），可能要更多信号才能判断，所以一次不足以排除整个方向。FEEDBACK_NOTE.notInterested 和主角色的 Feedback 条目都已加上；Event status 条目改为指向 Feedback。

- 渠道脚本限定为 node、Python 或一条直接命令（2026-12-05）：`scriptRunner(argv)`（host/core/script-check.js）按 argv[0] 的 basename 判断（大小写不敏感，去掉 .exe）。node、nodejs（包括 node 的绝对路径）为 node；python、python3、python3.x 为 python；sh、bash、zsh 等各种 shell，以及 pwsh、powershell、ruby、perl、php、deno、bun、lua、tclsh、osascript、cscript、wscript、cmd 为 refused；其余视为直接命令，按白名单整条检查。td_channel_upsert 写入时 refused 直接报错，理由为「"<名>" scripts are not allowed: channel scripts are node or Python programs, or a single allowed command, because the runtime protection fully covers only Node and Python; rewrite it in node or Python」。已经存在的 refused 脚本：调度器不运行，这次运行记为失败，stderr 写 `TD-BLOCKED: <同上理由>`，于是走 script-blocked 通知，主对话只会收到一次（规则见上一节）。不会自动删除。PATH 替身保留，用于直接命令及其子进程。管理页里用户自己写的脚本在写入时不检查，但运行时同样不会跑 refused 的解释器。
- 提示词：READ_ONLY_PROBING 中「Channel scripts may be in any language」改为「Channel scripts are node or Python programs, or a single allowed command」；td_channel_upsert 的 scripts 参数说明同步。

## 14. 输出语言：DSH 的 8 种界面语言（2026-12-05）

- 设置项 `outputLanguage` 的合法值：`auto`、`zh`、`en`、`de`、`es`、`fr`、`ja`、`pt`、`ru`（共 9 个，默认 `auto`）。其他值 `PUT /config` 回 400 `invalid-config`。管理页的下拉选项要和这 9 个值一致。
- `auto`：跟随 DSH 界面语言（设置里 locale 的 preference）。取主语言子标签（`pt-BR` → `pt`、`ja_JP` → `ja`，大小写不敏感），是这 8 种之一就用它，否则用英文。
- 解析结果给主 Agent 的提示词用（「Write user-facing text … in <语言名>」），语言名：zh = Simplified Chinese、en = English、de = German、es = Spanish、fr = French、ja = Japanese、pt = Portuguese、ru = Russian（`languageName`，未知值按 English）。渠道的提示词本身不带输出语言。
- 插件自己写给用户看的短文本放在 `host/labels.js` 的一张表里，8 种语言齐全，按解析后的输出语言取，未知语言用英文：插件工作区名、主对话标题、渠道对话标题前缀（「<前缀> · <渠道名>」）、回传通知摘要（单个渠道 / 多个渠道）、停用渠道的通知摘要和提示文字。不依赖前端词典。已经建好的对话标题不会改，DSH 只在创建对话时设标题。

## 15. 界面的其余语言（de、es、fr、ja、pt、ru；2026-12-05）

DSH 的 locale 服务（dsh-client-locale）注册了 8 种界面语言：zh、en、ja、es、fr、de、ru、pt，后 6 种的回退语言都是 en。插件的字典可以按语言单独、随时注册（`ctx.locale.register(ns, lang, dict)`），已挂载的界面会用上晚到的字典；某个键缺失时按 de → en 逐键回退。

- **打包**：zh、en 仍打包在 `client.js` 里；其余 6 种放在 `assets/i18n/<lang>.json`（扁平的「键 → 译文」，键与 `en.js`（含 `admin-en.js`）完全一致，占位符一致，`{app}` 由文件自己的 `app.name` 填入）。
- **HTTP**：`GET /task-discovery/api/i18n/:lang` → `{ lang, version, dict }`。
  - `lang` 只接受上面 6 种，文件不存在或格式不对时回 404（`no-store`）。
  - `version` 是文件内容 SHA-256 的前 12 位。
  - 成功响应带 `Cache-Control: public, max-age=604800, immutable` 和 `ETag: "<lang>-<version>"`，`If-None-Match` 一致时回 304。
  - 文件在第一次请求时读入并保留。
- **前端**：
  - 启动时和每次切换界面语言时，如果当前语言是这 6 种之一、并且在 `client/src/i18n/remote-versions.generated.js` 的索引里，就请求 `i18n/<lang>?v=<version>`，取到后注册。
  - 缓存放内存和 localStorage（键 `td-i18n:<lang>:<version>`）。
  - 没取到或取失败时显示英文（DSH 逐键回退），下次切换到该语言再试。
- **索引**：由 `node scripts/gen-i18n-index.mjs` 生成。翻译文件改动后要重跑，`test/client-i18n-remote.test.js` 会检查索引与文件一致。
- **插件名与简介**：`locale/<lang>.json`（`meta.title`、`meta.description`，`meta.detail` 仍指向英文的 `docs/DETAIL.md`）。DSH 会读取 `locale/` 目录下所有 `<语言>.json`，不用另外登记。
- **发布包**：`package.json` 的 `files` 已包含 `assets`（含 `assets/i18n`）和 `locale/*.json`。

## 15b. 插件主动压缩：上下文占用比例与唤醒前检查（2026-12-05）

- 新设置项 `compactMinPercent`：整数，范围 10–80，默认 40（%）。用整数百分比而不是 0.1–0.8 的小数，因为管理页的数值输入框只接受整数。管理页显示在「更多设置」里，紧跟「压缩起点」之后，单位为 %。
- `compactionDecision`（host/core/due.js）新增参数 `contextWindow`、`compactMinPercent`，新原因码 `'below-ratio'`。判断顺序：not-live → busy → no-activity → recently-active → nothing-new → too-small（低于 compactMinTokens）→ 窗口已知且 `contextTokens * 100 < compactMinPercent * contextWindow` 时为 below-ratio。窗口未知（null 或 0）时只按前面的条件判断，返回 `{ due: true, reason: null, windowUnknown: true }`，调用方记一条 info 日志。
- 上下文长度和窗口都取自 DSH tokenMeter 的 `contextPressure(session)`，即 `{ pressureTokens, contextWindow }`，通过 `agents.contextInfo(target)` 读取。
- 适用范围：插件主动发起的压缩，即 scheduler 的空闲压缩（compactIdle）和唤醒前检查。渠道对话不由插件压缩，仍走 DSH 的自动压缩。
- 唤醒前检查：
  - 反馈和发现这两种唤醒之前（scheduler `compactMainBeforeWakeIfDue`），先 `agents.ensureMainLive()` 把主对话加载进内存（`sessionController.resolveAgent`，不调用模型），再按上述条件判断。加载失败只记一条 warn，照常唤醒。原来「每个进程只检查一次」的限制已去掉，改为每次唤醒前都判断；「上次压缩后有新活动」和「空闲够久」两个条件保证不会重复压。
  - 渠道回传送进主对话之前（agents `deliverRelay`）：主对话空闲时先按同样条件检查、按需压缩，再送回传；主对话正在跑时跳过压缩，直接 steer。若另一次压缩正在进行，回传先等它结束再送。

## 16. 插件没有自带的品牌：theSVG（jsDelivr）与首字方块（2026-12-06）

- **范围**：只针对 `assets/brand-icons.json` 里没有的品牌。自带的 46 个照旧用本地数据，不发外部请求。
- **解析**（`client/src/ui/remote-brands.js`）：`brand:<名字>`（名字可含 `-`）。
  - 名字在内置映射表 `REMOTE_BRANDS` 里（如 `outlook`、`teams`、`wecom`）：不问 host，直接显示首字方块并尝试 theSVG。
  - 其他名字：先问 host；host 回 404 时，把名字当作 theSVG 的 slug 试一次。
- **来源**：`https://cdn.jsdelivr.net/gh/glincker/thesvg@main/public/icons/<slug>/<variant>.svg`。
  - variant 默认用 `default`，映射表里给了深色版本时，深色主题用它。目前这些品牌在 theSVG 只有 `default`。
  - theSVG 的图标文件按 MIT 发布（仓库 LICENSE；网站界面和 UI 图标另有许可）。品牌名称和标志仍归各自所有者所有。
- **用的是 `@main`**：上游改了某个图标、改了目录或删了文件，用户界面上会直接跟着变，也可能变成首字方块，插件不用发新版。
  - 想固定显示效果，可以改成固定的 commit（`@<sha>`），代价是要靠插件更新来跟上新增的图标。
  - 用户已决定先用 `@main`。
- **显示**：
  - 先显示首字方块：中文取第一个汉字，英文取大写首字母；颜色按名字哈希到 6 种由公开 token 组成的颜色之一。
  - logo 用 `<img>` 加载（`referrerPolicy=no-referrer`），加载完成后才替换方块，不会出现空白或闪烁。
  - 用 `<img>` 显示，SVG 里的脚本、事件和外链都不会执行，也不把它的标记插进页面。
- **缓存**：交给浏览器的 HTTP 缓存（jsDelivr 回 `max-age=604800`）。加载失败记在 localStorage（`td-thesvg-fail:<url>`），24 小时内不再请求。
- **CSP**：DSH 主页面不设 CSP；只有登录页和远程连接页设了 `default-src 'none'`，插件界面不在这两个页面上。所以 `<img>` 可以直接加载 jsDelivr，不需要 host 代理。
- **隐私开关**：管理页「从网上加载缺失的品牌图标」，只作用于当前浏览器，默认开（localStorage `td-remote-icons`）。关掉后只显示首字方块，不发任何外部请求。

## 17. 规则放在用的地方；宿主检查只提醒（2026-12-06）

- **搬家不复制**：「怎么做」的规则只写在一处，就是调用时就在眼前的工具说明里；system 里的 role 段只保留定义、目标和安全事实，外加一行指引（"Writing suggestions and setting up channels: the rules are in td_event_create and td_channel_upsert."）。
  - `td_event_create` 的说明里有一份清单「Writing a suggestion:」（一条只放一件事；标题链接指向事实所在处；日期写星期几加几号；prompt 写明核实时间和本机来源；推荐前自己复核原条目，或用 td_channel_ask 让渠道去读）。title/prompt 参数只说格式。
  - `td_channel_upsert` 的说明里有一份清单「Setting up a channel:」（一个来源一个渠道；配齐它需要的工具；脚本要能发现变化；改完要试跑）。enabled 参数写明「用户切换过的渠道只在用户要求时才改」。
  - `td_cli_allow`、`td_notes_write` 的说明各自写全自己的规则。
  - 脚本被拦后怎么处理（每次只通知一次、由你决定放行还是改脚本），写在 script-blocked 通知开头（`SCRIPT_BLOCKED_LEAD`），只在触发时出现。
  - 渠道 agent：「回答要引用来源并说明读取时间」移到提问消息（renderChannelAskMessage）里；「被拒的命令可以在报告里请主 agent 放行」本来就写在拒绝提示里，所以从渠道 role 段删掉。
  - 字符数（实测）：主 role 9,290 → 5,727；渠道 role 3,151 → 2,826；td_ 工具定义合计 19,619 → 20,266。净减约 3,200 字符。
- **宿主检查**（`host/core/reminders.js`）：不拦截，只在检查触发时，往工具结果里加 `reminders`（字符串数组）和 `remindersNote`（"Saved as written; these are reminders, not errors. Change it if you agree."），不触发就没有这两个字段。只剩两条：
  - `td_channel_upsert`：tools 为 null；howToUse 为空（内置对话渠道除外）。
  - `td_cli_allow`：规则能匹配 `STATE_CHANGING_SAMPLES` 里任一会改状态的样例命令（git push、rm、curl -X POST、gh pr merge 等）。
  - 2026-12-10 删掉的检查（规则已写在工具说明里，只靠提示词管）：建议的相对日期词（8 种语言逐词匹配，误判「说明日期」「明日方舟」、德法 hier 互撞）、标题没链接或链接全指向插件自己的对话、prompt 没有来源或日期、标题不是输出语言的文字；渠道新建没有 instructions、脚本文件不存在、改完提醒试跑；run_scripts 条目没带 url；notes 接近上限或大幅缩水。`td_notes_write` 只返回 `saved (N chars)`，超过 20000 字符照旧报错。
- **按轮次来源硬拒绝**（`deps.isUserTurn()`：当前轮次里有用户亲自发的消息）：
  - `td_channel_upsert` 要改一个 enabledBy 为 user 的渠道的开关（新值和当前值不同）时：在插件发起的轮次里直接报错，什么都不改；在用户发起的轮次里照做。
  - `td_channel_delete`：在插件发起的轮次里直接报错，什么都不删；在用户发起的轮次里照做。参数只认 `id`（不再接受 `channelId` 别名；`td_channel_ask` 同样）。
- **`td_tools_list` 的来源**：改成合并全局注册表（`tools.getAll()`）和主对话自身视图（`tools.getAll(mainAgent)`），按名字去重。这样以后收窄主对话的工具集时，它仍能列出渠道可以用的全部工具；没有主对话时也能列。
- **唤醒时的短提醒**（`SUGGESTION_REMINDER`，186 字符）：每条主对话唤醒消息（renderMainWakeMessage：反馈、发现、配置）和每条带渠道报告的回传通知，最后都加这一行；只有 script-blocked 的通知不加。这是有意的重复：工具说明和 system 都在请求开头的前缀里，而唤醒消息追加在历史末尾，是模型开始干活前最后读到的内容；而且只是追加，不破坏缓存。每次唤醒多出 188 字符，每条回传通知多出 187 字符。

## 18. 其他对话也知道接了哪些来源：howToUse（2026-12-10）

- 渠道新增字段 `howToUse`（一行，≤300 字符）：这个来源有什么、用什么命令、工具或路径去取。主对话在 `td_channel_upsert` 里写（参数说明和「Setting up a channel」清单各有一句），管理页的渠道编辑器也能改（内置对话渠道不显示）。
- 全局上下文 `task-discovery:sources`（order 230，`interpolate: false`，`required: true`：部署关掉可选运行时上下文时也保留）：注册在插件自己的 ctx 上，所以每个对话都有；内容是启用中、未删除、非内置且 howToUse 不为空的渠道，一行一个 `- 名字: howToUse`，前面一句说明。插件自己的主对话和渠道对话里为空（它们用 td_channel_list）。没有任何一条时为空，不占位置。渠道少变，文本稳定，不会频繁重发。
- 没填 howToUse 的提醒用用户原话 `提醒：该渠道未填充[howToUse]字段`（`HOW_TO_USE_REMINDER`），出现在：`td_channel_list` 的每行末尾、`td_channel_list` 带 id 时的 `reminder` 字段、`td_channel_upsert` 的 `reminders`、渠道报告回传里该渠道的第一份报告之后（每条通知每个渠道一次）。内置对话渠道不提醒。
- `systemPrompt` 加入启动时检查的必需服务。

## 19. 推送到所有工作区：pushGlobal（2026-12-11）

- **字段**：事件新增 `pushGlobal: boolean`（默认 false；旧数据没有这个键，按 false 处理）。只对工作区列表里的条目有意义；全局列表里的条目上写了也照存，显示时不看，不报错也不提醒。条目被 `td_list_set` 移到别的列表后字段跟着走。
- **主 Agent 工具**：`td_event_create`、`td_event_update` 各加参数 `pushGlobal`（布尔）。说明写：只对工作区条目有效；为 true 时这条也显示在其他所有工作区（excluded 除外）；在别的工作区点它，会在条目所在工作区新开一个对话并预填 prompt，标题里链到的对话作为引用带过去；只用于超出本工作区也重要的事（期限临近、不处理会有后果），不要滥用。带锚点的 `td_event_create` 命中已有条目时，没给 `pushGlobal` 就保留原值。`td_list_get`、`td_event_search` 的事件视图在为 true 时显示 `pushGlobal: true`，false 不显示。不加任何检查或 reminders。
- **显示规则**（`selectDisplayEvents`，取代第 3 节的顺序）：会话所在工作区是 excluded 时什么都不显示；否则依次取 ① 本工作区列表（仅 dedicated 且已分类）② 推送条目：所有工作区列表里 `pushGlobal` 为 true 的活跃条目，工作区按 `lists.workspaces` 的顺序（同步自 DSH 工作区列表的顺序），每个列表内按列表顺序 ③ 全局列表。同一条不重复，总数到 `maxItems` 为止。②里包含本工作区自己的推送条目：本工作区是 general 或未分类时它的列表不显示，它的推送条目仍经②出现；已在①出现的不会再出现。条目所在工作区本身是 excluded 时，它的推送条目照样出现在别的工作区。
- **`GET /items` 的 `scope`**（取代 10.x）：按条目当前所在的列表算——全局列表为 `'global'`；会话所在工作区的列表为 `'workspace'`（包括经②出现的本工作区推送条目）；其他工作区为 `'other'`，并附 `home: { id, name }`（`name` 是 DSH 工作区标题，来自 `listWorkspaces` 钩子；拿不到时只有 `id`，前端显示「另一个工作区」）。没有会话 id 时，工作区条目都是 `'other'`。
- **新路由 `POST /workspaces/:id/sessions` → `{ sessionId }`**：在该 DSH 工作区新建一个普通对话（`sessionController.create({ workspaceId })`，不带 `agentPreset`，由 DSH 用默认预设）。工作区不在 `listWorkspaces` 里回 404 `unknown-workspace`；宿主没有 `createSession` 钩子回 501。按工作区而不是按条目：Client 在提示词落进新对话之后才上报点击，建会话时条目还在列表里，但路由本身只需要工作区 id。
- **点击 `'other'` 条目**：先把条目在界面上隐藏，再请宿主在 `home.id` 新建对话，用 `openWithDraft` 打开并预填；只有提示词确实落进了某个输入框，才上报点击（`markClicked`，宿主把它变成墓碑），失败则让条目重新显示：prompt 写入文本，再把标题里所有 `dsh://session/<id>` 链接（按出现顺序、同一对话只取一次、最多 3 个，DSH 一条消息最多引用 3 个对话）转成的 `@[链接文字](dsh-session:<base64url>)` 用输入框的 `addReferences` 插成会话引用芯片（不写进文本）；标题没有对话链接就只填 prompt。编码与 `@deepseek-ai/dsh-session-reference` 一致：`base64url(UTF-8(JSON.stringify(sessionId)))`，无填充；链接文字里的 `\` 和 `]` 前加 `\`。发送后 DSH 把被引用对话的只读快照带给新对话。新建或打开失败时在当前输入框下提示（`dock.newSessionFailed` / `dock.openSessionFailed`）。失败时不上报点击，条目恢复显示，可以再点。`'workspace'`、`'global'` 条目的点击不变。纯函数在 `client/src/dock/other-workspace.js`。
- **详情卡片**（`'other'` 条目）：胶囊显示「来自 · <工作区名>」；提示词下面一行小字「直接点击会在<工作区名>新开对话。」，再一排小胶囊按钮：「在当前对话做」（填进当前对话，等同旧行为）和标题里每个对话链接一个「打开 <链接文字>」（打开那个对话并预填 prompt，不带引用）。「在当前对话做」先 `markClicked` 再填输入框；「打开 <链接文字>」按上面的规则，成功后才 `markClicked`。列表里的淡化与全局条目相同（`data-scope='other'`）。

## 20. 条目三个文字字段：title、detail、prompt（2026-12-11）

- `title`：卡片和列表里的一行。长度只靠提示词：中文 8–25 字；其他语言按显示宽度算（汉字、假名、全角字符算 2，其余算 1），总宽 16–50。和中文规则等价，日文、英文、俄文用同一把尺。硬上限仍是 200 个可见字符。
- `detail`（新，可为 null）：给人看的说明，显示在悬停卡片里：是什么事、来龙去脉、做了什么、接下来查什么。上限 2000 字符；提示词要求 1–3 句。
- `prompt`（改为可为 null）：给 Agent 的指令，只在点击时填进输入框，卡片不显示。
- 两者至少一个不为空（空白算空）；存储按原样，不互相写回。只在 `toItemView`（`GET /items`）里互相补位：`prompt = prompt ?? detail`，`detail = detail ?? prompt`。客户端卡片显示 `detail`，点击用 `prompt`。旧条目没有 detail，卡片照旧显示 prompt。
- 工具：`td_event_create` / `td_event_update` 加 `detail`；`prompt` 和 `detail` 在 schema 里都不必填，但参数说明不提可以省略或回退，免得模型偷懒只写一个；数据层仍接受 null（两者都空则拒绝）。事件视图在有值时列出 `detail`，搜索也匹配 `detail`。
- 预览布局加了一条「来自其他工作区」的样例（第三条），带自己的 detail，有可链接的对话时标题带一个对话链接，用来检查 §19 的卡片样式。

（§19 补充，2026-12-15）新开对话的草稿：先 `setDraft` 写入提示词，再用输入框的 `addReferences` 把标题里的对话链接插成会话引用芯片（形状同 `@` 选中对话：`source:'reference'`、`appearance:'session'`、`ref`/`clipboardText` 为 `@[label](dsh-session:…)`），不再把 mention 原文写进文本。已在 0.3.0-rc.2 的浏览器里实测：点击后在所属工作区新开对话，提示词和引用芯片都已填好。

## 21. 线索池（lead pool）数据层（2026-12-16）

便宜的环节把「值得查但没查」的题目放进池子，强模型每天限额取一两条去调查。本节只定数据层（`host/core/leads.js`、`store`、`ops`）；agent 工具、调查会话和调度另有章节。

- **数据形状** `TdLead`：`id`（`ld_` + 12 位，由调用方的 `newId('ld')` 生成）、`question`（去首尾空白后 1–300 字符）、`why`（0–600）、`materials`（两端材料各在哪，自由文本，0–1200）、`from`（`{kind:'channel', channelId}` 或 `{kind:'main'}`）、`createdAt`、`status`（`open | checking | found | nothing | dropped`）、`statusAt`、`result`（`string|null`，found / nothing 时必填，超过 4000 字符的部分截掉并在末尾标注 `[… truncated: N more characters]`）、`eventId`（`string|null`，由它产生的建议条目 id，可后补）、`checks`（结束为 found 或 nothing 的次数）。字段超长一律拒绝（`invalid-input`），只有 `result` 截断。
- **状态机**：`open → checking`（开始调查，`checks` 不变）；`checking → found | nothing`（必须带 `result`，`checks` + 1）；`checking → open`（调查没跑成，`checks` 和 `result` 不变）；`open → dropped`；`nothing → open`（重查；旧 `result` 保留，下次完成时覆盖）。`found`、`dropped` 是终态。其余迁移（含同状态）返回 `{ok:false, code:'invalid-transition', status}`；`found` / `nothing` 缺 `result` 返回 `invalid-input`；不存在返回 `not-found`。每次迁移 `statusAt` = 当时时间。
- **容量**：`open` 与 `checking` 合计最多 30 条；满了新增被拒，返回 `{ok:false, code:'list-full', list:[{id, question}]}`（只列 `open`）。已结案的（`found`、`nothing`、`dropped`）只保留最近 200 条（按 `statusAt`），更早的在下一次写线索池时裁掉，不单独写日志。
- **操作**（`host/ops.js`，日志 `target:'lead'`，新增为 `create`，迁移和补 eventId 为 `update`）：`addLeadOp({input, newId})`、`transitionLeadOp({id, to, result?})`、`setLeadEventOp({id, eventId})`（事件必须存在，否则 `not-found`）；读取 `store.listLeads()`（按创建顺序）、`store.getLead(id)`；事务内 `tx.leads()` / `tx.getLead(id)` / `tx.setLeads(list)`。
- **持久化**：整个池存成 `store/leads.json`（数组），不进 `state.json`；写入顺序在 events、channels 之后、config 之前。没有此文件等同空池；文件损坏时旁存 `leads.json.corrupt-<时间>`，store 进只读（同 events）。进程重启时停在 `checking` 的线索在加载时回退成 `open`（只改内存，下一次写线索池时落盘）。
- **变更通知**：线索变化不 bump `state.rev`（SSE 因此不推）；`StoreChange.leads` 带上新增、改变和被裁掉的线索 id。

## 22. 渠道声明「无新内容」：td_nothing_new；预算用完时报告留在队列（2026-12-16）

- 每个渠道对话都注册 `td_nothing_new`（无参数，算渠道自己的工具，不受 tools 白名单限制）。渠道在本回合没有主对话需要知道的新内容时调用；只要有新内容（哪怕用户不用动手）就照常写报告、不调用。没有进行中的回合时工具报错。
- 标记存在 relay 收集器该会话当前回合的缓冲里，回合结束随缓冲删除；只有回合号一致且正常结束时 relay 才带 `nothingNew`。`quiet = guardStopped || nothingNew`，写进 relay 记录（`TdRelay.quiet`），排队后再投仍然静默：`inject`，不唤醒主对话。
- 预算用完时，会唤醒主对话的报告不再 `inject`，而是进持久队列 `pendingRelays`；`flushPendingRelays` 在预算用完时只投 quiet 批次，其余留队（一条都投不出时返回 `held`），丢弃条数的通知随第一条会唤醒的消息一起发。预算恢复后下一次心跳 flush。
- 调度（同日）：配置请求在首次模型调用前失败时，心跳 15 分钟内不重发（用户点击不受限）；配置请求发出时（`onSent`）就取走它带的报告，轮内新报告直达，没跑成则放回队首；被失控保护停掉的渠道回合按已投递处理（推进 `lastWakeAt`、清 pending），`failStreak` 仍加 1。

## 23. 条目形状：kind、shortTitle、actionLabel；按类型的反馈统计（2026-12-16）

- `TdEvent` 新增三个可选字段，旧数据没有时分别按 `reminder`、`null`、`null`：
  - `kind: 'reminder' | 'discovery'`。提醒是要做或要跟进的事；发现是调查查实后给人看的结果。`eventKind(e)` 统一读取。
  - `shortTitle`（可空）：横排窄栏用的短标题，纯文本。中文约 14 字，显示宽度约 28（算法同 §20）；代码只卡 60 字符。
  - `actionLabel`（可空）：卡片按钮上的字，动词加具体宾语，中文 4–9 字，显示宽度约 20；代码只卡 40 字符。
  - 三者在 `td_event_create` / `td_event_update` 都能写，同锚点更新时没传就保留。事件视图只在 discovery 或有值时列出。`GET /items` 的每个条目一律带这三个字段。
- `channelId` 可为 null，仅限 `kind: 'discovery'`；提醒仍要求非空字符串。null 渠道：`toItemView` 的 `channelName` 为空串、`channelIcon` 为 null；渠道删除合并、锚点对账只按 id 匹配，不受影响。
- `td_event_create` 新参数 `leadId`：创建或同锚点更新成功后用 `setLeadEventOp` 回填线索的 `eventId`。回填失败不回滚、不抛错，结果带 `leadLink: {leadId, linked:false, error}`。
- 写法（`td_event_create` 说明）：标题写成「观察。动作」，关键事实在前；不写日期或渠道前缀，不在末尾括号写来源，不用括号重复时间或解释缩写。detail 两三短段写给人看，不复述标题；发现型按「用户做过什么 → 对照另一端查到什么 → 为什么值得现在动」写；id、提交号、路径和给 agent 的步骤只进 prompt。中文与拉丁字母、数字之间加空格。
- 按类型的反馈数字：`kindStats(events, now, 14)` 从事件本身统计。`shown` = `firstShownAt` 在窗口内；`clicked` / `skipped` / `notInterested` = `statusAt` 在窗口内的对应墓碑。`renderWakeNotice` 在有发现型数字非零时渲染「By kind, last 14 days」两行，否则省掉；常驻上下文不含。
- `discoverySkipStreak(events)`：发现型按 `statusAt` 从新到旧数连续 skipped（含不感兴趣），遇 clicked 停；其他结束方式不计也不打断。供调频使用。

## 24. 线索工具、调查与每日调查唤醒（2026-12-16）

- **线索工具**：主对话有 `td_lead_add`（question、why、materials；from main）、`td_lead_list`（默认 open+checking；可按状态或 all；每条给 id、question、why、materials、from、checks、result 前 300 字、eventId，并附「今日调查 x / 定额」）、`td_lead_close`（open→dropped）。每个渠道对话注册 `td_lead_add`（渠道自己的工具，不受白名单限制，from 为该渠道）。池满时不报错，返回 `{added:false, openLeads, next}`。
- **`td_investigate`（只给主对话）**：参数 leadId、可选 focus；工具超时 25 分钟；同时只跑一个。非用户发起的回合要求今日调查数小于 `investigationQuota(config)` 且今日剩余预算至少 60。只接受 open 或 nothing（先回 open 重查）的线索。流程：线索 → checking；在插件工作区用主预设新建会话（标题「🔎 <问题>」），工作目录 `workspace/investigations/<leadId>-<时间>` 为唯一可写处，approval never，装状态守护；注册结果工具 `td_investigation_report`，加调查员系统段（`host/investigate.js`），deny 掉其余 `td_` / `schedule_` 工具；模型用 `mainModel`；回合计入每日预算，守护为 guardCalls×2、20 分钟。结束后归档会话。outcome found / keep → 线索 found（keep 不建条目），nothing → nothing，没交报告 → 回 open 并报错。工具结果交回 outcome、summary、草稿（title、shortTitle、detail、actionLabel、prompt）、调用数、用时；建不建条目由主对话决定（带 leadId）。
- **崩溃遗留**：调查会话 id 在运行期间存在 `state.investigationSessionId`，归档后清空；进程启动时若仍有值就归档它（线索已在加载时回到 open）。`investigations/` 下的目录不清理。
- **配置**：`investigationsPerDay`（0–2，默认 1）随强度档位（frugal 1 / balanced 1 / active 2，在 `INTENSITY_EXTRA_KEYS`），单独修改会变 custom；属于用户专属配置（`USER_ONLY_CONFIG_KEYS`），主对话只能在用户发起的回合里改。
- **每日唤醒**：心跳的主对话任务依次 deliver → discover → investigate。`investigationDecision`：定额大于 0；今天还没发过请求（`state.lastInvestigationRequestAt`）；有 open 线索；今日数小于定额；剩余预算至少 60；主对话空闲；用户在 `userActiveWindowMin` 内没在主对话发言。满足时以 `source:'investigation'` 唤醒主对话（`renderInvestigationWakeMessage`）。回合跑过就记下请求时间，失败 1 小时内不重发。今日调查数 = 今天结案（found / nothing）的线索数 + 正在 checking 的数。
- **调频接入点**：`investigationQuota(cfg)` 是今天定额的唯一来源，之后可结合 `discoverySkipStreak` 调整。

## 25. 提示词转向与笔记分节（2026-12-16）

- 主对话目标区分两类建议：提醒（缺口、期限）与发现（核对两端原始材料：要求与实现、成果与对外展示、上游变化与用户的用法、新改动与既有约束、承诺与实际状态）。「用户不用动手」不是终点：可能牵涉别的项目或材料时记成线索。唤醒末尾提醒加一句「No action needed can still be a lead」。
- 渠道读变化的内容（提交的 diff、邮件正文、文档新文字），不只报状态；可能牵涉本来源以外的东西时在报告里说明并 `td_lead_add`。`td_channel_upsert` 的设置规则同步：渠道指令要的是变化的内容。
- 其他对话看到的来源表（`renderSourcesContext`）总长上限 `SOURCES_CONTEXT_MAX` = 4000 字符，超出的渠道合成一行「N more sources not listed」。
- 笔记（`host/core/notes.js`）：Markdown，以 `## 名称` 分节。`td_notes_write` 带 `section` 时只替换该节正文（新名追加到末尾，空文本删除该节，名称不分大小写），不带时整体替换；总长仍 ≤ 20000（`writeNotesSectionOp` 在事务里拼好再检查，超长拒绝不改）。工具说明建议保留「Project materials」一节：每个活跃项目的要求、实现、对外展示、上游各在哪，以及关键日期。
- **调频**（同日补充）：`investigationIntervalDays(discoverySkipStreak(events))` = `min(4, 1 + floor(streak / 3))`：发现型条目每连续被跳过 3 条，调查请求间隔多一天，最长 4 天（不会停）；用户点击一条发现型条目即复位为每天。`investigationDecision` 的 `intervalDays` 未到时返回 `resting`。
- **显示位**（同日补充，`selectDisplayEvents`）：按 §19 的顺序选出前 `maxItems` 条；若其中没有发现型、而候选里更靠后有一条，它替换最后一条提醒（`maxItems` 为 1 时不替换）。没有发现型时提醒照常占满所有位置。
