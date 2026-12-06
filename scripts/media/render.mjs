#!/usr/bin/env node
// Regenerate the README GIFs of the suggestions dock.
//
//   node scripts/media/render.mjs [gif1|gif2|all] [zh|en|all]
//
// gif1 → docs/media/suggestions-new-{lang}.gif (new-conversation page, vertical list)
// gif2 → docs/media/suggestions-row-{lang}.gif (existing conversation, single row)
// Key frames → /tmp/td-media/keyframes/<name>/NN-*.png. One browser, renders run one at a time.
// See scripts/media/CONVENTIONS.md and lib/*.mjs.

import { join } from 'node:path'
import { OUT_WIDTH } from './lib/output.mjs'
import { writeGif } from './lib/gif.mjs'
import { DOCS_MEDIA } from './lib/paths.mjs'
import { launchBrowser } from './lib/recorder.mjs'
import { recordSuggestions } from './lib/scenes.mjs'

const MAX_BYTES = 1_500_000 // 1.5 MB (decimal, as GitHub and file managers show it)
const JOBS = {
  gif1: lang => ({ name: `suggestions-new-${lang}`, lang, layout: 'stack' }),
  gif2: lang => ({ name: `suggestions-row-${lang}`, lang, layout: 'row' }),
}

const [which = 'all', langArg = 'all'] = process.argv.slice(2)
const gifs = which === 'all' ? Object.keys(JOBS) : [which]
const ALL = ['zh', 'en', 'de', 'es', 'fr', 'ja', 'pt', 'ru']
const langs = langArg === 'all' ? ALL : langArg.split(',')
for (const g of gifs) if (!JOBS[g]) throw new Error(`unknown target ${g} (gif1 | gif2 | all)`)
for (const l of langs) if (!ALL.includes(l)) throw new Error(`unknown language ${l} (${ALL.join(' | ')} | all, or a comma list)`)

const browser = await launchBrowser()
try {
  for (const g of gifs) {
    for (const lang of langs) {
      const job = JOBS[g](lang)
      const started = Date.now()
      const { frames, keyframes } = await recordSuggestions(browser, job)
      const out = join(DOCS_MEDIA, `${job.name}.gif`)
      let info = await writeGif(frames, out, { name: job.name, outWidth: OUT_WIDTH })
      for (const colors of [192, 160, 128]) {
        if (info.bytes <= MAX_BYTES) break
        console.warn(`${job.name}: ${(info.bytes / 1e6).toFixed(2)} MB > 1.5 MB, retrying with ${colors} colours`)
        info = await writeGif(frames, out, { name: job.name, colors, outWidth: OUT_WIDTH })
      }
      console.log(`${out}  ${(info.bytes / 1e6).toFixed(2)} MB  ${info.frames} frames  ${(info.ms / 1000).toFixed(2)} s  (${((Date.now() - started) / 1000).toFixed(0)} s to render)`)
      for (const k of keyframes) console.log(`  ${k}`)
    }
  }
} finally {
  // Chrome on macOS sometimes never answers close() after a long take; do not wait on it.
  await Promise.race([browser.close(), new Promise(r => setTimeout(r, 5000))])
}

// Leave even if a child (the esbuild service, a browser pipe) still holds the event loop.
process.exit(0)
