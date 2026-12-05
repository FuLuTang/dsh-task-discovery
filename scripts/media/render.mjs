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

const MAX_BYTES = 3 * 1024 * 1024
const JOBS = {
  gif1: lang => ({ name: `suggestions-new-${lang}`, lang, layout: 'stack' }),
  gif2: lang => ({ name: `suggestions-row-${lang}`, lang, layout: 'row' }),
}

const [which = 'all', langArg = 'all'] = process.argv.slice(2)
const gifs = which === 'all' ? Object.keys(JOBS) : [which]
const langs = langArg === 'all' ? ['zh', 'en'] : [langArg]
for (const g of gifs) if (!JOBS[g]) throw new Error(`unknown target ${g} (gif1 | gif2 | all)`)
for (const l of langs) if (!['zh', 'en'].includes(l)) throw new Error(`unknown language ${l} (zh | en | all)`)

const browser = await launchBrowser()
try {
  for (const g of gifs) {
    for (const lang of langs) {
      const job = JOBS[g](lang)
      const started = Date.now()
      const { frames, keyframes } = await recordSuggestions(browser, job)
      const out = join(DOCS_MEDIA, `${job.name}.gif`)
      let info = await writeGif(frames, out, { name: job.name, outWidth: OUT_WIDTH })
      if (info.bytes > MAX_BYTES) {
        console.warn(`${job.name}: ${(info.bytes / 1048576).toFixed(2)} MB > 3 MB, retrying with 128 colours`)
        info = await writeGif(frames, out, { name: job.name, colors: 128, outWidth: OUT_WIDTH })
      }
      console.log(`${out}  ${(info.bytes / 1048576).toFixed(2)} MB  ${info.frames} frames  ${(info.ms / 1000).toFixed(2)} s  (${((Date.now() - started) / 1000).toFixed(0)} s to render)`)
      for (const k of keyframes) console.log(`  ${k}`)
    }
  }
} finally {
  await browser.close()
}
