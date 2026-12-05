// Optional recording fonts. DSH's text stack starts with the macOS / Windows system fonts
// (-apple-system, 'Segoe UI', 'PingFang SC', 'Microsoft YaHei'; ui-theme base.css), none of which
// exist on a Linux renderer, so the demo would fall back to Noto. When a font directory is
// present (MEDIA_FONT_DIR, default ~/.cache/td-media-fonts; fill it with
// `node scripts/media/fonts/fetch.mjs`), Inter (close to SF) and HarmonyOS Sans SC (close to
// PingFang SC) are loaded through @font-face and put into DSH's user font slot
// (--dsh-font-family-text), only for the recording. The fonts are never committed.

import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

export const FONT_DIR = process.env.MEDIA_FONT_DIR || join(homedir(), '.cache', 'td-media-fonts')

const FACES = [
  { family: 'Inter', weight: 400, file: 'Inter-Regular.woff2' },
  { family: 'Inter', weight: 500, file: 'Inter-Medium.woff2' },
  { family: 'Inter', weight: 600, file: 'Inter-SemiBold.woff2' },
  { family: 'HarmonyOS Sans SC', weight: 400, file: 'HarmonyOS_Sans_SC_Regular.ttf' },
  { family: 'HarmonyOS Sans SC', weight: 500, file: 'HarmonyOS_Sans_SC_Medium.ttf' },
  { family: 'HarmonyOS Sans SC', weight: 600, file: 'HarmonyOS_Sans_SC_Medium.ttf' },
]

/** CSS to inject, or '' when the font files are missing (the demo keeps its Noto fallback). */
export function recordingFontCss() {
  if (process.env.MEDIA_FONTS === 'off') return ''
  if (!FACES.every(face => existsSync(join(FONT_DIR, face.file)))) return ''
  const faces = FACES.map(face => `@font-face { font-family: '${face.family}'; font-weight: ${face.weight}; font-style: normal; src: url('${pathToFileURL(join(FONT_DIR, face.file)).href}'); }`)
  // Same order as the macOS stack (-apple-system, then PingFang SC): Latin from Inter, Han and
  // CJK punctuation from HarmonyOS Sans SC.
  const stack = "'Inter', 'HarmonyOS Sans SC'"
  return `${faces.join('\n')}
html body, :lang(zh) body, html[lang='zh'] body { --dsh-font-family-text: ${stack}; }
`
}
