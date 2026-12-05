# 第四轮改版：渠道改为登记对话 + 界面改版（任务发现&推荐）

本文件记录第四轮已获用户批准的决策与实施计划。与 PLAN.md、REVISION-3.md 冲突处以本文件为准。

## 目标与验收
- 每个渠道 = 同工作区内一个登记过的普通对话（左侧可见），生死由插件按本文件规则管理；不再使用原生 subagent。
- 渠道每轮结束自动以插话方式回传主对话；主对话失效时冻结，所有落盘数据保留。
- 改名「任务发现&推荐」，界面按 ChatGPT 推荐样式改版，管理页理清模块层级，渠道改卡片网格。
- 本机实测：先在临时主对话上用 deepseek-flash 跑通全流程；再归档现有主对话，新建干净主对话并自动开始配置（Opus）。单元测试全过，文档同步。

## 已定决策
- **冻结（主对话失效）**：脚本停跑、插件不唤醒任何 agent；条目照常显示可点；渠道、脚本、队列、状态全部保留；新主对话建好后直接接手原渠道对话（历史保留）；插件只认当前绑定的主对话，不自动改绑。冻结期间用户手动给渠道对话发消息，渠道照常运行，回传落盘排队，新主对话建好后交给它。
- **启用开关**：新建默认启用；主对话也能开关；每次开关记录是谁改的（界面 = user，工具 = agent），只记录不锁定，主对话能看到标记。停用渠道：不归档对话、参数与对话关联不动；插件不唤醒；主对话工具照样列出（占位）但不能互发消息；用户手动发消息时在模型调用前拦住，并尽量在对话里显示「该渠道已停用」。
- **渠道对话失效**：渠道正常但对话已归档/不存在 → 下次轮到它时自动新建并绑定。
- **删除渠道**：管理页与主对话工具同义 = 停止并归档渠道对话 + 删除脚本与渠道目录，不可撤销。主对话只在用户明确要求时删（含按要求合并）。内置「对话」渠道不可删，只能开关。
- **回传**：每轮结束统一回传一次；内容 = 本轮所有正文按顺序拼接（不含思考、工具）+ 结束时的错误（余额、限流、传输、拒答等，不含压缩提示）；无正文也无错误时回传「本轮结束但没有输出正文」。用户自己在渠道对话里发起的轮次也回传；`td_channel_ask` 发起的那一轮答案已作为工具结果返回，不重复回传。一律插话（steer）：主对话运行中（含用户自己的轮次）下一步可见，空闲时唤醒。
- **命名**：主对话创建时标题「主对话」，渠道「渠道 · <名字>」，只在创建时设一次，之后只靠 sessionId 绑定。
- **改名与用词**：中文「任务发现&推荐」，界面「建议」统一改「推荐」；英文「Task Discovery & Suggestions」；插件描述注明灵感来自 ChatGPT 首页输入框下方的主动推荐。
- **只保留文内链接**：去掉事件的 `link` 字段；链接只能以 `[文字](https://…)` 写在条目文字里，一条可多个；新对话页与已有对话单行都一样。
- **压缩**：沿用现有逻辑（渠道预设 thresholdRatio 0.25，插件自己的空闲压缩照旧）。

## 宿主改动（agent-runtime）
1. **渠道对话生命周期**（`host/agents.js` 重写渠道部分）：删除原生 subagent 那套（创建、登记、核对、命名、`subagents.prompt` 唤醒、按 subagent 选模型）。新增 `ensureChannelSession(channelId)`（按渠道串行）：记录里的对话有效就用；否则 `sessionController.create({workspaceId: 插件工作区, agentPreset: 渠道预设})` → `ctx.sessionTitle.rename(session, '渠道 · 名字')` → `workingDirectory.set` 把沙箱根指向渠道状态目录 → `agent.model.select` 设渠道模型。创建渠道时立即建对话；失效时下次轮到它再重建。新增 `channelTurn`：`followup` 投递（来源 kind `task-discovery`），用 `agent/inbox/claimed` + `turn/end` 认领本轮，计量照旧（参考 b749498 的 agents.js 878–1006）。新增 `archiveChannelSession`（`archiveSession(id, {stopActivity:true})`）。模型同步：已加载立即切；未加载记待切模型，下次唤醒再切。
2. **自动回传**（新文件 `host/relay.js`）：监听渠道对话 `session/event`，按轮累积 `assistant/message` 的 text 块（`extractTextContent`）；`turn/end` 时组装：`error`/`interrupted` 附错误码与信息；`blocked` 不回传；`td_channel_ask` 发起的轮次不回传。投递：主对话有效 → `agent.steer`（消息 `source:{kind:'task-discovery', form:'notice', summary:'渠道 X 汇报'}`）；当日上限已满或失控保护已触发 → `agent.inject`（不唤醒，下次运行时可见）；主对话无效 → 写入持久队列 `state.pendingRelays`（有上限，超出丢最旧并记一笔），新主对话的开始配置消息带上它们。回传不受「用户最近在用主对话就让路」限制。
3. **停用拦截**：`agent/pre-step` 对停用渠道的对话返回 reject。实测两种可见提示：`agent.inject` 一条 notice 消息，或 pre-step 返回 `enter` 带提示；能显示且不调模型就用，否则只拦截并写进文档。同时确认插件 pre-step 与压缩 pre-step 的先后。
4. **冻结**（`host/scheduler.js`）：撤回 §9「主对话失效时脚本照跑」那一半；主对话非 ok 时不跑脚本、不唤醒、不发开始配置；条目接口照常。
5. **工具**（`host/tools-main.js`）：`td_channel_list` 列出停用渠道，每项带启用状态、`enabledBy`（user/agent）、对话状态（ok/archived/missing/none）、标题。`td_channel_upsert` 可改 `enabled`（记为 agent），新建默认启用并立即建对话。`td_channel_delete({channelId, mergeInto?})` 与管理页同义，带 `mergeInto` 时被删渠道仍在的事件与锚点改归目标。新增 `td_channel_scripts_move({from, to, scriptIds})`（连同脚本文件与进度状态）。恢复 `td_channel_ask(channelId, question)`（同轮等答案作为工具结果；停用时报错说明）。事件 `title` 允许多个 `[文字](url)`，只认 http(s)，长度按可见文字算；删除 `link` 字段。
6. **提示词**（`host/prompts.js`）：主 Agent——渠道是本工作区普通对话、一一对应、每轮结束自动回传；能开关但要看清哪些是用户手动改的并尊重其意图；删除、合并只在用户明确要求时做；条目用文内链接。渠道——本轮正文会全部回传主对话。开始配置两种：完全初始化（无渠道）/ 已有渠道（列出启用与停用及 enabledBy）。首次发现补一句（不点名具体工具）：尽可能使用当前所有 agent 内获取消息的工具、本机装的工具（优先 CLI 或 MCP），广泛发现可流程化监控、带账号属性的渠道。
7. **预设**：主预设去掉 `dsh-tool-subagent-control`；渠道预设不变。主对话创建后标题设为「主对话」。
8. **路由**：`/status` 的 `main.state` 不变，新增 `frozen`（主对话非 ok 为真）；渠道项新增 `session.state`、`enabledBy`、`title`。`PATCH /channels/:id` 改 `enabled` 记为 user。`DELETE /channels/:id` → `{ok, archived, filesRemoved}`，内置渠道 400。`POST /channels/:id/open` 先确保对话存在再返回 `{sessionId}`。
9. **迁移**（`migrateRevision4`，标记 `revision4Migrated`）：渠道记录删 `agentName/agentParentId/agentRecordedAt`、清空旧 subagent `sessionId`；新增 `enabledBy`；事件 `link` 并入 `title` 末尾 `[链接](url)`；`kickoffPending` 改 `{mode:'init'|'existing'}`；删除渠道后留只含 id 与名称的墓碑。
10. **测试**：见计划；假 DSH 换为 sessionController/sessionTitle/workspaceRegistry/workingDirectory；删除 subagent 用例。

## 前端改动（client-dock）
1. 改名集中到词典键 `app.name`；中文「建议」→「推荐」；改用词断言测试。
2. 管理页：模块卡片（细边框、标题栏、说明、计数），模块内小标题二级样式。渠道卡片网格 `repeat(auto-fill, minmax(220px, 1fr))`：图标+名称、两三行元信息、底部左开关右删除；手动改的开关显示「手动」小标记；停用虚线边框、图标变灰、「已停用」标签；删除确认列三项后果；点卡片弹出对话框编辑；显示渠道对话状态与「打开对话」。主对话文案改冻结语义，删 subagent 文案。
3. 新对话页推荐（位置不变）：无边框无底色，悬停淡底色，图标 20px；容器宽 = 最长条目 + × 位置，居中，最宽不超过输入框；指针在列表内锁宽。文内多链接：虚线下划线 + 小 ↗，悬停提示「打开」；结构为整行填入按钮 + 文字层 + 链接层。动画：× 后淡出并收起行高、其余平滑上移，新条目淡入上滑 4px，≤200ms，减弱动态效果时关闭，淡出中 inert 且焦点跳过。
4. 已有对话单行：链接内嵌；长按 = 悬停的伸长展开；当前对话发送过消息后推荐栏一直隐藏（`pendingSubmissions` 出现新 `requestId`），只存本次前端状态，切换对话或刷新后恢复（从插件面板切回待实测）。
5. 详情卡片（悬停或长按）：顶部图标 + 条目原文（链接可点）；下方完整提示词，超高部分底部渐隐，卡片高度固定。
6. 测试：链接解析纯函数（只认 http(s)）、宽度规则、发送后隐藏、动画状态机、卡片网格、删除确认、停用与手动标记、用词断言。

## 发布文案（release-polish）
locale 标题与描述（注明灵感来源）；README 中英文与 DETAIL 写清：渠道是普通对话、冻结、开关与「手动」标记、回传、删除、合并、开始配置、已知限制。

## 本机实测与收尾
1. `node --check` + 全部测试后再热重载。
2. 临时主对话 + deepseek-flash 实测：两种开始配置、渠道对话创建/标题/工作区、回传（运行中插话、空闲唤醒、错误、无正文）、停用拦截与提示、冻结与排队交付、删除与合并、渠道对话被删后自动重建。测完归档临时对话、配置还原。
3. 清理第一版 4 个未登记旧渠道对话目录（`~/.dsh/sessions/--home-<user>-.dsh-data-dsh-task-discovery-workspace-channels-*`）。
4. 归档现有主对话 `session-fceeedcd…`，执行迁移，`/main/create` 新建「主对话」，自动开始配置（用户的 Opus 设置）。
5. fix-verify 审宿主、ux-review 审界面，修完提交。
6. 留给用户在界面上看的项目见计划。

## 已知风险
- 停用拦截时用户发的那条消息不会留在对话里（DSH 机制）；可见提示以实测为准。
- 插件 pre-step 与压缩 pre-step 先后未确认，最坏情况是被拦截那一轮先做一次压缩。
- 渠道对话工作目录在界面上显示为其状态目录。
- 回传插话会唤醒主对话、计入用量；额度满时只注入不唤醒。
- 旧主对话下 3 个原生 subagent 随旧主对话归档被 DSH 冻住，无需另外处理。
- 不重启 DSH。
