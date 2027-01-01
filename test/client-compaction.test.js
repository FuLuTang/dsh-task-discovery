import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { compactionResult } from '../client/src/admin/compaction.js'
import zh from '../client/src/i18n/admin-zh.js'
import en from '../client/src/i18n/admin-en.js'

const translate = dict => (key, params) => dict[key].replace(/\{(\w+)\}/g, (_, name) => params[name])
const row = { at: 123, source: 'auto', status: 'success', beforeTokens: 128000, afterTokens: 24000 }
const result = patch => compactionResult({ ...row, ...patch }, 'zh', translate(zh))

test('absent or incomplete compaction records stay hidden; unknown sizes never become zero', () => {
  for (const empty of [null, undefined, {}, { at: 12, source: 'manual' }]) assert.equal(compactionResult(empty), null)
  assert.equal(result({ afterTokens: null }), '已完成')
  assert.equal(result({ beforeTokens: null }), '已完成')
  assert.equal(result({ beforeTokens: 500, afterTokens: 0 }), '500 → ≈0')
})

test('last compaction uses localized sizes, estimated result, and all skip reasons', () => {
  const examples = { zh: '12.8万 → ≈2.4万', ja: '12.8万 → 約2.4万', en: '128k → ~24k', de: '128k → ca. 24k',
    es: '128k → ~24k', fr: '128k → ~24k', pt: '128k → ~24k', ru: '128k → ~24k' }
  for (const [lang, text] of Object.entries(examples)) {
    const dict = { zh, en }[lang] ?? JSON.parse(readFileSync(new URL(`../assets/i18n/${lang}.json`, import.meta.url)))
    const t = translate(dict)
    assert.equal(compactionResult(row, lang, t), text)
    for (const reason of ['daily-limit', 'too-small', 'below-ratio', 'no-range', 'not-live', 'busy', 'no-activity', 'recently-active', 'nothing-new']) {
      assert.ok(compactionResult({ ...row, status: 'skipped', reason }, lang, t).includes(dict[`compact.${reason}`]))
    }
  }
})

test('failures are explained without exposing raw host errors', () => {
  const failed = error => result({ source: 'manual', status: 'failed', error })
  assert.equal(failed('The operation was aborted due to timeout'), '失败：等待时间过长')
  assert.equal(failed('no compaction service for this agent'), '失败：压缩暂不可用')
  assert.equal(failed('unrecognized host error'), '失败：原因不明')
  assert.equal(result({ source: 'host', status: 'skipped', reason: 'daily-limit' }), '已跳过：今日额度已用完')
})
