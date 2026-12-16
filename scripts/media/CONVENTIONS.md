# README 演示素材：统一约定

这里的脚本生成 README 里的 GIF 和 PNG。它们不属于插件本体，不会打进 `client.js`（`scripts/build-client.mjs` 只从 `client/src/index.jsx` 打包）。

## 依赖

- `scripts/media/package.json` 自带依赖（react / react-dom 19.3.1，与 DSH 前端同版本；playwright-core 1.57.0）。安装：`cd scripts/media && npm install`（国内可加 `--registry https://registry.npmmirror.com`）。`node_modules/` 已被根 `.gitignore` 忽略。
- 打包用仓库根的 `esbuild`（devDependency）。
- 浏览器：playwright 缓存里的 Chromium（`~/.cache/ms-playwright/chromium-1248` 或 `chromium_headless_shell-1248`），arm64 / x64 按 `process.arch` 选路径，也可用环境变量 `CHROMIUM` 覆盖。
- GIF 合成：ffmpeg（palettegen + paletteuse）。本机没有 gifski。
- DSH 安装：`lib/paths.mjs` 依次找 `DSH_ROOT`、`~/.local/dsh-0.3.0-rc.2/…`、nvm 下的旧安装。
- 字体：正式素材在 macOS 上渲染（`render-remote.sh`），DSH 主题字体栈自然落到 SF + 苹方，和 Mac 用户看到的一致。Linux 上 DSH 字体栈里的字体都没有：可把 Inter 和鸿蒙黑体 SC 放进 `~/.cache/td-media-fonts`（见 `lib/fonts.mjs`）作近似，否则退回 Noto。

## 统一样式

- 只用亮色主题。DSH 的设计 token 直接引入 `@deepseek-ai/dsh-client-ui-theme/src/styles/design-platform.css`（路径用 DSH 安装目录，脚本里可用环境变量 `DSH_ROOT` 覆盖）。插件组件只用 `--dsw-alias-*`。
- 插件部分一律用真实组件和真实 CSS：`client/src/dock/*`、`client/src/admin/*`、`client/src/styles/*.css`、`client/src/sidebar/badges.js`。不在演示脚本里复制或改写插件样式。
- DSH 外壳（侧栏、对话区、输入框）参照 DSH 安装目录里对应包的 `*.module.css` 仿写，放在 `scripts/media/shell/`。
- 演示内容只来自 `scripts/media/content.js`（虚构工作区 acme-web 等），不读取任何真实 DSH 数据，不打开用户正在运行的 DSH 网页。
- 条目形状跟 `GET /items`（CONTRACT §19 / §23）：每条写 `shortTitle`（横排短标题）、`actionLabel`（卡片按钮）、`detail`（卡片说明，空行分段，写给人看）和 `prompt`（给 agent）。演示页按 Host 的 `toItemView` 补缺省值。
- 发现型条目 `DISCOVERY`（`kind:'discovery'`，无渠道）：新对话页排最后一条（§25 显示位），推荐行里作为从「工作」推来的跨工作区条目（scope `other`）排第一，所以卡片带「在 X 处理 / 当前对话做」两个按钮。标题陈述查到的事（不以祈使句结尾，动作交给按钮 `actionLabel`），detail 两段：用户做过什么 → 对照另一端查到什么；不写 id 和路径。普通条目的 detail 也不复读标题，补标题里没有的事实。
- 场景（`lib/scenes.mjs` 的 `PLAN`）：GIF 1 鼠标悬停发现型并点它，GIF 2 鼠标悬停跨工作区条目后直接移到第 2 条点击；填入后停约 1.8 秒让人看清提示词，「删空 → 推荐回来」每个 GIF 只演示一次；触屏段只演示长按出卡片、松手卡片还在，再点旁边关掉。0.3 起悬停行内链接也会开卡片，GIF 1 不再单独停在链接提示上。

## 输出

| 素材 | 路径 |
|---|---|
| GIF 1 新对话页推荐 | `docs/media/suggestions-new-{zh,en}.gif` |
| GIF 2 已有对话的推荐行 | `docs/media/suggestions-row-{zh,en}.gif` |
| GIF 3 推荐不打扰你 | `docs/media/suggestions-quiet-{zh,en}.gif` |
| 渠道面板 | `docs/media/channels-{zh,en}.png` |

- GIF：CSS 视口 1280×800（DSH 在 1024 以上才展开 280px 侧栏，桌面比例），DPR 2 渲染后用 Lanczos 缩到 1280 宽（`lib/output.mjs`），无限循环，每个尽量 ≤ 1.5 MB，录制 25fps（每帧 40ms，推荐区 180ms 的出现/消失动画能留下 3–4 个中间帧；静止段合并成长帧）。停顿与按键节奏统一在 `lib/pacing.mjs`。
- PNG：DPR 2 渲染，README 里用 `width` 按 CSS 宽度显示。
- 关键帧截图写到 `/tmp/td-media/keyframes/<素材名>/NN-说明.png`，不提交。

## 指针与手指

- 鼠标：可见的箭头指针（黑色箭头白描边），叠加在页面最上层，`pointer-events: none`。
- 手指：半透明灰色圆点（约 36px），按下时加深并带一圈扩散波纹。
- 真实交互由 Playwright 的鼠标 / 触摸事件驱动（触摸用 CDP `Input.dispatchTouchEvent`，让组件收到 `pointerType: 'touch'`），叠加层只负责画出来。

## 正式素材：在 Mac 上渲染（首选）

```sh
bash scripts/media/render-remote.sh <ssh-host> [gifs|channels|all]
```

把仓库和 DSH 各包的 src 同步到 Mac 的临时目录（默认 /tmp/td-media-mac），用 Mac 自带的 Chrome / node / ffmpeg 渲染（`caffeinate` 防睡眠），结果拷回 `docs/media/`，关键帧拷到 `/tmp/td-media/keyframes-remote/`。不装全局依赖、不改系统设置。

- 每一轮录制打开页面后先空跑 600ms 再截帧（`recorder.mjs` 的 warmup），否则推荐区挂载时 180ms 的长出动画会在两轮交界、循环首帧留下一帧空白。
- 彩色图标（CONTRACT §12）由 `host-icons.js` 在演示页里按真实路由的格式从 `assets/*.json` 应答。

## Mac 连不上时：Windows 台式机或 Linux

`render-all.mjs` 在任何系统上并行跑全部任务（每个 GIF × 语言一个进程，`MEDIA_PAR` 个同时跑，默认 CPU 数 / 3），关键帧汇总到 `$TD_MEDIA_TMP/keyframes/`：

```sh
node scripts/media/render-all.mjs [gif1,gif2,quiet,channels] [zh,en,…|all]
```

- 字体按 Linux 的近似办法：Inter + 鸿蒙黑体 SC（`lib/fonts.mjs`，`MEDIA_FONT_DIR` 指向字体目录）。日文用的是 SC 字形，俄文由 Inter 覆盖。渠道面板 PNG 也用同一组字体。
- Windows 上用户目录装依赖、不动系统：`PLAYWRIGHT_BROWSERS_PATH=<dir> node scripts/media/node_modules/playwright-core/cli.js install chromium-headless-shell`，`CHROMIUM` 指向装好的 `chrome-headless-shell.exe`；`DSH_ROOT` 指向拷过去的 DSH 包 src（同 `render-remote.sh` 拷的那些）；可选 `MEDIA_GIFSICLE`（npm 包 gifsicle@7 的 vendor 里）。
- 2026-12-16 那一轮：GIF 在 Windows 台式机上渲染，渠道面板在 Linux 上渲染，都是上述字体近似，不是 Mac 的 SF + 苹方。

## 生成命令（在仓库根目录跑）

```sh
cd scripts/media && npm install && cd ../..
node scripts/media/render.mjs [gif1|gif2|all] [zh|en|all]   # GIF 1、GIF 2
node scripts/media/quiet/render.mjs [zh|en|all]              # GIF 3
node scripts/media/channels/render.mjs                       # 渠道面板 PNG（中英）
```

- 推荐、侧栏、消息等文案：`scripts/media/content.js`；渠道面板数据：`scripts/media/channels/data.js`。改完重跑对应命令即可。
- 页面跑在虚拟时间上（`lib/virtual-time.mjs`），帧间时长与组件里的真实延迟（悬停 400 ms、长按 500 ms 等）一致。
