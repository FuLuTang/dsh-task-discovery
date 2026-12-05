// Page config for dock-demo/entry.jsx, from scripts/media/content.js (all demo copy) and the
// installed DSH (its own interface strings and artwork). Nothing textual is written here.

import { pathToFileURL } from 'node:url'
import { join } from 'node:path'
import { brandWordmark, dshStrings, fishLogo } from './dsh-strings.mjs'
import { MEDIA_DIR } from './paths.mjs'

/** Fresh import of content.js (it may change between runs; never cached across processes anyway). */
export async function loadContent() {
  return import(`${pathToFileURL(join(MEDIA_DIR, 'content.js')).href}?t=${Date.now()}`)
}

/**
 * @param {object} options
 * @param {'zh'|'en'} options.lang
 * @param {boolean} options.hover - mouse pass (true) or touch pass (false).
 * @param {'new'|'row'} options.page - page shown first.
 * @param {number} [options.sidebarWidth]
 */
export async function demoConfig({ lang, hover, page, sidebarWidth = 236 }) {
  const c = await loadContent()
  const sidebar = c.SIDEBAR[lang]
  return {
    lang,
    hover,
    sidebarWidth,
    initialPage: page,
    strings: dshStrings(lang),
    fish: fishLogo(),
    wordmark: brandWordmark(),
    sidebar,
    pages: {
      new: { workspaceKey: c.NEW_PAGE_WORKSPACE, items: c.NEW_PAGE[lang] },
      row: {
        workspaceKey: c.ROW_PAGE_WORKSPACE,
        title: c.CURRENT_CONVERSATION[lang],
        messages: c.CONVERSATION_MESSAGES?.[lang] ?? [],
        items: c.ROW_PAGE[lang],
      },
    },
    labels: c.MEDIA_LABELS?.[lang] ?? null,
  }
}
