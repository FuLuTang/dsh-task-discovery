#!/usr/bin/env node
// GIF 3 — "suggestions stay out of your way":
//   node scripts/media/quiet/render.mjs [zh|en|all]
// → docs/media/suggestions-quiet-{lang}.gif, key frames in /tmp/td-media/keyframes/suggestions-quiet-{lang}/.
// The recorded pass ends in the same conversation with one more message; a short cross-fade into
// the first frame closes the loop. One browser, renders run one at a time. See scene.mjs.

import { execFile } from 'node:child_process'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { OUT_WIDTH } from '../lib/output.mjs'
import { writeGif } from '../lib/gif.mjs'
import { DOCS_MEDIA, TMP_ROOT } from '../lib/paths.mjs'
import { launchBrowser } from '../lib/recorder.mjs'
import { recordQuiet } from './scene.mjs'

const run = promisify(execFile)
const MAX_BYTES = 1_500_000 // 1.5 MB (decimal, as GitHub and file managers show it)
const FADE_STEPS = 5
const FADE_FRAME_MS = 70

/** Blend the last frame into the first one (ffmpeg blend), appended as FADE_STEPS frames. */
async function crossFade(frames, name) {
  const dir = join(TMP_ROOT, 'fade', name)
  await rm(dir, { recursive: true, force: true })
  await mkdir(dir, { recursive: true })
  const a = join(dir, 'a.png')
  const b = join(dir, 'b.png')
  await writeFile(a, frames[frames.length - 1].buf)
  await writeFile(b, frames[0].buf)
  const out = []
  for (let i = 1; i <= FADE_STEPS; i += 1) {
    const k = (i / (FADE_STEPS + 1)).toFixed(3)
    const file = join(dir, `f${i}.png`)
    await run('ffmpeg', ['-y', '-loglevel', 'error', '-i', a, '-i', b, '-filter_complex',
      `[0:v]format=gbrp[x];[1:v]format=gbrp[y];[x][y]blend=all_expr='A*(1-${k})+B*${k}',format=rgb24`, '-frames:v', '1', file])
    out.push({ buf: await readFile(file), ms: FADE_FRAME_MS })
  }
  return [...frames, ...out]
}

const langArg = process.argv[2] ?? 'all'
const langs = langArg === 'all' ? ['zh', 'en'] : [langArg]
for (const l of langs) if (!['zh', 'en'].includes(l)) throw new Error(`unknown language ${l} (zh | en | all)`)

const browser = await launchBrowser()
try {
  for (const lang of langs) {
    const name = `suggestions-quiet-${lang}`
    const started = Date.now()
    const { frames, keyframes, awayMs } = await recordQuiet(browser, { name, lang })
    const looped = await crossFade(frames, name)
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
  await browser.close()
}
