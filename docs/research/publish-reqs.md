# 调查报告：publish-reqs

> 只读调查的原始结论（DSH 0.2.3-alpha.3）。标注“未实测/未验证”的条目以阶段 0 探针结果为准，见 ../dev-notes.md。

以下按 1–11 汇报。只读完成，没有修改任何文件。

**路径缩写**
- S＝`…/dsh-agent-preset/skills/dsh-doc/references/`
- T＝`…/dsh-doc/templates/decoration/`
- D＝`…/@deepseek-ai/dsh/`（运行版本为 0.2.3-alpha.3，见 D/package.json）
- N＝`D/node_modules/@deepseek-ai/`
- P＝`~/.dsh/profiles/web/node_modules/`

## 1. package.json 必备字段

- **包名**：没有找到强制的命名约定。模板用 `@local/…`；社区插件用 `dsh-xxx`。
- **基本字段**：`type: "module"`，`dsh.bundle.patch` 是 bundle 的判定依据（S/host-plugin.md:3,9-17）。
- **exports**：`"."`、`"./client"`、`"./locale/*.json"`、`"./icon"`，`files` 里要列全（host-plugin.md:38,47-50；T/package.json）。
- **Client 半**：`dsh.client` 写 `platform: "web"` 和 `inject`（只决定激活顺序）。模板写了 `immediately: true`，super-kanban 没写，没有找到硬性要求。不在基础模块表里的 import 要写进 `dsh.client.external`（N/dsh-client-modules/README.md:34,63）。
- **标题和描述**：写在 `locale/<lang>.json` 的 `meta.title` / `meta.description`，不写在 package.json 里（host-plugin.md:33-35）。
- **engines.dsh**：下限照抄运行中的版本，包括预发布后缀。应写 `^0.2.3-alpha.3`；写成 `^0.2.3` 会把当前版本拒掉。
  - 写了 `engines.dsh` 就只看它，DSH 的 peerDependencies 会被忽略；两者都没写则任何版本都能加载。
  - 不满足时报 `incompatible-version`，安装和激活都会被拒（dsh-version.md:5-11）。安装前会预检，pnpm 根本不会运行（N/dsh-plugin-manager/README.md:79）。
- **keywords**：DSH 的市场收录不靠关键词。它们只参与市场内的文本检索，权重是名称、标题的 2/3（N/dsh-plugin-market/README.md:71）。

```json
{ "name": "dsh-xxx", "version": "0.1.0", "type": "module", "description": "…",
  "exports": { ".": "./index.js", "./client": "./client.js", "./package.json": "./package.json",
    "./locale/*.json": "./locale/*.json", "./icon": "./icon.svg" },
  "files": ["index.js","client.js","server","cordis.patch.yml","locale/*.json","docs","icon.svg"],
  "keywords": ["dsh","deepseek-harness","dsh-plugin"],
  "engines": { "dsh": "^0.2.3-alpha.3" },
  "dsh": { "bundle": { "patch": "./cordis.patch.yml" },
    "client": { "platform": "web", "inject": ["@deepseek-ai/dsh-client-locale"] } } }
```

## 2. 本地化

- **目录和格式**：`locale/en.json`（发现入口）加 `locale/zh.json`。文件名是 `zh`，不是 `zh-CN`。键为 `meta.{title,description,detail}`；值必须是非空字符串；英文标题用句首大写（D/docs/cookbook/adding-a-package.md:139-144）。
  - 第三方插件只需要英文加用户语言（host-plugin.md:35）。
  - 7 种语言是第一方包的要求（adding-a-package.md:139）。
  - 注意：模板里没有 zh.json。
- **Client 侧**：
  - 用 `ctx.locale.register(ns, {zh, en})` 注册词典，zh 和 en 都必须有。
  - 用 `ctx.locale.bind(ns)` 取文本，或在 slot 注册时写 `locale: 'ns'`，组件会拿到 `t`（N/dsh-client-locale/README.md:40）。
  - 当前界面语言跟着 locale 服务走，偏好存为 `locale.preference`（同文件 :12）。
- **Host 侧**：没有找到 Host 侧的 i18n 服务。super-kanban 自己去读 `ctx.get('locale')?.getSnapshot()?.active`，或请求头里的语言（P/dsh-super-kanban/server/locale.mjs:88-99）。
- **工具描述和提示词**：官方工具描述写死英文（N/dsh-plugin-manager/src/tools.ts:89）。没有找到“提示词需要本地化”的规定。

## 3. 配置

- **schema 写法**：用 `import z from '@deepseek-ai/schemastery'`，再 `export const Config = z.object({...})`。plugin Config 不用 zod（D/docs/cookbook/adding-a-settings-card.md:11-21；N/dsh-storage-domain/README.md:87）。
  - 字段可以加 `.default()`、`.volatile()`、`role('secret')`。
  - `.check()` 用于跨字段校验，在持久化之前跑（同 cookbook :30,36）。
  - 文档里只见到 string 和 number 的示例；枚举、列表等完整类型清单没有找到。
- **不会自动生成表单**：“no shipped client does so yet”（N/dsh-settings/README.md:39）。表单只暴露 `.volatile()` 字段（同文件 :10,35）。
- **存储位置**：配置值存在 profile 的 `cordis.patch.yml` 里。
  - volatile 字段原地热更新，用 `config.x.get()` 读，或监听 `loader/volatile-update`。
  - 改普通字段会重启插件。
- **程序修改**：官方做法是 `ctx.get('configEditor').edit(ctx.fiber.entry, cur=>({...}))`，禁止插件自己改 patch 文件；密钥放 `ctx.credentials`（S/configuration.md:3-12）。
- **运行时数据**：可调参数放 Config（S/practices.md:22）；插件自己的数据放 storage 服务（practices.md:21）。所以渠道记录、工作区类型应放 storage。

## 4. 配置界面挂在哪

- `plugins.bundle.config`：按包名做键，显示在 bundle 页面的描述和 rows 之间。注意 bundle 级页面“no single form”。
- `plugins.row.config`：键是 `<包名>#<rowId>`，会给该 row 加一个 **Configure** 入口，并传入 `form.state` / `form.mutate`。
- `plugins.detail.section`：用来给别的插件的页面附加区块。
- `settings.section`：自己的设置页；没有被 row 或 bundle 认领时只出现在“设置”里。
- 出处：N/dsh-client-ui-plugin-manager/README.md:94-120，:156；slot-contract.ts:27-32,203-208。
- **建议**：“渠道列表管理、工作区类型表、预算用量”这类自管数据的页面挂 `plugins.bundle.config`，数据走自己的 Host 服务或命令。真正的 Config 字段走 `row.config` 的 form。
- `plugins.item` 已被官方设置页占用，不要用（slot-contract.ts:157-165）。

## 5. 依赖与解析

- **可以直接 import，不必声明**：
  - 启动器先按“安装目录优先”建一张运行时解析表，再挂到 Node 的 ESM/CJS 解析器上（N/dsh-app-boot/README.md:71,142）。
  - 实测 profile 下的 dsh-storage-domain、dsh-tools、dsh-home-paths 都能解析到 0.2.3-alpha.3，schemastery 为 3.20.0-alpha.2，zod 为 4.6.6。
- **社区插件的做法**：
  - dshmarket 和 genui 把 `@deepseek-ai/*` 写成可选 peerDependencies。
  - super-kanban 用动态 `import("@deepseek-ai/dsh-llm")`，什么都不声明。
  - 注意：写了 DSH peer 又没写 `engines.dsh` 时，peer 范围会参与版本判定。
- **纯 JS（无构建）的 Host 半**：没有限制，模板和 super-kanban 都是这样。
- **Client 半**：必须是 `window.__ModuleLoader__.load({id: 包名, factory(require)})` 格式。禁止 `require` 任何 Harness Client 包（S/practices.md:36）。

## 6. 持久化

- **defineDomain**：README 的原话面向宿主包：“Product packages use domain handles instead of accessing storage backends directly”（N/dsh-storage-domain/README.md:12,28）。没有找到明确推荐第三方插件用它的原文。practices.md:21 只说“storage service found through inspection”。
- **用法**：`defineDomain({name, version, tables:{t: domainTable(zodSchema)}})`，再 `await ctx.storageDomain.open(spec)` 得到句柄；自己负责调用 `close()`（README :36-58）。
- **版本升级**：
  - 递增 `version`，把仍能读的旧版本列进 `compatibleVersions`，在同一个 schema 里兼容旧数据。
  - 没有迁移执行器；不兼容的改动要先自己显式升级（D/docs/subsystems/storage.md:98-110）。
- **数据位置**：json 后端根目录是 `dshHomePath('storages')`，即 `~/.dsh/storages/<domain>`（N/dsh-base/cordis.patch.yml:184-195）。
- **自己放文件**：用 `dshPath('data'|'state'|'cache', '<插件名>', …)`。丢了会损失用户成果的数据用 `data`（N/dsh-home-paths/README.md:43-53）。

## 7. 首次引导

- **activation slot 的用法**：`plugins.bundle.activation` 是按包名做键的 slot。props 为 `{packageName, onDismiss, onOpenDetails}`。
- **何时出现**：用户在列表或详情页**明确开启**这个 bundle 后才渲染；仅仅列出一个已开启的 bundle 不会触发（slot-contract.ts:75-81,156；PluginManagerPage.tsx:1925-1932；README.md:160）。
- **其他官方引导方式**：没有找到。

## 8. 详情页与图标

- **图标**：
  - 格式可以是 SVG、PNG、JPEG 或 WebP，不超过 256 KiB，必须在包内。
  - 建议 `viewBox="0 0 36 36"`，不画底板，不用 `<text>`、`<style>`、`<image>`。
  - 必须原创，或使用允许再分发的素材（S/host-plugin.md:37,54；S/artwork.md:14,22）。
- **DETAIL.md**：
  - 放在子目录里，例如 `docs/DETAIL.md`，中文版用 `DETAIL.zh.md`。
  - 内容只有一行图片；放在包根目录会被拒。
  - 文件不超过 1 MiB；声明了但文件不存在会直接报错，不会回落到 README（S/plugin-details.md:9-21；adding-a-package.md:150）。
- **预览图**：SVG，640×300，不超过 5 MiB；可选（plugin-details.md:3,25-27）。

## 9. 发布渠道

- **DSH 官方 Discover**：只读用户自己配置的索引 URL，默认一个都没有；市场 bundle 默认关闭（N/dsh-plugin-market/README.md:27-44）。
  - 索引格式为 format 1：`{format:1, title, metadata, plugins:[{name, title?, description?, icon?, metadata, versions:[{version, publishTimestamp, source, engines}]}]}`（N/dsh-plugin-market-index/src/types.ts:68-103）。
- **社区上架**：向 awesome-dsh-plugin 提 PR，dshmarket 只允许安装这份清单里的来源（P/dshmarket/README.zh.md:161,172）。
  - 这份清单同时以 npm 包 `dsh-plugin-catalog/index.json` 的形式提供索引（同文件 :224）。
- **npm 标签要求**：没有找到。

## 10. 验证与测试

- **验收步骤**：
  - 优先用已连接的页面验证，不要另起浏览器。
  - 只用主题变量 `--dsw-alias-*`，不引入 Client 包，控制台没有 slot 崩溃，明暗两种主题都要看。
  - 交付前派子代理做一次 UI/UX 审查（S/verification.md:3-11）。
  - 用户操作要用工具和 UI 两条路分别验证一次（S/user-actions.md:13-15）。
- **自动化测试**：对第三方插件没有找到约定。super-kanban 自己用 `node --test`。

## 11. 版本防御

- **窄范围**：`engines.dsh` 以运行版本为下限，caret 只放到 `<0.3.0`；不兼容时改范围，不要申请豁免（dsh-version.md）。
- **特性探测**：
  - 可选服务放进 `inject`，没有时插件保持不激活，而不是抛错（practices.md:20）。
  - 所有 API 先用 `cordis_inspect` 确认（practices.md:3）。
  - 升级时按 `docs/upgrade-guide/v<T>/` 逐步核对受影响的接口面（upgrading.md）。

## 硬性要求清单（不满足会被拒装或显示异常）

1. 要有 `dsh.bundle.patch`；patch 插入的 row 的 `name` 等于包名。
2. `engines.dsh` 必须包含当前版本 0.2.3-alpha.3。空值、非法值或 `workspace:` 会拒绝所有版本；非字符串会让 manifest 被判为格式错误。
3. `meta.detail` 指向的文件必须存在，且在子目录里、以 `.md` 结尾。
4. 图标不超过 256 KiB、在包内、能正常解码。
5. locale 和图标都要导出，并写进 `files`。
6. Client 文件格式必须是 `__ModuleLoader__.load`，id 等于包名；不在基础表里的 import 必须声明 `external`。

## 有坑

- 模板带 `"private": true`，npm 不能发布 private 包，发布前要删掉。
- 不会自动生成配置表单，只有 volatile 字段能走 form，其余都要自己写页面。
- README 说自定义页面“可以复用 ui-primitives 的 ConfigField”，practices.md 又禁止 require Client 包。两者冲突，以禁止为准，控件自己复制实现。
- `plugins.bundle.config` 不提供单一 form。
- 0.2.3-alpha.2 起客户端是 React 19；list slot 外面多包了一层 DOM；工具注册改为根注册表（upgrade-guide/README.md:27,29,37）。
- locale 文件名用 `zh`，不是 `zh-CN`。
- `domain/changed` 只在单进程内可见；storage domain 没有迁移执行器。
