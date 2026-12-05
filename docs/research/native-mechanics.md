# 调查报告：native-mechanics

> 只读调查的原始结论（DSH 0.2.3-alpha.3），未实测项以真机试验结果为准。

## 渠道子代理走原生路线：调查结果（只读，DSH 0.2.3-alpha.3）

结论：原生路线能做，前提是主 Agent 一直在线；但每轮结束都会通知并唤醒主 Agent，这一点官方没有办法关掉，只能用钩子近似拦截。全程只读：没改文件，没调用任何会改状态的接口，没有在真机上验证。下文 `S` 指 `dsh-subagent/src`，`N` 指 `…/dsh/node_modules/@deepseek-ai`。

### 1. 由插件创建常驻子代理

用 `provider: 'spawn'`。它支持单独指定预设、模型、`outputSchema` 和深度上限，也不继承父会话的上下文（`N/dsh-subagent-spawn-in-process/src/index.ts:38-46`）。

```js
const act = await ctx.subagents.startActivation({
  provider: 'spawn', parent: mainAgent,            // 必须是活的那个主 Agent 实例
  name: 'ch-github', label: `td:${channelId}`,     // label 必填
  childId: sid, cwd: stateDir,                     // cwd 写绝对路径
  agentPreset: 'task-discovery-channel',
  agentOptions: { provider, model },
  prompt: [{ type: 'text', text: '…' }], delivery: 'caller',
  signal: AbortSignal.timeout(60_000) })
// 返回 { childId, name, messageId, result: Promise<SubagentResult>, dispose() }
```

- **字段定义**：`S/types.ts:37-54`、`:152-199`。
- **父 Agent 的要求**：不是活实例就抛 `UNAUTHORIZED`（`S/index.ts:284-286`）。父正忙时可以创建，代码不检查父的状态。
- **名字**：
  - 规则是 `/^[a-z][a-z0-9-]{0,31}$/`，不能叫 `lead`，在同一父会话下不能重名，重名抛 `DUPLICATE_AGENT_NAME`（`S/names.ts:16`、`:78-101`）。
  - 名字记在父会话的目录事件里，目录只增不删，所以**删掉的渠道名永远不能再用**（`S/catalog.ts:149-163`）。
- **子会话 id**：可以自己指定。已存在时抛 `DUPLICATE_CHILD`（`S/manager.ts:392-400`）。
- **预设**：可以用插件自己注册的预设，靠 `presets.mount` 挂载（`S/child-agent.ts:190-197`）。
- **`prompt` 必填，一创建就进收件箱跑一轮**（`S/manager.ts:426-433`）。没有"只创建不运行"的接口。
  - 近似做法：对这个子会话在 `agent/pre-step` 里拒绝首步。这一轮会以 `blocked` 结束，结束原因记为 `refusal`，不调用模型（`S/lifecycle.ts:90-93`）。
- **`delivery: 'caller'` 的语义**：
  - 首轮提示后面不追加"结果会自动送达"那段说明（`S/manager.ts:429-431`）。
  - 跳过对父会话的完成通知，结果只通过 `result` 返回（`S/manager.ts:1325`）。
  - **只对这一次驻留有效**。冷恢复后一律回到 `'parent'`（`S/manager.ts:1089`，`restoreTarget` 不传这个字段）。
- **持久化**：子代理记录在父会话日志里（`subagent/catalog`），子会话本身也持久化，宿主重启后都还在。但重启后没有任何东西会自动恢复它；下一次给它发消息时，管理器按需冷恢复（`S/manager.ts:1427-1491`）。

### 2. 再次唤醒已有的子代理

| | `sendMessage` | `prompt` |
|---|---|---|
| 调用 | `ctx.subagents.sendMessage(mainAgent, childId, content, {signal})` | `ctx.subagents.prompt({requestId, childSessionId, delivery: 'queue'\|'steer', content}, signal)` |
| 出处 | `S/index.ts:386-393` | `S/index.ts:490-532` |
| 身份要求 | 发送方必须是活实例 | 只要求树根在线 |
| 送达方式 | 固定为 steer | 由 `delivery` 决定 |
| 在子会话里的来源 | `{kind: 'agent-message', form: 'relay', senderSessionId}` | `{kind: 'user', rpcId}` |
| 前缀文字 | `Agent lead sent a message: `（`S/continuation-messages.ts:64-76`） | 无 |
| 返回 | 消息 id，接收后才返回 | `{messageId}` |
| 出错 | 抛原始 `SubagentError` | 包成 `RemoteError`（`S/control.ts:88-98`） |

- **`prompt` 的两个副作用**：
  - 插件在进程内调用时没有调用者身份，所以不写 `principal`（`dsh-typert-protocol/src/principal.ts:14-17`）。这条消息因此和"用户本人发的消息"一模一样：现有的 `isOwnerMessage` 会误判，子代理的提示词也会把它当成人类用户说的话（`S/child-agent.ts:164-170`）。
  - 好处是 `rpcId` 由插件预先生成，可以靠它认定插件回合，不必等消息 id 返回。`sendMessage` 的消息和主 Agent 模型自己发的 `send_message` 无法区分，空闲的 agent 又会同步认领消息，插件拿到 id 时可能已经错过对应事件。
- **子代理的状态**：
  - 正忙：`queue` 排到下一轮，`steer` 进当前回合的下一步。
  - 冷：先恢复（要占一个并发名额），再投递。
  - 正在关闭：等关闭完成后重试（`S/manager.ts:1371-1405`）。
- **父不在线**：`sendMessage` 抛 `UNAUTHORIZED`；`prompt` 抛 `CONTINUATION_UNAVAILABLE`，再被包成 `subagent/delivery-unavailable`（`S/manager.ts:632-637`）。
- **定时器回调里调用**：可行，这些接口都不读 initiator。建议照官方 schedule 的写法包一层 `ctx.agents.withoutInitiator`（`N/dsh-agent/src/index.ts:372-374`、`N/dsh-schedule/src/runtime.ts:117`），只是归属标注上的规范，不是必需。

### 3. 完成通知

- **触发条件**：子代理一轮结束、空闲且收件箱为空时，这次驻留关闭，然后通知直接父会话（`S/manager.ts:1173-1222`、`:1305-1320`）。
- **内容**（`S/continuation-messages.ts:106-176`）：
  - 第一行摘要，例如 `Background subagent ch-x finished…`；
  - 然后是 `Its closing message:` 加最终回答的全部文本块，不截断；
  - 回答为空时写 `It left no closing message.`；
  - 子代理最后一个动作是给父发消息时，写"closing message is omitted"。
- **在父会话里的来源**：`{kind: 'subagent-settled', form: 'notice', summary, stopReason, senderSessionId: 子会话 id}`。父回合里看到这种来源的 `user/message`，就说明是被完成通知唤醒的。
- **怎样进入父会话**：
  - 父空闲：followup，开一个新回合。
  - 父正忙：steer，并进当前回合。
  - 父所在的树正在拆除：inject，不唤醒。
  - 父不在线或 fiber 不是 ACTIVE：直接 return，**通知丢失**（`S/manager.ts:1324-1346`）。
- **多个子代理几乎同时完成**：第一条唤醒父之后，父同步变为 running，后面几条都 steer 进同一回合。通常只唤醒一次；如果中间父的回合已经结束，就会多次唤醒。
- **哪些情况不通知父**：
  - 被取消（aborted）、拒绝（refusal）、出错（error）、空回答：**都照样通知**。
  - 不通知的只有三种：`delivery: 'caller'` 的那次驻留；准入失败回滚（`accepted` 为 false）；为换模型做的维护性恢复。
  - 近似拦截：在主 Agent 的 `agent/pre-step` 里把这类通知从本步消息里去掉；去掉后为空就拒绝这一步。代价是主会话日志里会留下一个以 `blocked` 结束的回合（`N/dsh-agent/src/runtime-types.ts:351`）。

### 4. 子代理的装配

- **每次唤醒都会触发 `agent/created`**：首次创建走 `agents.create`，之后每次走 `agents.resume`，每次驻留结束都会 dispose 掉实例（`S/manager.ts:1047-1064`、`:1280`）。
- **触发时机**：在 setup 之后（setup 会挂预设，并写入委派时的权限设置），在首条消息投递之前。监听器执行完之前，收件箱里的输入会被扣住（`N/dsh-agent/src/runtime-types.ts:278-291`）。
- **会话头里可用的字段**：`origin: 'subagent'`、`parentSession`、`delegationDepth: 1`、`isSeeded`、`agentPreset`，以及 `cwd`（这里是**父会话的** cwd）（`S/child-agent.ts:128-147`）。
  - 头里**没有名字**；首次创建时名字也还没写进父会话的目录。
  - 所以要用插件预先指定的 `childId` 来识别。另外 `label` 会写进子会话自己的 descriptor。
- **预设**：
  - 创建时指定的那个预设，会写成 `agent-preset/selected` 事件。
  - 首轮之后就被锁定，`select` 会抛 `agent-preset/locked`（`N/dsh-agent-preset-registry/src/index.ts:376-381`）。
  - 但每次恢复都读**当前注册的**预设定义（`dsh-subagent/README.zh.md:154`），所以想改装配，就改同一个 id 下的预设内容。
- **审批与沙箱**：
  - 继承父会话的显式沙箱覆盖；父会话处在 auto 或完全访问时，权限预设也一并继承；审批钉成 `never`（`S/child-agent.ts:247-254`）。
  - 插件在 `agent/created` 里再写 `setSandboxMode` 或 `setApprovalPolicy`，会排在这些事件后面，以后写的为准（`:256-262`）。主会话现在是完全访问，所以**必须**覆盖成 `workspace-write`。
  - `cwd` 传渠道状态目录即可：沙箱的工作区根优先取 `workingDirectory`（`N/dsh-sandbox-policy/src/index.ts:231-237`），而且跨重启保留（`dsh-subagent/README.zh.md:28`）。
  - 额外可写目录（`registerWritableRoot`）只登记在内存里，每次 `agent/created` 都要重新登记。

### 5. 模型

- **创建时**：用 `agentOptions` 指定，并会校验（`S/manager.ts:371-374`）。
- **之后切换**：`ctx.subagents.selectModel(childId, {provider, model, reasoningEffort?}, {kind: 'user'}, signal)`（`S/index.ts:427-434`）。
  - 子代理驻留中：直接记录，对后续步骤生效；已经准备好的那一步仍用旧模型。
  - 冷：以维护方式恢复（不占名额、不发生命周期事件、不通知父）。如果收件箱里有待处理输入，抛 `CONTINUATION_UNAVAILABLE`；如果 `agent/created` 里把它唤醒了，同样报错（`S/manager.ts:1452-1459`、`:753-788`）。
  - 更简单的做法：在 `agent/created` 里调 `agent.model.select`，就是现在 `refreshChannel` 的做法。代价是会覆盖用户在界面上给它选的模型。

### 6. 主 Agent 一侧

- Web 版里宿主层的 `tool-subagent-control` 是关掉的（`N/dsh-web-app/cordis.patch.yml:649-656`）。主预设只需加一行，**不用加整个 delegation 组，也不用给创建子代理的工具**：

```js
{ id: 'tool-subagent-control', name: '@deepseek-ai/dsh-tool-subagent-control', config: { interrupt: false } }
```

  - 依赖是 `tools`、`subagents`、`agents`、`systemPrompt`，都由宿主提供（`N/dsh-tool-subagent-control/src/index.ts:22`）。
  - 渠道预设里不要加这一行。这样子代理没有 `send_message`，最终回答就是完成通知里的全文。
- **系统提示词多出的内容**：三个工具的定义，加上必带的一段运行时上下文：`You are the root agent. Your name is "lead".` + `send_message` 用法 + `list_agents` 说明（`:91-108`）。
- **提问后回答怎么回来**：
  - `send_message` 只返回 `messageId`；回答通过完成通知回来。
  - 同一回合内要拿到回答，就用 `wait_agent` 等。它只等"下一步"收件箱，所以父正忙时 steer 进来的通知能等到（`wait-agent.ts:50-56`）。
- **主 Agent 能否中断或关闭子代理**：`interrupt: true` 时可以用 `interrupt_agent` 停止它的当前回合（保留收件箱）。没有关闭或删除的工具。

### 7. 并发与容量

- **规则**：上限按整棵树共享，取 `maxActiveSubagents`，默认 8，本机设成了 12。启动中、驻留中、停止中的都占名额；结算后释放，所以**空闲的冷子代理不占名额**；维护性恢复也不占。
- **满额时**：**同步抛** `ACTIVATION_LIMIT_REACHED`，不排队（`S/activation.ts:29-36`）。经 `prompt` 调用时变成 `subagent/delivery-unavailable`。
- **一个父会话下子代理的数量**：未找到上限。
- **深度**：插件不传 `maxDepth` 就不做检查，子代理深度为 1（`S/child-agent.ts:49-58`）。配置里的 `maxDepth: 3` 只影响模型端的委派工具。

### 8. 压缩

- `compactNow` 要求 agent 在线且空闲（`N/dsh-compaction/src/index.ts:77-86`）。冷子代理没有 agent 实例，插件**做不到**。
- **自动压缩照常生效**：渠道预设带 compaction-basic，它在每一步开始前（包括被唤醒后的第一步）按上下文压力自动压缩（`N/dsh-compaction-basic/src/index.ts:191-228`），这正好就是"先压缩再处理"。可以通过阈值配置来控制。

### 9. 父会话的变化

- **归档**：
  - 不带停止选项时，只要有子代理正在跑，归档会被拒绝（`N/dsh-workspace/src/index.ts:398-403`）。
  - 带停止选项时，取消正在跑的子代理。
  - 归档之后，父会话和子代理的每一步都会被拒绝（`S/archive-admission.ts:50-55`、`N/dsh-api-session-controller/src/archived-session-gate.ts:25-33`）。
  - 事件：`workspace/session-archived`、`workspace/session-unarchiving`、`workspace/session-stop`。
- **删除**：DSH **没有删除会话的接口**；界面上的"删除"就是归档。删除工作区只删登记，会话日志保留（`N/dsh-workspace/src/index.ts:327-337`）。
- **父会话换预设**：首轮之后被锁定，换不了。
- **父会话换模型**：不影响已经创建的子代理，因为子代理用自己日志里的 `model/selection`。
- **子代理本身**：可以单独归档（之后它的每一步都被拒绝），但不能删除，也不能从父会话的目录里移除。不再需要的子代理会永远出现在 `list_agents` 里（每个占一行 token），名字也一直被占着。

### 10. 用量记账

- 子会话里每次模型调用都是普通的 `assistant/message`（带 `data.usage`）。全局的 `session/event` 监听能看到，现有监听已经是全局的。
- `sessionStats`、`tokenUsage` 是按会话计算的投影，代码里没有按 origin 过滤（推断子会话可用）。冷会话可以通过 `sessionQuery.observeSession(childId)` 读到投影。

### 11. 现有代码哪些能留、哪些要改

- **直接复用**：
  - `presets.js`（主预设加上面那一行）；
  - `armChannel`、`refreshChannel`、`registerRoots`（在 `agent/created` 里按会话 id 装配）；
  - `channelToolFilter`、`toDshTool`；
  - 主 Agent 的工具和提示段、`deliverToMain`；
  - 计量与失控保护的算法（`turns.js`）。
- **必须重写**：
  - `doChannelAgent` 改为 `startActivation`；`channelTurn` 和 `runTurn` 在渠道这边改为 `subagents.prompt` 并按 `rpcId` 认定回合。
  - `askChannel` 改为由主 Agent 用 `send_message` + `wait_agent`；或者让工具立即返回，回答以通知形式回来。
  - `releaseChannel` 改为 `interrupt` 加停止唤醒，再用 `pre-step` 拒绝已停用的渠道。
  - **`turn-tracker` 的 `attach` 必须把渠道子会话排除**：在主会话的插件回合里新建的渠道子会话会被算成该回合的后代，回合结束时被取消。
  - **主会话被完成通知唤醒的回合**目前既不计量，也不切审批，无人值守时会卡在审批上。要把"本回合由 `subagent-settled` 开启"认定为插件回合（来源记为 report），并在第一步前切审批。
  - **渠道子会话的计量**要改为按会话 id 无条件计入，因为主 Agent 用 `send_message` 唤醒的回合不是插件回合。
- **可以删掉**：
  - `ownedHandles`、`side` 会话的创建与恢复路径、`SESSION_ID_PREFIX`；
  - 渠道那一支的 `doCompactTarget`；
  - "控制器持有的实例"相关分支（会话控制器拒绝恢复子代理会话，`N/dsh-api-session-controller/src/agent.ts:100`）。

---

### ① 做不到，或只能近似做到

- 让某一轮不唤醒主 Agent：只能在主 Agent 的 `pre-step` 里拦截，会留下 `blocked` 回合。
- 只创建不运行：只能靠 `pre-step` 拒绝首步，或者接受首轮跑一次。
- 对冷子代理手动压缩：只能依赖自动压缩。
- 主 Agent 不在线时唤醒子代理：做不到，期间的通知会丢失。
- 删除子代理、复用它的名字：做不到。
- 满额时排队：插件得自己重试。
- 插件发的消息带"非用户"标识：`prompt` 记成用户消息，`sendMessage` 又和主 Agent 的消息无法区分。
- 首轮之后更换子代理的预设：只能改同一个 id 下的预设内容。

### ② 必须先在真实 DSH 上试的点（按风险从高到低）

1. 插件 ctx 上的全局 `agent/created` 能否收到管理器建的子 agent；在里面写沙箱和审批是否生效，并压过继承来的完全访问。
2. `pre-step` 拒绝首步 + `delivery: 'caller'` 时，首轮是否确实不调模型、不通知父。
3. 进程内直接调 `prompt()`（不经网关）能否正常工作。
4. 主 Agent 在 `pre-step` 里过滤通知、切审批是否可行。
5. 在运行中的主会话上重新注册主预设后，什么时候才出现控制工具（推断要等主会话重启或恢复）。
6. 被通知唤醒的主回合并行发生时，并发名额与唤醒次数的实际表现。
7. 宿主重启后，先 `resolveAgent` 主会话、再唤醒子代理，这条链是否通畅。

### ③ 建议的最小可行实现路径

1. 主预设加上 `tool-subagent-control`（`interrupt: false`）。
2. 渠道的 `sessionId` 改为插件预先生成的 `childId`，名字用 `ch-<短 id>`，`label` 用 `td:<channelId>`。
3. 唤醒前先确保主会话的 agent 在线（`ensureMain` + `resolveMainAgent`）。
4. 创建渠道：先把 `childId` 写进库，再 `startActivation`（`spawn`、渠道预设、`cwd` 为状态目录、`delivery: 'caller'`），首轮在 `pre-step` 拒绝。
5. 定时器唤醒：在 `withoutInitiator` 里调 `prompt({requestId, delivery: 'queue'})`；按 `rpcId` 认定插件回合；捕获名额已满等不可投递的错误后延迟重试。
6. `agent/created` 里保留现有装配；`turn-tracker` 按上面第 11 节改。
7. 先在一个测试渠道上把第 ② 节前三项测通，再迁移已有渠道（旧的 side 会话停用即可）。
