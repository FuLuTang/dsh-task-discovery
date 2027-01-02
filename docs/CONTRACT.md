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
 * @property {string|null} prompt        点击后填进输入框的完整提示词（与 detail 至少给一个）
 * @property {string|null} detail        卡片说明，见 §20
 * @property {'reminder'|'discovery'} [kind]
 * @property {string} [trigger]          为什么现在提，枚举见 §31
 * @property {string} [action]           点开后要做什么
 * @property {string} [urgency]          期限档
 * @property {string} [origin]           首次产生环节
 * @property {string} [downReason]       用户点 👎 后补的原因
 * @property {string} [closeReason]      主对话关闭原因，见 §31
 * @property {number} [linkOpenedAt]     标题链接首次打开的毫秒时间戳
 * @property {boolean} [linkClicked]     旧记录仅知打开过，不补造时间
 * @property {boolean} [sentAfterClick]  已反馈点击后的首次发送
 * @property {{scope:string,workspaceId:string|null}} [clickContext] 仅供本地补反馈
 * @property {{scope:string,workspaceId:string|null}} [downContext] 仅供本地补反馈
 * @property {boolean} pushGlobal
 * @property {string|null} channelId     只有 discovery 可为空
 * @property {string|null} icon          td_event_create 必填，表示条目内容；旧数据或更新后可为 null，空值或认不出的值回退到渠道图标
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
 * @property {'user'|'agent'|'channel'} [setBy] 设置页、主对话或内置对话渠道。旧记录缺省时仍可修改。
 * @property {{base:number, step:number}} [recheck] 非手动、非内部工作区上次核对时的对话数和下次核对所需增量。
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
 * @property {string} id                 'ch_' + 随机串；内置渠道固定为 'conversation' 或 'machine'
 * @property {string} name
 * @property {string} icon               内置图标名或任意 emoji
 * @property {string} instructions       每次唤醒注入的说明
 * @property {string} [howToUse]         给其他所有对话看的一行：这个来源有什么、怎么取（≤300 字符，空白折成一个空格）
 * @property {TdScript[]} scripts
 * @property {string[]|null} tools       工具白名单（DSH 工具名）；null 表示不限制
 * @property {boolean} shell             是否放行 bash
 * @property {string[]} passEnv          需要透传给脚本的环境变量名
 * @property {string[]} writablePaths    额外可写目录（绝对路径）；agent 与脚本都适用
 * @property {{provider:string,model:string,reasoningEffort?:string}|null} model   null 继承配置的渠道模型及强度
 * @property {number} minWakeIntervalMin 普通渠道 0；内置对话渠道忽略此值，取配置 conversationWakeHours
 * @property {boolean} enabled
 * @property {boolean} deleted
 * @property {'conversation'|'machine'|null} builtin
 * @property {string|null} sessionId
 * @property {number|null} lastWakeAt              最近一次轮到的时间，失败计时规则见 §7、§28
 * @property {number|null} [lastNewReportAt]
 * @property {string|null} [briefedSessionId]  最近一次交全貌的渠道对话，见 §27
 * @property {number|null} lastActivityAt
 * @property {number} failStreak
 * @property {TdPendingItem[]} pending
 * @property {unknown} [progress]        仅内置对话渠道：零模型探测的水位线，不经 HTTP 暴露
 * @property {number} createdAt
 */

/** @typedef {object} TdRelay           渠道回合自动回传（§10、§22、§29）
 * @property {string} id
 * @property {string} name
 * @property {string|null} error
 * @property {'plugin'|'user'|'other'} origin
 * @property {boolean} [quiet]
 * @property {string} channelId
 * @property {number} at
 * @property {string} text               自由文本
 * @property {boolean} [urgent]         渠道确认需尽快处理的结构化急件（§29）
 * @property {boolean} [background]     仅作印象与深挖线索，不单独触发主工作段（§29）
 */

/** @typedef {object} TdFeedback        用户操作，攒着等主 Agent
 * @property {number} at
 * @property {'clicked'|'skipped'|'link_click'} kind
 * @property {number} [linkOpenedAt]      标题链接首次打开的毫秒时间戳
 * @property {boolean} [linkClicked]      兼容旧记录
 * @property {boolean} [sent]
 * @property {boolean} [sentOnly]         已反馈过点击，本次只补首次发送结果
 * @property {number} [sent_chars_added]
 * @property {number} [sent_chars_removed]
 * @property {'skip'|'not-interested'} [reason]
 * @property {string} [downReason]
 * @property {boolean} [reasonOnly]       原反馈已投递，本次只补原因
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
 * @property {number[]} [reviewAts]
 * @property {boolean} [openingReviewOwed]
 * @property {boolean} firstDiscoveryDone
 * @property {number|null} mainLastWakeAt   主 Agent 上次被插件唤醒的时间
 * @property {number|null} mainLastActivityAt
 * @property {number|null} mainLastCompactedAt
 * @property {TdCompaction|null} lastCompaction
 * @property {string|null} extraCompactionDay   已使用额外空闲压缩的本地日期 YYYY-MM-DD
 * @property {TdRelay[]} pendingRelays     待投递给主 Agent 的回传（§10、§22）
 * @property {number} pendingRelaysDropped
 * @property {TdFeedback[]} feedbackQueue  待投递给主 Agent 的用户反馈
 * @property {Record<string,{calls:number,inputTokens:number,outputTokens:number,cacheReadTokens:number}>} usage  键为本地日期 'YYYY-MM-DD'，至少保留 30 天
 * @property {number} rev              任何影响前端显示的变更都 +1
 */

/** @typedef {{at:number,target:string,source:'auto'|'manual'|'host',status:'success'|'failed'|'skipped',beforeTokens:number|null,afterTokens:number|null,error:string|null,reason:string|null}} TdCompaction */
/** @typedef {object} TdLogEntry       变更日志
 * @property {number} at
 * @property {'ui'|'main-agent'|'system'} actor
 * @property {'user'|'report'|'feedback'|'discovery'|null} turnSource   actor 为 main-agent 时所在回合的来源
 * @property {'channel'|'workspace'|'config'|'event'|'tombstone'|'notes'|'compaction'} target
 * @property {TdCompaction} [compaction]
 * @property {string} targetId
 * @property {string} action          如 'create' 'update' 'enable' 'disable' 'delete' 'purge'
 * @property {string} summary
 */
```

### 配置（插件自己的存储；键名即 HTTP 里的字段名）

| 键 | 类型 | 默认 |
|---|---|---|
| `enabled` | boolean | `true`（总开关） |
| `mainModel` / `channelModel` | `{provider,model,reasoningEffort?}` 或 `null` | `null`（任一为 null 即「未配置」）；省略强度使用模型默认值 |
| `intensity` | `'frugal'\|'balanced'\|'active'` | `'balanced'` |
| `scriptIntervalMin` | number | 60 |
| `quietWakeHours` | number | 6 |
| `conversationWakeHours` | number | 6 |
| `feedbackWakeHours` | number | 6 |
| `discoveryIntervalDays` | number | 3（0 关闭） |
| `budgetUnits` | number | 13,000,000（每日份量上限） |
| `investigationsPerDay` | number | 1（每日回顾次数，0–2） |
| `idleCompactMin` / `compactMinTokens` | number | 50 / 8000 |
| `userActiveWindowMin` | number | 15 |
| `maxItems` / `listCap` | number | 3 / 6 |
| `scriptConcurrency` / `agentConcurrency` | number | 4 / 2 |
| `guardCalls` / `guardMin` | number | 100 / 40（单回合失控保护） |
| `outputLanguage` | `'auto'\|'zh'\|'en'` | `'auto'` |
| `debug` | boolean | `false`（打开才提供 `/dev/*` 接口） |
| `telemetryLevel` | 1 / 2 / 3 | 关闭 / 基础 / 贡献更多，静默默认见 §31，仅界面可改 |
| `telemetryUserSet` | boolean | 是否手动设置，初始 false，只读 |

强度预设管六个键（`INTENSITY_KEYS` 五个，`INTENSITY_EXTRA_KEYS` 一个）：

| 键 | frugal | balanced | active |
|---|---|---|---|
| `scriptIntervalMin` | 120 | 60 | 30 |
| `quietWakeHours` | 12 | 6 | 3 |
| `conversationWakeHours` | 12 | 6 | 2 |
| `feedbackWakeHours` | 12 | 6 | 2 |
| `discoveryIntervalDays` | 7 | 3 | 1 |
| `investigationsPerDay` | 1 | 1 | 2 |

补丁指定 `intensity` 时写入该档的六个基准值，覆盖补丁里的同名键；单独调整基准不改变所选档位。`budgetUnits` 独立于预设，只在补丁明确给出时改动。旧配置仅有 `budgetDaily` 时按 `round(13000000 × budgetDaily / 300)` 折算；新输入×1、读缓存×0.05、写缓存×1.25（总权重，不再计入新输入）、输出×5，历史日、小时及用途按原始 token 重算，原每日上限不变，按用量时区本地午夜换日。旧存档的 `custom` 按 `balanced` 显示，保留其实际设置。有效间隔见 §29。

## 3. 显示规则（由宿主计算，前端不复制）

输入：会话 id（可空）、配置、TdState、全部 active 事件。

- 主对话失效而冻结时仍可显示和点击，见 §10。
- 会话属于 `excluded` 工作区 → 空。
- 按 §19 顺序取本工作区条目（仅已分类的 `dedicated`）、推送条目、全局条目，去重并截到 `maxItems`。
- 只返回 `status==='active'` 的事件。
- 取列表不记显示。前端确认真实可见后，由宿主按本地自然日记首次显示时间、最近一次记显示的时间和显示过的天数；沿用历史值，不增加 `rev`。调频和唤醒共用该事实。

## 4. HTTP 接口

前缀 `/task-discovery/api`，默认要求登录。请求和响应体都是 JSON（UTF-8）。失败时返回 4xx/5xx 加 `{ error: { code, message } }`。前端用 `new URL('task-discovery/api/...', document.baseURI)` 拼地址，`credentials: 'same-origin'`。

### 前端显示用

| 方法与路径 | 请求 | 响应 |
|---|---|---|
| GET `/items?sessionId=` | | `ItemsResponse` |
| POST `/items/:id/click?sessionId=` | 可选 `{page:'new'或'existing'}`，指点击来源页 | `{ ok: true }`（幂等：仍是墓碑也回 200） |
| POST `/items/:id/skip?sessionId=` | 👎 传 `{reason:'not-interested'}`，× 可不传 | `{ ok: true }`（幂等） |
| POST `/items/:id/reason` | `{reason}`，仅已点 👎 的条目 | `{ok:true}`，见 §31 |
| POST `/items/:id/observe` | `{action,...}`，见 §31 | `{ok:true}` |
| GET `/telemetry/preview` | | `{samples:[{before,after}]}`，见 §31 |
| GET `/stream` | SSE | 事件 `changed`，data 为 `{ rev }`；连上先发一次；每 25 秒发注释行保活 |

```js
/** @typedef {object} ItemsResponse
 * @property {'ok'|'unconfigured'|'error'|'disabled'} state
 * @property {{code:string,message:string}[]} problems   state 为 unconfigured / error 时非空
 * @property {number} rev
 * @property {number} max
 * @property {1|2|3} telemetryLevel
 * @property {{id:string,title:string,prompt:string,detail:string,kind:"reminder"|"discovery",icon:string|null,channelName:string,channelIcon:string|null,verifiedAt:number,scope:"workspace"|"other"|"global",home?:{id:string,name?:string}}[]} items
 */
```

`problems[].code` 取值：`no-main-model`、`no-channel-model`、`model-unavailable`、`sandbox-unavailable`、`preset-failed`、`store-failed`。`message` 是英文兜底文本，前端按 code 取本地化文案。

API 8：`reasoningEffort` 为模型目录给出的非空档位 ID，不设全局枚举。旧配置不迁移；恢复默认时省略字段，不写 `null`。主对话、渠道默认和已启用渠道的独立模型若指定了目录不支持的档位，均报 `model-unavailable`。目录未加载或供应商查询失败时不据此判定不可用。模型选择和会话写回都比较供应商、模型与强度；只改强度也会同步。

### 管理页用

| 方法与路径 | 请求 | 响应 |
|---|---|---|
| GET `/status` | | `StatusResponse` |
| POST `/presence` | 可选 `{timeZone?, uiLocale?}` | `{ ok: true }`，记录在场并更新界面语言快照；同小时语言变化不重复计访问（§29） |
| GET `/config` | | 第 2 节配置表的全部键 |
| PUT `/config` | 部分键 | 更新后的完整配置 |
| GET `/models` | | `{ models: {provider,model,label,reasoningEfforts:string[]}[] }`；档位按供应商顺序，不可调时为 `[]` |
| GET `/workspaces` | | `{ workspaces: {id,path,title,type,description,classified,setBy,internal}[] }`（无来源时 `setBy` 为 null；`internal` 表示内部工作区，固定排除且只读） |
| PUT `/workspaces/:id` | `{type?,description?}` | 返回更新后的项，`setBy` 记为 `user`，设置页显示「手动」。主对话和内置对话渠道仍可更新说明，但不能改动手动类型或清除手动标记。 |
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
 * @property {TdCompaction|null} lastCompaction
 * @property {number|null} mainLastCompactedAt
 * @property {{level:1|2|3|4|5, reason:string, awayDays:number, k:number, preview:object, effective:{scriptIntervalMin:number, channelCheckHours:number, reviewEveryDays:number, discoveryEveryDays:number, mainWakeHours:number, reviewEveryHours:number, discoveryEveryHours:number, scriptIntervalRangeMin:[number,number], channelPendingRangeHours:[number,number], channelQuietRangeHours:[number,number], paceMultiplier:number}}} pace 只读（§29）；preview.frugal / balanced / active 分别为清空手调后同一状态下的 effective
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
- 墓碑不会回到 `active`。用户未操作的条目被模型、锚点、工作区移除或重建清空时，在关闭事务内物理删除；仅曝光不算操作。点击、×、👎、管理页主动关闭或曾打开标题链接的，从 `statusAt` 起留 14×24 小时供补选原因、分类统计和复推判断，到期后首次事务或加载时按日期物理删除。自动及手动清理均同步移除该条目的待发反馈，不改已交付的笔记。活动条目不受此期限影响。
- 本地有效结局 `eventOutcome` 按 `sent`（点击后发送）> `link_opened`（打开过标题链接）> 原 `status`。主对话查询在前两档另带 `outcome`；后续跳过或失效仍记录实际动作与原因，不覆盖较高档。按动作统计的字段和日包关闭分类不改。
- 进入墓碑状态时同时从所有列表移除，`rev` +1。点击和 × 另外往 `feedbackQueue` 追加一条。
- 没有过期，没有相似度判断。

建事件：
1. 有锚点且同 `externalId` 已有 active 事件 → 不新建，把传入的字段更新到那一条（保留它所在的列表和位置），返回 `{ event, updated: true }`。
2. 目标列表已满 `listCap` → 拒绝，原因码 `list-full`，附当前列表。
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
 * @property {() => Promise<{provider:string,model:string,label:string,reasoningEfforts:string[]}[]>} listModels
 * @property {(sel:{provider:string,model:string,reasoningEffort?:string}) => boolean} isModelAvailable
 * @property {() => Promise<{sessionId:string}>} ensureMain     建主工作区目录、登记工作区、建主会话（已有则直接返回）
 * @property {() => {exists:boolean, live:boolean, idle:boolean, lastUserMessageAt:number|null}} mainStatus
 * @property {(channelId:string) => {sessionId:string|null, live:boolean, idle:boolean}} channelStatus
 * @property {(channelId:string, input:ChannelWakeInput) => Promise<WakeResult>} wakeChannel
 * @property {(input:MainWakeInput) => Promise<WakeResult>} deliverToMain
 * @property {(target:'main'|string) => Promise<{ok:boolean, compacted:boolean}>} compact
 * @property {(target:'main'|string) => number|null} contextTokens   当前上下文占用，取不到为 null
 */

/** @typedef {object} ChannelWakeInput
 * @property {'pending'|'quiet'|'no-script'|'overview'} reason
 * @property {import('./core/types.js').TdPendingItem[]} pending
 * @property {{externalId:string,url:string|null,title:string}[]} anchors   该渠道在用的锚点
 * @property {AbortSignal} [signal]
 */

/** @typedef {object} MainWakeInput
 * @property {'feedback'|'discovery'|'review'} source
 * @property {object} wakeContext         host/core/wake.js 生成的结构化数据（反馈、反馈涉及的工作区列表、丢弃计数；列表和渠道在常驻上下文里）
 * @property {object} [review]           source 为 review 时的线索、渠道、分类反馈与 opening 标志（§24、§27）
 * @property {boolean} firstDiscovery     source 为 discovery 且是首次时为 true
 * @property {object} [kickoff]           开始配置：{mode, channels, relays, dropped, afterFreeze}，同时带 ignoreDailyCap、onSent
 * @property {AbortSignal} [signal]
 */
```

约定：
- `wakeChannel` / `deliverToMain` 各跑一个回合并等它结束。渠道正文由运行时自动回传（§10、§22），不需要调用工具提交。主 Agent 的工具直接调用 `host/ops.js`。
- 用量由 agent 运行时在回合进行中记入库（只记插件发起的回合和压缩）；失控保护也由它执行，触发时 `stopped: 'guard'`。目标正忙时不排队，返回 `stopped: 'busy'`。
- `deliverToMain` 成功才移除本次汇报和反馈、写 `mainLastWakeAt`。`wakeChannel` 成功或 `guard` 时移除本批 `pending`、写 `lastWakeAt`；普通失败累加 `failStreak`、保留内容，已调用模型或调用数未知也写 `lastWakeAt`，零调用失败、`busy` 或额度跳过不写。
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
- 队列上限：`pendingRelays` 256、`feedbackQueue` 100，超出丢最旧并计数。主段按约 32,000 字符拆分报告，成功后只清掉已交付的。
- `problems[].code` 另有 `sandbox-partial`：沙箱强制程度不完整的提示，不改变 `state`。`state` 为 `ok` 时 `problems` 也可能非空。
- `GET /channels` 每项另有 `warnings: {code, message}[]`。目前只有 `writable-paths-ignored-by-scripts`。
- `GET /channels` 每项按本渠道曲线给出探测分钟 `effectiveScriptMin`、有待办时冷却小时 `effectivePendingHours`、无待办自查小时 `effectiveQuietHours`。`effectiveWakeHours` 按当前待办选择后二者之一，内置渠道只取有变化的间隔。不适用为 `null`，均未叠加当日份量软配速。
- `POST /run` 返回 `{ started: true }` 或 `{ started: false, reason }`。
- 脚本 `timeoutSec` 上限 600。
- 内置对话渠道默认 `tools: []`（只有插件提供的读会话工具、`td_gap_list`、`td_gap_note`、`td_lead_add` 与 `td_nothing_new`）。`tools: null` 表示不限制。
- 新装和升级都会补齐内置渠道，可停用、不可删除。内置「本机环境」（`machine`）初始无脚本，只有脚本发现待处理变化时才自动唤醒，向主对话报告新增的工具与信息来源，由主对话判断是否建渠道。它不交初次或恢复后的全貌，不做静默自查，仍可手动唤醒。配置和渠道发现请求都带 `DISCOVERY_REACH`，仅在本机环境已启用且没有脚本时提醒主对话为它写脚本。
- 主 Agent 的配置工具在不是用户发起的回合里拒绝修改 `budgetUnits`、`guardCalls`、`guardMin`、`intensity`、`investigationsPerDay`、`debug`。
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
  - 可传 `{uiLocale}`，创建工作区和对话前先保存当前界面语言；新主对话按输出语言命名（中文为「主对话」）；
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
  - 渠道给出最终回答就回传，包括用户手动发起的回合。按时间顺序取最近四条消息，逐条标注 `User`（用户本人）、`Main agent`（主对话提问）、`Plugin`（自动提示）、`Channel`（渠道最终回答），不含中间步骤、思考和工具调用。
  - 没有最终回答不回传。`td_channel_ask` 通过工具返回答案，不另发报告；等待超时后才完成的回答按普通报告处理。
  - 除首配时可直接投递外，报告进入 `pendingRelays` 等调度。静默 `td_nothing_new` 优先于急件 `td_mark_urgent`，急件优先于背景 `td_mark_background`。
- 停用渠道：插件的 `agent/pre-step` 对该对话返回 `reject`，在任何模型调用之前拦住。
- 事件标题的文内链接目标有两种：`http(s)://…`，以及 `dsh://session/<sessionId>`（sessionId 只能含 `[A-Za-z0-9_-]`，最长 128 个字符），后者打开对应的 DSH 对话（只能定位到对话，不能定位到消息）。其他 scheme 按原文显示。宿主不检查该对话是否存在。解析函数为 `host/core/events.js` 的 `parseTitleLinks` 和 `dshSessionOf`。
- 提示词审查后的补充：
  - 新增只读工具 `td_tools_list({query?, group?})`：列出可写进渠道白名单的工具（取自主对话可见的工具集，排除 `td_` 工具），按 MCP 服务器（`mcp:<server>`）或名称前缀分组，每个工具附一句描述，最多返回 120 个。
  - `td_channel_upsert` 的结果在白名单里有不存在的名字时带 `unknownTools: string[]`。`enabled: false` 新建的渠道不当场建对话。
  - `td_channel_delete` 和 `td_channel_ask` 的参数名统一为 `id`，仍兼容 `channelId`。
  - `kickoffPending` 可带 `afterFreeze: true`（新建时已有过主对话）；此时开始配置消息开头会说明冻结期间脚本没跑、也没有唤醒任何渠道。
  - 回传标签为英文，消息正文保留原语言；通知摘要本地化。
- 第四轮已删除 `isOwnerMessage` / `isUserTypedMessage` 里的 `td-wake-` 判定，以及跟踪器的 `rpcId` 路径。

### 10.x `GET /items` 的 `scope`（2026-12-05）
每条 item 新增 `scope: 'workspace' | 'global'`：该条在当前会话所在工作区里来自它自己的列表（`workspace`，仅专属工作区）还是全局列表（`global`）。没有会话 id 时一律 `global`。

## 11. 第五轮修订（规格见 `docs/REVISION-5.md`）

- 主预设 `task-discovery-main` 增加插件 `@deepseek-ai/dsh-tool-schedule`，提供 `schedule_create`、`schedule_list`、`schedule_view`、`schedule_edit` 四个工具；渠道预设不加。`package.json` 中对应的可选 peer 依赖使用 `*`，由 `engines.dsh`（`>=0.2.3-alpha.3 <1.0.0-0`）统一声明支持从 0.2.3-alpha.3 起的所有 DSH 0.x 版本，包括预发布版。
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

- 开始配置之后立即跑一轮脚本：`runKickoff` 这一轮跑完（或花过调用后被中止）就调 `roundSoon()`。没有轮次在跑就立即 `startRound({manual:false})`；正在跑就记一个 `roundAgain` 标记，等那一轮结束后再跑一轮。这样配置期间试跑得到的待处理条目，以及新建的渠道，不必等到下一个整点轮次。唤醒仍走 §28 的统一队列，当日额度规则照常生效。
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
- `td_channel_run_scripts` 的试跑请求在队列里等空位，不必等待报告；报告会自行插入正在运行的主对话。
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

- `td_event_create` 的 `icon` 在工具声明中必填，表示条目讲的是什么；`td_channel_upsert` 的 `icon` 表示来源渠道，另行显示。图标支持内置名称、单个 emoji 和 `brand:<slug>`，名称列表见工具说明。`td_event_update` 不传 `icon` 时保留原值，传 `null` 则清除条目图标，显示时仍可回退到渠道图标。

### 许可

Twemoji 为 CC BY 4.0，必须署名；Simple Icons 为 CC0 1.0。见 `THIRD_PARTY_NOTICES.md`；管理页底部有一行署名。发布包要包含 `assets/` 和 `THIRD_PARTY_NOTICES.md`。

- 主对话创建时自动置顶：`doCreateMain`（首次「创建主对话并开始」和重新创建）在改名之后调用 `workspaceRegistry.pinSession(sid)` 一次，和删除渠道时调用 archiveSession 用的是同一个服务（DSH 的 workspace-controller 的 pinSession 也是调这个）。失败或服务不可用时只记一条 warn，不影响创建流程。之后用户取消置顶，插件不会改回去，启动时也不检查。渠道对话不置顶。
- 渠道回传的篇幅：提示词要求回传带上内容本身（谁说了什么、要求、条件、数字、原文摘录、链接和 ID），篇幅随内容而定，不为节省 token 压短。沿用已有的上限，不另加新上限：回传中每条消息 RELAY_TEXT_MAX = 16,000 字符（relay.js，超出部分截断，并注明全文在渠道对话里）；td_channel_ask 的回答 TOOL_RESULT_MAX = 24,000 字符；主对话的一条回传消息合并上限 RELAY_BATCH_CHARS = 32,000。这几个上限同时写进了渠道提示词，让渠道知道多长会被截断。理由：16k 字符约合 4–5k token，足够放下几封邮件或一份文档的关键段落；再长通常就是原文照搬，应该交给 td_channel_ask 按需追问。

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
- 插件明确指定的输出语言优先。`auto` 先读 DSH 的显式 `locale.preference`，没有则用最近一次创建或在场同步保存的 `state.uiLocale`，再回落英文。客户端取 `ctx.locale.getSnapshot().active`，每次在场同步发现变化就更新快照；缺少该字段的旧请求不清空快照。取主语言子标签（`pt-BR` → `pt`、`ja_JP` → `ja`，大小写不敏感），不支持时用英文。不自动改已有工作区和对话标题。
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
- `compactionDecision` 用消息长度与可用窗口判断 `too-small` 和 `below-ratio`，窗口未知时仅跳过比例判断。
- 压缩阈值只按对话消息计算：比例为 `messageTokens / (contextWindow - systemTokens - toolsTokens)`，绝对阈值 `compactMinTokens` 也只比较 `messageTokens`。优先从 DSH tokenMeter 取得分项；分项取不到时回退整段上下文口径。窗口未知时仍按已有规则只判断绝对阈值。
- 分项长度与窗口优先取自 DSH tokenMeter 的上下文压力信息，通过 `agents.contextInfo(target)` 读取；不可用的分项按上一条回退规则处理。
- 插件仅在主对话已加载、空闲满设定时长（默认 50 分钟）、距上次活动不足一小时且预计缓存失效前不会再唤醒时检查自动压缩。渠道对话仍走 DSH 自动压缩。
- 每日份量用完后，主对话仍可由空闲心跳额外压缩一次，其他条件不变。按压缩开始时的本地自然日占用该次机会，实际用量按份量记账并保存 `extraCompactionDay`，调用抛错也占用该次，条件不满足、没有可压范围或服务不可用不占用。重启不重置，其他任务不借用该次。
- `GET /status` 返回最近一条 `lastCompaction` 和主对话最近成功时间 `mainLastCompactedAt`（毫秒，无记录为 null）。日志 `target:compaction`、`targetId:main` 或渠道 ID、`action:success/failed/skipped`，附同形 `compaction`，更新 rev。插件空闲检查为 auto，插件手动或宿主带命令 ID 为 manual，其他宿主压缩为 host。宿主按 start/end 记，插件自己调用只按最终结果记一次。压前为最近请求压力，压后为 `tokenMeter.measure(session).totalTokens` 估算，未知为 null；失败只记错误首行最多 160 字。空闲检查不达 token、比例、额度条件分别记 too-small、below-ratio、daily-limit；无范围记 no-range。连续相同跳过合并；等待空闲或新活动不覆盖结果。手动忙或不在内存记 busy、not-live。
- 自动唤醒和投递报告前都不再例行压缩，急件不等压缩。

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
  - `td_event_create` 和 `td_event_update` 共用写法规则及三个参数说明，见 §20；创建时还提醒尽可能复核原条目或其他来源。
  - `td_channel_upsert` 的说明里有一份清单「Setting up a channel:」（一个来源一个渠道；配齐它需要的工具；脚本要能发现变化；改完要试跑）。enabled 参数写明「用户切换过的渠道只在用户要求时才改」。
  - `td_cli_allow`、`td_notes_write` 的说明各自写全自己的规则。
  - 脚本被拦后怎么处理（每次只通知一次、由你决定放行还是改脚本），写在 script-blocked 通知开头（`SCRIPT_BLOCKED_LEAD`），只在触发时出现。
  - 渠道 agent：「回答要引用来源并说明读取时间」移到提问消息（renderChannelAskMessage）里；「被拒的命令可以在报告里请主 agent 放行」本来就写在拒绝提示里，所以从渠道 role 段删掉。
  - 字符数（实测）：主 role 9,290 → 5,727；渠道 role 3,151 → 2,826；td_ 工具定义合计 19,619 → 20,266。净减约 3,200 字符。
- **宿主检查**（`host/core/reminders.js`）：不拦截，只在检查触发时，往工具结果里加 `reminders`（字符串数组）和 `remindersNote`（"Saved as written; these are reminders, not errors. Change it if you agree."），不触发就没有这两个字段。只剩两条：
  - `td_channel_upsert`：tools 为 null；howToUse 为空（内置渠道除外）。
  - `td_cli_allow`：规则能匹配 `STATE_CHANGING_SAMPLES` 里任一会改状态的样例命令（git push、rm、curl -X POST、gh pr merge 等）。
  - 2026-12-10 删掉的检查（规则已写在工具说明里，只靠提示词管）：建议的相对日期词（8 种语言逐词匹配，误判「说明日期」「明日方舟」、德法 hier 互撞）、标题没链接或链接全指向插件自己的对话、prompt 没有来源或日期、标题不是输出语言的文字；渠道新建没有 instructions、脚本文件不存在、改完提醒试跑；run_scripts 条目没带 url；notes 接近上限或大幅缩水。`td_notes_write` 只返回 `saved (N chars)`，超过 20000 字符照旧报错。
- **按轮次来源硬拒绝**（`deps.isUserTurn()`：当前轮次里有用户亲自发的消息）：
  - `td_channel_upsert` 要改一个 enabledBy 为 user 的渠道的开关（新值和当前值不同）时：在插件发起的轮次里直接报错，什么都不改；在用户发起的轮次里照做。
  - `td_channel_delete`：在插件发起的轮次里直接报错，什么都不删；在用户发起的轮次里照做。参数只认 `id`（不再接受 `channelId` 别名；`td_channel_ask` 同样）。
- **`td_tools_list` 的来源**：改成合并全局注册表（`tools.getAll()`）和主对话自身视图（`tools.getAll(mainAgent)`），按名字去重。这样以后收窄主对话的工具集时，它仍能列出渠道可以用的全部工具；没有主对话时也能列。
- **唤醒时的短提醒**（`SUGGESTION_REMINDER`）：反馈、找新渠道、配置、回顾以及带渠道报告的通知末尾，提醒卡片写给做决定的人、提示词写给助手，以及标题和时间写法（§20）。只有 script-blocked 的通知不加。

## 18. 其他对话也知道接了哪些来源：howToUse（2026-12-10）

- 渠道新增字段 `howToUse`（一行，≤300 字符）：这个来源有什么、用什么命令、工具或路径去取。主对话在 `td_channel_upsert` 里写（参数说明和「Setting up a channel」清单各有一句），管理页的渠道编辑器也能改（内置渠道不显示）。
- 全局上下文 `task-discovery:sources`（order 230，`interpolate: false`，`required: true`：部署关掉可选运行时上下文时也保留）：注册在插件自己的 ctx 上，所以每个对话都有；内容是启用中、未删除、非内置且 howToUse 不为空的渠道，一行一个 `- 名字: howToUse`，前面一句说明。插件自己的主对话和渠道对话里为空（它们用 td_channel_list）。没有任何一条时为空，不占位置。渠道少变，文本稳定，不会频繁重发。
- 没填 howToUse 的提醒用用户原话 `提醒：该渠道未填充[howToUse]字段`（`HOW_TO_USE_REMINDER`），出现在：`td_channel_list` 的每行末尾、`td_channel_list` 带 id 时的 `reminder` 字段、`td_channel_upsert` 的 `reminders`、渠道报告回传里该渠道的第一份报告之后（每条通知每个渠道一次）。内置渠道不提醒。
- `systemPrompt` 加入启动时检查的必需服务。

## 19. 推送到所有工作区：pushGlobal（2026-12-11）

- **工作区核对**：首次同步、旧数据缺字段、首次配置分类时，以注册表 `sessionIds` 扣除插件主对话及渠道会话后的数量为起点，`step` 初始为 2。净增达到门槛，只向内置对话渠道下一次原有唤醒附上工作区和实际净增数，不单独唤醒。成功核对后以本次所见数量为起点；类型、说明都没改时门槛翻倍（无上限），实际改动任一项则重置为 2。手动及内部工作区不参与。
- **列表目标**：主对话的 `td_event_create`、`td_event_update`、`td_list_set` 指定 `scope` 时只接受 `global` 或已分类的专用工作区。通用、未分类和排除工作区都不展示自己的列表，不能作为目标。没有对应专用工作区时用 `global`。更新不传 `scope` 保持原位，传入不同的有效目标时与编辑一起移到目标末尾，超容量则整体拒绝。唤醒与回顾列出旧的不可见列表及条目，不自动迁移。有对应用户对话时标题链接到该对话，即使在同一工作区；不链接插件的主对话或渠道对话。
- **字段**：事件新增 `pushGlobal: boolean`（默认 false；旧数据没有这个键，按 false 处理）。只对工作区列表里的条目有意义；全局列表里的条目上写了也照存，显示时不看，不报错也不提醒。条目被 `td_list_set` 移到别的列表后字段跟着走。
- **主 Agent 工具**：`td_event_create`、`td_event_update` 各加参数 `pushGlobal`（布尔）。说明写：只对工作区条目有效；为 true 时这条也显示在其他所有工作区（excluded 除外）；在别的工作区点它，会在条目所在工作区新开一个对话并预填 prompt，标题里链到的对话作为引用带过去；只用于超出本工作区也重要的事（期限临近、不处理会有后果），不要滥用。带锚点的 `td_event_create` 命中已有条目时，没给 `pushGlobal` 就保留原值。`td_list_get`、`td_event_search` 的事件视图在为 true 时显示 `pushGlobal: true`，false 不显示。不加任何检查或 reminders。
- **显示规则**（`selectDisplayEvents`，取代第 3 节的顺序）：会话所在工作区是 excluded 时什么都不显示；否则依次取 ① 本工作区列表（仅 dedicated 且已分类）② 推送条目：所有工作区列表里 `pushGlobal` 为 true 的活跃条目，工作区按 `lists.workspaces` 的顺序（同步自 DSH 工作区列表的顺序），每个列表内按列表顺序 ③ 全局列表。同一条不重复，总数到 `maxItems` 为止。②里包含本工作区自己的推送条目：本工作区是 general 或未分类时它的列表不显示，它的推送条目仍经②出现；已在①出现的不会再出现。条目所在工作区本身是 excluded 时，它的推送条目照样出现在别的工作区。
- **`GET /items` 的 `scope`**（取代 10.x）：按条目当前所在的列表算——全局列表为 `'global'`；会话所在工作区的列表为 `'workspace'`（包括经②出现的本工作区推送条目）；其他工作区为 `'other'`，并附 `home: { id, name }`（`name` 是 DSH 工作区标题，来自 `listWorkspaces` 钩子；拿不到时只有 `id`，前端显示「另一个工作区」）。没有会话 id 时，工作区条目都是 `'other'`。
- **新路由 `POST /workspaces/:id/sessions` → `{ sessionId }`**：在该 DSH 工作区新建一个普通对话（`sessionController.create({ workspaceId })`，不带 `agentPreset`，由 DSH 用默认预设）。工作区不在 `listWorkspaces` 里回 404 `unknown-workspace`；宿主没有 `createSession` 钩子回 501。按工作区而不是按条目：Client 在提示词落进新对话之后才上报点击，建会话时条目还在列表里，但路由本身只需要工作区 id。
- **点击 `'other'` 条目**：先把条目在界面上隐藏，再请宿主在 `home.id` 新建对话，用 `openWithDraft` 打开并预填；只有提示词确实落进了某个输入框，才上报点击（`markClicked`，宿主把它变成墓碑），失败则让条目重新显示：prompt 写入文本，再把标题里所有 `dsh://session/<id>` 链接（按出现顺序、同一对话只取一次、最多 3 个，DSH 一条消息最多引用 3 个对话）转成的 `@[链接文字](dsh-session:<base64url>)` 用输入框的 `addReferences` 插成会话引用芯片（不写进文本）；标题没有对话链接就只填 prompt。编码与 `@deepseek-ai/dsh-session-reference` 一致：`base64url(UTF-8(JSON.stringify(sessionId)))`，无填充；链接文字里的 `\` 和 `]` 前加 `\`。发送后 DSH 把被引用对话的只读快照带给新对话。新建或打开失败时在当前输入框下提示（`dock.newSessionFailed` / `dock.openSessionFailed`）。失败时不上报点击，条目恢复显示，可以再点。`'workspace'`、`'global'` 条目的点击不变。纯函数在 `client/src/dock/other-workspace.js`。
- **详情卡片**（`'other'` 条目）：胶囊显示「来自 · <工作区名>」；标题里有对话链接时，说明下面一排小胶囊按钮，每个链接一个「打开 <链接文字>」（打开那个对话并预填 prompt，不带引用），按上面的规则，成功后才 `markClicked`。没有说明小字，也没有「在当前对话做」（2026-12-17 用户决定删除：这种条目属于它自己的工作区，直接点就去那里；要在别处做，用户自己复制提示词）。列表里的淡化与全局条目相同（`data-scope='other'`）。

## 20. 条目三个文字字段：title、detail、prompt（2026-12-11）

- `title`：列表和卡片共用的一行标题，开头写要做的事，必要时说清查到了什么或做了有什么用。时间尽量放到详情，只有时间本身是关键时才放在标题末尾。卡片上一周以内写星期几，更远写具体日期，不用今天、明天、昨天等相对说法。提示词建议中文 8–25 字或其他语言相近宽度，已有的词可链接到事实出处。硬上限为可见 200 字符、含链接 2000 字符。
- `detail`（可为 null）：给人看的卡片说明，用一两句补充标题没说的事：为何现在值得做、有什么影响或不做会卡在哪、哪些不确定性会影响选择。来源渠道和核实日期由界面显示。上限 2000 字符。
- `prompt`（可为 null）：以用户口吻写给没看过上下文的 Agent，写清诉求、必要事实、精确出处、id、路径、时间、核实日期和操作限制。上限 8000 字符，点击才填进输入框。
- 两者至少一个不为空（空白算空）；存储按原样，不互相写回。只在 `toItemView`（`GET /items`）里互相补位：`prompt = prompt ?? detail`，`detail = detail ?? prompt`。客户端卡片显示 `detail`，点击用 `prompt`。旧条目没有 detail，卡片照旧显示 prompt。
- 工具：`td_event_create` / `td_event_update` 加 `detail`；`prompt` 和 `detail` 在 schema 里都不必填，但参数说明不提可以省略或回退，免得模型偷懒只写一个；数据层仍接受 null（两者都空则拒绝）。事件视图在有值时列出 `detail`，搜索也匹配 `detail`。
- 预览布局加了一条「来自其他工作区」的样例（第三条），带自己的 detail，有可链接的对话时标题带一个对话链接，用来检查 §19 的卡片样式。

（§19 补充，2026-12-15）新开对话的草稿：先 `setDraft` 写入提示词，再用输入框的 `addReferences` 把标题里的对话链接插成会话引用芯片（形状同 `@` 选中对话：`source:'reference'`、`appearance:'session'`、`ref`/`clipboardText` 为 `@[label](dsh-session:…)`），不再把 mention 原文写进文本。已在 0.3.0-rc.2 的浏览器里实测：点击后在所属工作区新开对话，提示词和引用芯片都已填好。

## 21. 线索池（lead pool）数据层（2026-12-16；0.3 定稿时改写）

线索是一张便条：「用户自己不太会去查、但答案可能改变下一步的问题」，加上该去哪看。已知任务做完没有，留给提醒和笔记。渠道和主对话都能放；主对话弄清后关闭并留下结论，避免重复查。本节定数据层（`host/core/leads.js`、`store`、`ops`）。

- **数据形状** `TdLead`：`id`（`ld_` + 12 位，由调用方的 `newId('ld')` 生成）、`question`（去首尾空白后 1–300 字符）、`why`（0–600）、`where`（去哪看，自由文本，0–1200）、`notBefore`（`'YYYY-MM-DD'|null`，到那天之前不值得再看）、`from`（`{kind:'channel', channelId}` 或 `{kind:'main'}`）、`createdAt`、`status`（`open | closed`）、`statusAt`、`outcome`（`told | noted | nothing | dropped | null`）、`conclusion`（`string|null`，关闭时必填，超过 4000 字符的部分截掉并标注 `[… truncated: N more characters]`）、`eventId`（`string|null`，由它产生的建议条目 id，可后补）。字段超长或日期不存在一律拒绝（`invalid-input`），只有 `conclusion` 截断。
- **关闭**：只有 `open → closed`，必须给 `outcome`（told = 查到了并已告诉用户；noted = 属实但不值得打扰，记进笔记；nothing = 没事；dropped = 不再值得查）和 `conclusion`。已关闭的再关返回 `{ok:false, code:'not-open'}`；不存在返回 `not-found`。
- **容量**：`open` 最多 30 条；满了新增被拒，返回 `{ok:false, code:'list-full', list:[{id, question}]}`。已关闭的只保留最近 200 条（按 `statusAt`），更早的在下一次写线索池时裁掉，不单独写日志。
- **操作**（`host/ops.js`，日志 `target:'lead'`，新增为 `create`，关闭为 `close`，补 eventId 为 `update`）：`addLeadOp({input, newId})`、`closeLeadOp({id, outcome, conclusion})`、`setLeadEventOp({id, eventId})`（事件必须存在，否则 `not-found`）；读取 `store.listLeads()`（按创建顺序）、`store.getLead(id)`；事务内 `tx.leads()` / `tx.getLead(id)` / `tx.setLeads(list)`。
- **持久化**：整个池存成 `store/leads.json`（数组），不进 `state.json`；写入顺序在 events、channels 之后、config 之前。没有此文件等同空池；文件损坏或含未知状态时旁存 `leads.json.corrupt-<时间>`，store 进只读（同 events）。
- **变更通知**：线索变化不 bump `state.rev`（SSE 因此不推）；`StoreChange.leads` 带上新增、改变和被裁掉的线索 id。

## 22. 渠道声明「无新内容」：td_nothing_new；预算用完时报告留在队列（2026-12-16）

- 每个渠道对话都注册 `td_nothing_new`（无参数，算渠道自己的工具，不受 tools 白名单限制）。渠道在本回合没有主对话需要知道的新内容时调用；只要有新内容（哪怕用户不用动手）就照常写报告、不调用。没有进行中的回合时工具报错。
- 新增 `td_mark_background`（无参数，渠道自己的工具，不受 tools 白名单限制）。渠道可标记值得记住、但目前不需用户行动的内容；成功时本回合 relay 写 `background: true`。它只作为主对话的印象与深挖线索，不单独触发工作段，随下次其他普通工作或回顾一起交付；同批急件优先处理。无进行中的渠道回合时工具报错。
- 标记存在 relay 收集器该会话当前回合的缓冲里，回合结束随缓冲删除；只有回合号一致且正常结束时 relay 才带 `nothingNew`。`quiet = guardStopped || nothingNew`，写进 relay 记录（`TdRelay.quiet`），排队后再投仍然静默：`inject`，不唤醒主对话。
- 不是 `nothingNew`、正文非空、也不是 script-blocked 通知的 relay，在投递时记下 `channel.lastNewReportAt = relay.at`（静默写，不 bump rev），供每日回顾显示「上次报出新东西」。
- 预算用完时，会唤醒主对话的报告不再 `inject`，而是进持久队列 `pendingRelays`；`flushPendingRelays` 在预算用完时只投 quiet 批次，其余留队（一条都投不出时返回 `held`），丢弃条数的通知随第一条会唤醒的消息一起发。预算恢复后下一次心跳 flush。
- 调度（同日）：配置请求在首次模型调用前失败时，心跳 15 分钟内不重发（用户点击不受限）；配置请求发出时（`onSent`）就取走它带的报告，轮内新报告直达，没跑成则放回队首；被失控保护停掉的渠道回合按已投递处理（推进 `lastWakeAt`、清 pending），`failStreak` 仍加 1。

## 23. 条目形状：kind；按类型的反馈统计（2026-12-16；0.3 定稿时改写）

- `TdEvent` 新增可选字段 `kind: 'reminder' | 'discovery'`，旧数据没有时按 `reminder`：提醒是要做或要跟进的事；发现是用户自己不会去看、但知道了会改变下一步做法的事，读过材料确认，不是猜的。`eventKind(e)` 统一读取。
  - 在 `td_event_create` / `td_event_update` 都能写，同锚点更新时没传就保留。事件视图只在 discovery 时列出。`GET /items` 的每个条目一律带 `kind`。界面上两种条目长得一样，只在说明卡底部给发现型多一个「发现」。0.3 开发中的 `shortTitle` 和卡片按钮文字 `actionLabel` 已删除。
- `channelId` 可为 null，仅限 `kind: 'discovery'`；提醒仍要求非空字符串。null 渠道：`toItemView` 的 `channelName` 为空串、`channelIcon` 为 null；渠道删除合并、锚点对账只按 id 匹配，不受影响。
- `td_event_create` 新参数 `leadId`：创建或同锚点更新成功后用 `setLeadEventOp` 回填线索的 `eventId`。回填失败不回滚、不抛错，结果带 `leadLink: {leadId, linked:false, error}`。
- 写法：一事一条，标题与说明用日期或星期代替相对时间；情况有变时，为第一次看到的人重写标题和说明，同步更新提示词（§20）。`pushGlobal` 也适用于值得在每个工作区看到的发现。
- 按类型的反馈数字：`kindStats(events, now, 14)` 从事件本身统计。`shown` = `firstShownAt` 在窗口内；`clicked` / `skipped` / `notInterested` = `statusAt` 在窗口内的对应墓碑。`renderWakeNotice` 在有发现型数字非零时渲染「By kind, last 14 days」两行；每日回顾一律带这两行；常驻上下文不含。
- `discoverySkipStreak(events)`：发现型按 `statusAt` 从新到旧数连续 skipped（含不感兴趣），遇 clicked 停；其他结束方式不计也不打断。保留作发现反馈统计，不参与回顾调频或到期计算。
- 显示顺序：`selectDisplayEvents` 保持 §19 的严格优先级，不为发现型预留位置。

## 24. 线索工具与每日回顾（2026-12-16；0.3 定稿时改写）

- 主对话想弄清一件事时，问持有材料的渠道（`td_channel_ask`，涉及几个问几个，可同时问），自己比对下结论；材料不在任何渠道里时自己看（主对话工具集不收窄），反复要用的就建成渠道。没有任何「创建子代理」的工具。
- **线索工具**：主对话有 `td_lead_add`（question、why、where、notBefore；from main）、`td_lead_list`（status `open`（默认）/ `closed` / `all`，可加 `query` 匹配 question、why、where、conclusion；每条给 id、status、question、why、where、notBefore、到期前的 `notYet`、from、added，关闭的带 closed 时间、outcome、conclusion 前 300 字、eventId）、`td_lead_close`（id、outcome、conclusion）。每个渠道对话注册 `td_lead_add`（渠道自己的工具，不受白名单限制，from 为该渠道）。池满时不报错，返回 `{added:false, openLeads, next}`。
- **配置**：沿用 `investigationsPerDay`（0–2，默认 1），含义为每日常规回顾次数上限；随强度档位（frugal 1 / balanced 1 / active 2，在 `INTENSITY_EXTRA_KEYS`），单独修改不改变档位；属于用户专属配置（`USER_ONLY_CONFIG_KEYS`）。
- **每日回顾**：心跳按各任务自己的到期点处理；回顾到期由 §29 的 R 间隔和 `investigationsPerDay` 每日配额共同约束，不再使用发现型连续跳过阶梯休息。到期回顾可独立开启主对话工作段，并与该段报告合并；回顾不因主对话普通间隔 M 取整而延后或翻倍。只有回顾成功完成才记完成并更新下一次回顾时间；失败或未完成时保留回顾待办及其原到期状态，之后重试。0 关闭回顾；工作段仍受忙碌、用户直接交互和用量限制。
- **回顾消息**：先是目标和理由（`REVIEW_GOAL`）。回顾也要找出并阅读规定工作该怎么做、却从未与实际成果对照过的材料，核对成果是否符合要求，即使材料没有变化，也从未出现在笔记或报告里。随后是数据：开着的线索（id、问题、放了多久、是否还没到时候）；每个渠道（名称、是否启用、`lastNewReportAt`、`lastWakeAt`、脚本上次运行时间与失败的脚本）；按类型的反馈统计。末尾是 `SUGGESTION_REMINDER`。

## 25. 提示词与笔记分节（2026-12-16；0.3 定稿时改写）

- 主对话目标：了解用户（在忙什么、在意什么、和谁有关、材料在哪），有意识地在工作中形成并记在笔记里；建议分提醒与发现两类，发现的定义见 §23，不列固定的对照类型。「用户不用动手」不是终点：可能牵涉用户别的事时记成线索。
- 读内容主要交给渠道（读得便宜、原始内容不占主对话），所以主对话对一个来源的了解主要来自报告和回答；需要复核原件时主对话可以自己直接看。
- 渠道读变化的内容（消息的正文、文档的新内容、一次改动的内容），不只报状态；可能牵涉本来源以外的东西时在报告里说明并 `td_lead_add`。`td_channel_upsert` 的设置规则同步，并要求渠道指令写上渠道判断「什么对用户要紧」所需要知道的关于用户的事，情况变了就更新。内置对话渠道：用户想从某处取东西但本机读不到，记为缺口（§30）。渠道的「安静唤醒」消息说明脚本可能瞎了，要用脚本以外的办法核对来源。
- **预算不告诉模型**：系统提示词、常驻上下文、渠道唤醒与提问消息、工具说明里都不出现剩余额度或「计入预算」。每日上限只拦新的自动回合；在途回合越额时继续记账，不注入收尾通知、不取消、不缩减工具集。独立的单回合失控保护（`guardCalls`、`guardMin`）仍可取消该回合。`td_channel_run_scripts` 请求的新唤醒被拦下时，工具结果照常说明原因。
- 其他对话看到的来源表（`renderSourcesContext`）总长上限 `SOURCES_CONTEXT_MAX` = 4000 字符，超出的渠道合成一行「N more sources not listed」。
- 笔记（`host/core/notes.js`）：Markdown，以 `## 名称` 分节。`td_notes_write` 带 `section` 时只替换该节正文（新名追加到末尾，空文本删除该节，名称不分大小写），不带时整体替换；总长仍 ≤ 20000（`writeNotesSectionOp` 在事务里拼好再检查，超长拒绝不改）。不提供固定的笔记模板。

## 26. 模型不可用时（2026-12-16）

- `runsScriptRounds(state, problems)`（`host/core/config-schema.js`）：状态 ok，或者状态 error 且问题只有 `model-unavailable`（可附带 sandbox 提示）时为真；其余（含主对话缺失的 unconfigured、preset-failed、store-failed、disabled）为假。取代原来的 `runsScripts`。
- 心跳：`runsScriptRounds` 为真就照常跑脚本轮（脚本、对话探测、锚点对账），发现的条目进渠道 `pending` 排队；只有 `isOperational`（ok）时才唤醒渠道、主对话和做压缩。
- 状态从正常变成模型不可用、以及恢复时，各写一条日志：`logger` 一条，store 变更日志一条（`target:'config'`、`targetId:'models'`、`action: unavailable | available`，bump rev 让设置页刷新）。恢复后立即跑一轮，排队的条目交给渠道。
- `GET /status` 的 `nextScriptRoundAt` 用同一个 `runsScriptRounds` 计算，与调度器一致（主对话缺失时为 null；只是模型不可用时是真实的下一轮时间）。

## 27. 渠道全貌和开场回顾（0.3）

- **单个渠道**：新建渠道或新建、重建渠道对话时，`briefedSessionId` 置为 `null`。`briefOwed(ch, sessionState)` 在对话状态不是 `ok`，或该字段已定义且不等于 `sessionId` 时为真；旧存档缺字段且对话仍有效时视为已交。单个渠道补报不触发全体重报或开场回顾。
- **全体补报**：新主对话在配置请求投递前清空所有未删除渠道的 `briefedSessionId`，配置轮跑过后置 `state.openingReviewOwed = true` 并尽快跑一轮；配置中已试跑交过全貌的不重复交。定时或手动轮开始前，`noteResume()` 若发现上轮时间非空且距今已达当前有效脚本间隔再加 `RESUME_BRIEF_MS`（24 小时），也清空这些字段并置开场标志。正常的一天一次不算暂停。停用渠道等重新启用才报。`machine` 不欠全貌。
- **唤醒**：`overview` 优先于 `pending`、最短间隔和静默复查；内置对话渠道、配置试跑、手动自查也适用。请求从来源本身读取当前仍与用户有关的未结事项，不限脚本增量；有待处理内容时同批带上。成功或 `guard` 时把当时的渠道对话 id 记入 `briefedSessionId`，其他失败仍欠全貌。
- **开场回顾/补课**：`openingReviewOwed` 且 `reviewQuota(cfg) > 0` 时，以 `source: 'review'`、`opening: true` 汇总。须等待所有到期渠道的补课成功，以及相关报告回传已可处理；单个渠道失败、额度不足或未启动都保留其补课待办，不记作成功、不清开场标志。只有整批补课成功且回顾成功完成，才写 `reviewAts` 并清除开场标志；失败保留待办，后续重试。开场回顾仍受每日份量上限、主对话忙碌和用户活跃限制，但不受当日已回顾次数及旧发现跳过休息日限制。`investigationsPerDay = 0` 时不开任何回顾，也不清开场标志或补课待办。

## 28. 同轮叫醒顺序（0.3）

- §29 的自动调度按渠道独立到期，不执行全渠道同步脚本轮。到期渠道启动位由 `wakeLimiter` 按 `agentConcurrency` 限流；试跑优先于自动队列，自动到期按欠全貌、最久未运行、稳定渠道 ID 排序并遵守持久化启动位。手动单渠道自查不排自动启动位；用户手动「立即检查」才可触发全局轮。
- 排到时重读渠道并重算原因；已经有同渠道唤醒在跑就等它结束，不再重复启动。启动前再看额度、启用状态、是否还欠全貌及开始配置状态。失败但用过调用或调用数未知也记实际启动时间并保留待处理内容；成功、`guard`、零调用失败、`busy` 与额度跳过对计时的影响见 §7、§22、§27、§29。

## 29. 自动调频、错峰与主对话工作时段

本节只规定自动后台工作的节奏，不改变手动操作、DSH 自己的 `schedule`、模型工具集或基准配置。脚本负责尽早发现；渠道负责合并理解来源变化；主对话统一处理报告、反馈、到期回顾与发现。工作时段允许连续多个相关模型回合，M 约束普通工作段起点，不代表模型轮数、步数或费用。预算阈值、公式和动态原因不写入模型上下文。

### 调频信号与间隔

- 以用户本地日汇总最近 16 个完整日的使用覆盖 `d`：按 4 日分组，近期组权重由近及远为 1、1/2、1/4、1/8，组内取来过天数比例后归一化。未观察日用中性 `d=2/3`、每活跃日 1 次填充；安装后真实未访问日记 0。活跃日内打开 `n` 按相同权重计算；前台打开/回前台按小时去重，消息或点击只证明当天来过，隐藏页加载不计。日内缓和量 `f` 先按每天 `4^(1−n)` 计算，再按活跃日平均；无人时取 1。
- 点击强度 `c` 为最近 28 个本地日首次真实点击条数/日，按 7 日半衰期衰减，零点击观察日计入；缺样本首两日各以 1/3 条/日补齐。`g=1/(1+3c)`。曝光点击率另按已实际展示的不同推荐诊断，不与 `c` 重复乘入。连续实际曝光但无点击的 `e=clamp((h−4)/6,0,1)`，`h` 是最近十个日历日自最后点击以来有推荐实际展示的天数；无曝光 `e=0`。e 仅放慢日常检查及普通主段，不影响回顾。
- 每渠道成功探测日记录是否有去重新条目或实质内容变化。热度 `r=2^(−Δ/3)r旧+(1−2^(−Δ/3))×当天是否出新`，`Δ` 为有效观测日数，初始 `r=1`，静默度 `z=1−r`；失败、禁用、离线不作为空样本。无脚本渠道以成功渠道轮是否有实质新信息作代理。新 pending 立即按有消息分支，不等待周均热度恢复；失败不解释为用户冷淡，噪声按渠道独立计算。
- 回顾独用 `cR`：最近 32 个完整本地日每条首次点击数/观察日数，不足 8 日以每日 1/8 条补足到 8 日；`hR=max(0,1−8cR)^2`。回顾不乘 e，不沿用发现连跳阶梯休息。
- 设档位系数 `u=1.35/1/0.80`（节约/适中/勤快），`a=(1−d)^4`。自动间隔候选如下，单位为小时；脚本基准以分钟计，P 下限是渠道 `minWakeIntervalMin`（内置对话用其对话基准），Q 下限是自查基准，M/F 下限是相应配置基准，R 另受每日配额约束：

|工作|自动候选间隔|自动范围|
|---|---|---|
|脚本 S|`u(1+.10f+.12g)(1+.2e)(1+.4z)+120a`|脚本基准至 72h|
|有消息渠道 P|`u(8+f+2g)(1+.4e)+120a`|普通渠道最短间隔至 72h|
|无消息渠道 Q|`u(12+1.6f+2g)(1+.4e)(1+4z)+120a`|自查基准至 168h|
|主对话普通段 M|`u(14+2f+8g)(1+.25e)+168a`|自动合批至 168h|
|回顾 R|`u(24+2f+12hR)+128a`|每日配额另限，间隔至 168h|
|发现 F|`max(M,u(72+6f)+24a)`|发现基准至 720h|

- `paceOverrides` 是显式手调字段名数组，不以值是否等于预设值推断来源。手调字段直接采用用户值，不套自动公式或上下限；单项恢复移除该字段标记，切档确认/整档恢复清对应标记。旧记录无来源时仅能把偏离当前档预设值的字段识别为手调，同值历史无法还原。脚本、自查、内置对话与反馈手调值分别直接生效；`investigationsPerDay=N>0` 时手调 R 为 `24/N` 小时，0 关闭回顾。普通渠道默认 `minWakeIntervalMin=0` 不自动视为手调；内置对话/反馈手调 0 表示不额外等待；发现 0 只关闭周期发现、不关闭首次发现。反馈字段不替代 M；已到期手调主任务可提早开启工作段。
- `GET /status` 的 `pace.effective` 新增 `mainWakeHours`、`reviewEveryHours`、`discoveryEveryHours`、`scriptIntervalRangeMin`、`channelPendingRangeHours`、`channelQuietRangeHours`、`paceMultiplier`；三个 Range 均为 `[min,max]`。保留 `scriptIntervalMin`、`channelCheckHours`、`reviewEveryDays`、`discoveryEveryDays` 作为兼容摘要。状态原因只描述可观测事实（低覆盖、曝光未点、冷渠道、预算等待等），不推断动机。下一轮时间取最早真实到期项。

### 节约时段

- `slowEnabled` 默认 `false`。独立于勤快偏好，`slowFactor` 从左到右为「龟速推进」4、「节约Token」2（默认）、「稍微放缓」1.25。桌面端可拖动滑条。「常用」切换开关和档位，「高级」编辑时区与时段。
- `slowTimeZone` 为有效的 IANA 时区，默认 `Asia/Shanghai`，独立于用量时区。`slowPeriods` 含 1–32 个 `{days,startMin,endMin}`：`days` 为非空、不重复的星期整数数组（周一 1 至周日 7），起止为整数分钟，`0 ≤ startMin < endMin ≤ 1440`，含起点、不含终点。跨午夜分两段，重叠只算一次。预设为北京时间周一至周五 09:00–12:00、14:00–18:00，不查法定节假日或调休。
- `GET /status` 的 `pace.effective` 和 `pace.preview` 各档均返回 `slowActive`（布尔）与 `slowFactorNow`（当前倍率）。开关关闭、尚未完成首次发现、尚待启动配置或不在时段内时，分别为 `false`、`1`。`paceMultiplier` 仍只表示预算配速。
- 只放慢要调用模型的自动检查。计时区间长 `T`，与有效节约时段重合 `t`，虚拟钟推进 `(T−t+t/slowFactor)/paceMultiplier`。这影响自动主段、回顾、发现、独立反馈、渠道冷却和自动启动位；手调间隔改变门槛，不绕过节约时段。脚本探测、已标急件、手动操作、缓存寿命、额度恢复保护和超时不随之放慢。

### 独立到期和错峰

- 取消自动全局轮；全局轮仅供用户手动「立即检查」。一分钟心跳只查询到期工作，不因 A 渠道脚本到期去运行 B 脚本或唤醒 C。每个带脚本渠道独立保存脚本到期 `lastScriptAtᵢ+Sᵢ` 与渠道处理到期 `lastWakeAtᵢ+(pending?Pᵢ:Qᵢ)`；自己的脚本提交新内容只重算自己的处理到期。无脚本普通渠道独立按 Q 到期，即使没有任何脚本也可自查。机器和内置对话渠道不空查，内置对话探测独立。补课、重启、欠概览均按渠道入队。改档用旧运行点和新间隔重算，不把所有时间戳重置到同一时刻；手动立即检查保留自动相位且至少满足最近一次实际运行的冷却。
- 相位基于每渠道最近实际运行，不基于公共轮次。脚本首次可在自己的 S 周期内均匀错开；自动渠道对话每 15 分钟一个启动位。同刻到期按欠概览、最久未运行、稳定渠道 ID 排序，第 i 路从 `t0+15i` 分钟起步；不是每轮都额外加 i 个间隔。启动位持久化；重启或解禁时积压只跑一遍并继续分散，不追回漏掉的次数。遇忙不能提前记作已运行。手动/直接交互不排启动位。小幅稳定抖动可选，不替代启动位；本契约默认关闭。
- 自动工作与预算配速共用单调虚拟钟：先确定手调/自动基准，再让渠道冷却、错峰位和新主段候选按 `paceMultiplier` 放慢后续自动开工；手调基准不被改写，多项条件取最晚到期。积压不清零，日内进度追平后恢复原速，不补发。脚本、用户直接操作和压缩空闲判断仍按真实时间；段内关联回合不插入软等待。 当日已用份量比例领先于本地日已过比例时，按差值 `x` 取 `1+3x²/(x²+0.25²)`，否则为 1；没有固定预留线。

### 主对话报告与工作时段

- 首配完成且节约时段功能已开启时，新入队的普通报告记录虚拟钟起点 `queuedSlot`，30 分钟短收集按虚拟钟计。没有 `queuedSlot` 的报告（含旧队列）仍从 `at` 按真实时间计。混合队列中任一普通报告满 30 分钟即满足收集条件。
- 普通非静默报告先进入持久队列，不能由单渠道或旁路 flush 直接唤醒主对话。第一份报告开始 30 分钟短收集，后续报告不延长。单独开普通段的候选时刻为 `max(首报+30min,上次普通段起点+M)`；R、F、反馈和已到期手调任务可加入或按其各自到期点开段。已有到期回顾可与普通段合并消费报告。无工作则不启动；新报告最多再短收集一次。
- 段前收集窗口 `C=min(M/3,4h,预计到期渠道数×15min)`；窗口内优先处理本来已到期的报告，不重查已查过来源、不压住待办。开段取队列快照并按关联事项/来源分组，优先急件、积压反馈和变化，再在同一上下文处理相关追问、回顾和发现；允许同段连续多轮。新普通报告进入下一批，不续命当前段。只确认已成功处理的 ID；忙碌、停机、额度不足或上下文容量不足时保留未处理组，避免整批重放。回顾任务失败时不确认其报告/反馈，不写完成时间或下一次间隔；逐条反馈都要保留原因，并列出标题链接点击距今时长（从点击时间计算）。结束后持久化普通段起点、最近段结束时间与未确认工作；服务重启恢复队列，不补跑错过的周期。
- 急件只接受 `relay.urgent` 结构化标记，并须附依据、关联原件及已知截止时间；普通转发或来源自称紧急不获得调度权。段外急件立即开工，不等待 30 分钟收集或压缩；仍受用户直接交互让行及用量限制。只处理急件相关工作，不顺带做整套深挖，且不重置普通 M。同批 `relay.background` 内容仅作印象与深挖线索，跟随其他普通工作/回顾交付，急件优先。急件不能消除上游脚本/渠道检测延迟，也不承诺实时提醒。
- 主对话不做作息对齐、不学习打开高峰、不调相位。仅在有效前台打开时记录「打开时刻−上次实际发布一批新结果完成时刻」；无结果记未知。空跑、压缩、失败和仅刷新元数据不更新发布时刻。
- 不设置强制段间空档 G，也不在每段开工前压缩。只有主对话空闲达到 `idleCompactMin`（默认 50 分钟）、缓存仍热且预计下一次唤醒晚于上次活动后 1 小时（厂商缓存过期），且达到原有压缩阈值时，才考虑主动压缩；阈值仅按对话消息计算（`messageTokens/(contextWindow-systemTokens-toolsTokens)` 与 `compactMinTokens` 对 `messageTokens`），分项取不到时回退整段。否则不压缩。未压缩时保留原文上下文，精度更高。运行中的段不由插件主动压缩；宿主自动/用户手动压缩仍可发生。急件不等待压缩。
- 所有日汇总、打开/曝光/点击及每日回顾配额共用明确的用户 IANA 时区；未确认时回退宿主时区并标示。跨 DST 使用下个本地午夜，不按固定 24 小时推进；M 和渠道冷却仍按绝对经过时间。切换时区保留旧日账时区标签，从约定切换点生效，过渡日沿用已花额度。日配额恢复只恢复资格，不触发开工；保留相位、队列年龄和在途工作，不补跑每个错过周期。

## 30. 累积档：来源和工具缺口

独立的 `gaps.json` 保存数组，旧档没有该文件即为空。每条含 `id, what, kind?, sightings:[{at,sessionId,note}], status, statusAt, statusReason?, offer?:{title,detail,prompt}, offeredAt?, firstShownAt?`，时间为毫秒。`what` 标明读不到的来源或需要替代的工具，`note` 是一句不含私事或原文的转述。缺口不占线索池和推荐列表，不计入普通推荐的反馈、有效变化及调频统计。

- 主对话与内置对话渠道有 `td_gap_list`、`td_gap_note`。前者列出 `id, what, status, reason?`，含已拒绝或作废的记录；长列表用 `offset`、`nextOffset` 翻页。后者接收 `what, sessionId, note`，已有同一需求时用 `gapId` 追加到原来的 `open` 记录，时间由宿主填写。
- 只有主对话能用 `td_gap_set`：给 `gapId` 写入 `offer` 使其从 `open` 进入 `offered`，或者用 `status` 和 `reason` 把 `open` 或 `offered` 记为 `resolved`（已有办法）或 `dropped`（不值得建议）。用户操作的结果为 `accepted` 或 `declined`。结束后不得重新打开该记录。
- 最近 60 天内至少 3 笔、至少 2 个不同的会话、首末相隔至少 7 天，才算成熟。一次最多有 1 条 `offered`，下一张距上一张结束至少 14 天；未出卡就作废的记录不触发冷却。主对话回顾与实际写卡共用判定，后者在事务内执行。回顾只附符合条件的缺口，渠道内容用 `fenceExternal` 包裹，不额外唤醒模型；规则数值不写入模型上下文或工具返回。
- `GET /task-discovery/api/gap-offer` 返回 `{offer:{id,title,detail,prompt}|null}`，取卡或测宽不开始计时。仅在全局列表有空位时由前端显示。`POST /task-discovery/api/gap-offer/:id` 接收 `{action}`，成功返回 `{ok:true}`。`shown` 仅首次记 `firstShownAt`，重复无影响，不算在场。`open` 表示用户接受进入主对话查看建议，前端负责跳转与预填，不代表授权安装；`dismiss`、`not-interested` 均视为拒绝。这三种用户操作刷新在场时间。未知动作 400，非当前卡片 404。
- 首次显示满 7 天无人操作，自动记 `declined`，原因为「无人理会」，结束时间取真实到期时刻。取卡、操作、回顾及写卡时顺带处理到期，无单独定时任务。卡片出现或消失时更新 `rev`，仅记一笔或首次展示不更新。

## 31. 分类、可选反馈与遥测

`td_event_create` 的工具声明要求 `trigger`、`action`、`urgency`；`td_event_update` 可单独修改，未给保留原值。旧条目无分类不迁移，统计时记 `unknown`。同锚点更新不改变首次 `origin`。

- `trigger`：`incoming` 新请求、`deadline` 既定期限或安排、`mismatch` 核对发现具体冲突或遗漏、`external_change` 外部变化、`stale` 久未动而过时、`opportunity` 新机会。
- `action`：`reply` 回复、`submit` 对外交付、`fix` 核对修补、`decide` 决定或排期、`follow_up` 跟进、`aware` 仅阅知。
- `urgency`：`overdue`、`within_48h`、`this_week`、`none_or_later`。

**👎 是完整操作**。三档都立即移出列表、转为 `skipped/not-interested` 并向主对话排队反馈，不等原因。可另发 `/items/:id/reason`，`reason` 为 `done`（已经处理了）、`not_important`（不重要）、`irrelevant`（与我无关）、`incorrect`（说得不对）。主对话不再提醒已处理的事项；「不重要」说明相关且准确，只是小事，少推同类小事，不因此降低整个渠道的权重；「与我无关」要核对事情归谁管；「说得不对」要重读原文、纠正误解。旧客户端仍可提交 `bad_timing`（时机不对），保留原记录和遥测分桶，新界面不展示。旧请求、已存条目、主对话反馈和待发日包中的 `outdated`、`timing` 均按 `bad_timing` 处理。只接受已点 👎 的条目，同值幂等，不覆盖不同值。队列仍有原反馈时补入 `downReason`，已投递则追加 `reasonOnly:true` 的简短反馈。× 不问原因，不选不追加。遥测在未封包时更新同一结局，不重复计数。

**配置**。首次安装或旧档缺少配置时静默判定，`DO_NOT_TRACK=1`、`DSH_TELEMETRY_DISABLED=1` 或 `DSH_TELEMETRY_MODE=DISABLED` 独立使默认档为 1。`PUT /config` 提交 `telemetryLevel` 后 `telemetryUserSet=true`，手动值优先。1 不生成 ID、不排队、不联网；关闭中止发送，清除匿名 ID 和未发数据。2 用本地随机 UUID，每个自然月轮换；3 用独立长期 UUID，降档销毁。切档不追溯采集关闭期间的操作。

**GDPR合规性代码**。`Europe/*`、`Atlantic/Reykjavik|Canary|Faroe|Faeroe|Madeira|Azores`、`Asia/Nicosia`（`eea_uk_ch`）或 `UTC`/`Etc/UTC` 配欧洲语言（`utc_eu_lang`）默认 1，其余（`other`）默认 2。删掉这条地区判断后，未命中上述禁用开关时默认即为 2。基础档起，日包和里程碑的环境字段 `gdpr_zone` 复用本地判定，取上述三种分类之一，与 `time_zone` 分开记录。

**观测**。`GET /items` 不算真实可见。`POST /items/:id/observe` 三档均处理本地显示和反馈；只有 2、3 档计入遥测。格式错 400，未知条目 404：

- `{action:'seen'}`：前台、露出至少一半且连续至少一秒；`shownDays`、发现型日曝光按条按天去重，`seen_count` 计有效可见上报次数。遥测 `shownDays` 从当前开启档的观察记录独立累计，不读取本地生命周期总天数。2↔3 切档仅续带未发送里程碑，不携带旧身份或观察记录；关闭清空。
- `{action:'link_click'}`：只报标题链接直点，不附网址或会话标识。首次为活动条目排一条反馈，不改变条目状态，不计作点开。2、3 档日包 `link_clicks` 仍按卡按日去重，`title_link_clicks` 累计每次直点。
- `POST /items/:id/click` 以跳转前已打开的来源会话 `blank` 区分新对话页和已有对话，只在首次成功点击计入 2、3 档日包 `clicks_new_chat` 或 `clicks_existing_chat`。缺失或未知不计，不按落地会话推测。新增遥测只传计数，不传页面逐条记录、会话标识或链接打开时间。
- `{action:'detail',detail_time}`：详情浮层实际打开的累计时长，按秒 `<1`、`[1,3)`、`[3,10)`、`≥10` 分别为 `lt_1s`、`1_3s`、`3_10s`、`gte_10s`；保留最大档，未看为 `none`。
- `{action:'sent',sent:true,sent_delay,sent_chars_added?,sent_chars_removed?}`：点开后该会话下一次发送，不限时。按秒 `<30`、`[30,120)`、`[120,300)`、`≥300` 分别为 `lt_30s`、`30s_2m`、`2_5m`、`gte_5m`，未发为 `not_sent`。增删字符数是本机比较所得非负整数，无法比较记 `unknown`。不接收原文。未封包时合入点击行；原包已封则用 `late_send` 补记分类、增删数与耗时，不重复计点击。

| 条目状态 | 状态原因 | 日包 `items[].outcome` |
|---|---|---|
| clicked | null | `clicked` |
| skipped | null / not-interested | `skipped` / `not_interested` |
| invalid | anchor-closed / closed-by-agent | `anchor_closed` / `closed_by_agent` |
| invalid | closed-by-user / workspace-removed | `closed_by_user` / `workspace_removed` |
| clicked | 点击包已封后首次发送 | `late_send` |

日包按上表记录实际结局，不套用本地 `sent > link_opened > status` 的展示优先级。仅打开标题链接不结束条目；打开后再点 👎，同一行保留 `link_click:true`、`outcome:not_interested`、`statusReason:not-interested` 和 `downReason`（未选为 `unknown`）；打开后点卡并发送，行内为 `link_click:true`、`outcome:clicked` 和 `sent_after_click:true`。只合并当前遥测档位下的观测，不从本地历史补传。

`td_event_close` 必填 `items:[{id,reason}]`，1–100 条，每条原因必填，整批预校验。`time_passed` 时间已过不再相关、`done` 已办完、`replaced` 被新条目替代、`mistaken` 原推荐有误。状态仍为 `invalid/closed-by-agent`，另存 `closeReason`，日包为 `closed_by_agent` 加 `close_reason`，旧数据缺失记 `unknown`。列表移动、同锚点更新和清理墓碑不是结束。

**本地反馈**。点击反馈在投递时说明截至当时是否已发送，已发送则按增删字符数区分原样、修改（列出 +/−）、差异未知。`sent` 比 `/click` 先到时，仅在内存暂存首条白名单结果，点击确认后合并，其他结束方式丢弃；期间切档只合并本地。已投递则用 `sentOnly` 补记一次。主对话唤醒的近 14 天统计除 `kind` 外另按 `trigger`、`action` 汇总看到、点击、×、👎，省略零值。不增加唤醒或模型调用。

**日包**。插件数据目录的 `telemetry.json` 原子保存待发日包、计数、安装节点和本地关联信息。以系统自然日为界，启动和每五分钟检查，次日用原生 fetch 向 `https://eu.i.posthog.com/batch/` 发送 gzip JSON。按未压缩体积 512 KiB 拆片，首片带总计，记录已发片数；失败保留，至少一小时后再试。只发送以下两种事件，每条 `$process_person_profile:false`、`$geoip_disable:true`，不上传条目、渠道、工作区、会话 ID 或任意命令参数。

- `td_milestone`：`install`、`models_set`、`main_created`、`setup_success`、`setup_failed`、`first_seen`、`first_click`、`level_changed` 各一次，附插件与宿主版本、系统、语言、档位及失败码。
- 基础档和贡献更多档的 `td_milestone` 与 `td_day_bundle`（含每个分片）均在 `properties` 中与 `system`、`language` 并列发送 `time_zone`：打包时系统返回的时区名（如 `Asia/Shanghai`），取不到时省略。不含具体位置。
- `td_day_bundle.properties.schema`：日包数据格式版本（整数，当前为 `2`，较 `1` 新增 `time_zone`、四类原始 token 统计和逐轮写缓存数，移除 `tokens_bucket`），未分片时和每个分片均携带，里程碑不带。日包字段名或含义变更时递增，与插件和 DSH 版本无关；缺失表示未标版本的旧日包。
- `td_day_bundle`：日期、版本环境、档位、模型族白名单（非公开组合归 `custom`）、勤快偏好、每日份量上限、每日回顾次数、插件状态、调频等级及原因、离开天数、发现型看到/点击/👎、调用和错误、`calls_by_origin`、`tokens`（日总计）和 `tokens_by_origin`（与调用次数同一用途白名单，按用途分别统计）、保护触发与预算触顶、脚本失败、被拦命令分类。另计回顾调用数（`regular/opening/catch_up`）、回顾中主动询问渠道次数、步数/时长保护、主对话压缩、队列丢弃增量、跨工作区开会话失败和列表满拒绝数。
- 两档原始 token 统计均为 `{input, cache_read, cache_write, output}`（新输入、读缓存、写缓存、输出），按遥测收录的轮次汇总，不折算份量，分片时只在首片发送。3 档 `turns[]` 对应 `input/cache/cacheWrite/output`。旧日包只有新输入与输出之和，无法拆分，不补算旧轮次。
- `channels[]`：类别、公开图标和工具族、工具范围、启停和启用来源、脚本有无、shell、当日失败与近七日报告/其中空转/条目数。`items[]`：分类、图标、产生环节、渠道类别、范围、跨区、锚点有无、同锚点复推、是否来自线索、链接类型及直点、展示天数/存续天数/距核实天数桶（0、1、2–3、4–7、8+）、真实可见次数、详情时长、结局、发送和原因。
- 条目永不过期。`active_snapshot` 取当日最后快照，按创建起第几天（1、2–3、4–7、8+）× trigger × action 计数；另计真看到过但未行动（不含直点链接）、满七天从未真看到的活动条目。只在实际结束时写结局。
- 线索统计新建（主对话/渠道）、积压、池满和关闭结果；接入卡统计未出卡、已达目击门槛（不扣冷却）、已出卡未见。`gaps[]` 记录卡片结局、动作、目击数、首次目击到出卡的整天数。仅 3 档记录 `clean_status`：`no_text/no_model/error/invalid_json/invalid_output/success`。
- 3 档额外含 `turns[]` 的时刻、环节、唤醒原因、调用数、工具数、耗时、token、停止方式和产出数。`texts[]` 仅取渠道名、标题、详情（最多 160 字），绝不以 prompt 补空详情，不取报告、会话原文。先替换 URL、会话链接、邮箱、电话、账号、路径、疑似令牌与长数字，再用内存中的用户名、主机名、Git 用户名和渠道名中的账号或组织片段做不区分大小写的长串优先替换。发送前将该日文字一次交给配置的渠道模型，仅允许替换为 `[PERSON]`、`[ORG]`、`[PROJECT]`；模型前替换短密钥赋值、含空格的引号路径及 Windows 路径，模型后再执行本地敏感规则校验。无模型、调用失败、输出不合规或仍命中敏感内容均视为清洗失败。清洗失败当天不发文字（省略 `texts[]`），不含文字的 `turns[]` 和汇总照常发送；传输重试不重复调模型。`GET /telemetry/preview` 返回最近三条的 `before/after`（各 `{channel,title,detail}`），仅跑前两步，不调用模型、不上传。
