import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { brandInk, createIconStore, emojiKey, iconCategory, pickIcon } from '../client/src/ui/icon-store.js'
import { ICON_ASSETS_VERSION } from '../client/src/ui/icon-assets.generated.js'
import { lineForEmoji, monoIcon } from '../client/src/ui/icon-name.js'
import zh from '../client/src/i18n/admin-zh.js'
import en from '../client/src/i18n/admin-en.js'

const readJson = async p => JSON.parse(await readFile(new URL(`../${p}`, import.meta.url), 'utf8'))

test('resolution order: brand → emoji → Lucide → default', () => {
  assert.deepEqual(pickIcon('brand:github').remote, { kind: 'brand', key: 'github' })
  assert.deepEqual(pickIcon('brand:github').base, { kind: 'lucide', name: 'github' }, 'shown until the logo arrives')
  assert.deepEqual(pickIcon('📅'), { base: { kind: 'lucide', name: 'lightbulb' }, remote: { kind: 'icon', key: '1f4c5' } })
  assert.deepEqual(pickIcon('calendar'), { base: { kind: 'lucide', name: 'calendar' }, remote: { kind: 'icon', key: 'calendar' } })
  assert.deepEqual(pickIcon('email', 'mail').remote, { kind: 'icon', key: 'mail' }, 'an unknown name falls to the channel icon, no aliases')
  assert.deepEqual(pickIcon('nonsense'), { base: { kind: 'lucide', name: 'lightbulb' }, remote: { kind: 'icon', key: 'lightbulb' } })
})

test('fallbacks: unknown brand → same-name line icon or the channel icon; event icon before channel icon', () => {
  assert.deepEqual(pickIcon('brand:bilibili', 'mail').base, { kind: 'lucide', name: 'mail' }, 'no line icon called bilibili: channel icon')
  assert.deepEqual(pickIcon('brand:bilibili').base, { kind: 'lucide', name: 'lightbulb' })
  assert.deepEqual(pickIcon(null, '📬').remote, { kind: 'icon', key: '1f4ec' }, 'no event icon: the channel icon')
  assert.deepEqual(pickIcon('brand:Bad Slug!', 'bug').remote, { kind: 'icon', key: 'bug' }, 'not a valid slug: skipped')
})

test('emoji keys follow Twemoji naming (hex code points, no FE0F, default skin tone)', () => {
  assert.equal(emojiKey('⚠️'), '26a0')
  assert.equal(emojiKey('🧑‍💻'), '1f9d1-200d-1f4bb')
  assert.equal(emojiKey('👍🏽'), '1f44d')
  assert.equal(emojiKey('🧑🏻‍💻'), '1f9d1-200d-1f4bb')
})

test('a system emoji is never drawn (missing glyphs show as boxes): until / unless the Twemoji comes, a line icon', () => {
  assert.deepEqual(pickIcon('🪪').base, { kind: 'lucide', name: 'lightbulb' }, 'newer emoji: default line icon')
  assert.deepEqual(pickIcon('🪪', 'mail').base, { kind: 'lucide', name: 'mail' }, 'or the channel line icon')
  assert.deepEqual(pickIcon('🪪', '📬').base, { kind: 'lucide', name: 'lightbulb' }, 'never the channel emoji either')
  assert.deepEqual(pickIcon('🪪').remote, { kind: 'icon', key: '1faaa' })
})

test('plain names that are brand slugs draw the brand logo (github, gitlab, rss)', () => {
  for (const name of ['github', 'GitHub', 'gitlab', 'rss']) assert.equal(pickIcon(name).remote.kind, 'brand', name)
  assert.deepEqual(pickIcon('github').base, { kind: 'lucide', name: 'github' }, 'line icon until the logo arrives')
  assert.deepEqual(pickIcon('gitlab', 'git-branch').base, { kind: 'lucide', name: 'git-branch' })
  assert.equal(pickIcon('git-merge').remote.kind, 'icon', 'not a brand: git-merge stays itself')
})

test('one monochrome line style: emoji map to line icons, no family colours, brands in a same-size tile (0.3)', async () => {
  // iconCategory stays available (the sidebar and older code may still ask), but the UI no longer colours by it.
  for (const name of ['git-pull-request', 'git-merge', 'git-branch', 'git-commit-horizontal']) assert.equal(iconCategory(name), 'code', name)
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

test('assets: generated files agree on the version; brands CC0 without Douban; Lucide map points at real icons', async () => {
  const brands = await readJson('assets/brand-icons.json')
  const color = await readJson('assets/color-icons.json')
  assert.equal(brands.version, ICON_ASSETS_VERSION)
  assert.equal(color.version, ICON_ASSETS_VERSION)
  assert.equal(brands.license, 'CC0-1.0')
  assert.equal(color.license, 'CC-BY-4.0')
  assert.ok(brands.icons.github && brands.icons.gmail && brands.icons.bilibili)
  assert.equal(brands.icons.douban, undefined)
  for (const [slug, b] of Object.entries(brands.icons)) {
    assert.match(slug, /^[a-z0-9]{1,40}$/)
    assert.match(b.hex, /^[0-9A-F]{6}$/)
  }
  assert.ok(Object.keys(color.icons).length >= 1900, 'every Twemoji except skin-tone variants')
  assert.ok(color.icons['1faaa'], '🪪 identification card')
  assert.ok(!Object.keys(color.icons).some(k => /(^|-)1f3f[b-f](-|$)/.test(k)), 'no skin-tone variants')
  assert.match(brands.version, /^si[\d.]+-tw[\d.]+-[0-9a-f]{8}$/, 'content hash in the version (cache key)')
  for (const [name, key] of Object.entries(color.lucide)) assert.ok(color.icons[key], `${name} → ${key}`)
  assert.equal(color.lucide.calendar, '1f4c5')
  assert.equal(color.lucide.lightbulb, '1f4a1', 'the default icon is colour too')
  for (const { body } of Object.values(color.icons)) assert.doesNotMatch(body, /<script|on\w+=|href="http/i)
})

test('credits: Twemoji (CC BY 4.0) and Simple Icons named on the management page, both languages', async () => {
  assert.match(zh['admin.credits'], /\{twemoji\}.*\{license\}.*\{simpleicons\}/)
  assert.match(en['admin.credits'], /\{twemoji\}.*\{license\}.*\{simpleicons\}/)
  const page = await readFile(new URL('../client/src/admin/AdminPage.jsx', import.meta.url), 'utf8')
  assert.match(page, /creativecommons\.org\/licenses\/by\/4\.0/)
  const notices = await readFile(new URL('../THIRD_PARTY_NOTICES.md', import.meta.url), 'utf8')
  assert.match(notices, /CC BY 4\.0/)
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
