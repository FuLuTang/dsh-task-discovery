# 调查报告：client-ui

> 只读调查的原始结论（DSH 0.2.3-alpha.3）。标注“未实测/未验证”的条目以阶段 0 探针结果为准，见 ../dev-notes.md。

【client-ui 调查结果｜DSH 0.2.3-alpha.3，只读，未改任何文件】
路径缩写：$N=<dsh-install>/node_modules/@deepseek-ai；$DOC=…/@deepseek-ai/dsh/docs/subsystems；$SK=~/.dsh/profiles/web/node_modules/@deepseek-ai/dsh-agent-preset/skills/dsh-doc；$P=~/.dsh/profiles/web/node_modules；CC=$N/dsh-client-ui-conversation/src/client

**1. 新对话页的状态**
两种都有。①没有可继承的工作区（冷启动/工作区被删）：`sessionId===undefined`，hero=true（CC/skeleton/ConversationMainPanel.tsx:33-35），输入框 inert。②选了工作区、或点“新会话”继承当前/最近工作区：立刻有一个 blank Session（`session.blank===true`），不必先发消息（dsh-client-ui-conversation/README.zh.md:115；$N/dsh-client-ui-workspace/src/client/navigation.ts:366-380）。
scope=session 的 slot 只在②渲染：`hero.options` 被 `sessionId===undefined ? null` 挡住（CC/skeleton/ConversationContent.tsx:146）；`input.dock` 需要 `zone`（session+input 都存在，:99-100,182）。Hero 页渲染顺序是：大标题 HeroShell → 工作区行 → **conversation.input.dock** → 输入卡（:178-185），即输入框正上方、标题下方。

**2. 用哪个 slot**
`conversation.input.dock` 就够，位置正是所要的。`conversation.hero.frame` 是 hoc，包住整个 scrollBody（:213-220），插不进标题与输入卡之间，只适合背景/浮层；层自身必须不产生盒子（`display:contents`，$DOC/slots.zh.md:101-107,126）。props：`{hero, children}`+全局标准 props（CC/contract/slots.ts:716-719；官方例 $N/dsh-client-ui-brand-official/src/client/index.ts:17-20、home-whale/PixelWhale.tsx:42-57）。
```js
function Layer({ hero, children }) {
  return h('div', { style: { display: 'contents' } }, hero ? h(MyOverlay) : null, children)
}
ctx.slots.inject('conversation.hero.frame', () => ctx.slots.register(
  { name: 'conversation.hero.frame', id: 'x.layer' }, Layer))
```

**3. list 注册与 props**
`ctx.slots.inject(key, () => ctx.slots.register({name, id, order?, label?, inject?, locale?}, Component))`（$DOC/slots.zh.md:33-56；选项类型 $N/dsh-client-ui-slots/src/client/index.ts:818-824,905-906）。组件拿不到 ctx（slots.zh.md:148）；要用服务就走注册项 `inject:(sessionId)=>({...})`，返回值并入 props；`hooks:{items: source}` 会变成 `useItems(selector)`（:182-184）。
props = owner `{session, input}`（slots.ts:459-462，渲染时点值）+ 标准 props（运行时 inspect 实测）：`sessionId, useSession, useSessions, useSessionStatus, useWorkspaces, useInput, inputActions, useProjection, useDocumentPortal, useTheme, useMediaQuery, useMobile…`。
- 空白/运行中/子代理：`useSession(s=>s.blank / s.running / s.subagent)`（$N/dsh-api-session-controller/src/client/contract/snapshot.ts:69-94）
- cwd：`useSessions(s=>s.byId[sessionId]?.cwd)`（同包 client/sessions/service.ts:28-34）
- 工作区：`useWorkspaces(s=>s.items.find(w=>w.sessionIds.includes(sessionId)))` → `{workspaceId, path, title}`（$N/dsh-api-workspace-controller/src/types.ts:18-30）
```js
function Dock(p) {
  const blank = p.useSession(s => s.blank), running = p.useSession(s => s.running)
  const sub = p.useSession(s => s.subagent)
  const cwd = p.useSessions(s => s.byId[p.sessionId]?.cwd)
  const empty = p.useInput(s => s.draft.trim() === '' && s.attachmentIds.length === 0)
  if (sub || running) return null
  return h('div', { className: 'x-dock' }, /* 条目… */)
}
return { inject: ['slots', 'sessions'], apply(ctx) {
  ctx.slots.inject('conversation.input.dock', () => ctx.slots.register({
    name: 'conversation.input.dock', id: 'x.suggest', order: 15,
    inject: (sessionId) => ({ focusInput() {
      const a = ctx.sessions.scope(sessionId); a?.get('conversation')?.input.for(a).focus() } }),
  }, Dock)) } }
```

**4. 填入草稿（不发送）**
`props.inputActions.setDraft(text)`：整体替换草稿并清掉引用 chip（CC/contract/input.ts:277-306，setDraft 在 :295），实现不聚焦（CC/input/facade.ts:272-281）。不想覆盖就用 `inputActions.insertText(text, inputActions.captureInsertion())`（:286-293；实例 $P/dsh-google-drive/lib/client.sidebar.js:634-637）。读草稿：`useInput(s=>s.draft)`；`phase!=='plain'` 时只读（input.ts:319-339）。聚焦走 `conversation.input.for(scope).focus()`（input.ts:235；同通道 setDraft 实例 $P/@changfenhuang/dsh-genui/src/client/index.tsx:92,109-117）。

**5. UI 运行时**
已安装 bundle 的 client.js 用 `window.__ModuleLoader__.load({id, factory(require){…}})`，`const React=require('react'); const h=React.createElement`，无 JSX、无 htm（$SK/templates/decoration/client.js:1-22）。静态模块表可 require：`react, react/jsx-runtime, react-dom, react-dom/client, @deepseek-ai/cordis, zod, @tanstack/react-virtual, @deepseek-ai/dsh-client-store`（来自压缩产物 $N/dsh-web-frontend/dist/assets/index-BeE8uOOg.js）。
Tooltip/HoverCard 在 `dsh-client-ui-primitives`（src/client/Tooltip.tsx:83、HoverCard.tsx:57）；dshmarket 确实 require 了它（$P/dshmarket/client/client.js:30），但 $SK/references/practices.md:36 明确要求不要 require、自己照抄实现。composer 内的 fixed 浮层必须 portal 到 body（README.zh.md:125），用标准 prop：`const Portal = p.useDocumentPortal(); h(Portal, null, h('div',{style:{position:'fixed',…}}, 全文))`（$N/dsh-client-ui-renderer/src/client/document-portal.tsx:6-10,31）。长按无现成件，自写 pointer 计时；`useMobile()` 需插件 inject `uiResponsive`（slots.zh.md:174）。
主题：CSS 里直接 `var(--dsw-alias-*)`。inspect Theme 只列 14 个：bg-base/layer-1/layer-2/overlay、border-l1/l2、brand-primary、label-primary/secondary、state-error/idle/success/warn-primary、`--dsw-specific-sidebar-fill`。样式可在 apply 里注入 `<style>` 并用 `ctx.effect` 清理（$P/dsh-approval-gate/client.js:927-942）。

**6. 前端↔宿主**
纯 JS 用不了 `ctx.remote.<ns>`：它只暴露 typert 生成的 `/remote` 产物（$DOC/typert.zh.md:477；官方例 $N/dsh-client-ui-plugin-recommendations/src/client/mount.ts:18,32-33 依赖 `lib/typert.remote-client.js`）。本机所有纯 JS 第三方插件都走 HTTP：Host `ctx.webServer.register`（$DOC/web-server.zh.md:18-26,280；handler 可挂住响应做 SSE），Client `fetch`/`EventSource`/轮询。
```js
// index.js (Host)
export const inject = ['webServer']
export function apply(ctx) {
  ctx.effect(() => ctx.webServer.register({ kind: 'prefix', path: '/x-api', auth: 'required',
    async handler(req, res) {
      const url = new URL(req.url ?? '/', 'http://localhost')
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
      res.end(JSON.stringify({ items: [] }))
    } }), 'x: route')
}
// client.js
fetch(new URL('x-api/items?cwd=' + encodeURIComponent(cwd), document.baseURI), { credentials: 'same-origin' })
```
实例：$P/@local/dsh-media-review/index.js:22,452-453,526；$P/dsh-super-kanban/index.mjs:48-55、server/service.mjs:3924-3929（SSE）、client.js:1874,4105；$P/dsh-approval-gate/client.js:190（2s 轮询）。

**7. bundle 骨架**（$SK/templates/decoration/）
package.json:1-21：`type:module`；`exports {".":"./index.js","./client":"./client.js","./locale/*.json","./icon"}`；`dsh.bundle.patch:"./cordis.patch.yml"`；`dsh.client:{platform:"web",immediately:true,inject:["@deepseek-ai/dsh-client-ui-conversation"]}`。cordis.patch.yml:1-3：`- insert: [{id, name}]`。index.js:`export function apply(){}`。client.js 见上。
Client 半不需要构建。生效方式：Host 的 client-hmr 每 500ms stat 轮询图中每行的 client bundle，变化即推给已开页面替换（$N/dsh-client-hmr/src/index.ts:1-9,99-113；本机已挂载，inspect 见 `include:client-hmr`）。Host 半改动需 `plugin_manager set_plugin enabled:true` 触发重组（$SK/references/host-plugin.md:77）。

**8. 图标**
内联 SVG、`fill/stroke: currentColor`，Host 只传图标名，client 映射到 path。primitives 有 `Icon*` 与 `siteGlyph`（src/client/index.ts:133、SiteGlyph.tsx:139），但同受 practices.md:36 约束，不建议依赖。

**与预期不符 / 有坑**
1. inspect 的 “Builtin”（`ctx/React/host.call/styles.insert`）属于 cordis-client-runner 的进程内动态包，不是已安装 bundle 的 client.js（$N/dsh-cordis-client-runner/README.zh.md:12,32）；`host.call` 在这里不可用。
2. 未选工作区时没有 Session：dock 不渲染，也拿不到 cwd 和 inputActions。
3. `input.dock` 属于 `conversation.content` Factory，右侧栏的子代理对话里也会渲染，需用 `session.subagent` 过滤；审批等 takeover 时整个栈被隐藏。
4. dock 根元素要自己定宽居中，照抄 CC/queue/QueueDock.module.css:4-19（`--dsh-composer-side-clearance / -dock-inset / -card-max-width`）。
5. order 升序，越大越贴近输入卡；现有 todo 0、goal 10、queue 20、genui-panel 50。queue 用负 margin 贴住输入卡（QueueDock.module.css:22），排在它后面会被压叠，建议 order<20。
6. `setDraft` 会覆盖用户已写内容且不聚焦，点击前先判空。
7. HMR 替换会重置插件内 React 状态；只改 package.json 不会被察觉（$N/dsh-client-modules/README.zh.md:185）。“手写 client.js 保存即热更”是按源码推断，未实测。
8. 路由默认 `auth: required`；URL 用 `document.baseURI` 拼，别写死根路径。
9. inspect 之外的 token（如 `--dsw-alias-label-tertiary`、`--dsw-alias-interactive-bg-hover`）第三方在用，但不在列表里，可能改名。
10. profile 里未找到 dsh-follow-up-prompts、dsh-pulse-overview、pa-dsh；最接近的纯 JS 参考是 dsh-approval-gate/client.js（input.dock 提示条）。官方 `*-recommendations` 包是聊天内 action card，不是 Hero 推荐。
