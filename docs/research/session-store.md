# 调查报告：session-store

> 只读调查的原始结论（DSH 0.2.3-alpha.3）。标注“未实测/未验证”的条目以阶段 0 探针结果为准，见 ../dev-notes.md。

以下结论只来自本机 0.2.3-alpha.3 的源码和运行时 `cordis_inspect`，没有实际执行过任何调用。出处前缀 `P` = `<dsh-install>/node_modules/@deepseek-ai`，`D` = 其上两级的 `dsh/docs`。

## 1. 读会话

- **`ctx.sessionQuery`**：冷热统一的只读查询，是插件读会话的主入口（`P/dsh-session-query/src/index.ts`）。
  - `listSessions(signal?)` 返回 `SessionRecord[]`，即 `{header, live, persisted}`，不带标题和更新时间（:193）。
  - `readSession(id)` 返回 `{session, events}` 全量日志，注释写明 "without making it live"（:203）。冷会话走 `persistence.open(id,'read')`，不激活 agent（`cold-read.ts:40`）。
  - `readTitleSnapshots(ids)` 批量取标题（:270）。
- **`ctx.sessions`**：只管内存中的 live 会话，`get(id)` / `list()`。
- **`ctx.sessionPersistence`**：`list()` 返回 `{header, revision, eventCount?, location?}`。`revision` 是不透明变更令牌，相等可视为日志未变。
- **`ctx.sessionController`**：Web 用的那一层。
  - `list({}, signal)` 返回 `{items: SessionSummary[]}`，含 `sessionId, updatedAt, cwd, origin, parentSessionId, blank, running, projections.values.title`，不激活 agent（`P/dsh-api-session-controller/src/index.ts:255`、`list.ts:111`）。
  - `events({address, maxMessages}, signal)` 是冷安全的分页（:513）。
  - `resolveAgent / prompt / rename / selectModel` 会恢复（激活）会话。
- **`ctx.sessionTitle`**：`get(session)` 只对 live `Session` 对象有效；冷会话用 `sessionQuery.readTitle*`。

```js
// ① 某时间点之后更新过的会话
const { items } = await ctx.sessionController.list({}, signal)
const changed = items.filter(s => s.updatedAt > since).map(s => ({
  id: s.sessionId, title: s.projections?.values?.title ?? null,
  cwd: s.cwd, updatedAt: s.updatedAt, isSub: s.origin === 'subagent' }))
// ② 最后 N 轮的用户/助手文本
const { events } = await ctx.sessionQuery.readSession(id)
const text = m => m.content.filter(b => b.type === 'text').map(b => b.text).join('')
const msgs = events.flatMap(e =>
  e.type === 'user/message' && e.data.source.kind === 'user' ? [{ role: 'user', t: e.time, text: text(e.data) }]
  : e.type === 'assistant/message' ? [{ role: 'assistant', turn: e.data.turn, t: e.time, text: text(e.data.message) }] : [])
```

按轮切分可用 `turn/start` 事件，或助手消息的 `data.turn`。

## 2. 模型端会话工具

- **五个只读工具**：`session_search`（跨会话全文搜）、`session_event_search`（单会话内搜事件）、`session_event_read`（读一个事件及上下文窗口）、`session_event_trace`（事件的替换/来源链）、`session_trace`（会话祖先/后代谱系）。
  - 来自 `@deepseek-ai/dsh-tool-session-query`，是 opt-in。
  - 由 `dsh-experimental-session-search` 配置包挂载，README 写明"默认关闭"。
  - 只允许访问 `cwd` 与调用方完全相同的会话（`P/dsh-tool-session-query/src/workspace-access.ts:96-97`）。
- **`session_send_message`**：给另一个普通会话发消息并激活它。来自 `@deepseek-ai/dsh-tool-session-control`，在 web-app 里以 `disabled: true` 挂载（`P/dsh-web-app/cordis.patch.yml:128-130`）。
- 汇总表在 `D/tool-catalog.zh.md:23,49`。

## 3. 工作区

```ts
interface Workspace { id; path; title; createdAt: string; updatedAt: string;
  sessionIds: readonly SessionId[]; getSessionHeaders(); attachSession(id); detachSession(id); … }
ctx.workspaceRegistry.list(): Workspace[]              // 同步，不读盘
ctx.workspaceRegistry.resolveByPath(path): Promise<Workspace|undefined>
```

- **归属是显式记账加 cwd 校验**：会话必须被 `workspace.attachSession(id)` 记入，且 canonical cwd 等于工作区 path 才算成员（`P/dsh-workspace/src/entity.ts:110-111`）。查归属就遍历 `list()` 看 `sessionIds`，不能只比 cwd。
- **`ctx.workingDirectory.get(session)`**：要 live `Session`，返回当前目录，缺省回落到 `defaultDirectory`（`P/dsh-working-directory/src/index.ts:155`）。冷会话用 `header.cwd`。
- **允许无工作区会话**：`session.create` 不给 workspaceId 时不 attach（`commands.ts:133-149`）。
- **`ctx.agents.create` 建的会话会进侧栏**：未记账的会话落入"未分组"桶（`P/dsh-client-ui-workspace/src/client/tree.ts:373-384`）。空白且非当前的会话不显示，跑过一轮就出现。

## 4. 隐藏内部会话

`SessionHeader` 只有 `cwd / parentSession / isSeeded / origin / delegationDepth / agentPreset`，没有 hidden、internal、ephemeral 字段。

- **`origin`**：取值只能是 `'subagent' | 'side'`，校验不要求同时给 `parentSession`（`P/dsh-session/src/validation.ts:47`）。
  - 侧栏对两者一律隐藏（`tree.ts:255`）。
  - Web 会话搜索只认 `origin === undefined`（`list.ts:184`）。
  - `schedule` 拒绝向子代理会话投递。
- **`archiveSession`**：默认视图隐藏，但"已归档"筛选里可见。归档后该会话的 `agent/pre-step` 被拒绝，不能再跑步骤（`archived-session-gate.ts:29-31`）。

最可行做法：创建时 `ctx.agents.create({ sessionId, meta: { cwd, origin: 'side' } })`，跑完后再 `archiveSession` 兜底。

- 用 `'side'` 而不用 `'subagent'`，是因为 `'subagent'` 会触发一批子代理专属分支：按普通地址读历史会抛 `session/agent-busy`（`history.ts:73`），文件上传、action-cards 等也会拒绝。
- 第三方记忆插件（如 Mnemon）是否按 origin 过滤：未查。

## 5. 插件持久化

- **形态**：`ctx.storage` 只是后端汇合点，实际用 `ctx.storageDomain`。它是带 zod 校验的 KV 表加一个 global 单例，读同步走内存，写先落盘再更新内存。
- **原子更新**：`update(key, fn)` 是原子读改写，键不存在时拒绝（`missing-key`）。
- **订阅**：监听 `domain/changed` 事件，载荷含 `domain, table, key, operation`。
- **落盘位置**：`~/.dsh/storages/<name>.json`；`layout: 'per-record'` 时是目录（`P/dsh-base/cordis.patch.yml:187-195`）。现有实例有 `workspace.json`、`schedule.json`。
- **包解析**：profile 的 `node_modules` 里有 `@deepseek-ai/dsh-storage-domain`、`zod`、`@deepseek-ai/dsh-home-paths`，但裸 specifier 能否从你的 bundle 目录解析没有实测。
- **自己放文件**：`profileContext` 不提供数据目录。官方路径函数是 `dshHomePath(...segments)`（`P/dsh-home-paths/src/index.ts:161`）。

```js
import { defineDomain, domainTable } from '@deepseek-ai/dsh-storage-domain'
import { z } from 'zod'
const spec = defineDomain({ name: 'task-discovery', version: 1,
  global: { schema: z.object({ lastRunAt: z.number() }), initial: { lastRunAt: 0 } },
  tables: { tasks: domainTable(z.object({ title: z.string(), done: z.boolean() })) } })
export const inject = ['storageDomain']
export async function apply(ctx) {
  const db = await ctx.storageDomain.open(spec)
  ctx.effect(() => () => db.close())
  await db.table('tasks').put('t1', { title: 'x', done: false })
  await db.table('tasks').update('t1', r => ({ ...r, done: true }))
  await db.global.set({ lastRunAt: Date.now() })
  ctx.on('domain/changed', c => { if (c.domain === spec.name) { /* 推给前端 */ } })
}
```

## 6. 定时

- `ctx.interval(cb, ms)` 和 `ctx.timeout(cb, ms)` 返回 disposer；`ctx.timeout(ms)` 返回 Promise。它们是混入 ctx 的方法，不是 `ctx.timer.xxx`。
- 内部用 `ctx.effect` 注册，插件卸载时自动清理（`P/cordis-plugin-timer/src/index.ts:15,35,63`）。
- 没有内建的"上次运行时间"，需自己存（如上例的 `global.lastRunAt`），启动时比较后补跑。
- `ctx.schedule` 确实绑定会话：投递目标只有 `session / new_once / new` 三种，都是向某个会话发消息（`P/dsh-schedule/src/types.ts:353-373`）。插件可以直接调 `create(request, actorSessionId?)`，但没有不落会话的投递。

## 7. 用量统计

- **最可靠**：折叠会话日志。每个 `assistant/message` 是一次成功调用，带 `data.usage`；`assistant/attempt` 是一次失败尝试。

```js
const { events } = await ctx.sessionQuery.readSession(id)
let calls = 0, inTok = 0, outTok = 0
for (const e of events) if (e.type === 'assistant/message') {
  calls++; inTok += e.data.usage?.inputTokens ?? 0; outTok += e.data.usage?.outputTokens ?? 0 }
```

- **live 会话累计**：`ctx.sessionProjections.snapshot(session, ['tokenUsage','sessionStats']).values`。
  - `tokenUsage` = `{uncachedInputTokens, outputTokens, cacheReadTokens, cacheWriteTokens}`。
  - `sessionStats` = `{turns, steps, llmMs, …}`。
- **`llm/stream` 拦截**：`options.sessionId` 可用来按会话计数（`P/dsh-llm/src/types.ts:599`），但重试也经过这层，会多计，且必须 `return next()`。
- **`ctx.tokenMeter`**：`contextPressure` / `measure` 给的是当前上下文占用，不是累计用量。

## 8. 宿主到浏览器通道

- **`@Remote` 对纯 JS 无构建插件不可用**：Client 端的 `ctx.remote.<ns>` 只接受构建生成的 `lib/typert.remote-client.*`。文档原文："Client 不会从运行中的 Host 发现 decorator，Client Remote 也拒绝挂载缺少严格 codec 的 SRC 描述符"（`D/api-gateway.zh.md:144`）。
- **实际可行**：`ctx.webServer.register` 加前端 `fetch`。profile 里的第三方插件（`@local/dsh-media-review`、`dsh-skills-manager`、`dsh-genui`、`modlens`）都这么做。路由默认 `auth ?? 'required'`（`P/dsh-host-webserver/src/index.ts:781`）。
- **推送**：在 handler 里自己写 SSE。本机没找到现成示例，下面的写法未实测。

```js
export const inject = ['webServer']
export function apply(ctx) {
  const subs = new Set()
  ctx.effect(() => ctx.webServer.register({ kind: 'prefix', path: '/task-discovery',
    async handler(req, res) {
      if (req.url.endsWith('/stream')) {
        res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' })
        subs.add(res); res.on('close', () => subs.delete(res)); return }
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ ok: true })) } }), 'task-discovery: route')
  const push = data => { for (const r of subs) r.write(`data: ${JSON.stringify(data)}\n\n`) }
}
// 前端：fetch('/task-discovery/list', { credentials: 'same-origin' })；new EventSource('/task-discovery/stream')
```

## 与预期不符 / 有坑的地方

1. **`updatedAt` 不是最后事件时间**：它等于 `max(createdAt, 最后一条人类 user/message 时间)`（`list.ts:335-336`）。助手还在跑、工具结果、子代理回报都不会推进它。要"任何变化"，改比较 `sessionPersistence.list()` 的 `revision`，或监听 `session/event`。
2. **`sessionController.list` 漏掉无 cwd 的冷会话**（`list.ts:123`）。
3. **`readSession` 每次读全量日志**，长会话开销大，应按 `revision` 变化才重读。它返回原始日志，压缩前的旧消息也在；要"当前模型可见面"用 `readSurface`。
4. **`origin:'side'` 且不给 `parentSession` 没有实测**。客户端有按 `parentId` 上溯的逻辑（`tree.ts:49`），缺失时只是不上溯，但建议先建一个验证。
5. **归档会话不能再跑**，只能在任务结束后归档。
6. **`@local/dsh-media-review` 里的 `ctx.connection.requestRejection(...)` 在官方源码里未找到定义**，不要照抄；路由默认的 `required` 认证已够。
7. **写会话日志受限**：`practices.md:21` 明确不要追加自定义事件类型，`appendPluginRecord` 仅限官方实验包。插件数据应放 storage。
