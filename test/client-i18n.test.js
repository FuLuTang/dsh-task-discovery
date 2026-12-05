import { test } from 'node:test'
import assert from 'node:assert/strict'
import en from '../client/src/i18n/en.js'
import zh from '../client/src/i18n/zh.js'
import { PROBLEM_CODES, describeProblems, pluralKey, problemKey } from '../client/src/i18n/problems.js'
import { formatDate } from '../client/src/i18n/index.js'

// {app} (the product name, filled in at registration) may appear in one language only.
const placeholders = s => [...s.matchAll(/\{(\w+)\}/g)].map(m => m[1]).filter(name => name !== 'app').sort().join()

test('zh and en dictionaries have the same keys and placeholders', () => {
  assert.deepEqual(Object.keys(zh).sort(), Object.keys(en).sort())
  for (const key of Object.keys(en)) {
    assert.ok(en[key].trim() !== '' && zh[key].trim() !== '', `empty text for ${key}`)
    assert.equal(placeholders(zh[key]), placeholders(en[key]), `placeholders differ for ${key}`)
    assert.ok(!/[\u200B\uFEFF]/.test(en[key] + zh[key]), `zero-width char in ${key}`)
  }
})

test('every problem code has localized text', () => {
  for (const code of PROBLEM_CODES) {
    assert.ok(en[problemKey(code)], `en lacks ${code}`)
    assert.ok(zh[problemKey(code)], `zh lacks ${code}`)
  }
  assert.equal(problemKey('something-new'), 'problem.unknown')
})

test('describeProblems localizes known codes, dedupes, and falls back to the Host message', () => {
  const t = (key, params) => (en[key] ?? key).replace(/\{(\w+)\}/g, (_, n) => params?.[n] ?? '')
  const text = describeProblems([
    { code: 'no-main-model', message: 'x' },
    { code: 'no-main-model', message: 'x' },
    { code: 'brand-new', message: 'Host says hi' },
  ], t)
  assert.equal(text, `${en['problem.no-main-model']}; host says hi`)
  assert.equal(describeProblems([], t), '')
})

test('plural keys exist in both dictionaries', () => {
  for (const n of [1, 2, 3]) {
    const key = pluralKey('dock.more', n)
    assert.ok(en[key] && zh[key], key)
  }
})

test('formatDate handles missing values and locales', () => {
  assert.equal(formatDate(null, 'zh'), '')
  assert.match(formatDate(Date.UTC(2026, 11, 4), 'zh'), /2026/)
  assert.match(formatDate(Date.UTC(2026, 11, 4), 'en'), /2026/)
})

import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'

test('every literal t() key used in client sources exists in both dictionaries', async () => {
  const root = new URL('../client/src/', import.meta.url).pathname
  const files = []
  const walk = async (dir) => {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name)
      if (entry.isDirectory()) await walk(path)
      else if (/\.(jsx?|mjs)$/.test(entry.name) && !entry.name.startsWith('icons.')) files.push(path)
    }
  }
  await walk(root)
  const missing = []
  for (const file of files) {
    const source = await readFile(file, 'utf8')
    for (const match of source.matchAll(/\bt\(\s*'([a-zA-Z][\w.-]*)'/g)) {
      const key = match[1]
      if (!(key in en) || !(key in zh)) missing.push(`${file.split('client/src/')[1]}: ${key}`)
    }
  }
  assert.deepEqual(missing, [])
})

test('template keys used with known values exist', () => {
  const groups = {
    banner: ['setup', 'error', 'disabled', 'budget', 'ok'].flatMap(k => [`banner.${k}.title`]).concat(['banner.setup.body', 'banner.disabled.body', 'banner.budget.body']),
    intensity: ['frugal', 'balanced', 'active', 'custom'].map(k => `intensity.${k}`),
    fields: ['scriptIntervalMin', 'quietWakeHours', 'conversationWakeHours', 'feedbackWakeHours', 'discoveryIntervalDays', 'budgetDaily', 'maxItems', 'listCap', 'scriptConcurrency', 'agentConcurrency', 'guardCalls', 'guardMin', 'idleCompactMin', 'compactMinTokens', 'compactMinPercent', 'userActiveWindowMin', 'outputLanguage', 'minWakeIntervalMin'].flatMap(k => [`field.${k}.label`, `field.${k}.desc`]),
    models: ['mainModel', 'channelModel'].flatMap(k => [`settings.${k}.label`, `settings.${k}.desc`]),
    ws: ['dedicated', 'general', 'excluded'].map(k => `ws.type.${k}`),
    status: ['clicked', 'skipped', 'invalid'].map(k => `status.${k}`),
    reason: ['anchor-closed', 'closed-by-agent', 'closed-by-user', 'workspace-removed'].map(k => `reason.${k}`),
    usage: ['input', 'output', 'cache'].map(k => `usage.${k}`),
    log: ['actor.ui', 'actor.main-agent', 'actor.system', 'turn.user', 'turn.report', 'turn.discovery', 'target.channel', 'target.workspace', 'target.config', 'target.event', 'target.tombstone'],
    misc: ['lang.auto', 'lang.zh', 'lang.en', 'ch.script.mode.jsonHint', 'ch.script.mode.snapshotHint', 'unit.min', 'unit.hour', 'unit.day', 'unit.sec', 'unit.call', 'unit.item', 'unit.count', 'unit.token', 'unit.percent'],
  }
  for (const key of Object.values(groups).flat()) {
    assert.ok(key in en && key in zh, key)
  }
})

test('round-4 template keys exist (tools modes, run reasons, new log values)', () => {
  const keys = [
    ...['plugin', 'list', 'all'].flatMap(m => [`ch.tools.${m}`, `ch.tools.${m}Hint`]),
    ...['running', 'stopped', 'unconfigured', 'error', 'disabled'].map(r => `banner.runReason.${r}`),
    'target.notes', 'turn.feedback',
  ]
  for (const key of keys) assert.ok(key in en && key in zh, key)
})
