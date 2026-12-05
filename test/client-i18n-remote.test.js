import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import en from '../client/src/i18n/en.js'
import { createRemoteLocales } from '../client/src/i18n/remote.js'
import { REMOTE_I18N } from '../client/src/i18n/remote-versions.generated.js'
import { EXTRA_LANGS, i18nVersion } from '../host/i18n-assets.js'

const root = new URL('../', import.meta.url)
const placeholders = s => [...String(s).matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort().join(',')

function fakeLocale(active = 'en') {
  const regs = []
  const listeners = new Set()
  let snap = { active }
  return {
    regs,
    register(ns, lang, dict) { const r = { ns, lang, dict, live: true }; regs.push(r); return () => { r.live = false } },
    getSnapshot: () => snap,
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn) },
    switchTo(lang) { snap = { active: lang }; for (const fn of listeners) fn() },
  }
}
const memory = () => { const m = new Map(); return { m, getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) } }
const tick = () => new Promise(r => setTimeout(r, 0))

test('extra languages are DSH\'s own set; zh / en stay bundled', () => {
  assert.deepEqual([...EXTRA_LANGS], ['de', 'es', 'fr', 'ja', 'pt', 'ru'])
})

test('loading: fetched when the interface switches to the language (or starts in it), once; registered; cached', async () => {
  const locale = fakeLocale('en')
  const calls = []
  const storage = memory()
  const remote = createRemoteLocales({ locale, ns: 'td', storage, versions: { de: 'v1', fr: 'v2' }, load: async (lang, v) => { calls.push(`${lang}@${v}`); return { 'a.b': `${lang} text` } } })
  await tick()
  assert.deepEqual(calls, [], 'English: nothing to fetch')
  locale.switchTo('de')
  locale.switchTo('de')
  await tick()
  assert.deepEqual(calls, ['de@v1'], 'one request')
  assert.deepEqual(locale.regs.map(r => [r.ns, r.lang, r.dict['a.b']]), [['td', 'de', 'de text']])
  assert.ok(storage.m.has('td-i18n:de:v1'))
  // Next page load starting in German: from localStorage, no request.
  const again = fakeLocale('de')
  const calls2 = []
  createRemoteLocales({ locale: again, ns: 'td', storage, versions: { de: 'v1' }, load: async () => { calls2.push(1); return {} } })
  await tick()
  assert.deepEqual(calls2, [])
  assert.equal(again.regs[0].dict['a.b'], 'de text')
  remote.dispose()
  assert.equal(locale.regs[0].live, false, 'dispose unregisters')
})

test('fallback: unknown / unshipped language does nothing (DSH shows English); a failed fetch is retried on the next switch', async () => {
  const locale = fakeLocale('ru')
  let fail = true
  const calls = []
  createRemoteLocales({ locale, ns: 'td', storage: memory(), versions: { ja: 'v' }, load: async (l) => { calls.push(l); if (fail) throw new Error('offline'); return { x: 'y' } } })
  await tick()
  assert.deepEqual(calls, [], 'ru not shipped yet: no request')
  locale.switchTo('ja')
  await tick()
  assert.equal(locale.regs.length, 0, 'offline: nothing registered, English shows')
  fail = false
  locale.switchTo('en')
  locale.switchTo('ja')
  await tick()
  assert.equal(locale.regs.length, 1)
})

test('translation files: same keys and placeholders as English; index versions match the files; plugin name files present', async () => {
  const dir = new URL('assets/i18n/', root)
  const files = existsSync(dir) ? (await readdir(dir)).filter(f => f.endsWith('.json')) : []
  const enKeys = Object.keys(en).sort()
  for (const file of files) {
    const lang = file.slice(0, -5)
    assert.ok(EXTRA_LANGS.includes(lang), `${file}: not one of DSH's languages`)
    const text = await readFile(new URL(file, dir), 'utf8')
    const dict = JSON.parse(text)
    // Extra plural categories (.zero/.two/.few/.many) are allowed next to a key that has .one in English.
    const extra = Object.keys(dict).filter(k => !(k in en))
    for (const k of extra) {
      const m = /^(.*)\.(zero|two|few|many)$/.exec(k)
      assert.ok(m && `${m[1]}.one` in en, `${file}: unknown key ${k}`)
      const base = `${m[1]}.other` in en ? `${m[1]}.other` : m[1]
      assert.equal(placeholders(dict[k]), placeholders(en[base]), `${file}: placeholders of ${k}`)
    }
    assert.deepEqual(Object.keys(dict).filter(k => k in en).sort(), enKeys, `${file}: keys differ from en.js`)
    for (const k of enKeys) {
      assert.equal(typeof dict[k], 'string', `${file}: ${k}`)
      assert.equal(placeholders(dict[k]), placeholders(en[k]), `${file}: placeholders of ${k}`)
    }
    // A file still being translated is not in the index yet; once indexed, the version must match.
    if (REMOTE_I18N[lang]) assert.equal(REMOTE_I18N[lang], i18nVersion(text), `${file}: run node scripts/gen-i18n-index.mjs`)
    const nameFile = new URL(`locale/${lang}.json`, root)
    if (REMOTE_I18N[lang] || existsSync(nameFile)) {
      const meta = JSON.parse(await readFile(nameFile, 'utf8')).meta
      assert.ok(meta.title && meta.description, `locale/${lang}.json`)
      assert.equal(meta.detail, 'docs/DETAIL.md')
    }
  }
  for (const lang of Object.keys(REMOTE_I18N)) assert.ok(files.includes(`${lang}.json`), `index names ${lang} without a file`)
})

test('output language offers DSH\'s nine values, each language named in itself', async () => {
  const src = await readFile(new URL('client/src/admin/sections/Settings.jsx', root), 'utf8')
  assert.match(src, /OUTPUT_LANGUAGES = Object\.freeze\(\['auto', 'zh', 'en', 'de', 'es', 'fr', 'ja', 'pt', 'ru'\]\)/)
  for (const name of ['Deutsch', 'Español', 'Français', '日本語', 'Português', 'Русский']) assert.ok(src.includes(`'${name}'`), name)
  const schema = await readFile(new URL('host/core/config-schema.js', root), 'utf8')
  assert.match(schema, /outputLanguage: \{ kind: 'enum', values: \['auto', 'zh', 'en', 'de', 'es', 'fr', 'ja', 'pt', 'ru'\] \}/, 'same as the Host')
  const pkg = JSON.parse(await readFile(new URL('package.json', root), 'utf8'))
  assert.ok(pkg.files.includes('assets'), 'assets/i18n ships (under assets)')
  assert.ok(pkg.files.includes('locale/*.json'))
})

test('terminology follows DSH: es "complemento", pt "plug-in"; Russian has few / many where English has one', async () => {
  const read = async l => JSON.parse(await readFile(new URL(`assets/i18n/${l}.json`, root), 'utf8'))
  const has = l => existsSync(new URL(`assets/i18n/${l}.json`, root))
  if (has('es')) assert.ok(!Object.values(await read('es')).some(v => /\bplugins?\b/i.test(v)), 'es: complemento')
  if (has('pt')) assert.ok(!Object.values(await read('pt')).some(v => /\bplugins?\b/i.test(v)), 'pt: plug-in')
  if (has('ru')) {
    const ru = await read('ru')
    for (const k of Object.keys(en).filter(k => k.endsWith('.one'))) {
      const b = k.slice(0, -4)
      assert.ok(ru[`${b}.few`] && ru[`${b}.many`], `ru: ${b}.few / .many`)
    }
    assert.equal(ru['dock.more.few'], '{count} подсказки')
  }
})
