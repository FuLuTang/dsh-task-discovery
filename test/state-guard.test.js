// The tool guard that keeps the user's other software in its state (REVISION-5 follow-up).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createStateGuard, declaresMarkRead, MAIL_WRITE_TOOLS } from '../host/state-guard.js'
import { BUILTIN_CLI_RULES } from '../host/core/cli-allow.js'

test('mail tools that change state are refused, with what to use instead', () => {
  const g = createStateGuard({ peekSupported: () => true })
  for (const name of ['email_mark', 'email_folder_create', 'email_folder_delete', 'email_folder_purge', 'email_folder_rename', 'email_send', 'email_reply', 'email_draft', 'email_schedule']) {
    const d = g({ name, arguments: {} })
    assert.ok(d, name)
    assert.match(d.reason, /must not send, file, flag or delete/)
    assert.match(d.reason, /email_read with markRead: false/)
  }
  assert.equal(MAIL_WRITE_TOOLS.length, 9)
  assert.equal(g({ name: 'email_list', arguments: {} }), undefined)
  assert.equal(g({ name: 'email_search', arguments: {} }), undefined)
})

test('email_read passes only with markRead false when the mail plugin supports it; otherwise it is refused with the alternative', () => {
  const g = createStateGuard({ peekSupported: () => true })
  assert.equal(g({ name: 'email_read', arguments: { uid: 1, markRead: false } }), undefined)
  assert.match(g({ name: 'email_read', arguments: { uid: 1 } }).reason, /Call it again with markRead: false/)
  assert.match(g({ name: 'email_read', arguments: { uid: 1, markRead: true } }).reason, /markRead: false/)
  const old = createStateGuard({ peekSupported: () => false })
  assert.match(old({ name: 'email_read', arguments: { uid: 1, markRead: false } }).reason, /Use email_list or email_search/)
  const broken = createStateGuard({ peekSupported: () => { throw new Error('x') } })
  assert.ok(broken({ name: 'email_read', arguments: { markRead: false } }), 'unknown support is treated as unsupported')
})

test('support for markRead is read from the tool definition', () => {
  assert.equal(declaresMarkRead({ parameters: { type: 'object', properties: { uid: {}, markRead: { type: 'boolean' } } } }), true)
  assert.equal(declaresMarkRead({ parameters: { type: 'object', properties: { uid: {} } } }), false)
  assert.equal(declaresMarkRead(null), false)
})

test('shell commands run only when every part matches the allowlist; the refusal names the part and what to do (channel vs main)', () => {
  const ch = createStateGuard({ peekSupported: () => true, cliRules: () => BUILTIN_CLI_RULES, role: 'channel' })
  assert.equal(ch({ name: 'bash', arguments: { command: 'cd repo && git status --porcelain | wc -l' } }), undefined)
  assert.equal(ch({ name: 'pwsh', arguments: { command: 'git log -5' } }), undefined)
  const r = ch({ name: 'bash', arguments: { command: 'bili feed notifications && bili feed replies --limit 5' } })
  assert.match(r.reason, /"bili feed replies --limit 5": not on the command allowlist/)
  assert.match(r.reason, /ask the main agent in your report/)
  assert.equal(r.info.code, 'TD_CLI_NOT_ALLOWED')
  const main = createStateGuard({ peekSupported: () => true, cliRules: () => BUILTIN_CLI_RULES, role: 'main' })
  assert.match(main({ name: 'bash', arguments: { command: 'echo $(id)' } }).reason, /command substitution \$\(…\) cannot be checked statically[\s\S]*td_cli_allow/)
  const none = createStateGuard({ peekSupported: () => true, cliRules: () => [] })
  assert.ok(none({ name: 'bash', arguments: { command: 'ls' } }), 'no rules, nothing runs')
})
