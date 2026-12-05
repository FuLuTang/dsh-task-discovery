import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { brandInk, createIconStore, emojiKey, pickIcon } from '../client/src/ui/icon-store.js'
import { ICON_ASSETS_VERSION } from '../client/src/ui/icon-assets.generated.js'
import zh from '../client/src/i18n/admin-zh.js'
import en from '../client/src/i18n/admin-en.js'

const readJson = async p => JSON.parse(await readFile(new URL(`../${p}`, import.meta.url), 'utf8'))

test('resolution order: brand → emoji → Lucide → default', () => {
  assert.deepEqual(pickIcon('brand:github').remote, { kind: 'brand', key: 'github' })
  assert.deepEqual(pickIcon('brand:github').base, { kind: 'lucide', name: 'github' }, 'shown until the logo arrives')
  assert.deepEqual(pickIcon('📅'), { base: { kind: 'emoji', text: '📅' }, remote: { kind: 'icon', key: '1f4c5' } })
  assert.deepEqual(pickIcon('calendar'), { base: { kind: 'lucide', name: 'calendar' }, remote: { kind: 'icon', key: 'calendar' } })
  assert.deepEqual(pickIcon('email').remote, { kind: 'icon', key: 'mail' }, 'aliases resolve first')
  assert.deepEqual(pickIcon('nonsense'), { base: { kind: 'lucide', name: 'lightbulb' }, remote: { kind: 'icon', key: 'lightbulb' } })
})

test('fallbacks: unknown brand → same-name line icon or the channel icon; event icon before channel icon', () => {
  assert.deepEqual(pickIcon('brand:bilibili', 'mail').base, { kind: 'lucide', name: 'mail' }, 'no line icon called bilibili: channel icon')
  assert.deepEqual(pickIcon('brand:bilibili').base, { kind: 'lucide', name: 'lightbulb' })
  assert.deepEqual(pickIcon(null, '📬').remote, { kind: 'icon', key: '1f4ec' }, 'no event icon: the channel icon')
  assert.deepEqual(pickIcon('brand:Bad Slug!', 'bug').remote, { kind: 'icon', key: 'bug' }, 'not a valid slug: skipped')
})

test('emoji keys follow Twemoji naming (hex code points, no FE0F)', () => {
  assert.equal(emojiKey('⚠️'), '26a0')
  assert.equal(emojiKey('🧑‍💻'), '1f9d1-200d-1f4bb')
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
  assert.ok(Object.keys(color.icons).length >= 150)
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

test('inline link marks stay line icons (half the font size: colour would be illegible); entry icons stay colour', async () => {
  const rich = await readFile(new URL('../client/src/dock/RichTitle.jsx', import.meta.url), 'utf8')
  assert.match(rich, /<Icon name="message-square" size=\{10\} plain \/>/)
  assert.doesNotMatch(rich, /<Icon (?![^>]*\bplain\b)[^>]*>/, 'every Icon in titles is plain')
  const icon = await readFile(new URL('../client/src/ui/Icon.jsx', import.meta.url), 'utf8')
  assert.match(icon, /const remote = plain \? null : picked\.remote/)
  const item = await readFile(new URL('../client/src/dock/SuggestionItem.jsx', import.meta.url), 'utf8')
  assert.doesNotMatch(item, /<Icon [^>]*\bplain\b/, 'entry icons keep the colour lookup')
})
