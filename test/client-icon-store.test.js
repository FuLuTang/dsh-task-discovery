import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { brandInk, createIconStore } from '../client/src/ui/icon-store.js'
import { ICON_ASSETS_VERSION } from '../client/src/ui/icon-assets.generated.js'
import { lineForEmoji, monoIcon } from '../client/src/ui/icon-name.js'
import zh from '../client/src/i18n/admin-zh.js'
import en from '../client/src/i18n/admin-en.js'

const readJson = async p => JSON.parse(await readFile(new URL(`../${p}`, import.meta.url), 'utf8'))

test('resolution order: brand → emoji (mapped to its line icon) → Lucide → default', () => {
  assert.deepEqual(monoIcon('brand:github'), { kind: 'brand', key: 'github', line: 'github' }, 'line icon until the logo arrives')
  assert.deepEqual(monoIcon('📅'), { kind: 'lucide', name: 'calendar' })
  assert.deepEqual(monoIcon('calendar'), { kind: 'lucide', name: 'calendar' })
  assert.deepEqual(monoIcon('email', 'mail'), { kind: 'lucide', name: 'mail' }, 'an unknown name falls to the channel icon, no aliases')
  assert.deepEqual(monoIcon('nonsense'), { kind: 'lucide', name: 'lightbulb' })
  assert.deepEqual(monoIcon('brand:bilibili', 'mail'), { kind: 'brand', key: 'bilibili', line: 'mail' }, 'no line icon called bilibili: channel icon')
  assert.deepEqual(monoIcon(null, '📬'), { kind: 'lucide', name: 'mail' }, 'no event icon: the channel icon')
  assert.deepEqual(monoIcon('brand:Bad Slug!', 'bug'), { kind: 'lucide', name: 'bug' }, 'not a valid slug: skipped')
})

test('a system emoji is never drawn: an emoji without a line icon gives way to the next candidate', () => {
  assert.deepEqual(monoIcon('🪪'), { kind: 'lucide', name: 'lightbulb' }, 'newer emoji: default line icon')
  assert.deepEqual(monoIcon('🪪', 'mail'), { kind: 'lucide', name: 'mail' }, 'or the channel line icon')
  assert.deepEqual(monoIcon('👍🏽'), { kind: 'lucide', name: 'lightbulb' })
})

test('plain names that are brand slugs draw the brand logo (github, gitlab, rss)', () => {
  for (const name of ['github', 'GitHub', 'gitlab', 'rss']) assert.equal(monoIcon(name).kind, 'brand', name)
  assert.deepEqual(monoIcon('gitlab', 'git-branch'), { kind: 'brand', key: 'gitlab', line: 'git-branch' })
  assert.deepEqual(monoIcon('git-merge'), { kind: 'lucide', name: 'git-merge' }, 'not a brand: git-merge stays itself')
})

test('one monochrome line style: emoji map to line icons, no family colours, brands in a same-size tile (0.3)', async () => {
  const css = await readFile(new URL('../client/src/styles/dock.css', import.meta.url), 'utf8')
  assert.doesNotMatch(css, /data-icon-cat/, 'no family colours')
  assert.match(css, /\.tdx-icon-tile \{/)
  const icon = await readFile(new URL('../client/src/ui/Icon.jsx', import.meta.url), 'utf8')
  assert.match(icon, /monoIcon\(name, fallback\)/)
  assert.match(icon, /strokeWidth=\{1\.6\}/)
  assert.doesNotMatch(icon, /data-color-icon|dangerouslySetInnerHTML/, 'no Twemoji markup')
  assert.doesNotMatch(icon, /tdx-emoji/, 'no system emoji branch')
})

test('monoIcon: brand → tile, emoji → its line icon (or the next candidate), Lucide name, default', () => {
  assert.deepEqual(monoIcon('📬'), { kind: 'lucide', name: 'mail' })
  assert.deepEqual(monoIcon('📅'), { kind: 'lucide', name: 'calendar' })
  assert.deepEqual(monoIcon('⚠️'), { kind: 'lucide', name: 'triangle-alert' })
  assert.deepEqual(monoIcon('🦄', 'calendar'), { kind: 'lucide', name: 'calendar' }, 'unmapped emoji falls through')
  assert.deepEqual(monoIcon('🦄'), { kind: 'lucide', name: 'lightbulb' })
  assert.deepEqual(monoIcon('brand:bilibili', '💬'), { kind: 'brand', key: 'bilibili', line: 'message-square' })
  assert.deepEqual(monoIcon('github'), { kind: 'brand', key: 'github', line: 'github' })
  assert.deepEqual(monoIcon('Git-Pull-Request'), { kind: 'lucide', name: 'git-pull-request' })
  assert.deepEqual(monoIcon('', null, 'nope'), { kind: 'lucide', name: 'lightbulb' })
  assert.equal(lineForEmoji('✉️'), 'mail', 'VS16 ignored')
})

test('brand colours too dark or too light switch to the text colour', () => {
  assert.equal(brandInk('181717'), true, 'GitHub')
  assert.equal(brandInk('000000'), true, 'Notion / X')
  assert.equal(brandInk('FFFFFF'), true)
  assert.equal(brandInk('EA4335'), false, 'Gmail')
  assert.equal(brandInk('00A1D6'), false, 'Bilibili')
  assert.equal(brandInk('nope'), true)
})

function memoryStorage() {
  const m = new Map()
  return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, v), map: m }
}

test('loading: concurrent asks share one request; result cached in memory and localStorage', async () => {
  let calls = 0
  let release
  const store = createIconStore({ load: () => { calls += 1; return new Promise(r => { release = r }) }, storage: memoryStorage(), version: 'v1' })
  let notified = 0
  store.subscribe(() => { notified += 1 })
  assert.equal(store.get('icon', '1f4c5'), undefined)
  const a = store.request('icon', '1f4c5')
  const b = store.request('icon', '1f4c5')
  assert.equal(store.get('icon', '1f4c5'), undefined, 'still loading')
  release({ viewBox: '0 0 36 36', body: '<path/>' })
  assert.deepEqual(await a, await b)
  assert.equal(calls, 1)
  assert.equal(notified, 1)
  assert.equal(store.get('icon', '1f4c5').body, '<path/>')
  await store.request('icon', '1f4c5')
  assert.equal(calls, 1, 'no second request')
})

test('cache: survives a reload under the same version; a new version asks again; "none" is cached too', async () => {
  const storage = memoryStorage()
  let calls = 0
  const load = async (kind, key) => { calls += 1; return key === 'missing' ? null : { hex: 'EA4335', path: 'M0' } }
  const first = createIconStore({ load, storage, version: 'v1' })
  await first.request('brand', 'gmail')
  await first.request('icon', 'missing')
  assert.equal(storage.map.get('td-icon:v1:icon:missing'), '0')
  const reload = createIconStore({ load, storage, version: 'v1' })
  assert.equal(reload.get('brand', 'gmail').hex, 'EA4335')
  assert.equal(reload.get('icon', 'missing'), null)
  assert.equal(calls, 2)
  const upgraded = createIconStore({ load, storage, version: 'v2' })
  assert.equal(upgraded.get('brand', 'gmail'), undefined)
})

test('offline or Host error: the fallback stays for this page, nothing is remembered', async () => {
  const storage = memoryStorage()
  const store = createIconStore({ load: () => Promise.reject(new Error('offline')), storage, version: 'v1' })
  assert.equal(await store.request('icon', '1f4c5'), null)
  assert.equal(store.get('icon', '1f4c5'), null)
  assert.equal(storage.map.size, 0)
})

test('assets: brand file and Client agree on the version; brands CC0 without Douban; no colour emoji shipped', async () => {
  const brands = await readJson('assets/brand-icons.json')
  assert.equal(brands.version, ICON_ASSETS_VERSION)
  assert.equal(brands.license, 'CC0-1.0')
  assert.ok(brands.icons.github && brands.icons.gmail && brands.icons.bilibili)
  assert.equal(brands.icons.douban, undefined)
  for (const [slug, b] of Object.entries(brands.icons)) {
    assert.match(slug, /^[a-z0-9]{1,40}$/)
    assert.match(b.hex, /^[0-9A-F]{6}$/)
  }
  assert.match(brands.version, /^si[\d.]+-[0-9a-f]{8}$/, 'content hash in the version (cache key)')
  const { existsSync } = await import('node:fs')
  assert.equal(existsSync(new URL('../assets/color-icons.json', import.meta.url)), false, 'Twemoji data removed')
  const pkg = await readJson('package.json')
  assert.equal(pkg.devDependencies['@iconify-json/twemoji'], undefined)
  const store = await readFile(new URL('../client/src/ui/icon-store.js', import.meta.url), 'utf8')
  assert.doesNotMatch(store, /'icon\/|`icon\//, 'no colour-icon route')
})

test('credits: Simple Icons named on the management page, both languages; no Twemoji left', async () => {
  assert.match(zh['admin.credits'], /\{simpleicons\}/)
  assert.match(en['admin.credits'], /\{simpleicons\}/)
  assert.doesNotMatch(zh['admin.credits'] + en['admin.credits'], /twemoji|license/)
  const page = await readFile(new URL('../client/src/admin/AdminPage.jsx', import.meta.url), 'utf8')
  assert.doesNotMatch(page, /twemoji|creativecommons/i)
  const notices = await readFile(new URL('../THIRD_PARTY_NOTICES.md', import.meta.url), 'utf8')
  assert.doesNotMatch(notices, /Twemoji|CC BY 4\.0/)
  assert.match(notices, /CC0 1\.0/)
  const pkg = await readJson('package.json')
  assert.ok(pkg.files.includes('assets') && pkg.files.includes('THIRD_PARTY_NOTICES.md'))
})

test('inline link marks stay plain line icons; entry icons may still show a brand tile', async () => {
  const rich = await readFile(new URL('../client/src/dock/RichTitle.jsx', import.meta.url), 'utf8')
  assert.match(rich, /<Icon name="message-square" size=\{10\} plain \/>/)
  assert.doesNotMatch(rich, /<Icon (?![^>]*\bplain\b)[^>]*>/, 'every Icon in titles is plain')
  const icon = await readFile(new URL('../client/src/ui/Icon.jsx', import.meta.url), 'utf8')
  assert.match(icon, /const brand = !plain && picked\.kind === 'brand' \? picked\.key : null/)
  const item = await readFile(new URL('../client/src/dock/SuggestionItem.jsx', import.meta.url), 'utf8')
  assert.doesNotMatch(item, /<Icon name=\{item\.icon\}[^>]*\bplain\b/, 'entry icons keep the brand lookup')
})
