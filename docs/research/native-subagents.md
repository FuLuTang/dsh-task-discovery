# 调查报告：native-subagents

> 只读调查的原始结论（DSH 0.2.3-alpha.3）。标注“未实测/未验证”的条目以阶段 0 探针结果为准，见 ../dev-notes.md。

**结论：推荐路线 A，可以借用 B 的个别能力。** 路线 B 真正白得的东西不少，但有两条硬伤：渠道判断“无变化”时也没法不打扰主 Agent；空闲 50 分钟后压缩基本做不了。另外主 Agent 必须一直在线。以下全部来自只读查源码和文档，没有修改、安装或重启任何东西。下文文件路径中的 `S`、`N`、`D` 分别指：

- `S` = `dsh-subagent/src`
- `N` = DSH 安装根下的 `node_modules/@deepseek-ai`
- `D` = DSH 安装根下的 `docs`

## 1. `startActivation` 的 spec 能指定什么

`spec` 的完整字段（`D/subsystems/subagent.zh.md:41-135`）是：`provider`、`label`、`name`、`childId`（预留 sessionId）、`prompt`（必填，建好立刻跑一轮）、`parent`、`signal`、`delivery`（`'parent'|'caller'`）、`cwd`、`agentPreset`（只有 spawn 支持）、`agentOptions`（provider/model/effort）、`outputSchema`、`maxDepth`。

- **能指定：** 名字、sessionId、模型、cwd、独立预设（可以跟父不同）。
- **spec 里没有：** 工具白名单、提示词段落、沙箱模式。
  - `persona`/`toolFilter` 只在冷恢复时从历史 descriptor 里重放（`S/child-agent.ts:150-157`）。
  - spawn provider 的注释写明“The selected preset owns persona and tool composition”。
- **沙箱：** 只继承父会话的显式沙箱覆盖，审批钉成 never（`child-agent.ts` 里的 `captureDelegatedPolicyOverrides`）。
- **自定义 provider 不解决问题：**
  - `prepareContinuable` 只能返回 `{seed?}`，管不了组装（`D/subsystems/subagent.zh.md:184-192`、`:413-428`）。
  - 走 `start()` 会变成一次性外部执行：不接受后续消息，UI 里也是打不开的叶子。

**变通（未实测）：** 在 `agent/created` 里按 childId 识别渠道，给它的 `agent.ctx` 挂上工具限制、提示词段落，并写一次只读沙箱。每次唤醒都会新建 Agent，所以这个监听会自动重挂（`practices.md:19`）。另一种做法是每个渠道一个预设，但预设只能通过 bundle 补丁声明。

```ts
ctx.on('agent/created', ({agent}) => { if (!isChannel(agent.id)) return
  agent.ctx.tools.restrict({allow:[...]}); agent.ctx.systemPrompt.section({...})
  if (!ctx.sandboxPolicy.overrideOf(agent.session)) setSandboxMode(agent.session,'read-only') }) // session-mode.ts:53
```

## 2. 常驻与反复唤醒：插件代码可以做

有两种方式，都能从定时器回调里调用：

- `ctx.subagents.sendMessage(mainAgent, childId, content, {signal})`（`S/manager.ts:588-604`）。要求 `mainAgent` 是活的那个 Agent 实例；消息会带前缀 “Agent lead sent a message:”。
- `ctx.subagents.prompt({requestId, childSessionId, delivery:'queue', content}, signal)`（`S/index.ts:490-532`）。进程内直接调用不经过网关鉴权，消息记成用户消息。

两种方式都会把冷的子代理恢复起来。前提是**树根（主 Agent）必须在线**，否则抛 `CONTINUATION_UNAVAILABLE`（`manager.ts:632-637`）。没有找到轮数或寿命上限。这是官方语义（“idle target starts a turn”），但文档里的典型场景是模型调用 `send_message`，没写定时器场景。

## 3. 完成通知：每轮都发，插件拦不住

- **触发条件：** 每一轮结束、收件箱为空时，activation 关闭，然后通知直接父会话（`manager.ts:1173-1222`、`:1324-1346`）。
  - 父空闲：走 followup，会唤醒它。
  - 父在忙：走 steer，并进当前这轮。多个通知不保证合并。
  - 父不在线或 fiber 不是 ACTIVE：**静默丢弃**。
- **内容：** 一行摘要 + 子代理最终回答全文，没有截断（`S/continuation-messages.ts:142-176`）。回答为空时写 “It left no closing message.”，照样唤醒父会话。
- **不能抑制：**
  - 没有钩子。插件能监听的 `subagent/end` 是在通知发出之后才 emit 的（`manager.ts:1308-1317`）。
  - `delivery:'caller'` 只管首轮。冷恢复时 delivery 默认回到 `'parent'`（`manager.ts:1089`、`:1468-1483`）。

## 4. 并发与容量

- 默认上限 8（`S/index.ts:199-202`），本机被设成了 12，全树共享。
- 只算正在启动、运行、停止中的子代理；跑完即释放（`manager.ts:1305-1306`）。所以 10 个空闲渠道不占名额。
- 满额时**直接抛** `ACTIVATION_LIMIT_REACHED`，不排队（`S/activation.ts:29-36`、README:59）。批量唤醒会和主 Agent 自己开子代理抢名额，插件必须错峰并重试。
- 深度：子代理是父深度 +1。模型工具默认 `maxDepth` 为 1，所以渠道子代理不能再往下开子代理。插件调用时可以不传 `maxDepth`（`child-agent.ts:49-58`）。

## 5. 重启后的恢复

- 驻留表只在内存里。重启后子代理**不会自动恢复**；未被认领的收件箱消息会保留，但不会自己开跑。
- 插件需要的顺序：
  1. 先把主会话恢复为在线 Agent（`ctx.agents.resume`）。
  2. 再用 `sendMessage` 或 `prompt` 唤醒渠道，冷恢复会重放预设（`manager.ts:1427-1491`）。
  3. 上面第 1 条的 `agent/created` 监听会自动重新挂载工具限制和提示词。

## 6. 子代理会话上的限制

- **`compactNow`：** 要求 Agent 处于空闲且在线（`dsh-compaction/src/index.ts:77-86`）。子代理只在干活时存在，空闲 50 分钟后根本没有可压缩的 Agent。
  - 可选替代：唤醒时在 `agent/created` 里先压缩（未验证）。
  - 或者干脆依赖自动压缩。
- **换模型：** `selectModel(childId, sel, {kind:'user'}, signal)`，插件可以直接调。会以维护方式恢复，不占名额；要求子代理没有待处理输入（README:85-87）。
- **沙箱：** 见第 1 条。
- **`session/agent-busy`：** 会话控制器把 `origin:'subagent'` 的会话交给子代理路由处理，按普通地址读就会报这个错（`N/dsh-api-session-controller/src/agent.ts:99-113`、`src/history.ts:73-76`）。
  - 远程读历史要用 `{kind:'subagent', parentSessionId, childSessionId}` 地址。
  - 插件取回答最好监听 `subagent/end` 的 `lastAssistantMessage`（`S/types.ts:123-132`）；只有首轮有 `result` promise。
- **父会话压缩：** 子代理目录是父会话日志的投影，descriptor 跨压缩保留（README:163）。目录本身会保留是我的推断。

## 7. 用户界面

- 会话面板里有“子智能体”分栏：显示状态、耗时、token 和名字（`N/dsh-client-ui-subagent/README.zh.md:13`、`:27`）。
- 可以点开子代理对话，也能直接发消息和 Stop（走 `subagents/prompt`；要求树根在线，见 README 第 47-49 行）。
- 普通侧栏里不显示子代理。
- 父会话归档：正在跑的子代理被停掉，之后的步骤被拒绝（`S/archive-admission.ts`）。删除时会怎样：**未找到**。

## 8. Agent Teams

- 本版本**没有 `spawn_teammate`**。所谓队友就是普通子代理，再加一个任务板（`N/dsh-tool-agent-team/README.zh.md:13`、`:33`）。
- Team 模式默认关闭，需要按会话开启（`dsh-agent-team/README.zh.md:28`）。
- 没有额外的程序化接口。对“常驻队友”这个需求没有帮助。

## 9. 对主 Agent 的副作用

- 主 Agent 的提示词里固定会有 “You are the root agent…” 加上工具指引，但这和有没有子代理无关（`dsh-tool-subagent-control/src/index.ts:86-117`）。
- 不会每轮注入子代理状态列表；模型要调用 `list_agents` 才能看到。
- 主 Agent 的模型能用 `send_message` 随意唤醒渠道（花钱）。`interrupt_agent` 内置配置默认关闭（Team README:83）。
- 每份汇报都以全文进入主 Agent 的上下文。

---

**① 路线 B 做不到或很别扭的地方**
- 工具白名单、提示词段落、只读沙箱都不能写在 spec 里，要靠 `agent/created` 或预设绕。
- 渠道判断“无变化”时没法不唤醒主 Agent，通知也没法截断。
- 空闲 50 分钟后没有活的子代理可压缩。
- 主 Agent 必须一直在线，否则唤醒失败、通知丢失。
- 和主 Agent 自己开的子代理抢名额，满了直接报错。
- 主 Agent 的模型能看到并乱唤醒渠道。
- 父会话归档后所有渠道一起停。
- 读历史要走专门的子代理地址。

**② 路线 B 相比 A 白得的能力**
- 汇报自动送达并唤醒主 Agent，父在忙时自动 steer 进当前这轮。
- `send_message` / `list_agents` / `wait_agent` 现成可用。
- UI 里有子代理树、状态、耗时、token，可以点开对话直接发消息。
- 冷恢复和模型选择都会持久化。
- 主会话归档时会联动停止渠道。

**③ 一句话推荐：** 走路线 A（独立会话，插件自己决定要不要、什么时候、以什么摘要通知主 Agent）。如果想要 UI 树，再单独评估；不建议为了它接受“每轮必唤醒主 Agent + 主 Agent 必须常驻”这个代价。
