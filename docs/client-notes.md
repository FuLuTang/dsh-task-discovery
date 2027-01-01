# 前端（Client 半）开发笔记

范围：构建管线、公共基础设施、`conversation.input.dock` 上的推荐条目（第一部分），以及 `plugins.bundle.config` 管理页（第二部分，见第 7–9 节）。
DSH 版本：0.2.3-alpha.3。路径缩写：`$N` = `<dsh-install>/node_modules/@deepseek-ai`，`CC` = `$N/dsh-client-ui-conversation/src/client`，`$D` = `…/@deepseek-ai/dsh/docs/subsystems`。

## 1. 文件结构

```
scripts/build-client.mjs     esbuild → client.js（CJS 包进 __ModuleLoader__.load 外壳），--watch，构建后自检
scripts/check-client.mjs     产物校验：加载格式、id、require 白名单、无 @deepseek-ai/、无 import()、≤320 KiB（不压缩，含管理页约 228 KiB）、node --check
scripts/gen-icons.mjs        lucide-static → client/src/icons.generated.js + host/core/icon-names.generated.js
client/src/
  index.jsx                  入口：inject/apply；样式、词典、共享 store、导航；SURFACES 列表
  constants.js               包名、命名空间、API 根、时序常量
  icons.generated.js         64 个 Lucide 图标（名 → [tag, attrs][]），默认 lightbulb
  api/http.js                apiUrl / apiRequest（document.baseURI + same-origin）
  api/feed-state.js          纯函数：响应规范化、rev 去重、可见条目、退避
  api/stream.js              SSE + 跨标签页 leader（Web Locks + BroadcastChannel）+ 60 秒轮询退路
  api/feed-store.js          共享缓存、每会话 observable source、点击/跳过（乐观隐藏 + 重试）
  i18n/{zh,en}.js            界面词典；problems.js（code → 文案，纯函数）；index.js（注册、日期格式）
  ui/Icon.jsx icon-name.js   图标组件：内置图标名或任意 emoji，回退顺序 事件 → 渠道 → 默认
  ui/hooks.js                悬停能力判断、ResizeObserver 宽度、useLatest
  ui/useHoverCard.js         悬停 0.4 s / 长按 / 键盘聚焦打开卡片，Esc、外部按下关闭
  ui/FloatingCard.jsx        fixed 卡片，经 useDocumentPortal 挂到 body；position.js 纯函数定位
  dock/register.js Dock.jsx  slot 注册与根组件
  dock/visibility.js         显示模式判定（纯函数）
  dock/row-layout.js         单行宽度分配、折叠判定、按基础布局命中测试（纯函数）
  dock/StackList.jsx RowStrip.jsx SuggestionItem.jsx ItemDetails.jsx ConfigHint.jsx useRovingRemoval.js
  styles/dock.css inject.js  CSS 以字符串打包，apply 时注入、卸载时移除
locale/en.json zh.json        bundle 元数据（meta.title/description/detail）
icon.svg                      36×36 图标：三行 DSH 蓝推荐条 + ✦，行首图标取自 Gmail / GitHub / Google Drive 品牌图形（来源 theSVG）
  admin/                     管理页，见第 7 节
test/client-*.test.js         node:test（前端部分约 90 项）
```

## 2. 用到的 DSH 前端 API 与出处

| API | 用法 | 出处（已读源码确认） |
|---|---|---|
| `window.__ModuleLoader__.load({id, factory(require)})`，factory 返回 exports | 产物外壳；exports 为 `{name, inject, apply}` | `$N/dsh-client-modules/src/client/system.ts:411`（`registered.factory(require)` → exports）；Loader 取 `exports.default ?? exports`：`$N/cordis-plugin-loader/src/index.ts:229-236`；模板 `dsh-doc/templates/decoration/client.js` |
| 可 require 的模块 | 只 `react`、`react/jsx-runtime`（白名单另含 `react-dom`、`react-dom/client`） | research/client-ui.md §5；`$N/dsh-client-modules/README.zh.md`「共享模块」 |
| `ctx.slots.inject(key, () => ctx.slots.register(opts, C))` | 注册 dock；owner 折叠时自动撤销 | `$D/slots.zh.md:31-56` |
| 注册项 `id/order/label(thunk)/locale/inject` | `order: 15`；`label: () => t(...)`；`locale: 'dshTaskDiscovery'` 得到 `t` | 运行时 `cordis_inspect Slots.listSubTree('conversation.input.dock')`；`$N/dsh-client-ui-slots/src/client/index.ts:800-830` |
| 注册项 `inject: (sessionId) => ({hooks:{feed, localeId}, actions})` | `hooks.x` → 组件 prop `useX(selector)` | `$D/slots.zh.md:182-184`；`$N/dsh-client-ui-slots/src/client/renderer.ts:43`（`use` + 首字母大写） |
| 标准 props：`sessionId useSession useInput inputActions useDocumentPortal useMediaQuery` | 读 `blank/subagent`、`phase/draft/attachmentIds`；`setDraft`；portal；`(hover: hover) and (pointer: fine)` | 运行时 inspect `standardProps`；`$D/slots.zh.md:152-176`；`SessionSnapshot`：`$N/dsh-api-session-controller/src/client/contract/snapshot.ts:69-94`；`InputState/InputActions`：`CC/contract/input.ts:280-340` |
| `inject: ['uiResponsive']` | `useMediaQuery` 的前提 | `$D/slots.zh.md:174` |
| `useDocumentPortal()` → FC，`onKeyDown` 文档级监听 | 卡片挂 body，Esc 关闭 | `$N/dsh-client-ui-renderer/src/client/document-portal.tsx` |
| 输入框聚焦 / 提示：`ctx.sessions.scope(id).get('conversation').input.for(scoped)` → `SessionInput.focus()`、`.notify(level, text)` | 点击后聚焦；点击/跳过失败时在该会话输入框下提示 | `CC/apply.ts:136-145`（同样路径）；`CC/contract/input.ts:180-240`；`$N/dsh-api-session-controller/src/client/contract/sessions.ts:170` |
| `ctx.locale.register(ns, {zh, en})`、`bind(ns)`、`getSnapshot().active`、`subscribe` | 词典；非渲染路径取词；日期格式跟随语言 | `$N/dsh-client-locale/src/client/index.ts:239,390-480`；README.zh.md「注册字典」 |
| `ctx.get('pluginNavigation')?.openBundle(pkg)`，退路 `ctx.get('layout')?.selectPanel('plugins')` | 「插件配置 →」跳到本插件详情页 | `$N/dsh-client-ui-plugin-manager/src/client/index.ts:54-62,160-177`；README.zh.md:158（可选读取，不写进 inject） |
| `ctx.effect(() => dispose, label)` | 样式、词典、store 的生命周期 | dsh-doc `references/ui-plugin.md`；`$N/dsh-client-locale/src/client/index.ts:586` |
| 主题变量 | 只用 inspect `Theme.listTokens` 列出的 13 个 `--dsw-alias-*`；阴影用 `color-mix(label-primary)` 代替字面颜色 | 运行时 `cordis_inspect Theme.listTokens` |
| 版面变量 `--dsh-composer-side-clearance / -card-max-width` | dock 根元素与输入卡同宽居中 | `CC/skeleton/ConversationRoot.module.css:495-548`、`InputBar.module.css:1-60`、`queue/QueueDock.module.css` |

未使用：`dsh-client-ui-primitives`（照着 HoverCard 的行为自写）、`ctx.remote`、`host.call`。

## 3. 未能实测的假设

1. **与输入卡对齐**（第三轮复核）：根元素 `width: calc(100% - 2×side-clearance); max-width: card-max-width; margin: 0 auto`，与 InputBar 卡片（`InputBar.module.css` `.root` 两侧 padding = side-clearance、`.card` `max-width: card-max-width`）完全同一个盒子；hero 排版下 `.composerHero` 宽度 = card-max + 2×clearance，等式不变。宿主的排队面板和待办面板**有意**比卡片窄：`QueueDock.module.css` `.dock` 宽 `100% − 2c − 2i`（border-box 且左右各 padding i），内部面板实际宽 `100% − 2c − 4i`，即每边比卡片缩进 2×dock-inset = 16 px，像压在卡片上的标签页。我们选择与卡片外沿对齐，因此会比排队面板每边宽 16 px，这是预期的；实测清单里加了对照项。list 的 `[data-slot-item]` 是 `display: contents`（`$D/slots.zh.md:95`），所以根元素直接是 composerStack 的 flex 子项。
2. **新对话判定**用 `session.blank`。外壳的 hero 判定还考虑 `openState` 与侧栏摘要（`CC/skeleton/ConversationMainPanel.tsx:33`），会话历史加载中的一瞬可能先按单行显示再切换。
3. **右侧栏子代理**用 `session.subagent !== null` 过滤。若右侧栏还会以嵌入方式打开普通会话，slot props 里看不到 occurrence，届时也会显示。
4. **点击顺序**：`markClicked`（同步发出 fetch）→ `inputActions.setDraft(prompt)` → 下一帧 `SessionInput.focus()`。setDraft 后光标位置由 Lexical 决定，未实测是否在末尾。
5. **单行测宽与悬停**（第五轮改）：隐藏测量层按自然宽度渲染每个条目，并量出每条末尾按钮区（↗、×）的宽度；两个探针（有/无 ↗）给出最小宽度。规则：放得下就全部完整；放不下时指针（或键盘焦点）所在那条取得完整宽度，其余两侧都向各自最小宽度等比收缩，之前展开的收回（`focusLayout`，与历史无关）。防误触：① 指针一进入主体就展开（修订 3 起不再等待；悬停卡片仍延迟 0.4 秒）；② 指针在 ↗/× 上不展开；③ 只有键盘导航带来的焦点（`:focus-visible` 且最近一次输入是键盘）触发展开，鼠标/触摸聚焦和移除后的程序性聚焦都不触发；④ 对指针的展开先算新布局，若指针不再落在该条目的主体上（落到别的条目或它自己的 ↗/×）就不展开（`expandUnderPointer`，随机化测试覆盖）；⑤ 移除一条后点条目主体的拦截（`isUseBlocked`）：触摸/笔只拦 0.4 秒；鼠标拦 0.4 秒，之后若自移除起没动过继续拦，一动就解除；任何情况最多 1.5 秒；本条目上没有记录到指针按下的点击（键盘、读屏等辅助技术）从不拦。⑥ 键盘聚焦时若指针正停在这一行内，不展开。展开状态按条目 id 和指针 x 保存、每次渲染重新推导，实时更新时会重新检查约束，不满足就回到基础布局。
6. **SSE**：同源 `EventSource` 自动带 cookie；Host 必须返回 `text/event-stream` 且事件名 `changed`。浏览器自动重连期间不计失败；连接被判定 CLOSED（HTTP 错误）时自行退避重连（5 s 起，封顶 5 min），连续 2 次失败开始 60 秒轮询（轮询读 `GET /items` 不带 sessionId 取 rev），SSE 恢复后停轮询。
7. **跨标签页共享**：有 Web Locks + BroadcastChannel 时只有持锁标签页连 SSE 并广播 rev 和乐观隐藏；没有这两个 API 时每个标签页各连一份。页面重新可见时各标签页刷新自己的会话。
8. **失败处理**：点击/跳过都先本地隐藏，POST 带 `?sessionId=`，失败重试 2 次（1 s、4 s）；接口幂等，404 视为条目已不在、算成功；其他 4xx 不重试。点击最终失败：保持隐藏（提示词已用），在该会话输入框下 `notify('info')`；跳过最终失败：恢复显示并 `notify('error')`。
9. **键盘**：条目是 `<button>`，× 有 `aria-label`；跳过后焦点移到下一条，全部没了回到输入框；聚焦条目（focus-visible）0.4 s 后同样打开卡片，Esc 关闭。
10. **HMR**：插件重载会 dispose store（关 SSE、释放锁、关频道）和样式；React 状态重置。产物内容不变时不重写 `client.js`，免得白触发热替换。
11. `useMediaQuery` 依赖 `uiResponsive`；`useDocumentPortal` 缺失时卡片原地渲染（会被输入区裁掉，仅作兜底）。

## 4. 安装后逐项实测清单（PLAN §14 阶段 1 前端部分；第三轮改动见 4a）

准备：`npm run build`；Host 半可用且 `debug: true`；用 `POST /task-discovery/api/dev/events` 塞 3–5 条假事件（含有/无 `url`、长短标题、未知 `icon`）。每步同时看浏览器控制台无 `slot entry crashed in 'conversation.input.dock'`。

1. **新对话页竖排**：选一个工作区进入空白会话 → 标题与输入卡之间出现最多 3 行；每行图标、标题、有链接时 ↗、×；左右边缘与输入卡对齐；窄窗口下仍对齐。
2. **已有对话单行**：发一条消息后 → 同位置变为单行 ≤3 个圆角条目；todo/goal 在上、queue 在下时不重叠。
3. **收缩**：逐步缩窄窗口/拖窄对话列 → 先全部完整，再等比收缩带省略号，每个至少图标 + 约 6 个汉字。
4. **悬停展开**：鼠标移到被截断的条目上 → 它展开到完整，其余让位；移开恢复。检查有无来回抖动。
5. **窄屏折叠**：继续缩窄到放不下 3 个最小宽度 → 变成「N 条建议」按钮；点开竖排列表，再点收起；英文界面单复数正确。
6. **悬停卡片**：停留约 0.4 s → 卡片在条目上方浮出（顶部空间不够时在下方），显示完整提示词、来源渠道、「截至某日核实」、链接；不被输入区裁掉；指针移进卡片可点链接；移开约 0.15 s 关闭；Esc 关闭。
7. **触屏**（DevTools 设备模拟或真机）：× 常驻；长按约 0.5 s 出卡片且松手不会触发点击；点空白处关闭。
8. **点击**：Network 里先出现 `POST /items/:id/click`，再看到提示词填入输入框并获得焦点；该条立即消失。
9. **×**：发出 `POST /items/:id/skip`，该条立即消失；重启 Host 后刷新，不回来。
10. **敲字隐藏**：在输入框敲一个字 → 整个 dock 消失（两种排版都测）；清空后剩余有效条目重新出现；添加附件同样隐藏。
11. **非普通状态**：输入 `/` 命令进入裁决、或发送中 → dock 不显示。
12. **子代理**：右侧栏打开一个子代理对话 → 其输入框上方不显示。
13. **实时更新**：另开终端再塞一条假事件 → 已打开的页面在 1–2 s 内出现；开两个标签页，DevTools 里只有一个 `/stream` 连接；关掉持连接的标签页，另一个接管。
14. **轮询退路**：让 `/stream` 返回 404（或在 DevTools 屏蔽该 URL）→ 之后约每 60 s 一次 `GET /items`，新事件最迟 60 s 内出现。
15. **失败处理**：DevTools 让 `/skip` 失败（Block request URL）→ 条目先消失、约 5 s 后恢复并在输入框下出现错误提示；`/click` 失败 → 条目保持隐藏、出现信息提示。
16. **未配置 / 出错**：清空模型配置 → 新对话页只显示一行「要启用任务发现与推荐，请先前往 插件配置 →」；`state: error` 时附原因；已有对话里什么都不显示；`disabled` 时两处都不显示。点「插件配置 →」→ 打开插件面板中本插件的详情页（若只到插件列表，记下来）。
17. **键盘**：Tab 能依次到达条目主按钮、↗、×；Enter/Space 触发；×跳过后焦点落到下一条，最后一条跳过后回到输入框；聚焦时 × 可见。
18. **主题与语言**：明暗主题各看一遍（条目边框、卡片底色、提示文字对比度）；中英文切换后文案即时更新、日期格式跟随。
19. **减弱动态效果**：系统开启 reduce motion → 宽度过渡、卡片淡入消失。
20. **HMR**：改 `client/src` 任一文件跑 `npm run build` → 页面无需刷新即更新，`<head>` 里 `style[data-plugin-css="dsh-task-discovery"]` 只有一份。

### 4a. 第三轮新增 / 变更的实测项

1. **悬停展开防误触**：在被截断的单行条目上快速划过不展开；停留约 0.4 秒才展开；指针放在 × 或 ↗ 上停多久都不展开；展开时 × 只往右移；先把指针停在某条的 × 上再等 1 秒，× 不移动。
2. **触屏热区**：设备模拟触屏，× 与 ↗ 的可点区域 ≥32×32 px（DevTools 量 `.tdx-item-action`），与主体间留 6 px 空隙；连点 × 附近不会误触主体。
3. **单行 ↗**：有链接的单行条目显示 ↗，Tab 可达，回车在新标签打开。
4. **键盘进卡片**：Tab 到条目（主按钮）停 0.4 秒卡片打开 → 继续 Tab 经过 ↗、× 后进入卡片里的链接 → 再 Tab 离开卡片并聚焦条目之后的下一个控件，卡片关闭；Shift+Tab 从卡片回到 ×。条目或卡片内按 Esc 关闭卡片。读屏在主按钮上读到卡片内容（`aria-describedby`）。
5. **「N 条建议」**：展开后按钮文字变「收起建议」；Esc 收起并聚焦按钮；点外面收起。
6. **提示行**：未配置为「要启用任务发现，请先前往 插件配置 →」（中文无多余空格）；出错为「任务发现出错：原因 · 前往插件配置 →」。
7. **对齐对照**：同时有排队消息时，建议区块左右边缘与输入卡对齐，比排队面板每边宽 16 px（预期，见第 3 节第 1 条）；新对话页同样与输入卡对齐。若觉得应与排队面板对齐，改 `.tdx-dock` 的宽度公式再减 4×dock-inset 即可。

### 4b. 第五轮必须在真实界面里确认的事项

1. **Chrome 与 Safari 里点 × 会不会让条目聚焦并展开**：分别在两个浏览器里把窗口缩窄到单行条目被截断，直接点某条的 ×（不先停留）。预期：条目不变宽、× 不移动、这次跳过生效。再用 Tab 走到条目上，预期此时才展开。Safari 默认点击按钮不聚焦，Chrome 会聚焦但不匹配 `:focus-visible`；两者都不应展开。
2. **实时更新到来时，条目会不会在静止的指针下收缩**：让某条处于悬停展开状态，指针不动，另开终端塞一条假事件或移除另一条（触发 rev）。预期：如果展开条目仍在且约束仍成立，它保持展开；约束不成立时回到基础布局（会在指针下变化——记录发生频率）。
3a. **触屏跳过后继续点**：触屏（真机或模拟）跳过一条，0.5 秒后手指不动直接点剩下某条主体，应正常填入；新对话页竖排列表同样。读屏（VoiceOver / NVDA）激活剩下条目不受影响。
3. **连续点 ×**：在一排被截断的条目上，对第一条的 × 连点两次。预期：第一次跳过；第二次如果落在滑过来的下一条主体上不生效；把指针稍微移动一下再点才会填入。连点时如果第二次落在下一条的 × 上，会跳过那一条（这是允许的）。
4. **展开规则**：指针停在中间或最右一条上，它能展开到完整，两侧条目都收窄但保留图标加约六个字；如果某条展开后指针会落到它的 ×/↗ 上，就不展开，只出现悬停卡片。
5. **键盘**：Tab 到被截断的条目立即展开，Tab 离开收回；用 Enter 在 × 上跳过后，焦点到下一条但下一条不展开（程序性焦点）。

### 4c. 修订 3（docs/REVISION-3.md 4.8 / 4.9）必须在真实界面里确认的事项

1. **即时展开**：指针一碰到被截断条目的主体就展开，没有等待；停在 ×/↗ 上不展开；在条目间来回快速划过不出现抖动（每次展开都要求指针仍在该条主体上）。悬停卡片仍约 0.4 秒后才出现。
2. **预览排版**：管理页「设置」里打开「预览排版」→ 新对话页竖排、已有对话单行都出现三条示例，带「示例」标识和虚线边框；未配置或没有真实建议时也显示。点示例只把示例提示词填进输入框（Network 里没有 `/items/*/click`），× 只在本地隐藏；刷新页面后开关保持；另一个标签页同步。关闭后恢复真实建议。
3. **主对话绑定**：`/status` 的 `main.state` 分别为 `never-created / archived / workspace-missing / log-missing / ok` 时，设置区文案和按钮（「创建主对话并开始」或「重新创建主对话」）正确；归档时有「取消归档后会自动恢复」；创建中显示「创建中…」，失败显示原因；成功后显示「已创建」并刷新状态。宿主未返回 `main` 时显示「宿主没有提供主对话的状态」。横幅「打开主对话」只在 `ok` 时可用，`/main/open` 404 时提示主对话缺失。
4. **新对话页提示行**：模型已选但 `main-missing` 时显示「任务发现的主对话不可用，请先前往 插件配置 →」；横幅不重复列出 `main-missing`。
5. **渠道**：（第四轮起渠道是普通对话，`/open` 只返回 `{sessionId}`，按普通会话打开。）
6. **立即自查**：按钮常显说明；`started:false` 时显示「没有开始：原因」（running / busy / unconfigured / main-missing / nothing / gone / unsupported 等有文案，未知原样显示）；接口 404（宿主未更新）显示操作失败。
7. **模型同步**：在主对话或渠道对话里手动换模型后，宿主写回配置并递增 rev，管理页随实时推送显示新值。
8. **文案**：界面里不再出现「汇报」「隐藏会话」；删除渠道的确认框说明子代理会留在子智能体列表里。

### 4d. 修订 3 审查后的补充确认项

1. **× 上轻微左移**：指针先放在某条（非最右）条目的 × 上，再往左挪几个像素到标题上——条目不应立刻展开，× 不动；点下去是填入（这是在标题上点）还是跳过（仍在 × 上）都应与看到的一致。指针离开这一条再从上方或下方直接进入标题，才会展开。
2. **展开后点原来 × 的位置**：从上方直接把指针移到某条靠近 × 的标题上，条目展开、× 右移；此时在原来 × 的位置点击不应填入（无反应），指针离开该条再回来后恢复正常。
3. **子智能体分栏的名字**：主对话的「子智能体」分栏里每个渠道显示的是渠道名（label）还是子代理名（如 `github-3f2a`）；管理页渠道行显示的「子代理 名字」能否在分栏里对上。
4. **预览排版的关闭**：示例行的「关闭预览」、管理页横幅里的「关闭预览」都能关掉；三条示例全部用 × 隐藏后，「示例」标识和「关闭预览」仍在。
5. **重新创建主对话**：按钮下方列出「会新建一个主对话 / 为当前 N 个渠道各建一个子代理、各花一次模型调用 / 原来的主对话的去向」；归档状态下「取消归档即可恢复」在前、重新创建是次要按钮；宿主返回 409 `main-exists` 时显示「主对话仍然有效」；其他失败显示「创建失败：原因」。
6. **模型同步提示**：在主对话里换模型后回到管理页，主 Agent 模型下拉更新，旁边出现几秒「已从对话同步」；自己在下拉里改的不出现这句。
7. **新对话页提示行与横幅**：`main.state` 为 never-created / archived / workspace-missing / log-missing 时分别是「还差一步：创建主对话 · 前往插件配置 →」和各自原因。
8. **没启动的原因**：缺模型时「立即跑一轮 / 立即自查」说「还没有选好两个模型」，只缺主对话时说「主对话缺失」。

### 4e. 创建后自动配置（修订 3 §8）

1. 创建按钮下方多一行：首次是「主 Agent 会立刻自己开始配置…」，重新创建是「…立刻自己开始核对…」，并写明消耗模型调用、不受每日上限限制；总行数不超过四五行。
2. 点「创建主对话并开始」后：`kickoff: 'started'` 显示「主对话已创建，主 Agent 正在配置」；`'deferred'` 显示「…配置会在稍后自动开始」；缺失或未知值显示「主对话已创建」。页面不自动跳转，状态刷新后用「打开主对话」按钮进入。
3. 首次使用说明的第一行为「点下方的「创建主对话并开始」：主 Agent 会立刻自己开始配置，不需要你再发话」。
4. 横幅「主 Agent 正在工作」只在 `/status` 的 `main` 带 `busy: true` 或 `running: true` 时出现；当前宿主没有这个字段，所以通常不显示（未向宿主提新要求）。

### 4f. 队列不与主对话绑定（修订 3 §9）

1. 归档主对话后：已有建议仍在输入框上方显示，点击和 × 照常可用；新对话页上，建议下方多一行配置提示（按主对话状态措辞），已有对话里只有建议、没有提示。
2. 没有建议时：新对话页只显示那一行提示（与之前相同），已有对话什么都不显示。
3. 总开关关闭：两处都什么都不显示。预览排版打开时行为不变（不在示例下方加提示）。

### 4g. 第四轮（docs/REVISION-4.md「前端改动」）

**实现要点**
- 改名：名字只在 `app.name`（zh「任务发现&推荐」/ en「Task Discovery & Suggestions」），其余词条写 `{app}`，注册词典前由 `withAppName` 填入（`i18n/index.js`）。中文界面「建议」全部改「推荐」，测试 `client-revision4.test.js` 守住用词（无「建议」「任务发现」直写、无「子代理/汇报/隐藏会话」，英文无 "task discovery"/"subagent" 直写）。
- 文内链接：`dock/inline-links.js` 解析任意多个 `[文字](http(s)://…)`，其他协议、相对地址原样当文字；`RichTitle.jsx` 渲染（虚线下划线 + 小 ↗，`title` 提示「打开」）。事件不再有 `url` 字段，`feed-state` 不再读取它。
- 条目结构：`.tdx-item-body` 里一个铺满的填入按钮（`.tdx-item-hit`，`aria-label` 用去掉链接标记的纯文本）+ 文字层（`pointer-events:none`，纯文字 `aria-hidden` 避免重读）+ 链接层（z-index 2，可点可 Tab）。Tab 顺序：填入 → 文内链接 → ×。
- 新对话页竖排：无边框无底色、悬停淡底色（`--dsw-alias-interactive-bg-hover`）、图标 20px；`.tdx-stack-frame` 居中，`.tdx-stack` `width: fit-content; max-width: 100%`（dock 本身最宽 = 输入卡）；指针在列表内时把宽度锁成当前像素，离开解锁。动画由 `dock/stack-motion.js` 记账：× 后该行 `leave`（淡出 + grid 行高收起，`inert`、`aria-hidden`、不可点），新条目 `enter`（淡入上滑 4px），均 180ms；减弱动态效果时不保留离场行、CSS 关闭动画。
- 已有对话单行：链接同样内嵌；触屏长按 = 悬停的伸长展开（`useHoverCard` 的 `onLongPress` → `RowStrip.onLongPress`，再次按别处收回）。
- 详情卡片：顶部图标 + 原文（链接可点），下方完整提示词（固定高度 232px，可滚动，底部渐隐遮罩），最后来源与核实日期。
- 发送后隐藏：`Dock` 挂载时记下本端提交的 `requestId`，出现新 id 就在本次访问隐藏（含预览），切换会话或刷新后恢复。`localSubmissions` 在 DSH 0.4.1 从 `inbox.queue`、`admitting`、`steering` 取顶层带 `requestId` 的本地回显，旧版读 `pendingSubmissions`。推荐栏与预填后的发送统计共用此判断，远端消息和同一提交在队列间移动不算新发送。
- 管理页模块：`Section` 改成带细边框、标题栏（`bg-layer-1`）、分隔线的模块卡片；模块内 `tda-subhead` 为二级样式（13px/600 + 上方细线）。
- 渠道卡片网格（`Channels.jsx` + `admin/channel-card.js`）：`repeat(auto-fill, minmax(220px, 1fr))`；图标 + 名称、脚本状态 / 失败 / 待处理 / 上次唤醒 / 渠道对话状态（`session.state`）/ 宿主警告；底部左开关（`PATCH /channels/:id {enabled}`）、`enabledBy:'user'` 时显示「手动」、右侧删除（内置渠道不显示）。停用：虚线边框、图标灰度、「已停用」标签。整张卡是打开编辑器的按钮，编辑器在 `controls/Dialog.jsx` 对话框里（焦点进入、Tab 循环、Esc 关闭、关闭后焦点回到卡片）。删除确认列三项后果，结果按 `{archived, filesRemoved}` 如实提示。
- 主对话冻结语义：`/status.frozen`（或 `main.state` 非 ok）→ 横幅「已冻结」、立即跑一轮与立即自查禁用；重新创建的说明改为「新主对话直接接手原有渠道对话，历史保留」；去掉所有 subagent 文案。「打开渠道对话」调用 `/channels/:id/open` 得到 `{sessionId}`。

**必须在真实界面确认**
1. 新对话页：推荐组宽度等于最长一条（含 × 位置）并居中，窄窗口时不超过输入卡；悬停有淡底色；深浅色下对比度够。
2. 文内链接：多个链接都可点、在新标签打开，悬停显示「打开」；点链接不会触发填入；点文字其他位置是填入；键盘 Tab 依次到填入、各链接、×。
3. × 后：该行淡出、下方平滑上移，新补上的淡入；动画期间点正在淡出的行无反应；开启减弱动态效果后没有动画。指针在列表内移除最长一条时整组宽度不跳（锁宽），指针移出后再收窄。
4. 单行：触屏长按某条 → 卡片出现且该条伸长；点别处收回。链接在被截断的条目里可能看不到（预期）。
5. 详情卡片：高度固定，长提示词底部渐隐、可滚动；顶部链接可点。
6. 发送后隐藏：在已有对话里发一条消息，推荐栏消失且直到切换对话/刷新前不再出现；排队发送、插话同样生效；插件自己唤醒主对话不触发隐藏。从插件面板切回同一对话时是否恢复（组件是否重新挂载）——待实测。
7. 管理页：每个模块有边框与标题栏，展开后能看出归属；渠道卡片网格在宽窄页面下列数合理；停用卡片一眼可辨；开关后出现「手动」；点卡片弹出编辑框、Esc 关闭、焦点回到卡片；删除确认列出三项后果，部分失败时页面上方有黄色说明。
8. 冻结：归档主对话后横幅为「已冻结」，推荐照常显示，立即自查禁用并说明原因。
9. 对话链接（ux-review 后）：点击前先在客户端会话列表（`ctx.sessions.list`）里确认 id，找不到时刷新一次列表（最多等 2.5 秒），仍找不到就提示失败、不跳转。标题里的 `[文字](dsh://session/<id>)` 显示为虚线下划线 + 对话小图标，悬停提示「打开对话」；在新对话页、已有对话单行、详情卡片里点击都会切到该对话（`uiWorkspace.openSession(id)`，只到对话级，不定位到某轮）；id 不存在或目录未加载导致打不开时，在当前输入框下提示「无法打开这个对话…」，不跳网页、不触发填入。非法 id 或其他 `dsh://` 路径原样显示为文字。

### 4h. 第四轮 ux-review 修复后的确认项

1. 单行：指针放在某条的文内链接上不展开；从标题移到链接上也不展开；展开后若指针下不再是原来那块（链接变成了填入按钮等），这次展开撤销且该条在指针离开前不再展开。
2. 新对话页快速连点 ×：第二下在 0.4 秒内或鼠标没动时无效；键盘按 × 不受限。
3. 被省略号截断的长标题：Tab 到该行（填入按钮或其中的链接）时标题换行完整显示，链接可见；鼠标点击不触发换行。单行条目沿用键盘聚焦展开。
4. 删除渠道后焦点落到右侧相邻卡片（没有则左侧，再没有则「新建渠道」）；关闭编辑弹窗焦点回到该卡片（Safari、新建后自动打开的情况都要试）；弹窗打开时焦点在第一个输入框。
5. 读屏读卡片：「编辑渠道 X，已停用，开关由你手动设置」；编辑弹窗顶部有一句「手动」说明。
6. 删除部分失败的黄色提示有「知道了」，开关、打开编辑、新建、再次删除时自动清掉。
7. 详情卡片：短提示词不留空白（最大高度 232px），长的底部渐隐且可 Tab 聚焦滚动；读屏把卡片当作「推荐详情」区域。触屏长按让条目伸长后卡片跟着重新定位。
8. 新对话页发出第一条消息：会话 id 不变（blank Session 原地变为 engaging，`dsh-api-session-controller/src/client/sessions/session.ts:332-346`），composer 不重挂（`ConversationContent.tsx`「leaving the home keeps the composer mounted」），所以推荐栏按发送记录隐藏、不会在同一对话里重新出现。（原先「1.5 秒内重挂仍保持隐藏」的保险已删除。）
9. 单行展开复查：展开后指针继续移向链接或 × 不会撤销展开（复查只看展开那一刻的坐标，指针移动超过 3px 即取消 200ms 那次复查）；只有指针停着不动、而布局把别的东西挪到指针下时才撤销。
10. 对话链接：点击后显示「正在打开对话…」（小转圈，读屏播报），重复点击无效；列表检查期间切到别的对话，就不再跳转、也不提示；指向已归档对话时提示「这个对话已归档…」。可用性按宿主口径：`sessions.list.ids` 判断是否存在，`workspaces.list.archivedSessionIds` 判断归档。
11. 详情卡片：窗口变化或字体加载后，提示词的渐隐与可聚焦滚动跟着重新判断（ResizeObserver）。
12. 删除渠道后，只有焦点还在被删卡片里或已回到页面最外层时才移动焦点；用户已经点到别处则不动。

### 4i. 触屏长按 bug（7bb701a）根因与修复

- **根因**：上一轮给详情卡片加溢出检测时，`dock/ItemDetails.jsx` 用了 `useRef/useState/useLayoutEffect` 却没从 react 导入（打包不报错）。详情卡片一打开（触屏长按，桌面悬停 0.4 秒同样）就在渲染时抛 `ReferenceError`。插件没有自己的错误边界，异常落到 DSH 的 `SlotErrorBoundary`，它调用 `SlotCore.reportEntryError(..., {abdicate:true})` 把整个 `conversation.input.dock` 条目从槽位**永久退役**（`dsh-client-ui-slots/src/client/index.ts:1623` 起，「excluded … for the rest of their registration's life」）。所以当前页推荐消失，之后所有工作区的新对话、所有已有对话也都不再渲染推荐，直到插件重载或刷新。窄屏「长按展开后又收起」是同一个崩溃：伸长与开卡片在同一次渲染里，渲染一抛，整个条目被卸掉。宿主 `/items` 正常、没有 skip，与核实一致。
- **修复**：补上导入；新增 `test/client-imports.test.js` 静态检查 client/src 每个文件用到的 React API 都已导入（对 7bb701a 的 ItemDetails 能报出）；`ui/ErrorBoundary.jsx` 分三层兜底——详情卡片、每一条推荐、整个 dock（以及管理页），出错只隐藏当前挂载并 `console.warn`，不再让异常到达 DSH 的槽位边界，所以不会被全局退役。
- **长按序列**：抽成 `ui/long-press.js`（`createLongPress` + `foldsTouchExpansion`），测试覆盖 pointerdown→500ms→pointerup/pointercancel→click（click 被吞、不填入）、短按与移动取消、松手事件不收回、点同一条或卡片内不收回、点别的条目或页面收回；单行触屏展开另在滚动时收回。
- **其他排查（无问题）**：长按不会填入（click 被 `consumeClick` 吞掉，`contextmenu` 被阻止）；发送后隐藏的起点按 sessionId 存，只在确实发送过之后才写；本地乐观隐藏只在点击或 × 成功调用时写；预览开关只由开关和「关闭预览」改；锁宽、移除拦截都是组件内状态，pointercancel 不会留下全局标志。
- **真机确认**：手机上新对话页与已有对话里长按任一条 → 卡片出现、该条伸长（单行）并保持，松手后不收回、不填入；点页面别处或另一条才收回；随后切到其他工作区新对话、其他已有对话，推荐都正常显示。

### 4j. 新对话页悬停卡片放在指针旁、本行下方

- 鼠标悬停打开时（`useHoverCard` 记下打开那一刻的指针坐标 `openPoint`）：水平方向卡片左边在指针右侧 12px，右侧放不下翻到指针左侧；垂直方向卡片顶部在**本行下沿以下 4px**，不盖住本行和它的 ×；下方放不下翻到本行上沿之上；都夹在视口内（`ui/position.js` `placeCardAtPointer`）。只在打开时定位一次，不跟随指针。
- 键盘聚焦、触屏长按打开（无坐标）和已有对话单行的卡片保持原来的「条目上方/下方」。
- 悬停桥接：离开本行后有 150ms 宽限；另加安全三角（`bridgeTriangle` / `inSafeTriangle`）：从离开点到卡片顶边（向左放宽到离开点，覆盖竖直和斜向穿过 4px 间隙）之内的移动会续上宽限，最长 800ms，进入卡片即取消关闭。取舍：宽限保持 150ms 不加长，免得指针回到本行去点 × 或移向别的条目时旧卡片久久不关；只在指针朝卡片移动时续命。happy-dom 冒烟：240ms 慢速斜穿间隙后卡片仍在，进入卡片后不关。
- 真机确认：卡片不再盖住本行 ×；从本行斜向下移到卡片不丢失；直接往下移到下一行时，本卡片很快关闭、下一行的卡片 0.4 秒后打开。

### 4l. ux-review 复核（e30648d/730f8e1/c816575）修复

- 安卓长按：触屏按压中收到 `contextmenu` 立即阻止并提前完成长按（`long-press.js` `contextMenu()`），随后的 pointercancel 不会撤销；松手后的 click 照样被吞，不填入。
- 长按文内链接：触屏按下会冒泡到条目，长按链接同样打开详情卡片；链接设 `-webkit-touch-callout:none` 防 iOS 链接预览；按住超过 500ms 后的 click 不打开链接（`isLongTouch`），并阻止触屏 contextmenu。真机确认：iOS/安卓长按链接不出现系统预览、不跳转。
- 错误边界：单行每条（含测量层，失败时留一个空占位保持测量计数）逐条兜底；整个推荐栏的边界按「会话 id + 推荐数据版本 rev」重置，推荐更新后自动重试；管理页兜底带「重试」按钮。
- 单行居中下的实时推送：指针在行内时锁住当前水平偏移（`lockedRowOffset`，左内边距，不超过当前内容剩余空间），离开后重新居中；同时条目集合或顺序变化时沿用移除后的点击拦截（`env.noteShift`）。两者都做：锁偏移处理「整组平移」，拦截处理「新条目插到前面导致后面的条目右移」。
- 导入检查扩到 memo / createContext / createElement / use / useSyncExternalStore / useImperativeHandle / useTransition / useDeferredValue / startTransition / Fragment，并单独检查 react-dom 的 createPortal / flushSync。

### 4k. 已有对话单行居中

- 规则（`row-layout.js` `rowAlignment`）：全部条目按自然宽度放得下时整组居中（`.tdx-row[data-align='center']`）；这时任何条目都不需要伸长（`focusLayout` 返回 null），所以居中不会让指针下的条目移动。放不下而按比例缩短时，条目宽度之和就是整行宽度（取整误差几像素），保持从左边铺满，伸长展开、指针复查、死区都以固定的左边界计算，与之前完全一样。折叠成「N 条推荐」时按钮和展开列表也居中。
- 真机确认：条目少或短时居中、条目多时与原来一样铺满；移除一条使剩余条目放得下时整组改为居中（会整体平移一次，移除后 0.4 秒/鼠标未动的拦截仍生效）；× 在每条末尾；键盘聚焦在铺满状态下照常伸长。

### 4m. 左侧栏工作区角标（已被 4r 的 CSS 规则方案替换，以下为旧方案记录）

**做法**：`client/src/sidebar/`。在 `document.body` 上挂我们自己的固定定位层 `.tdb-layer`（`pointer-events:none`、`aria-hidden`、z-index 1000），角标是层内的 `span`，放在工作区行的**最右端**（鼠标悬停时出现「…」和「新建会话」两个按钮的位置），垂直居中：右边界 = 行 `getBoundingClientRect().right` − 右边框 − 右内边距（`badgeAnchor`；Rows.module.css:1-16 `padding: 0 8px` + `border-inline` paint inset），且不越过侧栏滚动区的可视宽度（滚动条不被压住）。标题很长被截断时角标落在省略号处：角标外圈和左侧 14px 渐隐用侧栏自身背景色（运行时从祖先元素读出）做底衬，保证可读。**不往 DSH 管理的 DOM 插入或修改任何节点**；对 DSH 元素只加监听（行上的 pointerenter/pointerleave/contextmenu）并在卸载时移除。数据：`GET /status` + `GET /queue`（workspaces[wsId]，宿主已只给 active），随共享 SSE rev 防抖 500ms 刷新（队列的每次变化都递增 rev，不另外轮询）；插件 disabled 时不显示（未配置/冻结时照常显示，队列属于插件）。

**依赖的 DSH DOM 约定（0.2.3-alpha.3）**
- 工作区行 `[role="treeitem"][data-row-key="workspace:${group.key}"]`：`dsh-client-ui-workspace/src/client/rows/Rows.tsx:214-216`。
- `group.key` 就是 workspaceId：`tree.ts:367-369`（`buildGroup(workspace.workspaceId, workspace.workspaceId, …)`）；未分组桶 key 为 `''`（`tree.ts:20` `UNGROUPED_KEY`、`:377-384`），解析为空即跳过。
- 行尾按钮区 `Rows.tsx:242-258`，平时 `display:none`，`:hover` 或菜单打开时显示（`Rows.module.css:254-272`），角标就占这个位置，所以悬停、聚焦、菜单打开时隐藏角标让位。
- 行菜单按钮 `aria-haspopup="menu"` + `aria-expanded`：`dsh-client-ui-context-menu/src/client/Button.tsx:40-41`；右键菜单以 `[role="menu"]` 是否存在判断结束。
- 侧栏收起 `data-sidebar-collapsed`：`dsh-client-ui-layout/src/client/AppFrame.tsx:309`（抽屉模式 `data-sidebar-drawer`，`:310`）。

**同步与隐藏**：找到 `[role="tree"]` 后对其 MutationObserver（childList/subtree + `aria-expanded`）、ResizeObserver；document 捕获 scroll、focusin/focusout、window resize；全部经 requestAnimationFrame 合并。抽屉滑入是 transform，观察器看不到，所以有角标时每 500ms 复查一次位置（页面隐藏时不查）。行被滚出侧栏、被抽屉遮罩/菜单/对话框盖住时（`elementFromPoint` 命中的不是该行）、尺寸为 0、侧栏收起时都不显示。悬停该行、焦点在该行、该行菜单打开（按钮展开或右键菜单）时隐藏该行角标。

**失效保护**：所有回调包在守卫里，任何异常只关掉本功能并 `console.debug` 一次；找不到工作区行时同样只 debug 一次、不显示。卸载/热重载时层、监听、观察器、定时器、rev 订阅全部清理（测试覆盖）。注意：为跟随推荐变化，角标订阅了共享的 rev 流，所以即使没打开对话也保持一条（跨标签页共享的）SSE 连接。

**DSH 升级可能失效的点**：`data-row-key` 前缀或含义改变（例如 key 不再是 workspaceId、改成编码过的值）；工作区行不再用 `role="treeitem"`；文件夹图标不再是第一个 `span`（角标位置会偏）；侧栏改为虚拟滚动时行会被复用（按每次扫描重新解析处理，但需实测）；行尾按钮区位置变化导致悬停规则不再必要/不够；菜单按钮的 aria 约定改变；`data-sidebar-collapsed` 改名（elementFromPoint 仍会兜底隐藏）。以上任何一项失效时表现为角标不显示或位置偏，不会报错或影响侧栏。

**预览排版**：开关打开时（沿用 `previewSource`，跨标签同步），侧栏里每个工作区行按行序显示示例数字 1、3、12、99+ 循环（`SAMPLE_COUNTS`，每次一样），不显示真实数字；角标外加一圈很淡的虚线描边表示示例。关闭后恢复真实数字。

**真机确认**：预览开/关时角标在示例与真实数字间切换、另一个标签页同步；桌面与手机抽屉下角标位置在文件夹图标右上角；悬停行、键盘聚焦、打开行菜单时消失；折叠/展开工作区、滚动侧栏、收起侧栏、切换深浅色时正常；条目数随推荐变化更新，>99 显示 99+，为 0 不显示；关闭插件总开关后消失；热重载插件后不残留。

### 4n. 预览排版的示例扩充（用户选 1、2、3、7）

- 示例池（`dock/preview.js` `samplePool`）：两个文内网页链接 + emoji 图标；超长标题（截断）+ 很长的提示词（卡片渐隐/滚动）；Lucide 图标 + 一行短提示词；dsh://session 对话链接（指向当前对话；新对话页上当前会话还不在宿主列表里，就指向列表里第一个会话；一个都没有时这条不出现）；无图标（默认图标）；另一条 Lucide 图标。
- 移除演示：同时显示 3 条，其余是备用池；点示例的 × 换上备用池的下一条，用完后回到起始顺序无限循环（`initialRotation` / `rotateAfterDismiss`）。每次进场的示例都有新的 key，所以总是淡入。移除后的点击拦截照常生效。点示例主体仍只填入输入框，不发任何请求。
- 侧栏角标示例：按行序 1、3、0、12、99+ 循环，0 那行不显示角标。
- 真机确认：示例各边界在新对话页竖排和已有对话单行下的显示；卡片短提示词收缩、长提示词渐隐可滚动；连续点 × 反复演示；对话链接能跳；侧栏第 3 个工作区无角标。

### 4o. 只用公开主题变量（publish-reqs）

- 公开清单：`cordis_inspect` Client `Theme.listTokens`，即 `dsh-client-ui-theme/src/client/index.ts` 的 `BUILTIN_INSPECT_TOKENS`（约 :170 起），共 14 个：`--dsw-alias-bg-base / bg-layer-1 / bg-layer-2 / bg-overlay / border-l1 / border-l2 / brand-primary / label-primary / label-secondary / state-error|idle|success|warn-primary` 与 `--dsw-specific-sidebar-fill`。
- 已替换（不在清单里）：`--dsw-radius-sm/md/lg` → 8/12/16px；`--dsw-focus-ring-*` → `2px solid brand-primary`；`--dsw-shadow-lv3` → 原 fallback 的黑色阴影；`--dsw-font-mono` → 等宽字体栈；`--dsw-alias-state-business-primary` → `brand-primary`；`--dsw-alias-border-l3` → `border-l2`（或 label 22% 混色）；`--dsw-alias-interactive-bg-hover` → label-primary 6–8% 混色；`--dsw-alias-switch-thumb`、`--dsw-alias-label-primary-foreground`、角标白字 `#fff` → `bg-base`；开关滑块阴影 → `0 0 0 0.5px border-l2`；侧栏角标底衬从运行时读背景改为 `--dsw-specific-sidebar-fill`。
- 保留的字面颜色：卡片/对话框的黑色半透明阴影（清单里没有阴影 token，DSH 自身阴影也是黑色基）；提示词渐隐的 `mask-image` 里的 `#000`（遮罩只取透明度，不显示颜色）。测试 `client-theme-tokens.test.js` 守住这两条规则。
- 真机确认：深浅色下聚焦环（品牌色）、开关滑块、侧栏角标文字（底色字）和底衬可读。

### 4p. 发布前一批（scope、审查建议、角标样式）

- 条目范围：`/items` 的 `scope`（'workspace'|'global'）保留在条目上；详情卡片底行右侧标「当前工作区 / 全局」；全局条目单行的边框与底色透明度减半、悬停边框也减半，竖排悬停底色 3%（工作区 6%），文字与图标颜色不变。预览示例第一条为工作区，其余全局。
- 链接（`.tdx-hint-link`、`.tda-link`）始终有 1px 点状下划线，悬停变实线。
- 管理页设置新增「侧栏角标」开关（默认开，`localStorage` 键 `dsh-task-discovery:sidebar-badges`，跨标签同步），关闭时整层卸载。
- 文案：模型说明改为「主对话里的主 Agent / 各渠道对话」；示例长提示词改为「最大高度」；中文「agent」统一为「Agent」。
- 新对话页指针卡片：最大高度不越过输入框上沿（`[data-composer-card]`，ui-conversation InputBar.tsx:465；找不到时用推荐栏下沿），下方不够就翻到本行上方；指针进入输入框区域立即关闭。
- 侧栏角标复查：常态 2 秒一次；transitionrun/transitionend/animationend/resize 之后按 80/200/400/700ms 补刷（同一时间只跑一轮，过渡事件频繁也不叠加），手机抽屉滑入后能对位。
- 角标样式：虚线描边 + 数字，都用工作区标题的文字色 `--dsw-alias-label-primary`（Rows.module.css:15：深色白、浅色黑），无填充，13px 圆，两位数/99+ 变胶囊；标题被截断时才铺侧栏底色 `--dsw-specific-sidebar-fill` 并在左侧渐隐，行自身有背景色（选中/高亮）时不铺；预览示例只降低透明度（0.55）。
- 浅色主题琥珀色文字（警告标签、渠道卡片警告/对话状态、宿主警告列表、页内警告、预览「示例」标签）改为 `color-mix(warn 55%, label-primary)`；图标、边框、底色仍是琥珀色。
- 真机确认：全局与工作区条目对比在深浅色下可辨、文字可读；卡片右下角范围标注；链接下划线在触屏可见；角标开关；卡片不盖输入框；角标虚线在深浅色下分别为白/黑，长标题省略号处可读，选中行无底色块；手机抽屉滑入后角标对位；琥珀色文字对比。

### 4q. 真机反馈一批（根因与修复）

1. 角标发灰：预览示例角标设了 opacity 0.55（用户在预览下看到的就是半透明的白/黑）；另外正式角标靠主题变量，和标题实际颜色可能不完全一致。改为每次复查读取标题文字的计算颜色写到我们自己的角标上（只读 DSH DOM），描边与数字同色；示例不再降透明度、不另作区分。
2. 卡片自己消失：浏览器在布局变化时（实时更新重渲染、锁宽、卡片定位）会在鼠标不动的情况下补发离开事件，150ms 宽限后卡片即关闭；另外「进入输入框即关闭」按 y 坐标判断，合成的 pointermove 也会触发。改为：关闭前用最后一次真实鼠标位置 `elementFromPoint` 复核仍在条目或卡片上就不关（`pointerStillOver`）；进入输入框只在鼠标真的移动且命中 `[data-composer-card]` 时关闭；数据更新但条目仍在时行与卡片都不重挂（测试覆盖）。
3. 卡片右下「当前工作区 / 全局」改为实心胶囊：`brand-primary` 底、`bg-base` 字，无描边。
4. 新对话页宽度不再适配：锁宽只在 React 的 pointerleave 里释放；点 × 后该行被移除、或卡片在指针下关闭时，浏览器不发离开事件，锁永远不放。改为锁住期间监听文档 pointermove，指针在列表外（卡片除外）就释放，另在窗口失焦/指针离开页面时释放；`.tdx-stack` 用 `interpolate-size` + 宽度过渡，释放后平滑到新宽度（不支持的浏览器直接跳到新宽度）。
5. 单行无动画：补上。被移除的条目在原位置以绝对定位副本淡出（不占位），其余条目用 FLIP（transform 过渡）滑到新位置，新条目淡入，均 180ms；减弱动态效果时全部关闭；误点拦截照旧。
6. 新对话页移除时高度闪：离开行 180ms 收起，补上的新行却一插入就是满高，总高度先增后减。改为新行用同样 180ms、同样缓动从 0 高度长到满高，两者相加始终是一行，高度不闪。

### 4r. 侧栏角标改为生成 CSS 规则；新对话页定宽

**侧栏角标（替换 4m 的覆盖层方案）**：只往我们自己的 `<style data-plugin-css="dsh-task-discovery:sidebar-badges">` 写规则，每个有计数的工作区一条 `[role="treeitem"][data-row-key="workspace:<id>"]::after { content: "3"; content: "3" / ""; }`（替代文本为空，读屏不读）；公共样式只作用于这些行的 `::after`。不读也不写 DSH DOM，没有观察器、定时复查和 computed color：角标随行原生滚动（手机零延迟），`color: inherit` + `border: 1px dashed currentColor` 与工作区标题同色（深色白、浅色黑），无填充，14px 圆（`min-width = height`），两位数/99+ 才加左右内边距变胶囊。数字居中：伪元素本身是 `inline-flex` + `align-items/justify-content: center`，`line-height: 1`、`box-sizing: border-box`、`letter-spacing: 0`，字体先取拉丁字体（中文字体的数字上下留白不对称），支持时再用 `text-box: trim-both cap alphabetic` 把行框裁到数字本身；真机需在安卓 Chrome/Edge 与桌面 Chrome/Firefox 下确认。作为行的 flex 项 `order: 1`，并给行尾按钮区（行的最后一个 `span`）`order: 2`，所以角标总在标题之后、按钮之前，标题省略号自动让位，不再覆盖文字，也不需要底衬。有悬停能力的设备（`@media (hover: hover)`，与 DSH 显示按钮区的条件一致）在行 `:hover`、`:focus-within`、或行内菜单按钮 `aria-expanded="true"`（`:has()`）时隐藏角标；无悬停设备（按钮区常驻）不隐藏，角标在按钮左侧。预览示例数字按 `GET /workspaces` 的顺序分配（1、3、0、12、99+ 循环）。总开关关、侧栏角标开关关、插件卸载时移除整个 style。workspaceId 只允许 `[A-Za-z0-9_.:-]`，否则跳过；content 只放数字或 99+。

**依赖的 DSH 结构**：`role="treeitem"` + `data-row-key="workspace:<workspaceId>"`（Rows.tsx:214-216，tree.ts:367-369）；行是 flex 容器（Rows.module.css:1-16）；行的子元素依次为文件夹、箭头、`.projectText`（flex:1、min-width:0，Rows.module.css:173-179）、行尾按钮区（最后一个子 `span`，Rows.tsx:242-258）；行本身不用 `::after`/`::before`；按钮区在悬停设备上 `:hover`/菜单打开时出现、无悬停设备常驻（Rows.module.css:264-275、326-331）；菜单按钮 `aria-haspopup="menu"` + `aria-expanded`（ui-context-menu Button.tsx:40-41）。
**相对旧方案的变化**：不再依赖行内边距/边框数值、滚动容器识别、`elementFromPoint` 遮挡检测、`data-sidebar-collapsed`；新增依赖「行是 flex 容器」「按钮区是行的最后一个子 span」「行未占用 ::after」。DSH 若改行结构，表现为角标位置变化或消失，不会报错；若 DSH 将来自己给行加 `::after`，两者会冲突（我们的规则只在有计数的行上生效）。

**新对话页定宽（用户更正后的需求）**：本次挂载中第一次显示出条目时，按当时的自然宽度（最长那条 + × 位置）定成像素宽度并居中，之后移除、补位、实时推送都不变；后来更长的条目在固定宽度内省略号截断（悬停卡片可看全文）；只有窗口变窄时被 `max-width: 100%` 收窄；刷新、切换会话/工作区（重新挂载）才重新定宽。原「指针在列表内锁宽、离开释放并过渡」的逻辑已删除。预览排版的 × 演示同样适用。

### 4s. 管理页精简与白话化

- 首次使用（主对话未创建）：设置模块里只有「第一步：选好下面两个模型 → 第二步：点『创建主对话并开始』」这条主路径，「开始之后」三条短句，其余设置收进「其他设置（可以以后再改）」；信息来源、用量默认折叠，其余模块标题弱化。
- 已在用：模块与原来一样展开，但每个设置项只留一句说明，机制细节（模型同步等）收进「说明」小链接（`FieldRow` 的 `details`）。
- 术语白话化（用户决定保留「渠道」）：「渠道」「渠道对话」不变，在渠道模块说明和首次使用的「开始之后」各用一句白话解释（渠道 = 插件盯着的一个信息来源，比如邮箱、GitHub 或某个命令行工具；每个渠道在左侧有一个「渠道 · 名字」对话）；主 Agent 模型 → 整理推荐用的模型；渠道对话模型 → 检查渠道用的模型；冻结 → 暂停；「勤快偏好」滑条选节约、适中、勤快，「当前勤快度」展示实际节奏；历史记录 → 已处理的推荐；回传、无人值守等改成白话。DSH 左侧对话标题仍是宿主设定的「渠道 · 名字」，文案里照实写。宽屏设置页分两栏，用量页按份量展示本地日趋势、小时与活动明细。
- 修正：「已有的 N 个来源对话会继续使用」按已有来源对话数（session.state 为 ok 或 archived）统计，为 0 时不显示（原来按渠道数，内置对话渠道没有对话时也会显示 1 个）。

## 5. 两个页面如何共用基础设施

- `index.jsx` 的 `SURFACES = [registerDock, registerAdmin]`，共享 `store`（缓存 + SSE + `revSource`）、`t`、`localeIdSource`、`conversationInput`、`openConfig`、`openSession`。
- 管理页通过 `hooks.rev = store.revSource` 订阅 rev；订阅本身也让共享 SSE 保持连接。
- 图标名单已导出给 Host：`host/core/icon-names.generated.js`（`ICON_NAMES`、`DEFAULT_ICON`）。

## 6. 给集成者的问题（第一部分遗留，已处理的划掉）

- ~~测试脚本~~（lead 已改为 `node --test`）；~~DETAIL 文件~~（lead 已放占位）；~~click/skip 幂等~~（已写进 CONTRACT，前端去掉了 `invalid-transition` 特例）。
- `npm install` 在本机写 `~/.npm` 报权限错误，我用 `--cache /tmp/td-npm-cache --no-package-lock` 安装，仓库里没有 `package-lock.json`。
- Lucide 为 ISC 许可，产物里保留了许可注释；README 宜注明图标来源。

## 7. 管理页（plugins.bundle.config）

### 7.1 结构

```
client/src/admin/
  register.js        向 plugins.bundle.config 注册 { key: 'dsh-task-discovery', locale, inject: { hooks: {rev, localeId}, actions } }
  AdminPage.jsx      顺序：横幅 → 设置 → 渠道 → 用量 → 推荐队列（含墓碑）→ 工作区 → 变更日志
  context.js         t / localeId / rev / Portal / confirm / err / actions 走 React context
  api.js             管理接口薄封装（共用 api/http.js）
  hooks.js           useResource（加载、出错、rev 变化静默刷新、竞态丢弃）、useSaveState、useDebounced、useNow
  presets.js         强度档位、显示判定、按 CONTRACT 规则本地预演补丁（纯函数）
  validate.js        数字范围、列表/白名单/argv/环境变量名/绝对路径/模型解析（纯函数）
  usage-chart.js     30 天柱图比例、token 缩写、今日比例（纯函数）
  queue-ops.js       列表内移动、跨列表移动、要显示哪些列表（纯函数）
  format.js          相对时间、日期（纯函数）
  controls/          Switch、Button、Select（原生 select 套壳）、Tag、SaveState、TextField（失焦/回车保存）、NumberField、Section（折叠）、FieldRow、AsyncBlock（加载/出错/空）、ConfirmDialog
  sections/          Banner、Settings、ModelPicker、Workspaces、Channels、ChannelEditor、Queue、Tombstones、Usage、ChangeLog
client/src/styles/admin.css   .tda-* 前缀，只用 --dsw-alias-* 与其 color-mix
client/src/i18n/admin-{zh,en}.js
```

### 7.2 用到的 DSH 前端 API 与出处

| API | 用法 | 出处 |
|---|---|---|
| `plugins.bundle.config`（keyed，root scope，owner props `{view, form?}`） | `register({ name, key: 包名, locale, inject })`；页面只以 `view: 'page'` 渲染，渲染在包描述与行列表之间 | `$N/dsh-client-ui-plugin-manager/src/client/slot-contract.ts:27-32,166-180`；`PluginManagerPage.tsx:858-866`；README.zh.md:94-104,158-160 |
| 页面宽度与排版惯例 | 页面内容最宽 960 px；区块间距 32 px、区块标题 14px/500、正文 13px、0.5px `border-l2` 分隔的行 | `PluginManagerPage.module.css:9-90,1589-1700` |
| `useDocumentPortal`（所有已挂载 scope 的标准 prop） | 确认对话框挂到 body | `$D/slots.zh.md` 框架 hooks 表 |
| `ctx.get('uiWorkspace')?.openSession(sessionId)` | 「打开主对话」「打开会话」：替换主区域并切回 Conversation | `$N/dsh-client-ui-workspace/src/client/navigation.ts:44-47,302`；README.zh.md:94 |
| `hooks.rev = store.revSource` | 管理页随 rev 静默刷新；订阅即保持共享 SSE 连接 | 第一部分的 feed-store |

### 7.3 行为要点与假设（未实测）

1. **不打断编辑**：`TextField` 获得焦点（或留着一个校验未通过的草稿）期间只显示自己的草稿；失焦或回车才保存，Esc 撤回。rev 刷新只更新未在编辑的控件。下拉、开关、档位立即保存。
2. **保存反馈**：每个控件旁边显示「保存中… / 已保存 / 保存失败：原因」。渠道、工作区、队列先本地乐观更新，服务器返回为准，失败回滚；配置等宿主返回后直接用它的新配置。
3. **强度档位**：显示值就是 `config.intensity`（宿主在六项数值改动时自己改成 `custom`）。选前三档发 `{intensity}`；点「自定义」发 `{intensity:'custom'}`。离开「自定义」前的确认框列出会被改的值，档位数值与宿主 `INTENSITY_PRESETS` 相同（测试保证）。
4. **数字只在前端检查是不是整数**（`validate.js` 的 `parseNumberField`，`NUMBER_UNITS` 只给单位），范围、环境变量名、绝对路径都由宿主校验，它的报错就是保存失败的原因。
5. **模型**：下拉列出 `GET /models`；出错时显示重试。当前值不在列表里时追加一项「（当前不可用）」。
6. **渠道编辑**：逐字段保存；脚本以整个数组 `PUT`。新建脚本前端生成 `sc_` 开头的 id，默认 argv 为 `node` / `scripts/check.mjs`、json 模式、60 秒（宿主可替换 id）。白名单留空发 `null`。内置对话渠道不显示脚本编辑、不能删除、不显示「立即运行脚本」和最短唤醒间隔。
7. **队列**：上下移动 = 对该列表 `PUT /queue`；移到别的列表 = 对目标列表 `PUT`（宿主会把它从原列表移走，见 `host/core/lists.js setList`），目标已满时选项禁用。不显示排除类和插件自用工作区的列表；`/queue` 里有但 `/workspaces` 没返回的非空列表以 id 为名显示。条目图标回退用渠道图标（来自 `/channels`）。
8. **用量图**：三段堆叠自下而上为输入、输出、缓存命中，**假设 `inputTokens` 不含缓存命中**（`INPUT_INCLUDES_CACHE = false`）；若宿主的 `inputTokens` 是含缓存的总输入，改这个常量即可。另附一个屏幕阅读器可读的隐藏表格，图本身可用左右方向键逐日查看。
9. **层级**：状态未返回前只渲染横幅和设置；`unconfigured` 时只有设置展开（模型块加强调边框），渠道和用量折叠；其余区块默认折叠，折叠的区块不请求数据。横幅每 60 秒刷新一次（下次检查时间不一定伴随 rev 变化）。
10. 「立即跑一轮」在未配置和已关闭时禁用；`roundRunning` 时禁用。

### 7.4 需要宿主配合 / 对 CONTRACT 的问题

- `host/core/config-schema.js` 仍是旧键（`eventTtlDays`、`budgetMainCalls` 等），没有 `intensity`、`conversationWakeHours`、`feedbackWakeHours`、`guardCalls`、`guardMin`；管理页按 CONTRACT 新表实现。
- `inputTokens` 是否包含缓存命中，CONTRACT 没写（见 7.3-8）。
- `POST /channels` 新建时 `scripts[].id` 由谁生成、`progress/lastRunAt/lastError` 是否可以随 `PUT` 原样带回，CONTRACT 没写；前端原样带回。
- `GET /channels` 的 `pendingCount` 和 `ItemsResponse.items[].icon`：若宿主不先做「事件图标 → 渠道图标」的回退，建议在 items 里加 `channelIcon`（已实现：宿主 `toItemView` 先做回退并带上 `channelIcon`，前端认不出事件图标时用它）。
- `/status` 无法区分「从未运行」与「已暂停」，横幅只按 `lastScriptRoundAt` 是否为空显示。

## 8. 管理页实测清单（PLAN §14 阶段 2 前端部分）

准备：Host 半已更新到 CONTRACT 新配置表；打开「插件 → 已安装 → 任务发现」。每步看控制台无 `slot entry crashed in 'plugins.bundle.config'`。

1. **未配置**：清空两个模型 → 横幅为「还需要配置」并列出缺哪个模型；「设置」展开、模型块带强调边框；渠道、用量等折叠；「立即跑一轮」禁用。新对话页的提示行点「插件配置 →」能直接到这里。
2. **模型**：下拉列出 `/models` 的模型；选择后显示「已保存」，横幅在几秒内变为运行状态。
3. **总开关**：关闭 → 横幅「已关闭」，输入框上方推荐消失；再打开恢复。
4. **强度**：依次点节约 / 均衡 / 积极 → 下方六项数值即时换成该档；改其中一项（如 300 → 350）失焦 → 档位自动变「自定义」。方向键在档位间移动并选择。
5. **校验与回滚**：每日用量上限输入 `abc`、`1.5`、`0`、`999999` → 各自提示，不发请求；让 `PUT /config` 失败（DevTools 屏蔽）→ 显示「保存失败，已恢复原值」且输入框回到旧值。
6. **不打断编辑**：在某个输入框里打字不离开，另开终端塞一条假事件（触发 rev）→ 输入内容不被覆盖，其他区块刷新。
7. **更多设置**：展开后各项可改；输出语言下拉保存。选择跟随界面时，创建和在场请求传 `ctx.locale.getSnapshot().active`，桌面端无显式偏好也能同步；同一小时界面语言变化可重报，不重复计访问。
   - 桌面端可拖动勤快偏好、节约时段和匿名统计的三档滑条。节约时段在「常用」默认关闭，打开后从左到右为「龟速推进」「节约Token」（默认）「稍微放缓」。在「高级」按时区、星期和起止时间编辑，可增删、恢复默认、保存或取消。左栏仅在 `slowActive` 为真时提示正在放慢检查。
   - 用量页切换近 7 天或 30 天。摘要、合计、日均、单日最高和周图柱顶用 `compactUnits` 简写大数（中日文用万，其余用 k/M），压缩前后数量同样简写。每日明细表保留未简写数值，不改变计量方式。
8. **工作区**：表格显示名称、路径、类型、描述、状态；改类型、改描述（失焦保存）后状态变「已分类」；插件自用行灰色、不可改。
9. **渠道**：列表显示图标（试一个 emoji 图标）、名称、开关、脚本数与上次结果、连续失败（红）、待处理条数、上次唤醒。展开编辑每个字段；白名单清空后保存为不限制；环境变量名 `1BAD`、相对路径被拒；「立即运行脚本」显示每个脚本结果；没有会话时「打开会话」禁用并有说明；删除弹确认框（Esc 取消、焦点回到按钮）；内置对话渠道无删除、无脚本区。新建渠道后自动展开。
10. **队列**：全局与各工作区列表显示创建时间、核实时间、显示天数；↑↓ 调整顺序立即生效（输入框上方顺序随之变化）；「移到…」到另一个列表；目标满时该选项禁用；「关闭」弹确认，确认后进入墓碑。
11. **墓碑**：搜索（防抖 0.3 s）、分页、状态与原因显示；选日期清理 → 确认 → 显示清理条数。
12. **用量**：进度条（≥80% 变警告色、满了变错误色）；30 根柱子，悬停/方向键显示当天输入、输出、缓存命中和调用次数；没有用量时显示空状态。
13. **变更日志**：新的在前，分页；主 Agent 的修改显示回合来源。
14. **加载/出错/空**：分别让各接口慢、报错、返回空 → 每个区块显示加载中、错误 + 重试、空文案。
15. **明暗主题、中英文、窄宽度**（插件页窄于 520 px 时控件换行左对齐）、键盘 Tab 走完整页且焦点可见。
16. **打开主对话**：点按钮 → 主区域切到主 Agent 的会话。

### 8a. 第三轮新增 / 变更的管理页实测项

1. **横幅**：显示「今日 X / 上限 次调用」（满额变红）；有连续失败的启用渠道时显示「N 个渠道连续失败」，点击后渠道区展开、滚动到位并聚焦标题。「已关闭」用电源图标。
2. **默认展开**：运行正常时「设置」折叠；未配置或出错时展开。
3. **运行强度**：方向键 / Home / End 只移动焦点，回车、空格或点击才选中；当前为「自定义」时选某一档会弹确认框，逐行列出将被覆盖的项（如「检查脚本间隔：45 → 60 分钟」），取消则不变。
4. **立即跑一轮**：悬停说明和读屏说明均为「马上检查所有渠道；有新内容时会唤醒 agent、消耗模型调用；这一次不受每日用量上限限制」。
5. **渠道编辑器**：底部固定状态栏显示「字段名 · 保存中…/已保存/保存失败…」，编辑器很长时滚到任何位置都能看到；打开「允许执行命令」先弹确认框，取消则开关不变。
6. **术语**：中文界面不出现「推荐」「墓碑」「锚点」；队列按钮为「移除这条建议」，下方区块叫「历史记录」。英文对应 Remove this suggestion / History。
7. **样式**：圆角、悬停底色、焦点环、边框、阴影使用宿主变量（`--dsw-radius-*`、`--dsw-alias-interactive-bg-hover`、`--dsw-focus-ring-*`、`--dsw-alias-border-l3`、`--dsw-shadow-lv3`，均在 dsh-client-ui-theme 中确认存在）；暗色主题下卡片和确认框没有发白光晕；系统开启减弱动态效果后管理页无过渡动画。

### 8b. 第四轮（与宿主最新行为对齐）实测项

1. **变更日志新取值**：`target: notes` 显示「主 Agent 笔记」，`turnSource: feedback` 显示「响应你的点击或跳过时」；用 debug 塞一条未知的 target / turnSource，列表原样显示该值，不报错、不留空。
2. **运行正常时的提示**：`/status` 为 `ok` 但 `problems` 非空 → 横幅仍是「运行正常」，下方多一条弱于错误的黄色提示；未知 code 显示宿主给的英文 message。
3. **渠道提示**：渠道项带 `warnings: [{code, message}]` 时在该渠道行下方逐条显示（不认识的 code 显示 message）。字段名以 CONTRACT 最终写法为准，若不同需改 `Channels.jsx` 一处。
4. **脚本超时**：输入 601 提示范围 1–600。
5. **立即跑一轮**：已有一轮在跑 / 未配置 / 已关闭 / 正在停止时，按钮旁显示「没有开始：原因」；未知 reason 原样显示。
6. **工具白名单**：下拉三选一——「只用插件提供的工具」（`[]`）、「插件工具 + 指定的工具」（列表，至少一项）、「不限制」（`null`）；下方说明随选项变化。内置对话渠道默认显示「只用插件提供的工具」。选「插件工具 + 指定的工具」但还没填名字时不保存（避免存成空列表改变含义）。

### 8c. 第五轮管理页实测项

1. 新建渠道后工具白名单为「只用插件提供的工具」；切到「不限制」时下方说明立即变成「不限制」的说明（说明跟随下拉框，不等保存）。
2. 渠道带 `writable-paths-ignored-by-scripts` 警告时显示中英文本地化文案；不认识的 code 显示宿主英文。
3. 「立即跑一轮」下方常显代价说明（触屏也能看到）；宿主返回 `started:false` 时显示「没有开始：原因」，网络/服务器错误才显示「操作失败」。
4. 未配置：模型下方出现「选好之后会发生什么」三行（含当前档每日上限数字）；横幅不再重复列出缺模型；强度下面的六项数值默认折叠在「查看这一档的具体数值」里。
5. 队列「移除这条建议」不再弹确认；清理历史记录、删除渠道、打开执行命令仍有确认。
6. 文案：状态「已结束 / Closed」；「你发言后多久内不打扰主对话」；英文 1 channel / 2 channels、1 script / 2 scripts、1 call / 2 calls 正确；英文设置项为 Activity level；英文多个问题拼接只有句首大写；用量图提示提到方向键。
7. 渠道只失败 1 次显示「上次失败」（黄色），≥2 次显示「连续失败 N 次」（红）；横幅只计 ≥2 次的启用渠道。

## 9. 第二轮的小修订

- 图标：`Icon` 支持内置名或任意单个 emoji（`isEmoji`：Extended_Pictographic + ZWJ/肤色/VS16/旗帜/键帽，且只算一个字形）。emoji 用同尺寸方框、`line-height:1` 居中，与 SVG 对齐；认不出的值依次回退到 `fallback`（渠道图标）和默认图标。
- click / skip 带 `?sessionId=`，去掉了对 400 `invalid-transition` 的特殊处理，保留 404 视为完成与一般失败重试。
- 单行悬停改为「按基础布局命中 + 只右侧让位」，见第 3 节第 5 条；`test/client-row-layout.test.js` 含随机化的不抖动测试。
