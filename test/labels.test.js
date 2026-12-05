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
