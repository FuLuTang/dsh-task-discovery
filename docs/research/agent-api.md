# 调查报告：agent-api

> 只读调查的原始结论（DSH 0.2.3-alpha.3）。标注“未实测/未验证”的条目以阶段 0 探针结果为准，见 ../dev-notes.md。

八个问题都查到了源码依据；先说会改变设计的一条：本机 Web profile 里，文件/bash 等工具和自动压缩都在 agent preset 内，Host 层没有，所以插件建 agent 时实际上必须挂 preset。

路径约定：`$N` = `<dsh-install>/node_modules/@deepseek-ai`，`$D` = 同一安装根下的 `docs`。"本机现场"指用 `cordis_inspect` 查到的运行中配置。

## 1. `ctx.agents.create` 与 Agent 方法

```ts
interface CreateAgentOptions {            // $N/dsh-agent/src/index.ts:66-132
  sessionId: SessionId                    // 必填，惯例 `session-${randomUUID()}`
  meta?: { cwd?; parentSession?; isSeeded?; origin?: 'subagent'|'side'; delegationDepth?; agentPreset? }
  inheritedEventCount?; seed?; parentSource?   // fork 用
  agentOptions?: { provider?; model?; reasoningEffort?; maxTokens? }
  signal?: AbortSignal
  setup?: (agentCtx, agent) => void | AgentSetupCommit | Promise<...>
}
interface ResumeAgentOptions { resumeSessionId; agentOptions?; signal?; setup? }  // :138-155
interface AgentHandle { agent: Agent; dispose(): Promise<void> }                  // :171-174
```

- **没有审批/权限/工具字段**，这些都在创建后或 `setup` 里设置。
- 驱动方法在 `handle.agent` 上，不在 handle 上（`$N/dsh-agent/src/runtime-types.ts:190-272`）：
  - `followup(msg): void`：排一条"独占一轮"的消息并唤醒；空闲时立刻开一轮，忙时进 `inbox.nextTurn` 按 FIFO 等。
  - `steer(msg): void`：进最近的步骤边界，空闲时也会开轮。
  - `inject(msg): void`：**不唤醒**，空闲 agent 会一直搁着。
  - 另有 `cancel(cause, {keepInbox?})`、`whenIdle()`、`runMaintenance(task)`、`model`、`inbox`、`status`、`session`、`ctx`。
- 消息必须带 `id`/`role`/`source`（`$N/dsh-llm/src/message.ts:164-189`）。用 `createUserMessage({content, source:{kind:'你的插件名'}})` 生成（同文件 :271），schedule 就用 `{kind:'schedule'}`。
- **preset 不是 API 强制的**，`meta.agentPreset` 只是记录，真正挂载要在 `setup` 里 `await ctx.agentPresets.mount(agentCtx, id)`（`$N/dsh-api-session-controller/src/agent.ts:263-276`、`:444-452`）。
- 不挂 preset 时（本机现场）：Host 层的 `tool-bash`/`tool-fs`/`tool-fs-search`/`tool-web`/`tool-todo`/`compaction-basic` 全是 inactive，agent 只剩 Host 层全局注册的工具（MCP 等）；系统提示词只剩 `personaPrefix: You are a coding agent powered by the {{model}} model.`（`$N/dsh-web-app/cordis.patch.yml:17-20`）加运行时上下文。
- 本机默认 preset 是 `ptc`（`selectedDefault: ptc`，优先于 `default: standard-whale`；`~/.dsh/profiles/web/cordis.patch.yml:77-80`，优先级见 `$N/dsh-agent-preset-registry/src/index.ts:81`）。

## 2. 单 agent 限工具、专属工具与提示词

```ts
interface ToolRestriction { allow?: readonly string[]; deny?: readonly string[] }  // $N/dsh-tools/src/contracts.ts:411-416
```

- 作用对象是"继承来的工具"：全局层加祖先 scope，所以 Host 级全局工具、Host 层的 MCP 工具、preset 工具都能屏蔽；该 scope 自己注册的不受影响。
- 会抛错的情况（`$N/dsh-tools/src/index.ts:271-294`）：
  - 在非 agent 作用域上调用；
  - 空 filter；
  - 名字里有 `run_code`；
  - `allow` 里有调用时尚未继承到的名字，所以要放在 `mount` 之后。`deny` 接受任意名字。

```js
setup: async (agentCtx, agent) => {
  await ctx.agentPresets.mount(agentCtx, 'minimal')
  agentCtx.tools.restrict({ allow: ['read_image'] })   // 名字必须是当前真实存在的继承工具
  agentCtx.tools.register(defineTool({ name: 'report', description: '…',
    parameters: { text: { type: 'string', required: true } },
    output: { schema: { type: 'string' }, render: (_a, v) => [{ type: 'text', text: v }] },
    async execute(args, exec) { return 'ok' } }))
  agentCtx.systemPrompt.section({ name: 'my:role', order: 500, text: '你是渠道代理…' })
}
```

- `PromptSection` 字段：`name`、`order`、`text`、`interpolate?`、`complete?`（`$N/dsh-system-prompt/src/index.ts:65-100`）。上面的 `order: 500` 是占位值，官方用 `getSectionOrder(...)` 取。
- 官方同款写法（mount → section → restrict）：`$N/dsh-subagent/src/child-agent.ts:195-216`。`defineTool` 示例：`$D/cookbook/adding-a-tool.zh.md:9-37`。

## 3. 一轮结束与最终回答

- 没有"await 某条消息完成"的方法。`whenIdle()` 只表示整个 agent 静止，多条输入可能共用一段运行（`practices.md:28`）。
- 官方做法是听持久事件 `'session/event'(session, event)`（`$N/dsh-session/src/index.ts:85`），照抄 `$N/dsh-headless/src/index.ts:90-104` 与 `:379-416`：

```js
const firstSeq = agent.session.seq; let text = '', reason
const off = agent.ctx.on('session/event', (s, e) => {
  if (s !== agent.session || e.seq < firstSeq) return
  if (e.type === 'assistant/message') { const t = extractTextContent(e.data.message.content); if (t) text = t }
  if (e.type === 'turn/end') reason = e.data.reason   // {kind:'completed'|'aborted'|'error'|'max-tokens'|…}
})
agent.followup(createUserMessage({ content: [{ type: 'text', text: task }], source: { kind: 'my-plugin' } }))
await agent.whenIdle(); off()
```

- 其它事件：`agent/status {agent, status:'idle'|'running'}`、`agent/error {agent, turn, step, error}`、`agent/turn-stopping`（`runtime-types.ts:310`、`:430`、`:418`）。

## 4. 压缩

- `compactNow(agent: ManualCompactAgentContext, signal, sourceCommandId?)`。该类型是 `{session, options, runMaintenance}`，`Agent` 本身就满足，直接传 `handle.agent`（`$N/dsh-compaction/src/index.ts:67-86`、`:162-166`）。它要求 agent 空闲，否则抛 `ManualCompactionError`。
- 自动阈值默认 0.8（`DEFAULT_THRESHOLD_RATIO`，`$N/dsh-compaction-basic/src/config.ts:20`）。配置在 `compaction-basic` 行的 `config.thresholdRatio` / `modelPolicies`。
- 本机 `compaction-basic` 在 preset 的隔离组里（`$N/dsh-web-app/presets/standard.patch.yml:69-79`），Host 层那行 inactive。因此要用 `ctx.agentPresets.serviceFor(agent, 'compaction')?.compactNow(agent, signal)`（`$N/dsh-agent-preset-registry/src/index.ts:346-351`）。
- 未找到清空历史的 API。`SessionStartSource` 的 `'clear'` 值"已保留但尚无发出方"（`$N/dsh-agent/README.zh.md:219`）。重开只能 `handle.dispose()` 后用新 `sessionId` 再建。

## 5. 无人值守审批

- `type ApprovalPolicy = 'ask' | 'never'`（`$N/dsh-user-approval/src/index.ts:69`）。`never` 在服务内直接返回 `rejected`，不分发（:302）。
- `ask` 且没有浏览器时是**挂起**，不是失败关闭。请求进网关的 pending 表，等 owner 客户端连上才递送（`$N/dsh-api-gateway/src/index.ts:564-565`、`:666-673`）；只有完全没有应答者的组合才得到 `unavailable`。
- 设成"只读、从不询问"：

```js
ctx.permissionPresets.set(agent.session, 'read-only')   // 写 sandbox=read-only + approval=ask
ctx.approval.setPolicy(agent, 'never')                  // 再压成 never，并 inject 一条通知
```

- 本机 `read-only` 预设的审批是 `ask`（`$N/dsh-base/cordis.patch.yml:274-286`），所以第二行不能省。
- 等价的底层写法：`setSandboxMode(session, 'read-only')`（`$N/dsh-sandbox-policy/src/session-mode.ts:53`）加 `setApprovalPolicy(session, 'never')`（`dsh-user-approval/src/index.ts:118`）。官方在创建后、首次 followup 前设置（`dsh-headless/src/index.ts:375-378`）。
- bash 只在模型请求 `sandbox_permissions` 升级时才问（`$N/dsh-tool-bash/src/index.ts:528-529`）。

## 6. `ctx.agents` 与 `ctx.subagents`

- `ctx.agents.create` 建独立顶层会话，不依赖 initiator，定时器回调里可正常用。官方 schedule 的定时回调就包在 `ctx.agents.withoutInitiator(...)` 里（`$N/dsh-schedule/src/runtime.ts:117`、`:169`）。
- `ctx.subagents.startActivation(spec)` 也不看 initiator，但要求 `spec.parent` 是活 Agent：`ctx.agents.get(spec.parent.id) !== spec.parent` 就抛 `UNAUTHORIZED: subagent creation requires the exact live parent agent`（`$N/dsh-subagent/src/index.ts:284-286`）。`rootOf`/`capacityOf` 同理抛 `requires the exact live caller`（`manager.ts:530-533`）。所以定时器里显式传活的主 agent 做 parent 可行，没有 parent 不行。
- 子代理的审批被钉成 `never`，并进父的子代理树和并发上限（`child-agent.ts:247-253`）。

## 7. 模型

- 创建时：`agentOptions: { provider, model, reasoningEffort?, maxTokens? }`（`runtime-types.ts:32-41`）。`reasoningEffort` 类型是品牌字符串 `ReasoningEffortId`（`$N/dsh-llm/src/brand.ts:67`），取值集合我未查，传明文字符串是否被接受未验证。
- 运行中可换：`agent.model.select({provider, model, reasoningEffort?})`，从下一个未准备的步骤生效；`agent.model.current()` 读取（`runtime-types.ts:54-72`）。调用方自己负责校验模型可用。
- 默认路由：`ctx.agentDefaultModel.currentSelection()`。

## 8. 可照抄的源文件

1. `$N/dsh-schedule/src/runtime.ts`（:385-400 的 `send`、:458-512 的建会话）：定时器 → `sessionController.create({sessionId, cwd, agentPreset})` → `resolveAgent` → `followup` → `whenIdle` → `sessions.flush`。最贴近你的需求。
2. `$N/dsh-headless/src/index.ts:294-435`：直接 `ctx.agents.create`，含权限设置和取最终回答。
3. 本机第三方插件 `~/.dsh/profiles/web/node_modules/dsh-aurabot-qq/src/chat/hub.js`（:849-853、:1007-1014、:235-248）是纯 JS 的同类实现，但非官方，写法与当前 API 有出入，仅作参考。

`im`、`webhookRuntime` 两个包不在这两个位置，未找到源码。

## 与预期不符 / 有坑的地方

- **工具和压缩都在 preset 里**：不 mount preset 的 agent 没有 fs/bash 工具，也**没有自动压缩**，常驻主 agent 会撑爆上下文。
- **全局工具默认全带**：Host 层的 MCP（本机有 redfox、codegraph）会进每个 agent 的工具表。Host 层其它已装第三方插件的工具我未逐个确认注册层级。建议一律 `restrict({allow:[…]})`。
- **`ask` 加无浏览器会无限挂起**，该轮永远等不到 `turn/end`，必须设 `never`。
- **Host 重启后 agent 不是 live**。需要 `ctx.agents.resume({resumeSessionId, setup})` 并重新 mount preset、重做 restrict（作用域注册不持久）；或用 `ctx.sessionController.resolveAgent(id)`，它自动恢复并挂上记录的 preset，返回 `{agent} | {error}`。
- **两条创建路线的取舍**：
  - `ctx.agents.create`：有 `dispose()` 句柄，但不进 Workspace。
  - `sessionController.create`：自动挂 preset，但拿不到 `setup` 钩子，restrict 只能事后在 `agent.ctx` 上做（并自行保存 disposer，见 `practices.md:19`）。aurabot 的源码注释还提到它没有删除/关闭接口。
- **`setup` 里只组合、不驱动**，不能在里面 followup（`dsh-agent/src/index.ts:127-129`）。
- **创建时机**：官方先 `await ctx.get('loader')?.await()` 再建 agent（`dsh-headless/src/index.ts:297`），避免工具半组合。
- **`permissionPresets.set` 之后再改审批**，`current()` 会显示 `custom`，属正常。
- **`cordis_inspect` 的 Service 目录是静态目录**，列出某服务（如 `compaction`、`im`）不代表 Host 层真挂了。
