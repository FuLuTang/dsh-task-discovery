// The two read-only Host icon routes (docs/CONTRACT.md §12), answered in the demo page from the
// committed asset files, so the recorded dock and channel cards draw the same colour icons as
// the real plugin:
//   GET task-discovery/api/brand-icon/:slug → { slug, title, hex, path }
//   GET task-discovery/api/icon/:key        → { key, viewBox, body }  (icons[key], else lucide[key])
// Anything else → null (the caller decides). Bundled by esbuild (JSON imports).

import brandIcons from '../../assets/brand-icons.json'
import colorIcons from '../../assets/color-icons.json'

const json = (status, value) => new Response(JSON.stringify(value), {
  status,
  headers: { 'content-type': 'application/json; charset=utf-8' },
})
const notFound = () => json(404, { error: { code: 'not-found', message: 'not found' } })

/** @param {URL} url @returns {Response|null} */
export function hostIconResponse(url) {
  const brand = /\/task-discovery\/api\/brand-icon\/([^/]+)$/.exec(url.pathname)
  if (brand) {
    const slug = decodeURIComponent(brand[1])
    const icon = brandIcons.icons[slug]
    return icon ? json(200, { slug, title: icon.title, hex: icon.hex, path: icon.path }) : notFound()
  }
  const generic = /\/task-discovery\/api\/icon\/([^/]+)$/.exec(url.pathname)
  if (generic) {
    const key = decodeURIComponent(generic[1])
    if (!/^[a-z0-9-]{1,64}$/.test(key)) return notFound()
    const icon = colorIcons.icons[key] ?? colorIcons.icons[colorIcons.lucide?.[key]]
    return icon ? json(200, { key, viewBox: colorIcons.viewBox, body: icon.body }) : notFound()
  }
  return null
}

/** Route the icon calls to hostIconResponse; every other request keeps the previous fetch. */
export function installHostIcons() {
  const previous = window.fetch.bind(window)
  window.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input), document.baseURI)
    return hostIconResponse(url) ?? previous(input, init)
  }
}
