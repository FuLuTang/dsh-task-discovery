import { test } from 'node:test'
import assert from 'node:assert/strict'
import { pluralCategory, pluralPick } from '../client/src/i18n/plural.js'
import { tc } from '../client/src/admin/format.js'
import { pluralKey } from '../client/src/i18n/problems.js'

const dict = {
  'n': 'n other',
  'n.one': 'n one',
  'n.few': 'n few',
  'n.many': 'n many',
  'm.one': 'm one',
  'm.other': 'm other',
  'm.few': 'm few',
}
const t = (k, p) => (dict[k] ?? k).replace('{count}', p?.count ?? '')

test('plural category from Intl.PluralRules, per language', () => {
  assert.equal(pluralCategory(1, 'ru'), 'one')
  assert.equal(pluralCategory(3, 'ru'), 'few')
  assert.equal(pluralCategory(5, 'ru'), 'many')
  assert.equal(pluralCategory(21, 'ru'), 'one')
  assert.equal(pluralCategory(1, 'ja'), 'other', 'no plural in Japanese')
  assert.equal(pluralCategory(0, 'fr'), 'one', 'French 0 is singular')
  assert.equal(pluralCategory(1, 'zh-CN'), 'other')
  assert.equal(pluralCategory(2, 'nope!!'), 'other', 'bad tag: one / other')
})

test('tc and pluralKey pick the category key when the dictionary has it, else the base', () => {
  assert.equal(tc(t, 'n', 3, {}, 'ru'), 'n few')
  assert.equal(tc(t, 'n', 11, {}, 'ru'), 'n many')
  assert.equal(tc(t, 'n', 1, {}, 'en'), 'n one')
  assert.equal(tc(t, 'n', 2, {}, 'en'), 'n other')
  assert.equal(tc(t, 'n', 1, {}, 'ja'), 'n other', 'Japanese: one form')
  assert.equal(pluralPick(t, 'm', 7, 'm.other', 'ru'), 'm.other', 'missing .many → other')
  assert.equal(pluralKey('m', 3, t, 'ru'), 'm.few')
  assert.equal(pluralKey('m', 1, t, 'de'), 'm.one')
  assert.equal(pluralKey('m', 1), 'm.one', 'without t: one / other')
})
