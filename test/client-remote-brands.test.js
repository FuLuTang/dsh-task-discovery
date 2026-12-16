import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { REMOTE_BRANDS, RETRY_AFTER_MS, THESVG_BASE, noteFailure, recentlyFailed, remoteBrand, tileLetter, tileTone } from '../client/src/ui/remote-brands.js'
import { pickIcon } from '../client/src/ui/icon-store.js'

const root = new URL('../', import.meta.url)
const src = p => readFile(new URL(p, root), 'utf8')

test('only brands the plugin does not ship go to theSVG; the bundled ones never do', async () => {
  const bundled = Object.keys(JSON.parse(await src('assets/brand-icons.json')).icons)
  for (const name of Object.keys(REMOTE_BRANDS)) assert.ok(!bundled.includes(name), `${name} is bundled: must stay local`)
  assert.equal(THESVG_BASE, 'https://cdn.jsdelivr.net/gh/glincker/thesvg@main/public/icons/')
  assert.equal(remoteBrand('outlook').url, `${THESVG_BASE}microsoft-outlook/default.svg`)
  assert.equal(remoteBrand('outlook-calendar').url, `${THESVG_BASE}microsoft-outlook/default.svg`)
  assert.equal(remoteBrand('teams').url, `${THESVG_BASE}microsoft-teams/default.svg`)
  assert.equal(remoteBrand('wecom').url, null, 'theSVG has no WeCom: tile only')
  assert.equal(remoteBrand('some-new-app').url, `${THESVG_BASE}some-new-app/default.svg`, 'unknown names tried as slugs')
  assert.equal(remoteBrand('Bad Name').url, null)
  assert.deepEqual(pickIcon('brand:outlook-calendar').remote, { kind: 'brand', key: 'outlook-calendar' }, 'hyphenated names accepted')
})

test('tile: first letter (CJK as is, Latin upper-cased) and a stable colour', () => {
  assert.equal(remoteBrand('outlook').letter, 'O')
  assert.equal(remoteBrand('wecom').letter, '企')
  assert.equal(remoteBrand('dingtalk').letter, '钉')
  assert.equal(tileLetter('slack'), 'S')
  assert.equal(tileLetter(''), '?')
  assert.equal(tileTone('outlook'), tileTone('outlook'))
  assert.ok([...new Set(Object.keys(REMOTE_BRANDS).map(tileTone))].length > 2, 'spread over the palette')
  for (const n of Object.keys(REMOTE_BRANDS)) assert.ok(tileTone(n) >= 0 && tileTone(n) < 6)
})

test('failures are remembered for a day, then tried again', () => {
  const m = new Map()
  const s = { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) }
  const url = `${THESVG_BASE}x/default.svg`
  assert.equal(recentlyFailed(s, url, 1000), false)
  noteFailure(s, url, 1000)
  assert.equal(recentlyFailed(s, url, 1000 + RETRY_AFTER_MS - 1), true)
  assert.equal(recentlyFailed(s, url, 1000 + RETRY_AFTER_MS + 1), false)
})

test('rendering: tile first, logo as <img> (no markup inserted, no referrer), switch in settings', async () => {
  const icon = await src('client/src/ui/Icon.jsx')
  assert.match(icon, /<img\s[\s\S]*?referrerPolicy="no-referrer"/)
  assert.doesNotMatch(icon.slice(icon.indexOf('function RemoteBrand')), /dangerouslySetInnerHTML/, 'remote SVG never inserted as markup')
  assert.match(icon, /const tryLogo = allowed && url && state !== 'failed' && !recentlyFailed\(storage, url\)/)
  const css = await src('client/src/styles/dock.css')
  assert.match(css, /\.tdx-brand-tile > img \{[^}]*opacity: 0;/, 'logo hidden until loaded: no blank, no flash')
  assert.match(css, /\.tdx-brand-tile\[data-loaded='true'\] > img \{ opacity: 1; \}/)
  const settings = await src('client/src/admin/sections/Settings.jsx')
  assert.match(settings, /<RemoteIconsRow \/>/)
  const zh = (await import('../client/src/i18n/admin-zh.js')).default
  assert.match(zh['remoteIcons.desc'], /jsDelivr/)
})
