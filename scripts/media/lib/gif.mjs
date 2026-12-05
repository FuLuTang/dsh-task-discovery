// Frames → looping GIF with ffmpeg (palettegen + paletteuse; no gifski on this machine).
// Each frame keeps its own duration (concat demuxer + variable frame rate), so merged still
// frames cost one image. GIF delays are in 1/100 s; durations are rounded to that grid with the
// rounding error carried forward, so the total length stays exact.

import { execFile } from 'node:child_process'
import { mkdir, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { promisify } from 'node:util'
import { FRAMES_DIR } from './paths.mjs'

const run = promisify(execFile)

/**
 * @param {{buf:Buffer, ms:number}[]} frames
 * @param {string} out - .gif path
 * @param {{name:string, colors?:number, dither?:string, outWidth?:number}} options
 *   outWidth: scale frames (rendered at a higher DPR) down to this width with Lanczos before quantizing.
 * @returns {Promise<{bytes:number, frames:number, ms:number}>}
 */
export async function writeGif(frames, out, { name, colors = 256, dither = 'sierra2_4a', outWidth = 0 }) {
  const dir = join(FRAMES_DIR, name)
  await rm(dir, { recursive: true, force: true })
  await mkdir(dir, { recursive: true })
  // Quantize durations to centiseconds, carrying the remainder.
  let carry = 0
  const timed = []
  for (const frame of frames) {
    const exact = frame.ms / 10 + carry
    const cs = Math.max(2, Math.round(exact))
    carry = exact - cs
    timed.push({ buf: frame.buf, cs })
  }
  const lines = []
  for (let i = 0; i < timed.length; i += 1) {
    const file = join(dir, `${String(i).padStart(5, '0')}.png`)
    await writeFile(file, timed[i].buf)
    lines.push(`file '${file}'`, `duration ${(timed[i].cs / 100).toFixed(2)}`)
  }
  // The concat demuxer ignores the last duration unless the last file is listed again.
  lines.push(`file '${join(dir, `${String(timed.length - 1).padStart(5, '0')}.png`)}'`)
  const list = join(dir, 'list.txt')
  await writeFile(list, `${lines.join('\n')}\n`)
  await mkdir(dirname(out), { recursive: true })
  const scale = outWidth ? `scale=${outWidth}:-2:flags=lanczos,` : ''
  const filter = `${scale}split[a][b];[a]palettegen=max_colors=${colors}:stats_mode=full:reserve_transparent=0[p];[b][p]paletteuse=dither=${dither}:diff_mode=rectangle`
  await run('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', list,
    '-filter_complex', filter, '-fps_mode', 'vfr', '-loop', '0', out], { maxBuffer: 1 << 24 })
  const bytes = (await stat(out)).size
  return { bytes, frames: timed.length, ms: timed.reduce((a, f) => a + f.cs * 10, 0) }
}
