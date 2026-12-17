// Discovery items (0.3) in the 0.2.1 look: the row is the same as a reminder's; the card foot says
// "Discovery" before the source. No extra button.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import { itemKind } from '../client/src/dock/tips.js'
import { PREVIEW_VISIBLE, samplePool } from '../client/src/dock/preview.js'
import en from '../client/src/i18n/en.js'
import zh from '../client/src/i18n/zh.js'
import adminEn from '../client/src/i18n/admin-en.js'
import adminZh from '../client/src/i18n/admin-zh.js'

const root = new URL('../', import.meta.url)
const src = p => readFile(new URL(p, root), 'utf8')

test('kind: only "discovery" is a discovery; anything else is a reminder', () => {
  assert.equal(itemKind({ kind: 'discovery' }), 'discovery')
  for (const kind of [undefined, null, 'reminder', 'Discovery', 1]) assert.equal(itemKind({ kind }), 'reminder', String(kind))
  assert.equal(itemKind(null), 'reminder')
})

test('card: "Discovery" in the meta line before the source; no action button', async () => {
  const card = await src('client/src/dock/ItemDetails.jsx')
  const meta = card.slice(card.indexOf('className="tdx-card-meta"'))
  assert.ok(meta.indexOf("t('card.kind.discovery')") > 0 && meta.indexOf("t('card.kind.discovery')") < meta.indexOf('tdx-card-source'), 'kind before the source')
  assert.doesNotMatch(card, /actionLabel|tdx-card-actions/, 'no action button')
  // The 0.2.1 card parts stay.
  for (const part of ['tdx-card-icon', 'tdx-card-title', 'tdx-card-scope', "t('card.other.open'", 'titleSessionLinks']) assert.ok(card.includes(part), part)
  // A pushed item has no note and no "do it here" button: a click goes to its own workspace.
  assert.doesNotMatch(card, /card\.other\.(note|here)|onUseIn\('here'\)/)
  const css = await src('client/src/styles/dock.css')
  const kindRules = css.match(/\.tdx-card-kind[^{]*\{[^}]*\}/g) ?? []
  assert.ok(kindRules.length >= 2)
  for (const rule of kindRules) assert.doesNotMatch(rule, /color|background|border|font-weight/, 'plain secondary text, no colour or badge')
  assert.match(css, /\.tdx-card-kind \+ \.tdx-card-source::before,\s*\.tdx-card-kind \+ \.tdx-card-date::before \{ content: '·'; padding: 0 6px; \}/, 'the same separator as source · date')
  assert.doesNotMatch(css, /\[data-kind='discovery'\]/, 'no discovery colouring')
})

test('strings: "Discovery" in every language, the dock does not use shortTitle', async () => {
  assert.equal(zh['card.kind.discovery'], '发现')
  assert.equal(en['card.kind.discovery'], 'Discovery')
  for (const lang of ['de', 'es', 'fr', 'ja', 'pt', 'ru']) {
    const dict = JSON.parse(await src(`assets/i18n/${lang}.json`))
    for (const key of ['card.kind.discovery', 'preview.item8.detail', 'field.investigationsPerDay.label']) assert.ok(dict[key], `${lang}: ${key}`)
    assert.equal(dict['preview.item8.short'], undefined, `${lang}: no short title`)
    assert.equal(dict['preview.item8.action'], undefined, `${lang}: no button label`)
  }
  const dirs = ['client/src/dock', 'client/src/ui', 'client/src/admin', 'client/src/admin/sections', 'client/src/api']
  for (const dir of dirs) {
    for (const name of await readdir(new URL(`${dir}/`, root))) {
      if (!/\.(js|jsx)$/.test(name)) continue
      assert.doesNotMatch(await src(`${dir}/${name}`), /shortTitle|actionLabel/, `${dir}/${name}`)
    }
  }
})

test('preview: the first three samples are those of 0.2.1; a discovery comes next', () => {
  const tt = (k, p) => (adminEn[k] ?? en[k] ?? k).replace(/\{(\w+)\}/g, (_, n) => p?.[n] ?? `{${n}}`)
  for (const options of [{}, { sessionLinkId: 's1' }]) {
    const pool = samplePool(tt, 0, options)
    assert.deepEqual(pool.slice(0, PREVIEW_VISIBLE).map(i => i.id), ['preview:1', 'preview:2', 'preview:7'])
    const d = pool[PREVIEW_VISIBLE]
    assert.equal(d.id, 'preview:8')
    assert.equal(d.kind, 'discovery')
    assert.equal(d.scope, 'global')
    assert.equal('actionLabel' in d, false)
    assert.equal(d.detail, adminEn['preview.item8.detail'])
    assert.equal('shortTitle' in d, false)
    assert.ok(pool.filter(i => i !== d).every(i => itemKind(i) === 'reminder'), 'the others are plain reminders')
  }
  for (const f of ['title', 'prompt', 'channel', 'detail']) assert.ok(adminEn[`preview.item8.${f}`] && adminZh[`preview.item8.${f}`], f)
  assert.doesNotMatch(adminZh['preview.item8.detail'] + adminEn['preview.item8.detail'], /projetwebdjango|projetrcw/i, 'demo workspace names only')
})

