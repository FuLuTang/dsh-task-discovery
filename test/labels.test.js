// Host-written labels in the eight output languages.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { LABELS, labels } from '../host/labels.js'
import { OUTPUT_LANGUAGES, relaySummary } from '../host/prompts.js'

test('every output language has every label; unknown languages use English', () => {
  assert.deepEqual(Object.keys(LABELS).sort(), [...OUTPUT_LANGUAGES].sort())
  const keys = Object.keys(LABELS.en).sort()
  for (const lang of OUTPUT_LANGUAGES) {
    const l = LABELS[lang]
    assert.deepEqual(Object.keys(l).sort(), keys, lang)
    for (const k of ['workspace', 'mainTitle', 'channelPrefix', 'channelDisabled']) assert.ok(typeof l[k] === 'string' && l[k].trim(), `${lang}.${k}`)
    assert.ok(l.reportOne('X').includes('X'), `${lang}.reportOne`)
    assert.ok(l.reportMany(3).includes('3'), `${lang}.reportMany`)
    assert.ok(l.channelDisabledText('X').startsWith('[task-discovery] ') && l.channelDisabledText('X').includes('X'), `${lang}.channelDisabledText`)
  }
  assert.equal(labels('it'), LABELS.en)
  assert.equal(labels('fr').mainTitle, 'Conversation principale')
  assert.equal(labels('ja').channelPrefix, 'チャンネル')
})

test('relay notice summaries follow the output language', () => {
  const r = (name) => ({ name })
  assert.equal(relaySummary([r('GitHub')], 'zh'), '渠道「GitHub」汇报')
  assert.equal(relaySummary([r('GitHub')], 'de'), 'Bericht von Kanal „GitHub“')
  assert.equal(relaySummary([r('A'), r('B')], 'es'), 'Informes de 2 canales')
  assert.equal(relaySummary([r('A')], 'xx'), 'Channel "A" report')
})

test('Host labels use the interface words: workspace = product name, main title = main.title; DSH address', async () => {
  const { readFile } = await import('node:fs/promises')
  const { existsSync } = await import('node:fs')
  const zh = (await import('../client/src/i18n/zh.js')).default
  const en = (await import('../client/src/i18n/en.js')).default
  const dicts = { zh, en }
  for (const lang of ['de', 'es', 'fr', 'ja', 'pt', 'ru']) {
    const file = new URL(`../assets/i18n/${lang}.json`, import.meta.url)
    if (existsSync(file)) dicts[lang] = JSON.parse(await readFile(file, 'utf8'))
  }
  for (const [lang, d] of Object.entries(dicts)) {
    assert.equal(LABELS[lang].workspace, d['app.name'], `${lang}.workspace`)
    assert.equal(LABELS[lang].mainTitle, d['main.title'], `${lang}.mainTitle`)
  }
  assert.equal(LABELS.de.mainTitle, 'Hauptgespräch')
  assert.match(LABELS.de.channelDisabledText('X'), /Aktivieren Sie/, 'de: Sie, as DSH')
  assert.match(LABELS.fr.channelDisabledText('X'), /Réactivez-le/, 'fr: vous, as DSH')
  assert.match(LABELS.es.channelDisabledText('X'), /complemento/)
  assert.match(LABELS.pt.channelDisabledText('X'), /plug-in/)
})
