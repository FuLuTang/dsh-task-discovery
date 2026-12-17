// Discovery items (0.3) in the 0.2.1 look: "Discovery" before the source in the card foot, and a
// discovery's actionLabel as one button under the text. Reminders get neither.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import { discoveryAction, itemKind } from '../client/src/dock/tips.js'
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

test('action button: a discovery with a label only; reminders never, blank labels never', () => {
  assert.equal(discoveryAction({ kind: 'discovery', actionLabel: '  Draft a reply ' }), 'Draft a reply')
  assert.equal(discoveryAction({ kind: 'discovery', actionLabel: '   ' }), null)
  assert.equal(discoveryAction({ kind: 'discovery' }), null)
  assert.equal(discoveryAction({ kind: 'discovery', actionLabel: 3 }), null)
  assert.equal(discoveryAction({ kind: 'reminder', actionLabel: 'Draft a reply' }), null)
  assert.equal(discoveryAction({ actionLabel: 'Draft a reply' }), null)
})

test('card: "Discovery" in the meta line before the source, the button is the 0.2.1 capsule and acts like a click', async () => {
  const card = await src('client/src/dock/ItemDetails.jsx')
  const meta = card.slice(card.indexOf('className="tdx-card-meta"'))
  assert.ok(meta.indexOf("t('card.kind.discovery')") > 0 && meta.indexOf("t('card.kind.discovery')") < meta.indexOf('tdx-card-source'), 'kind before the source')
  assert.match(card, /discoveryAction\(item\)/)
  assert.match(card, /<button type="button" className="tdx-card-btn" onClick=\{\(\) => onUseIn\(undefined\)\}>\{action\}<\/button>/, 'no target: same as clicking the item')
  // The 0.2.1 card parts stay.
  for (const part of ['tdx-card-icon', 'tdx-card-title', 'tdx-card-scope', "t('card.other.note'", "t('card.other.here')", "t('card.other.open'", 'titleSessionLinks']) assert.ok(card.includes(part), part)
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
    for (const key of ['card.kind.discovery', 'preview.item8.action', 'preview.item8.detail', 'field.investigationsPerDay.label']) assert.ok(dict[key], `${lang}: ${key}`)
    assert.equal(dict['preview.item8.short'], undefined, `${lang}: no short title`)
  }
  const dirs = ['client/src/dock', 'client/src/ui', 'client/src/admin', 'client/src/admin/sections', 'client/src/api']
  for (const dir of dirs) {
    for (const name of await readdir(new URL(`${dir}/`, root))) {
      if (!/\.(js|jsx)$/.test(name)) continue
      assert.doesNotMatch(await src(`${dir}/${name}`), /shortTitle/, `${dir}/${name}`)
    }
  }
})

test('preview: the first three samples are those of 0.2.1; a discovery with its button comes next', () => {
  const tt = (k, p) => (adminEn[k] ?? en[k] ?? k).replace(/\{(\w+)\}/g, (_, n) => p?.[n] ?? `{${n}}`)
  for (const options of [{}, { sessionLinkId: 's1' }]) {
    const pool = samplePool(tt, 0, options)
    assert.deepEqual(pool.slice(0, PREVIEW_VISIBLE).map(i => i.id), ['preview:1', 'preview:2', 'preview:7'])
    const d = pool[PREVIEW_VISIBLE]
    assert.equal(d.id, 'preview:8')
    assert.equal(d.kind, 'discovery')
    assert.equal(d.scope, 'global')
    assert.equal(discoveryAction(d), adminEn['preview.item8.action'])
    assert.equal(d.detail, adminEn['preview.item8.detail'])
    assert.equal('shortTitle' in d, false)
    assert.ok(pool.filter(i => i !== d).every(i => itemKind(i) === 'reminder' && discoveryAction(i) === null), 'the others are plain reminders')
  }
  for (const f of ['title', 'prompt', 'channel', 'action', 'detail']) assert.ok(adminEn[`preview.item8.${f}`] && adminZh[`preview.item8.${f}`], f)
  assert.doesNotMatch(adminZh['preview.item8.detail'] + adminEn['preview.item8.detail'], /projetwebdjango|projetrcw/i, 'demo workspace names only')
})

test('a discovery pushed from another workspace: its button joins the pushed-item row and the note is left out', async () => {
  const card = await readFile(new URL('../client/src/dock/ItemDetails.jsx', import.meta.url), 'utf8')
  assert.match(card, /action && item\.scope !== 'other'/)
  assert.match(card, /\{action \? null : <div className="tdx-card-other-note">/)
  assert.match(card, /tdx-card-other-actions">\n\s+\{action \? <button/)
})
