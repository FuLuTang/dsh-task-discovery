#!/usr/bin/env node
// Render the channel panel of the management page as static PNGs (README media):
//   docs/media/channels-zh.png, docs/media/channels-en.png
//
// The cards are the real <Channels> section (client/src/admin) with the real admin.css and the
// DSH theme tokens; only the outer frame (plugin detail page background + width) is imitated.
// DPR 2, light theme. One browser instance, two pages in sequence.
//
// Usage (from the repo root): node scripts/media/channels/render.mjs
// Env: DSH_ROOT (DSH install dir), CHROMIUM (browser binary), KEEP_RAW=1 (skip palette step).

import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync, chmodSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createRequire } from 'node:module'
import * as esbuild from 'esbuild'

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, '..', '..', '..')
const mediaModules = join(here, '..', 'node_modules')
const require = createRequire(join(mediaModules, 'playwright-core', 'package.json'))
const { chromium } = require('playwright-core')

import { DSH_ROOT } from '../lib/paths.mjs'
import { recordingFontCss } from '../lib/fonts.mjs'
const THEME = join(DSH_ROOT, 'node_modules/@deepseek-ai/dsh-client-ui-theme/src/styles')

function chromiumPath() {
  if (process.env.CHROMIUM) return process.env.CHROMIUM
  const arch = process.arch === 'arm64' ? 'linux-arm64' : 'linux64'
  const cache = join(homedir(), '.cache/ms-playwright')
  const candidates = [
    join(cache, 'chromium_headless_shell-1248', `chrome-headless-shell-${arch}`, 'chrome-headless-shell'),
    join(cache, 'chromium-1248', `chrome-${arch}`, 'chrome'),
  ]
  const found = candidates.find(p => existsSync(p))
  if (!found) throw new Error(`Chromium not found; set CHROMIUM. Tried:\n${candidates.join('\n')}`)
  return found
}

const work = '/tmp/td-media/channels'
mkdirSync(work, { recursive: true })
const outDir = join(root, 'docs/media')
mkdirSync(outDir, { recursive: true, mode: 0o755 })

// 1. Bundle the demo entry. React comes from scripts/media/node_modules (19.3.1, as in DSH).
await esbuild.build({
  entryPoints: [join(here, 'entry.jsx')],
  outfile: join(work, 'bundle.js'),
  bundle: true,
  format: 'iife',
  platform: 'browser',
  jsx: 'automatic',
  loader: { '.js': 'jsx' },
  alias: {
    react: join(mediaModules, 'react'),
    'react-dom': join(mediaModules, 'react-dom'),
  },
  define: { 'process.env.NODE_ENV': '"production"' },
  minify: true,
  logLevel: 'warning',
})

// 2. Page: DSH theme tokens + the plugin's real admin.css, inside an imitation of the plugin
//    manager detail page (dsh-client-ui-plugin-manager PluginManagerPage.module.css: bg-base
//    background, content column of the detail view).
const css = [
  readFileSync(join(THEME, 'base.css'), 'utf8'),
  readFileSync(join(THEME, 'design-platform.css'), 'utf8'),
  readFileSync(join(root, 'client/src/styles/admin.css'), 'utf8'),
].join('\n')
const fontCss = process.platform === 'darwin' ? '' : recordingFontCss()
const frameCss = `${fontCss}
  html, body { margin: 0; }
  body {
    /* macOS: DSH's own stack (SF + PingFang SC), as the README GIFs are recorded. Elsewhere the
       stack names fonts Linux lacks: the GIFs' recording fonts (Inter + HarmonyOS Sans SC,
       lib/fonts.mjs) when present, else Arial (→ Nimbus Sans) and Noto Sans CJK SC. */
    ${process.platform === 'darwin' || fontCss ? '' : "--dsh-font-family-text: Arial, 'Noto Sans CJK SC';"}
    font-family: var(--dsw-font-family);
    background: var(--dsw-alias-bg-base);
    -webkit-font-smoothing: antialiased;
  }
  #frame {
    box-sizing: border-box;
    width: 860px;
    padding: 6px;
    background: var(--dsw-alias-bg-base);
    color: var(--dsw-alias-label-primary);
  }
`
writeFileSync(join(work, 'index.html'), `<!doctype html>
<html data-platform="linux"><head><meta charset="utf-8">
<style>${css}</style><style>${frameCss}</style>
</head><body><div id="frame"><div id="root"></div></div>
<script src="bundle.js"></script></body></html>`)

// 3. Screenshot both languages with one browser.
const browser = await chromium.launch({ executablePath: chromiumPath(), args: ['--font-render-hinting=none'] })
try {
  // node channels/render.mjs [zh,en,…|all]  (default: all eight)
  const ALL = ['zh', 'en', 'de', 'es', 'fr', 'ja', 'pt', 'ru']
  const arg = process.argv[2] ?? 'all'
  for (const lang of arg === 'all' ? ALL : arg.split(',')) {
    const context = await browser.newContext({
      viewport: { width: 900, height: 900 },
      deviceScaleFactor: 2,
      colorScheme: 'light',
      locale: { zh: 'zh-CN', en: 'en-US', pt: 'pt-BR' }[lang] ?? lang,
      timezoneId: 'UTC',
    })
    const page = await context.newPage()
    page.on('pageerror', e => console.error(`[${lang}] page error:`, e.message))
    await page.goto(`${pathToFileURL(join(work, 'index.html')).href}?lang=${lang}`)
    await page.waitForFunction(() => window.__READY__ === true, null, { timeout: 15_000 })
    await page.evaluate(() => document.fonts.ready)
    const raw = join(work, `channels-${lang}.raw.png`)
    await page.locator('#frame').screenshot({ path: raw, animations: 'disabled' })
    await context.close()

    const out = join(outDir, `channels-${lang}.png`)
    if (process.env.KEEP_RAW) {
      renameSync(raw, out)
    } else {
      // 256-colour palette PNG via ffmpeg (no pngquant on this machine); flat UI survives well.
      const tmp = join(work, `channels-${lang}.pal.png`)
      execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', raw,
        '-vf', 'split[a][b];[a]palettegen=max_colors=256:stats_mode=full:reserve_transparent=0[p];[b][p]paletteuse=dither=none',
        '-pix_fmt', 'pal8', tmp])
      renameSync(tmp, out)
      rmSync(raw)
    }
    chmodSync(out, 0o644)
    console.log(`${out}  ${(statSync(out).size / 1024).toFixed(0)} KB`)
  }
} finally {
  await browser.close()
}
