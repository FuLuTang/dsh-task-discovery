// DSH's own interface copy for the shell (new-session button, composer placeholders, hero
// headline …), read at run time from the installed DSH packages' locales.ts. Nothing here is
// written by hand, so the shell always shows the wording of the installed DSH version.

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { DSH_PKGS } from './paths.mjs'

/** Literal string entries of `export const <lang> = { … }` in a locales.ts file. */
function localeBlock(file, lang) {
  const src = readFileSync(file, 'utf8')
  const start = src.indexOf(`export const ${lang} = {`)
  if (start < 0) throw new Error(`${file}: no "export const ${lang}" block`)
  const end = src.indexOf('\n}', start)
  const block = src.slice(start, end)
  const out = {}
  const re = /^\s*'([^']+)':\s*(?:'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)")\s*,?\s*$/gm
  for (const m of block.matchAll(re)) {
    const raw = m[2] ?? m[3]
    out[m[1]] = raw.replace(/\\(.)/g, '$1')
  }
  return out
}

const SOURCES = {
  conversation: 'dsh-client-ui-conversation/src/client/locales.ts',
  sidebar: 'dsh-client-ui-sidebar/src/client/locales.ts',
  workspace: 'dsh-client-ui-workspace/src/client/locales.ts',
}

/** Keys the shell uses, per namespace. */
const KEYS = {
  conversation: ['hero.headline', 'hero.preview', 'placeholder.hero', 'placeholder.default'],
  sidebar: ['session.new'],
  workspace: ['section.workspaces'],
}

/**
 * @param {'zh'|'en'} lang
 * @returns {Record<string,string>} flat map "ns:key" → text
 */
export function dshStrings(lang) {
  const out = {}
  for (const [ns, rel] of Object.entries(SOURCES)) {
    const dict = localeBlock(join(DSH_PKGS, rel), lang)
    for (const key of KEYS[ns]) {
      if (typeof dict[key] !== 'string') throw new Error(`DSH string ${ns}:${key} (${lang}) not found in ${rel}`)
      out[`${ns}:${key}`] = dict[key]
    }
  }
  return out
}

/**
 * The sidebar name artwork (ui-primitives BrandWordmark.tsx, includeMark=false as the official
 * brand registers it): inner SVG markup + the viewBox used without the mark.
 */
export function brandWordmark() {
  const src = readFileSync(join(DSH_PKGS, 'dsh-client-ui-primitives/src/client/BrandWordmark.tsx'), 'utf8')
  const open = src.indexOf('<svg')
  const bodyStart = src.indexOf('>\n', src.indexOf('aria-hidden', open)) + 1
  const bodyEnd = src.indexOf('</svg>', bodyStart)
  const viewBox = /includeMark \? '[^']+' : '([^']+)'/.exec(src)?.[1]
  if (open < 0 || bodyEnd < 0 || !viewBox) throw new Error('BrandWordmark.tsx: svg body not found')
  const markup = src.slice(bodyStart, bodyEnd).replace(/\bclipPath=/g, 'clip-path=')
  const [, , w, h] = viewBox.split(/\s+/).map(Number)
  return { markup, viewBox, width: w, height: h }
}

/** The whale mark path from ui-primitives FishLogo.tsx (same artwork as the hero / sidebar). */
export function fishLogo() {
  const src = readFileSync(join(DSH_PKGS, 'dsh-client-ui-primitives/src/client/FishLogo.tsx'), 'utf8')
  const path = /FISH_LOGO_PATH\s*=\s*'([^']+)'/.exec(src)?.[1]
  const vb = /FISH_LOGO_VIEWBOX\s*=\s*\{\s*width:\s*([\d.]+),\s*height:\s*([\d.]+)/.exec(src)
  if (!path || !vb) throw new Error('FishLogo.tsx: path / viewBox not found')
  return { path, width: Number(vb[1]), height: Number(vb[2]) }
}
