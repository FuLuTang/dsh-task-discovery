# 调查报告：preset-session

> 只读调查的原始结论（DSH 0.2.3-alpha.3）。标注“未实测/未验证”的条目以阶段 0 探针结果为准，见 ../dev-notes.md。

## DSH 宿主插件调研：预设、会话、压缩与提示词（只读，未改动任何文件）

路径缩写：P = `…/@deepseek-ai/dsh/node_modules/@deepseek-ai`，D = `…/@deepseek-ai/dsh/docs`，S = `~/.dsh/profiles/web/…/dsh-doc/references`。

### 1. 预设怎么选才能在别人的 DSH 上也能用

**a) 官方预设只有 4 个**：standard、ptc、minimal、cordis（P/dsh-web-app/package.json:53-56）。`standard-whale` 是你自己 profile 里的预设，不是官方的（profile cordis.patch.yml:79,230）。

| 预设 | bash | fs | web | 压缩 | subagent |
|---|---|---|---|---|---|
| standard | 有 | 读写 | 有 | compaction-basic + tool-result-pruner | 有 |
| ptc | 同 standard | | | | |
| minimal | 持久 bash 终端 | 只开 readImage | 无 | 有 | 无 |
| cordis | 有 | 有 | 有 | 有 | 有 |

- 出处：standard.patch.yml:21-123；ptc 多了 tool-registry-ptc，模型只能调用 `run_code`（ptc.patch.yml:127）；minimal.patch.yml:17-50。
- **没有哪个预设能保证一定存在**：它们都由 dsh-web-app bundle 注入。默认预设是 standard（P/dsh-web-app/cordis.patch.yml:679），但用户可以改默认值，也可以用同 id 覆盖 standard 的整个 plugins 列表（S/compositions.md:51）。

**b) 插件可以自带预设，两种方式都行：**
- 代码里调用 `await ctx.agentPresets.register({id, name?, description?, order?, plugins})`（dsh-agent-preset-registry/src/definition.ts:6-12、index.ts:107）。id 重复会抛错。
- 或在 bundle 的 patch 里插入一行 `@deepseek-ai/dsh-agent-preset`（S/compositions.md:29-45；dsh-agent-preset/src/index.ts:27）。
- 可以只放最小集合：
  - `dsh-tool-fs` 配 `{read:true, readImage:true, write:false, edit:false}`（dsh-tool-fs/src/index.ts:48-58）；
  - `dsh-tool-web` 配 `{search:false, fetch:true}`（dsh-tool-web/src/index.ts:60）；
  - 再加 compaction 组。
- 官方态度：这正是官方推荐的做法——预设内插件负责“按作用域贡献工具、人设、提示词段”（S/compositions.md:73-75）。

**c) 推荐做法：** 渠道 Agent 挂载自带的预设 `xxx-channel`（最小集合）。主 Agent 挂载自带的 `xxx-main`（最小集合加配置用工具）；想复用用户的完整工具，就先用 `resolve()` 检查 standard 是否可用，不可用再回退到自带预设。

注意一个 Agent 只能绑定一个预设，再次 mount 会替换掉原来的（index.ts:277-289）。

### 2. 主 Agent 走哪条创建路线

**结论：用 `sessionController.create`，插件专属工具用 `AgentToolRegistry` 加 `agent/created` 挂上。**

- 每次会话被创建或恢复，都会触发 serial 事件 `agent/created`，并且是在第一次组装提示词之前（dsh-agent/src/runtime-types.ts:277-291）。
- 用户在侧栏打开会话时，如果请求带 `activate:true` 且会话不是 subagent，会在后台走 controller 的恢复流程：重新 mount 预设，然后再次触发 `agent/created`（dsh-api-session-controller/src/web/controller.ts:62）。
- 官方的按会话出工具写法见 dsh-tool-web/src/readiness.ts:6-61；规范说明见 D/upgrade-guide/v0.2.3-alpha.2/tool-registry-roots/guide.zh.md:26。

```ts
import { AgentToolRegistry } from '@deepseek-ai/dsh-tools/pipeline'
const reg = new AgentToolRegistry()
ctx.effect(() => reg.register(myTool))
ctx.tools.include(reg)                       // 宿主作用域一次性引入
const arm = (a) => a.id === MAIN_ID && reg.set(a, [myTool.name])
ctx.on('agent/created', ({ agent }) => { arm(agent) })
for (const a of ctx.agents.list()) arm(a)  // 插件热加载时补挂
```

- 别的 Agent 看不到这些工具（agent-tools.ts:23-49）；插件卸载时由 effect 自动清理。
- 只给这个会话的提示词段：在 `agent/created` 里调用 `agent.ctx.systemPrompt.section(...)`（作用域贡献），并把返回的 disposer 也登记到插件的 `ctx.effect` 里。

### 3. 会话与工作区

- 用 `sessionController.create({workspaceId, sessionId, agentPreset})`。它会自动执行 `attachSession`；`workspaceId` 和 `cwd` 只能二选一（commands.ts:120-157）。
- `workspaceRegistry.create(path, title)` 遇到同一路径会返回已有的工作区；目录不存在时直接抛原始 `ENOENT`，路径不是目录也会报错（D/subsystems/workspace.zh.md:130；dsh-workspace/src/index.ts:263-268）。插件需要先自己 mkdir。
- 前端跳转：客户端插件里可以用 `ctx.uiWorkspace.openSession(sessionId)`（dsh-client-ui-workspace/src/client/navigation.ts:47,153）。宿主侧未找到主动导航的 API。

### 4. `origin:'side'` 且不带 `parentSession`

- `'side'` 官方本来用于 side chat：`fork(origin:'side')` 会把来源会话记为 `parentSession`，从来源会话的右侧栏打开（commands.ts:223-307；tree.ts:240-255）。
- 不带 parent 也能通过格式校验（dsh-session/src/validation.ts:47；jsonl format.ts:179-184）。
- 我检查过的 dsh-schedule、compaction、file-upload、action-cards、archive gate、subagent manager，都只对 `origin==='subagent'` 特殊处理，所以按代码看创建、跑一轮 followup、compactNow、resume 都可以正常进行。以上是读代码的判断，没有实际运行验证。
- 唯一要注意的：`currentRowSessionId` 和面包屑会停在这个会话本身，不会往上找父会话（tree.ts:49）。
- 没发现有代码按 side 清理临时会话。
- 语义冲突：`dsh-tool-session-query` 不过滤 origin，模型通过会话列表工具仍可能看到这些渠道会话。

### 5. dispose 与会话日志

- `dispose()` 只做这些：停止循环、注销 agent、把会话移出**内存** store（D/subsystems/core.zh.md:37）。
- 持久化层是 “append-only”（D/subsystems/persistence.zh.md:391）。没找到任何删除会话日志的 API，只有 `workspaceRegistry.archiveSession`（只做归档、阻止继续运行，D/subsystems/workspace.zh.md:173）。
- 所以常驻渠道会话的日志会一直增长，冷恢复时也要读更长的日志。这是推测，未实测体积影响。

### 6. 压缩的成本与条件

- **会调一次模型**（dsh-compaction-basic README.zh.md:12）。用哪个模型：优先 `summarizationProvider/Model` 配置，其次是“产生最新助手消息的模型”，再回退到最近请求的目标和 AgentOptions（README.zh.md:72；summarizer.ts:131-138）。也可以用 `modelPolicies` 按模型单独配置（index.ts:115-127）。
- 这些配置写在预设里的 compaction-basic 行上，所以只有自带预设才能把它指定为便宜模型。代价是放弃热前缀缓存复用（README.zh.md:248）。
- **会话很短时返回 `null`**；agent 不空闲时抛 `ManualCompactionError('busy')`（index.ts:437-484；region.ts:142-149）。
- **缓存**：摘要请求本身复用前缀；压缩之后，系统头之后的历史全部换掉，那部分缓存失效。系统提示词会整份重置（D/subsystems/system-prompt.zh.md:49）。

### 7. 每轮注入变化的文本

- `section` 和 `context` 的 `text` 都可以是 `(AssembleContext)=>string`，每次组装都会重新求值（system-prompt.zh.md:66,102）。
- `section` 一变，就追加一条 system update。`context` 被官方称为“缓存安全结构”：只在快照变化时作为 user 角色快照追加到历史之后（:92）。
- **推荐：** 稳定的人设放 `section`（静态文本）；会变化的笔记、渠道说明放 `context`，并设 `required:true`，避免运行时上下文被关闭时一起被抑制。`variable` 只适合插值进模板。

```ts
agent.ctx.systemPrompt.context({
  name: 'xxx-notes', order: 900, required: true, interpolate: false,
  text: () => notesStore.current(),   // 内容不变就不追加
})
```

### 有坑/与预期不符
1. 文档没写 compactNow 会忽略 `retainTokens`：它以 0 调用 `selectCompactableRange`（index.ts:449-452），**只留下最后一个节点**。每轮都调用的话，每轮都把整段历史摘要一遍，多一次模型调用，逐字上下文也全部丢失。建议改为挂上 compaction-basic、在配置里设 `auto` 和阈值，让自动压缩处理（README.zh.md:32）；或者只在 `tokenMeter` 超过阈值时才调 compactNow。
2. 自带预设会出现在用户的预设选择列表里，没有隐藏字段，用户可能拿它去开普通会话。
3. 0.2.3-alpha.2 起，`tools.register(tool,{when})` 已经移除，必须改用 `AgentToolRegistry`。
4. 会话日志无法删除。
5. `standard` 可能被用户整体覆盖，不能假设里面一定有 compaction。
