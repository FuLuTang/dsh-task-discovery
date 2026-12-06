#!/usr/bin/env node
// GIF 3 — "suggestions stay out of your way":
//   node scripts/media/quiet/render.mjs [zh|en|all]
// → docs/media/suggestions-quiet-{lang}.gif, key frames in /tmp/td-media/keyframes/suggestions-quiet-{lang}/.
// The take is cut in the middle of the same pointer glide at both ends (scene.mjs), so it loops
// seamlessly without a fade. One browser, renders run one at a time.

import { join } from 'node:path'
import { OUT_WIDTH } from '../lib/output.mjs'
import { writeGif } from '../lib/gif.mjs'
import { DOCS_MEDIA } from '../lib/paths.mjs'
import { launchBrowser } from '../lib/recorder.mjs'
import { recordQuiet } from './scene.mjs'

const MAX_BYTES = 1_500_000 // 1.5 MB (decimal, as GitHub and file managers show it)

const langArg = process.argv[2] ?? 'all'
const ALL = ['zh', 'en', 'de', 'es', 'fr', 'ja', 'pt', 'ru']
const langs = langArg === 'all' ? ALL : langArg.split(',')
for (const l of langs) if (!ALL.includes(l)) throw new Error(`unknown language ${l} (${ALL.join(' | ')} | all, or a comma list)`)

const browser = await launchBrowser()
try {
  for (const lang of langs) {
    const name = `suggestions-quiet-${lang}`
    const started = Date.now()
    const { frames, keyframes, awayMs } = await recordQuiet(browser, { name, lang })
    const looped = frames // cut mid-glide at both ends (scene.mjs): loops without a fade
    const out = join(DOCS_MEDIA, `${name}.gif`)
    let info = await writeGif(looped, out, { name, outWidth: OUT_WIDTH })
    for (const colors of [192, 160, 128]) {
      if (info.bytes <= MAX_BYTES) break
      console.warn(`${name}: ${(info.bytes / 1e6).toFixed(2)} MB > 1.5 MB, retrying with ${colors} colours`)
      info = await writeGif(looped, out, { name, colors, outWidth: OUT_WIDTH })
    }
    console.log(`${out}  ${(info.bytes / 1e6).toFixed(2)} MB  ${info.frames} frames  ${(info.ms / 1000).toFixed(2)} s  (away from the conversation ${(awayMs / 1000).toFixed(2)} s; ${((Date.now() - started) / 1000).toFixed(0)} s to render)`)
    for (const k of keyframes) console.log(`  ${k}`)
  }
} finally {
  // Chrome on macOS sometimes never answers close() after a long take; do not wait on it.
  await Promise.race([browser.close(), new Promise(r => setTimeout(r, 5000))])
}

// Leave even if a child (the esbuild service, a browser pipe) still holds the event loop.
process.exit(0)
