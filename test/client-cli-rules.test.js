import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { CLI_SOURCES, checkCliDraft, cliCounts, cliErrorKey, filterCliGroups, groupCliRules } from '../client/src/admin/cli-rules.js'
import { validateRulePattern } from '../host/core/cli-allow.js'
import zh from '../client/src/i18n/admin-zh.js'
import en from '../client/src/i18n/admin-en.js'

const RULES = [
  { id: 'b1', pattern: 'ls(?: .*)?', source: 'builtin', reason: 'read', addedAt: 1 },
  { id: 'a1', pattern: 'gh pr list(?: .*)?', source: 'agent', reason: 'read-only', addedAt: 10 },
  { id: 'a2', pattern: 'gh issue list', source: 'agent', reason: 'read-only', addedAt: 20 },
  { id: 'u1', pattern: 'mytool status', source: 'user', reason: 'mine', addedAt: 5 },
  { id: 'x1', pattern: 'odd', source: 'weird', reason: '', addedAt: 3 },
  { bogus: true },
]

test('grouped by source, main conversation first, newest first inside a group', () => {
  const groups = groupCliRules(RULES)
  assert.deepEqual(CLI_SOURCES, ['agent', 'user', 'builtin'])
  assert.deepEqual(groups.map(g => g.source), ['agent', 'user', 'builtin'])
  assert.deepEqual(groups[0].rules.map(r => r.id), ['a2', 'a1'])
  assert.deepEqual(groups[1].rules.map(r => r.id), ['u1', 'x1'], 'unknown source shown with the user\'s')
  assert.deepEqual(groupCliRules([{ id: 'b', pattern: 'x', source: 'builtin' }]).map(g => g.source), ['builtin'], 'empty groups left out')
  assert.deepEqual(groupCliRules(null), [])
})

test('filter counts and filtering', () => {
  const groups = groupCliRules(RULES)
  assert.deepEqual(cliCounts(groups), { all: 5, agent: 2, user: 2, builtin: 1 })
  assert.deepEqual(cliCounts([]), { all: 0, agent: 0, user: 0, builtin: 0 })
  assert.equal(filterCliGroups(groups, 'all').length, 3)
  assert.deepEqual(filterCliGroups(groups, 'agent').map(g => g.source), ['agent'])
})

test('local checks before sending', () => {
  assert.equal(checkCliDraft({ pattern: ' ', reason: 'x' }), 'cli.err.patternEmpty')
  assert.equal(checkCliDraft({ pattern: 'a('.repeat(1), reason: 'x' }), 'cli.err.patternInvalid')
  assert.equal(checkCliDraft({ pattern: 'x'.repeat(501), reason: 'x' }), 'cli.err.patternLong')
  assert.equal(checkCliDraft({ pattern: 'gh pr list', reason: '  ' }), 'cli.err.reasonEmpty')
  assert.equal(checkCliDraft({ pattern: 'gh pr list', reason: 'read-only' }), null)
  assert.equal(checkCliDraft({ pattern: '.*', reason: 'x' }), null, 'breadth probes run on Host only')
  assert.equal(checkCliDraft({ pattern: 'a'.repeat(500), reason: 'x' }), null)
  const refusal = { code: 'invalid-input', message: 'too broad', details: { reasonCode: 'pattern-invalid' } }
  assert.equal(cliErrorKey(refusal).key, 'cli.err.patternInvalid')
  assert.equal(cliErrorKey({ ...refusal, details: { reasonCode: 'future' } }).key, null)
})

test('the Host\'s refusals map to plain messages (messages taken from the Host itself)', () => {
  const host = pattern => ({ code: 'invalid-input', message: validateRulePattern(pattern).message })
  assert.equal(cliErrorKey(host('.*')).key, 'cli.err.patternBroad')
  assert.equal(cliErrorKey(host('(?: .*)?.*')).key, 'cli.err.patternBroad')
  assert.equal(cliErrorKey(host('a(')).key, 'cli.err.patternInvalid')
  assert.equal(cliErrorKey(host('x'.repeat(501))).key, 'cli.err.patternLong')
  assert.equal(cliErrorKey(host('')).key, 'cli.err.patternEmpty')
  assert.equal(cliErrorKey({ code: 'invalid-input', message: 'reason must say why the command changes no outside state' }).key, 'cli.err.reasonEmpty')
  assert.equal(cliErrorKey({ code: 'list-full', message: 'the command allowlist holds at most 200 rules' }).key, 'cli.err.full')
  const other = cliErrorKey({ code: 'internal', message: 'boom' })
  assert.equal(other.key, null)
  assert.equal(other.detail, 'boom')
})

test('copy: plain description, every key in both languages', () => {
  assert.equal(zh['cli.desc'], '渠道和主对话只能运行这里列出的命令，防止它们改动你账号里的状态（比如把未读清掉）。主对话确认安全后会自己添加，你可以随时删除。')
  const keys = Object.keys(zh).filter(k => k.startsWith('cli.'))
  assert.ok(keys.length > 30)
  for (const k of keys) assert.ok(en[k], k)
  for (const s of CLI_SOURCES) for (const p of ['cli.source.', 'cli.group.', 'cli.filter.']) assert.ok(zh[p + s] && en[p + s], p + s)
  for (const k of ['cli.err.patternEmpty', 'cli.err.patternLong', 'cli.err.patternInvalid', 'cli.err.patternBroad', 'cli.err.reasonEmpty', 'cli.err.full', 'cli.exists']) assert.ok(zh[k] && en[k], k)
  assert.ok(zh['target.cli'] && en['target.cli'], 'change log target label')
})

test('wiring: API paths, page placement under channels, the main conversation\'s rules stand out', async () => {
  const api = await readFile(new URL('../client/src/admin/api.js', import.meta.url), 'utf8')
  assert.match(api, /cliRules: \(\) => apiRequest\('GET', 'cli-rules'\)/)
  assert.match(api, /addCliRule: .*apiRequest\('POST', 'cli-rules', \{ body: \{ pattern, reason \} \}\)/)
  assert.match(api, /deleteCliRule: .*apiRequest\('DELETE', `cli-rules\/\$\{id\(ruleId\)\}`\)/)
  const page = await readFile(new URL('../client/src/admin/AdminPage.jsx', import.meta.url), 'utf8')
  assert.ok(page.indexOf('<CliRules') > page.indexOf('<Channels'))
  const css = await readFile(new URL('../client/src/styles/admin.css', import.meta.url), 'utf8')
  assert.match(css, /\.tda-cli-rule\[data-source='agent'\] \{[^}]*border-inline-start: 3px solid var\(--dsw-alias-brand-primary\)/)
  assert.match(css, /\.tda-cli-pattern \{[^}]*font-family: ui-monospace/)
  assert.match(css, /\.tda-cli-pattern\[data-folded='true'\] \{[^}]*text-overflow: ellipsis/)
})
