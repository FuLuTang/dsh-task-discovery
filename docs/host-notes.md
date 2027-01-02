# 宿主半实现说明（第一批）

工作区核对只附在内置对话渠道已有的唤醒里，不另排任务，也不附在主对话的询问里。首次同步（含旧数据）和主对话初次分类以注册表 `sessionIds` 去掉插件主对话和渠道会话后的数量为起点。净增达到 `step` 时附上实际净增数；成功结束且没改类型或说明（包括写入原值）就以本次所见数量为新起点，门槛从 2 起逐次翻倍，不封顶。类型或说明真的改变时，写入事务用当时的数量重置起点和门槛。手动、内部工作区不参与。

工作区来源由写入事务根据调用方确定，不接受请求体传入 `setBy`。设置页编辑后保留 `user`，即使只改说明，重载修复也保留标记。主对话（`agent`）和内置对话渠道（`channel`）改动手动类型时返回 `manual-workspace`；插件内部工作区始终排除，任何编辑都返回 `internal-workspace`。

本文记录 `index.js` 与 `host/` 第一批代码对 DSH API 的假设、对 CONTRACT 的补充和偏离，以及后续阶段的装配点。路径缩写 `N` = `<dsh-install>/node_modules/@deepseek-ai`。

桌面端按系统语言自动显示时不会写入 `locale.preference`。输出语言按插件明确指定、DSH 显式偏好、最近界面语言快照、英文的顺序决定。`POST /main/create` 在创建前保存客户端传来的 `uiLocale`，`POST /presence` 在小时去重前同步变化，后台也能读取持久化的 `state.uiLocale`。不修改 DSH 偏好，不重命名已有工作区和对话。

日包 schema 2 用 `tokens` 和 `tokens_by_origin` 代替 `tokens_bucket`。两档都按 `calls_by_origin` 的用途统计各轮新输入、读缓存、写缓存和输出的原始 token 数，不套用预算权重。3 档逐轮 `cache` 为读缓存，`cacheWrite` 为写缓存。旧汇总不反推分项。

遥测从基础档起，在日包（schema 2，含所有分片）和里程碑（无 schema）中发送 `time_zone`。打包时取宿主系统的 `Intl.DateTimeFormat().resolvedOptions().timeZone`（如 `Asia/Shanghai`），取不到时省略，不取插件用量或节约时段的时区，不含具体位置。

0.7.1 的节约时段默认关闭。`slowTimeZone` 按星期和当地时间匹配 `slowPeriods`，不改用量日界。只有与时段重合的部分按 `slowFactor` 折算，再叠加预算配速。比如预算倍率为 1，开启默认中档后，北京时间周一 08:30–09:30 的一小时只推进 45 分钟；脚本仍走满一小时。具体字段及例外见 [契约 §29](CONTRACT.md#节约时段)。

首配完成且已开启节约时段时，普通报告入队保存 `queuedSlot`，30 分钟短收集按虚拟钟计。旧队列不补写该字段，缺少 `queuedSlot` 时仍比较真实时间与 `at`。静默、背景和紧急报告不写 `queuedSlot`。

DSH 0.4.1 的收件箱变化由客户端处理，Host 不用改 Agent 的 `inbox.nextTurn` / `nextStep`。同一会话来源内的并发列表查询共用进行中的请求，完成或失败即释放；各调用仍独立检查排除范围，不缓存正文。

### 思考强度（API 8）

DSH 0.4.0-rc.1 与 0.4.1-alpha.1 的 `dsh-agent/src/model-selection.ts:106–115` 使用 `agent.model.current()`、`agent.model.select({provider, model, reasoningEffort?})`，事件 `model/selection` 也带同一可选字段。省略即由适配器决定，不把默认档固化成配置。`modelController.catalog()` 的 `groups[].models[].reasoning.efforts[].id` 是供应商定义的字符串（`dsh-llm/src/types.ts:425–436`）。选择后比较完整三元组，避免会话事件再写回刚应用的设置。

`presets.sync` 接收完整的渠道默认模型，但两版 `dsh-compaction-basic/src/types.ts:44–47` 对摘要只提供 `summarizationProvider` 和 `summarizationModel`，不支持独立强度。仅改强度时直接同步会话，不重注册预设；摘要强度由 DSH 自己决定。

## 1. 依赖 DSH 运行时、尚未实测的假设（安装后逐条验证）

| # | 假设 | 用在哪 | 出处 | 怎么验证 |
|---|---|---|---|---|
| A1 | `export const inject = ['webServer']` 让 apply 只在 webServer 可用时运行 | `index.js` | cordis `Inject` 类型接受数组（`N/cordis/src/registry.ts:19`）；super-kanban 同样只依赖 webServer | 插件详情页显示已激活 |
| A2 | `ctx.webServer.register({kind:'prefix', path, auth:'required', handler})` 返回 disposer，可直接作为 `ctx.effect` 的返回值；`prefix` 匹配 `path` 与 `path/*` | `index.js` | `N/dsh-host-webserver/src/index.ts:113-125,520-531`；`ctx.effect` 接受返回 disposer 的函数（`N/cordis/src/fiber.ts:443-446`） | 浏览器访问 `/task-discovery/api/status` 得 JSON；停用插件后 404 |
| A3 | handler 收到原生 `IncomingMessage` / `ServerResponse`，可挂住响应做 SSE | `host/routes.js` | `index.ts:121` 注释 "may hold the response open, e.g. SSE"；探针 `sse-route` 待实测 | `/stream` 首条 `changed` 事件立即到达，之后每 25 秒一行 `: keep-alive` |
| A4 | 宿主开 gzip 时需要 `res.flush?.()` | `routes.js` 的 `writeTo` | dev-notes 第 11 条 | 开 gzip 后 SSE 仍实时 |
| A5 | 缺省认证为 `required`，未登录返回 503（不是 401） | 前端错误处理 | dev-notes 第 11 条 | 未登录访问看状态码 |
| A6 | `@deepseek-ai/dsh-home-paths` 可从 bundle 动态 import，`dshPath('data', 'dsh-task-discovery')` = `~/.dsh/data/dsh-task-discovery` | `index.js resolvePluginDataDir` | `N/dsh-home-paths/src/index.ts:211-214`；publish-reqs 第 5 节说 profile 下可解析 | 查看磁盘上 `~/.dsh/data/dsh-task-discovery/store/meta.json`。import 失败时回退为 `$DSH_HOME` 或 `~/.dsh` 加 `data/dsh-task-discovery`，与 dshPath 的规则相同 |
| A7 | `ctx.get('workspaceRegistry')` 不抛错，服务未提供时返回 `undefined` | `listDshWorkspaces`、`resolveSessionWorkspace` | `N/cordis/src/reflect.ts:262-279` | GET `/workspaces` 返回 DSH 工作区 |
| A8 | `ctx.inject(['workspaceRegistry'], cb)`：回调在服务可用时运行，服务变化时重跑，子 ctx 带 `on` / `effect` | `index.js` 工作区同步 | `N/cordis/src/registry.ts:170-176,300` | 新建或删除工作区后，`/workspaces` 和 `/queue` 随之变化 |
| A9 | `workspaceRegistry.list()` 同步返回 `{id, path, title, sessionIds}`，会话归属看 `sessionIds` | 同上，加 `/items?sessionId=` 的归属判断 | `N/dsh-workspace/src/index.ts:317-326`、`types.ts:69-100`；session-store.md 第 3 节 | 专用工作区里的会话先显示该工作区的条目 |
| A10 | 工作区增删会触发 `domain/changed`，且 `change.domain === 'workspace'` | 工作区同步（500 ms 防抖） | 工作区域名 `N/dsh-workspace/src/spec.ts:77`；事件 `N/dsh-storage-domain/src/domain.ts:273`、`events.ts:46` | 同 A8。没有触发时退路：心跳里每分钟同步一次 |
| A11 | `ctx.logger(name)` 返回带 `info/warn/error` 的 logger | `index.js makeLogger` | `N/cordis/src/context.ts:27` | 日志里出现 `[task-discovery]`。不符合时退回 console |
| A12 | apply 同步返回后，再异步调用 `ctx.effect` / `ctx.inject` / `ctx.on` 仍然合法（fiber 处于 active） | `index.js init()` | `fiber.ts:446-450` 只在 fiber 不活跃或正在卸载时抛错 | 正常启用后无 `INACTIVE_EFFECT`；启用后立刻停用也不应崩（这些调用都在 try 里） |
| A13 | 插件自己的工作区路径为 `<dataDir>/workspace`；`Workspace.path` 是 realpath，与它相等的工作区就是 internal | `internal` 标记、强制排除 | `entity`/`types.ts:74-78` 说明 path 为 canonical realpath | 后续阶段注册工作区时，若 dataDir 含符号链接，需要先 realpath |

## 2. 实现选择与对 CONTRACT 的补充（已按第二轮修订 R1–R9 更新）

1. **数据目录**：`dshPath('data','dsh-task-discovery')` 下，`store/` 放库，`workspace/` 预留给主 Agent。
2. **持久化后端**：JSON 文件，未用 `storageDomain`（PLAN 第 13 节第 4 项的退路）。接口 `StoreBackend {load, commit, close}` 见 `host/store.js`；以后改用 storageDomain，域名要用 `task_discovery`（不能带连字符，见 dev-notes 第 1 条）。
   - 布局：`meta.json`，`state.json`，`config.json`，`channels/<id>.json`，`events/<YYYY-MM>.json`（按 createdAt 的 UTC 月份分桶，只重写改动所在的桶），`log/<YYYY-MM>.jsonl`（只追加）。写文件用临时文件 + fsync + rename；写入顺序为事件 → 渠道 → 配置 → state；加载时会 `repairLists`。
   - 容错（lead 已确认）：任何文件损坏或版本更新时，先把它复制成 `.corrupt-<ts>`，原文件原地保留，库进入只读失败态；写接口返回 503 `store-failed`。
   - 加载时升级第一版数据：事件去掉 `dedupeKey` / `expiresAt`，补齐显示事实字段；旧原因 `expired` / `purged` 映射为 `closed-by-agent`；state 补 `feedbackQueue` / `mainLastWakeAt`，删掉 `lastExpirySweepAt`。配置里的旧键静默丢弃。
   - `transact(body, { silent: true })`：不增加 rev，订阅者收到的 `revChanged` 为 false，所以不会触发 SSE。显示事实走这条路径。
3. **配置**：以库为后端（`storeConfigBackend`），接口是 `get / update / subscribe`。强度规则实现在 `applyConfigPatch`：补丁里带三档预设之一时，写入该档的六个值，并忽略补丁里同时给出的这六个键（这些键的值仍会校验，非法照样拒绝）；补丁里不带 `intensity` 且六个键中**有值真的变了**时，`intensity` 变为 `custom`。给的值与原值相同不算修改。`intensity:'custom'` 只改档位，不动这六个值。
4. **建事件**（`events.createEvent`）：
   - 先查同锚点是否已有有效事件；有就更新那一条（`verifiedAt=now`，列表和位置不变，忽略 scope），**即使目标列表已满也会更新**。
   - 否则目标列表满时返回 409 `list-full`，`details.list` 给出 `{id,title}[]`。
   - 否则创建，并返回 `relatedTombstones`：有锚点时是同锚点的全部墓碑，无锚点时是同渠道最近 10 条墓碑，字段为 id、title、status、statusReason、statusAt。
5. **点击和 ×**：转墓碑的同时追加 `TdFeedback`。`scope` 取事件当时所在的列表，不在任何列表时记为 `'global'`；`workspaceId` 由 `?sessionId=` 解析得到。已是墓碑时返回 200，不再追加反馈，状态也不变（先点击再 × 仍是 `clicked`）。不存在的 id 返回 404。
6. **显示事实**：`/items` 只有带非空 `sessionId` 且确实返回了条目时，才写 `firstShownAt` / `lastShownAt` / `shownDays`，同一本地日只写一次。不带 `sessionId` 的轮询退路完全只读。
7. **链接**：事件的 `anchor.url` 只接受 http / https（`util.isHttpUrl`），否则返回 400。脚本输出里非 http(s) 的 url 直接置为 null，不让整轮失败。
8. **图标**：事件和渠道的图标都只做基本检查（非空、不超过 64 字符、无控制字符），不用白名单；认不出的值由前端回退。
9. **渠道**：`tools: null` 表示不限制，新建渠道默认就是 null。`writablePaths` 要求绝对路径，POSIX、`C:\` 或 UNC 都可以，不含 NUL，最多 50 条，自动去重；目录是否存在不检查。内置对话渠道的最短唤醒间隔取 `config.conversationWakeHours`，记录里的 `minWakeIntervalMin` 被忽略。
10. **用量**：`/usage` 提供最近 30 个本地日，按小时和活动分类。新读（含缓存写入）×1、写出×4、缓存读×0.1；在用量时区的本地午夜换日，夏令时切换日可能为 23 或 25 小时。
11. **投递判断**：`due.windowPlan` 将普通报告、反馈、回顾和找新渠道合并到主对话工作段。首份普通报告收集 30 分钟，并受普通段间隔限制；急件可提前，背景和静默报告不单独唤醒。
12. **唤醒数据**（新模块 `host/core/wake.js`）：`buildMainWakeContext` 生成结构化对象，`renderMainWakeContext` 渲染成英文标签的紧凑文本，`makeReport` 校验自由文本汇报。
    - 事件事实里不放 prompt，以节省上下文。
    - 工作区索引的标题和 `lastUserMessageAt` 由调用方传入。
    - 「涉及的工作区」由两部分组成：反馈里的 `scope` 与 `workspaceId`，加上调用方传入的 id；库里不存在的 id 会被忽略。
13. 第一版里这几条偏离 lead 已确认保留：PUT `/queue` 的移动语义与 409 `missing-ids`、错误体的 `details`、内置对话渠道不能删除也不能加脚本、`sandbox-unavailable` 不改变 state。

## 3. 文档里仍然含糊的地方（我的处理）

1. CONTRACT 第 5 节把「列表满」写在「同锚点更新」之前。我改为先判断更新，因为更新不占位置；如果要严格按文字顺序，只需对调 `createEvent` 中的两段。
2. 「实际返回给某个会话」：我理解为带 `sessionId` 的请求。新对话页如果拿不到会话 id，就不会记显示事实。
3. 同锚点更新时，`channelId` 和 `icon` 也按传入值覆盖，没传 `icon` 就变成 null，因为 CONTRACT 说「把传入的字段更新到那一条」。如果想要「未传的字段保留原值」，需要明确。
4. PLAN 第 6 节说汇报里提到对话进度的工作区算「涉及」。我不解析汇报文本，由调用方（以后的 agents / conversation）显式传入 id。
5. 墓碑可以被 `/tombstones/purge` 物理删除，这与 CONTRACT「不会被自动删除」并不矛盾（这是手动删除），但删除后关联墓碑的信息也随之消失。
6. `feedbackWakeHours` / `conversationWakeHours` 允许设为 0（不等待），其他间隔的下限沿用第一版。

## 4. 后续阶段的装配点

- `index.js` 中的 `hooks`：`runNow`（scheduler）、`runChannel`（probe）、`openMain` / `openChannel`（agents）、`listModels`。这些钩子缺失时，对应接口返回 501。
- `facts()`：以后接入 `roundRunning`、`modelAvailable`、`sandboxAvailable`、`presetFailed`。
- scheduler 心跳：各渠道的脚本和对话独立计时，自动渠道对话启动位间隔 15 分钟。`events.applyAnchorStates` 处理锚点；未操作即失效的条目当场删除，已操作的关闭后保留 14 天，删除时同步清掉待发反馈。
- 唤醒主 Agent：`wake.buildMainWakeContext` 生成内容后用 `renderMainWakeContext` 渲染；投递成功后清空 `reportQueue` / `feedbackQueue`，并写入 `mainLastWakeAt`。
- 主 Agent 工具直接复用 `ops.js` 的 `createEventOp` / `updateEventOp` / `transitionEventOp`（`closed-by-agent`）/ `setListOp` 等，传入 `actor:'main-agent'`。
- 渠道汇报：`wake.makeReport` 校验后 push 到 `state.reportQueue`。
- 预算：份量消耗快于日内进度时逐步拉长自动开工间隔；`canStartWake` 只拦新自动轮，不给在途轮注入消息或取消。`checkGuard` 另管单轮调用和时长。

## 5. 调度、脚本执行、对话探测（第三批）

### 5.1 对 DSH API 的假设与出处（N = DSH 安装根下 `node_modules/@deepseek-ai`）

| # | 假设 | 用在哪 | 出处 / 依据 |
|---|---|---|---|
| B1 | `ctx.get('sandbox').confine(argv, {mode:'workspace-write', workspaceRoot, additionalWritableRoots?}, signal)` 返回 `{argv, enforcement, denialSignatures, runnerFailureRules}`；后端不可用时抛错，`code` 为 `SANDBOX_UNAVAILABLE`；准备失败时 `code` 为 `SANDBOX_PREPARATION_FAILED` 或 `SANDBOX_INVALID_TEMP_ROOT` | `probe.js run / available` | `N/dsh-sandbox/src/index.ts:30-60,120-200`；探针 sandbox-spawn 在本机实测通过（landlock，full） |
| B2 | `additionalWritableRoots` 必须是已存在、非符号链接的目录，否则 confine 会拒绝（记为该脚本失败）。Windows 上的进程限制会忽略它们 | 渠道 `writablePaths` | 同上，`additionalWritableRoots` 的注释 |
| B3 | `ctx.get('subprocess').spawn({argv, cwd, stdio:{stdin:{data}, stdout:{maxBytes}, stderr:{maxBytes}}, graceMs, signal, env})`；`handle.done` 给出 `{exitCode, signal}`；`handle.collected.stdout.readFrom(0)` 给出 `{text, nextOffset, lossy}`，溢出时保留尾部；`handle.waitForExit(signal)` 等托管进程组清空 | `probe.js` | `N/dsh-subprocess/src/types.ts:20-200`；探针实测 |
| B4 | 输出是否超限，按 `nextOffset > maxBytes` 或 `lossy` 判断（nextOffset 是整条流的字节偏移） | `probe.js` | `types.ts` 中 `SubprocessOutputRead` 的注释 |
| B5 | 显式传入的 env 即使名字像凭据也会保留，宿主环境中的凭据类变量会被剥掉 | `passEnv` 透传 | `types.ts:100-106`；探针实测 |
| B6 | `@deepseek-ai/dsh-sandbox` 导出 `classifyRunnerFailure(exitCode, stderr, rules)`，用来区分「沙箱 runner 本身失败」与命令失败；动态 import 失败时跳过这一步 | `probe.js` | `N/dsh-sandbox/src/diagnostics.ts:65`；package.json 已列为可选 peer |
| C1 | `ctx.get('sessionPersistence').list()` 返回 `{header:{id}, revision}[]`，不读日志；revision 相等即可视为日志没变 | `conversation.js listRevisions` | `N/dsh-session-persistence/src/index.ts:51-60,210-230` |
| C2 | `ctx.get('sessionController').list({}, signal)` 返回 `{items:[{sessionId, updatedAt, running, blank, origin, parentSessionId, projections.values.title}]}`。在没有远程调用（invocation）的后台上下文里，`remoteAccess.allows` 放行 | 同上 `listSessions` | `N/dsh-api-session-controller/src/index.ts:255-258`、`types.ts:146-159`；`N/dsh-api-remote-access/src/index.ts:235-238`（`invocation === undefined` 时返回 true） |
| C3 | `updatedAt` = max(创建时间, 最后一条人类消息时间)，只当作「最近有动静」的廉价预过滤；真正的「最后事件时间」读日志后再判断 | 30 分钟静默判断 | session-store.md「坑 1」 |
| C4 | 没有 cwd 的冷会话不在 controller 列表里，因此不会被探测 | 已知漏网 | session-store.md「坑 2」 |
| C5 | `ctx.get('sessionQuery').readSession(id)` 返回 `{events}`，冷读时不激活会话；事件有 `type`、`time`、`data`；人类用户消息为 `user/message` 且 `data.source.kind==='user'`，助手文本在 `assistant/message` 的 `data.message.content` | `readEvents`、`toSimpleEvents` | `N/dsh-session-query/src/index.ts:203`、`N/dsh-session/src/types.ts:309-372`、`surface.ts:132-145` |
| C6 | 崩溃遗留的回合在冷读时会被补上 `turn/end`，`reason.kind==='interrupted'`；我们把它当作「有开始没结束」 | 零成本信号 | `N/dsh-session/src/types.ts:233-242` |
| C7 | `workspaceRegistry.archivedSessionIds` 是已归档会话 id 列表；`list()` 中每个工作区带 `sessionIds` 与 `title` | 归档锚点 → closed；工作区活动 | `N/dsh-workspace/src/index.ts:317-326,365-370` |

### 5.2 行为说明

- **脚本**：`cwd` 是 `<dataDir>/workspace/channels/<id>`，所以 argv 可以写 `node scripts/x.js`。可写根依次是 `<cwd>/state`（即 workspaceRoot）和渠道的 `writablePaths`。env 由 passEnv 指定的变量加上 `TD_CHANNEL_ID`、`TD_STATE_DIR` 组成。超时取 `timeoutSec×1000`，输出上限 256 KB，stderr 保留尾部 16 KB。取消后最多等 10 秒，等进程组清空。被 `stop()` 取消的那一次运行不写入结果。
- **failStreak**：脚本轮有失败就 +1，全部成功则清零。唤醒成功清零，唤醒失败 +1，返回 `busy` 时不计数。有脚本的渠道，唤醒失败之后下一轮脚本全部成功会把计数清零。
- **对话探测**：
  - 水位线存在 conversation 渠道记录的 `progress` 字段，内容为 `{initializedAt, seen:{sessionId:revision}}`。它通过 silent 事务写入，不暴露给 HTTP（`toChannelView` 去掉了它）。
  - 每次最多读 20 个会话，剩下的留到下一轮。读到最后事件不足 30 分钟的会话，不推进它的水位线。
  - 每个有变化的会话产出一条 pending：`externalId` 为会话 id，`text` 包含标题、所在工作区、两个信号和最后一轮对话。
- **投递 / 发现**：失败且原因不是 `busy` 时，只在内存里退避，投递 15 分钟、发现 60 分钟。发现同样要求主 Agent 空闲、用户不活跃、当日额度未用完。
- **压缩**：主对话在内存中空闲满 50 分钟、缓存尚热且预计一小时缓存期内不再唤醒，才由 `agents.compactMainIfDue` 检查消息长度与占可用窗口的比例。每日份量用完后仍可额外空闲压缩一次。不做唤醒前检查，渠道仍走 DSH 自动压缩。
- **runNow**：插件状态不是 ok、已有一轮在跑、或调度已停止时，返回 `{started:false, reason}`；否则等这一轮跑完再返回 `{started:true}`。手动轮的唤醒不受每日上限阻挡。

### 5.3 接线（index.js 需要做的事）

```js
import { createScriptRunner } from './host/probe.js'
import { createConversationSource } from './host/conversation.js'
import { createScheduler } from './host/scheduler.js'

// store / config 已就绪之后：
const runScript = createScriptRunner({ ctx, logger })
const conversation = createConversationSource({ ctx, store, config, logger, now: Date.now })
const agents = createAgentRuntime({ ctx, store, config, logger, dataDir, now: Date.now,
  conversation,
  runChannelScripts: (id) => scheduler.runChannelScripts(id) })   // 闭包，scheduler 下面才创建
const scheduler = createScheduler({ store, config, agents, runScript, conversation, logger,
  now: Date.now, dataDir, tz: systemTzOffset })
await agents.start()
scheduler.start()
ctx.effect(() => () => { void scheduler.stop().then(() => agents.stop()) }, 'task-discovery: scheduler')
```

- 路由钩子：`runNow: () => scheduler.runNow()`，`runChannel: (ch) => scheduler.runChannelScripts(ch.id)`。`facts()` 里加 `roundRunning: scheduler.isRoundRunning()`，`/status` 的 `nextScriptRoundAt` 可改用 `scheduler.nextScriptRoundAt()`（目前 routes 自己用 core 计算，结果相同）。`sandboxAvailable` 取 `await runScript.available()` 的缓存值。
- `dataDir` 必须与 `index.js` 现在用的一致（`dshPath('data','dsh-task-discovery')`），脚本目录就在 `<dataDir>/workspace/channels/<id>/`。
- `stop()` 不会抛错，会等脚本和回合收尾；卸载时先停调度，再停 agents。

### 5.4 实测结论（2026-12-04，本机 DSH 0.2.3-alpha.3，deepseek-flash）

| # | 结论 | 证据 |
|---|---|---|
| B1 | **已验证**。沙箱 landlock 可用；脚本写状态目录成功，写家目录 `EACCES` | 测试渠道 `state/writes.log`：`{"state":"ok","home":"denied:EACCES"}` |
| B2 | **已验证**。`writablePaths` 指向已存在目录后，写该目录成功；未登记前 `EACCES` | 同上，`"extra":"denied:EACCES"` → `"extra":"ok"` |
| B3/B4 | **已验证**（stdin 送达、stdout JSON 解析、非零退出记错误） | `state/last-stdin.json` 含 progress 与 anchors；退出码 3 → `lastError: "exited with code 3: fixture asked to fail"`，progress 未推进，failStreak 1 |
| B5/B6 | 未单独验证（本次没有需要透传的变量，也没有遇到 runner 自身失败） | — |
| C1/C2 | **已验证**。首次 detect 记下 2233 个会话的水位线、0 条 pending | `conversation` 渠道 `progress.seen` |
| C3/C5 | **已验证**。新会话静默超过阈值后被读到，信号正确（“助手提问，用户未回”） | pending 文本 |
| C7 | **已验证**。归档会话 → 对应事件 `anchor-closed` | `/tombstones?q=session-e577` |
| C4/C6 | 未验证（没有构造无 cwd 的会话或崩溃遗留回合） | — |

实测中改动：
- `conversation.js` 新增可选 `quietMs`（默认 30 分钟），只为 debug 下的端到端测试调小，index.js 通过 `POST /dev/agent/override {quietMin}` 设置（仅内存）。
- `scheduler.js` `doCompact`：只有真的压缩了才写 `lastCompactedAt`（原来“短会话不压缩”也会写，会掩盖之后的新活动）。
- 热重载：只调 `plugin_manager set_plugin` 而文件没有变化时不会重载（`changed:false`，旧实例继续运行）；必须先改动 JS 文件。

### 5.5 第四批修改

- 时钟回拨：`core/due.js` 里任何“上次时间戳晚于现在”都视为到期（脚本轮、渠道唤醒、安静间隔、发现、反馈等待、用户活跃、空闲压缩），不会让调度停住。（后已删除：时钟回拨极少见，最坏只是计划晚跑一轮。）
- 脚本轮：每个渠道自己的脚本跑完就进入它的唤醒（并发仍受 `agentConcurrency` 限制），没有脚本的渠道一开轮就排队；慢脚本不再挡住别的渠道。
- `store.atomicWriteFile` 的 rename 遇到 EPERM / EBUSY / EACCES 最多重试 5 次（指数退避）。
- `probe.js` 记录沙箱强制程度，非 `full` 且有带脚本的启用渠道时 `problems` 出现 `sandbox-partial`。
- 未做：变更日志启动时仍读取全部月份文件来统计总数（`logTotal`）。改成从新往旧读、读够上限即停，需要把总数另存，改动牵涉库格式，留到以后。

### 5.6 第五批

- `scheduler.tick` 每次先 `clampFutureTimestamps`（`core/due.js`），把未来时间夹到现在并写回，并夹紧内存里的投递 / 发现重试时间。（后已删除，同上。）
- `index.js` 的热重载交接改为串联（`host/lifecycle.js`），等待超时进入 `store-failed` 而不是与旧实例同时打开库。
- 实测发现：在 `session/event` 监听器里对同一会话调用 `setApprovalPolicy`（会话追加事件）会失败，因为会话正在发布事件；需要推迟到下一个宏任务。

### 5.7 修订 3

- 路由：
  - `GET /status` 新增 `main: {sessionId, state}`；
  - `POST /main/open` 缺失时返回 404 `main-missing`；
  - 新增 `POST /main/create`；
  - 新增 `POST /channels/:id/wake`，300 ms 竞速，返回 `{started, reason?}`；
  - `POST /channels/:id/open` 返回 `{parentSessionId, childSessionId, mode: 'continuable'}`，没有子代理时返回 404 `no-session`；
  - `POST /channels` 创建后触发 `hooks.channelCreated`，即建子代理。
- 未启动时的 `reason` 取值：`running`、`busy`、`unconfigured`、`disabled`、`error`、`main-missing`、`nothing`、`gone`、`stopped`。每日上限挡住的定时唤醒在内部记为 `budget`，对外报 `error`；`/wake` 本身不受每日上限挡。
- 让路：主对话正忙，或用户本人在 `userActiveWindowMin` 内发过消息时，所有渠道唤醒（包括手动自查）返回 `busy`，内容留到下次。
- 对话渠道的手动自查先做一次零模型探测，没有内容时返回 `nothing`。
- 调试接口新增：`create-main`、`binding`、`wake-now`、`unarchive-session`、`purge-events`（只删已关闭的指定事件）。删除 `ensure-main`、`resolve-session`，以及上一轮的 `deliver-async`、`last-result`、`deliver-and-retract`、`inbox`。

### 5.8 修订 3 补充（第 8、9 节）

- `POST /main/create` 返回 `{sessionId, kickoff: 'started'|'deferred'|'none'}`；主对话仍有效时返回 409 `main-exists`。
- `GET /items` 在主对话缺失、模型未选或不可用时照常返回条目；只有总开关关闭和存储失败时返回空。
- 调试接口 `set-state` 新增 `kickoffPending`（可写 `null`）。`firstDiscoveryDone` 本来就能写。
- `test/index.test.js`：插件在未配置状态下也会跑脚本轮，所以测试先等异步的 dispose 完成，再删除临时目录。

### 5.9 第四轮

- 冻结：`scheduler.tick` 在插件状态不是 ok 时直接返回；`runNow` 返回 `main-missing`。
- 回传排队：除首配可直接投递外，进入 `pendingRelays`，由调度器按快照交付；入队不表示主对话已经收到。
- 调试接口：新增 `temp-main`（新建并绑定临时主对话，可带 `kickoff: 'init'|'existing'`）、`channel-raw`（直接改渠道运行时字段，不记录开关来源）、`channel-session`、`ask`、`flush-relays`（另有过 `disabled-notice`，已随停用提示一起删除）；删除 `set-agent-record`、`verify-agents`。`rebind-main` 不再清空渠道记录。
- 路由：`PATCH /channels/:id` 与 PUT 同义；`DELETE /channels/:id` 走 `hooks.deleteChannel`；`/status` 新增 `frozen`。

### 5.10 第四轮复核修正

- 渠道对话检查不了（stat 出错）或恢复不了（resolveAgent 失败）时，报 `retry` 留待下次，不新建，免得旧对话变成孤儿。新建后写记录失败，就把刚建的对话归档。
- 删除渠道：对话归档失败时中止删除，返回 `archive-failed`（路由给 409，工具如实报错），什么都不删。删除与脚本移动都在调度器的渠道锁里进行（index.js 通过 `agents.setChannelLock(scheduler.withChannelLock)` 共享这把锁）；移动脚本时按 id 排序依次加两把锁。`ensureChannelDirs` 发现渠道已删除，不建目录或随即删掉。
- 回传：
  - 单条正文最多 16000 字符，超出部分注明「已截断，原文在渠道对话里」；排队的回传按每条约 32000 字符分批发送。
  - 不区分手动或自动轮次。在 `turn/end` 为 `completed` 时从 `session.snapshotEvents()` 倒查最近四条消息，按时间顺序交付。只取每轮最后一条不带工具调用的最终回答和用户、主对话、插件的输入正文。没有最终回答不发报告。
  - `isOwnerMessage` 识别用户；插件消息的 `source.fromMain` 区分主对话提问与自动提示。短摘要只取最新回答，不重复历史。静默、急件、背景标记只管本轮。
- `td_channel_ask`：
  - 在跟踪器关闭回合前识别当前提问，答案只经工具返回，不另发报告；
  - 等待超时后，该回合改为普通回合，结束时照常回传；
  - 失败但已经写出正文时，把正文连同结束原因一起返回。
- 渠道对话的自动压缩按 `compaction/summary` 的 usage 计入插件用量；用户自己发起的回合里触发的不计。
- 主对话归档或恢复后的重新检查用的定时器，在插件停止时清掉。
- 管理页或工具新建渠道时显式传 `enabled:false`，也记录 `enabledBy`。
- 迁移链接：只有不含空格和括号的 http(s) 地址才写成 `[链接](url)`，其余以纯文本附在标题后；可见长度超过 200 就截短原标题，实在放不下就不追加。
