# README 演示素材：统一约定

这里的脚本生成 README 里的 GIF 和 PNG。它们不属于插件本体，不会打进 `client.js`（`scripts/build-client.mjs` 只从 `client/src/index.jsx` 打包）。

## 依赖

- `scripts/media/package.json` 自带依赖（react / react-dom 19.3.1，与 DSH 前端同版本；playwright-core 1.57.0）。安装：`cd scripts/media && npm install`（国内可加 `--registry https://registry.npmmirror.com`）。`node_modules/` 已被根 `.gitignore` 忽略。
- 打包用仓库根的 `esbuild`（devDependency）。
- 浏览器：playwright 缓存里的 Chromium（`~/.cache/ms-playwright/chromium-1248` 或 `chromium_headless_shell-1248`），arm64 / x64 按 `process.arch` 选路径，也可用环境变量 `CHROMIUM` 覆盖。
- GIF 合成：ffmpeg（palettegen + paletteuse）。本机没有 gifski。
- 字体：正式素材在 macOS 上渲染（`render-remote.sh`），DSH 主题字体栈自然落到 SF + 苹方，和 Mac 用户看到的一致。Linux 上 DSH 字体栈里的字体都没有：可把 Inter 和鸿蒙黑体 SC 放进 `~/.cache/td-media-fonts`（见 `lib/fonts.mjs`）作近似，否则退回 Noto。

## 统一样式

- 只用亮色主题。DSH 的设计 token 直接引入 `@deepseek-ai/dsh-client-ui-theme/src/styles/design-platform.css`（路径用 DSH 安装目录，脚本里可用环境变量 `DSH_ROOT` 覆盖）。插件组件只用 `--dsw-alias-*`。
- 插件部分一律用真实组件和真实 CSS：`client/src/dock/*`、`client/src/admin/*`、`client/src/styles/*.css`、`client/src/sidebar/badges.js`。不在演示脚本里复制或改写插件样式。
- DSH 外壳（侧栏、对话区、输入框）参照 DSH 安装目录里对应包的 `*.module.css` 仿写，放在 `scripts/media/shell/`。
- 演示内容只来自 `scripts/media/content.js`（虚构工作区 acme-web 等），不读取任何真实 DSH 数据，不打开用户正在运行的 DSH 网页。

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

## 正式素材：在 Mac 上渲染

```sh
bash scripts/media/render-remote.sh <ssh-host> [gifs|channels|all]
```

把仓库和 DSH 各包的 src 同步到 Mac 的临时目录（默认 /tmp/td-media-mac），用 Mac 自带的 Chrome / node / ffmpeg 渲染（`caffeinate` 防睡眠），结果拷回 `docs/media/`，关键帧拷到 `/tmp/td-media/keyframes-remote/`。不装全局依赖、不改系统设置。

- 每一轮录制打开页面后先空跑 600ms 再截帧（`recorder.mjs` 的 warmup），否则推荐区挂载时 180ms 的长出动画会在两轮交界、循环首帧留下一帧空白。
- 彩色图标（CONTRACT §12）由 `host-icons.js` 在演示页里按真实路由的格式从 `assets/*.json` 应答。

## 生成命令（在仓库根目录跑）

```sh
cd scripts/media && npm install && cd ../..
node scripts/media/render.mjs [gif1|gif2|all] [zh|en|all]   # GIF 1、GIF 2
node scripts/media/quiet/render.mjs [zh|en|all]              # GIF 3
node scripts/media/channels/render.mjs                       # 渠道面板 PNG（中英）
```

- 推荐、侧栏、消息等文案：`scripts/media/content.js`；渠道面板数据：`scripts/media/channels/data.js`。改完重跑对应命令即可。
- 页面跑在虚拟时间上（`lib/virtual-time.mjs`），帧间时长与组件里的真实延迟（悬停 400 ms、长按 500 ms 等）一致。
