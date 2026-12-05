// The tool guard that keeps the user's other software in its state (REVISION-5 follow-up).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createStateGuard, declaresMarkRead, MAIL_WRITE_TOOLS } from '../host/state-guard.js'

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
  assert.equal(g({ name: 'bash', arguments: { command: 'ls' } }), undefined)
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
