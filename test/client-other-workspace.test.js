// Pushed suggestions (CONTRACT §19): title conversation links become DSH session mentions in the
// draft of the new conversation.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { MAX_SESSION_REFERENCES, otherWorkspaceDraft, sessionMention, sessionReferenceUri, titleSessionLinks } from '../client/src/dock/other-workspace.js'
import { draftWith } from '../client/src/admin/main-draft.js'

test('session reference URIs match dsh-session-reference (base64url of the JSON string id, no padding)', () => {
  for (const id of ['s_abc', 'a', 'ab', 'abc-DEF_123', 'x'.repeat(128)]) {
    assert.equal(sessionReferenceUri(id), `dsh-session:${Buffer.from(JSON.stringify(id), 'utf8').toString('base64url')}`)
  }
  assert.doesNotMatch(sessionReferenceUri('ab'), /[=+/]/)
})

test('mentions escape \\ and ] in the label', () => {
  assert.equal(sessionMention('PR [12]', 's1'), `@[PR [12\\]](${sessionReferenceUri('s1')})`)
  assert.equal(sessionMention('a\\b', 's1'), `@[a\\\\b](${sessionReferenceUri('s1')})`)
})

test('title conversation links: in order, each conversation once, web links ignored', () => {
  const title = '[Alpha](dsh://session/s1) and [web](https://x.y) then [Alpha again](dsh://session/s1), [Beta](dsh://session/s2)'
  assert.deepEqual(titleSessionLinks(title), [{ text: 'Alpha', sessionId: 's1' }, { text: 'Beta', sessionId: 's2' }])
  assert.deepEqual(titleSessionLinks('no links'), [])
})

test('draft: the prompt, then on a new line at most three session reference chips; the prompt alone without links', () => {
  assert.equal(MAX_SESSION_REFERENCES, 3)
  assert.deepEqual(otherWorkspaceDraft('Do it', 'plain [web](https://x.y)'), { text: 'Do it', references: [] })
  const title = '[A](dsh://session/s1) [B](dsh://session/s2) [A2](dsh://session/s1) [C](dsh://session/s3) [D](dsh://session/s4)'
  const draft = otherWorkspaceDraft('Do it', title)
  assert.equal(draft.text, 'Do it\n')
  // The shape an `@` pick of a session inserts (dsh-client-ui-reference).
  assert.deepEqual(draft.references.map(r => [r.label, r.ref]), [['A', sessionMention('A', 's1')], ['B', sessionMention('B', 's2')], ['C', sessionMention('C', 's3')]])
  assert.ok(draft.references.every(r => r.source === 'reference' && r.appearance === 'session' && r.clipboardText === r.ref))
})

test('openWithDraft: the text in front of what the conversation holds, then the references as chips', async () => {
  const { openWithDraft } = await import('../client/src/admin/main-draft.js')
  const draft = otherWorkspaceDraft('Do it', '[A](dsh://session/s1)')
  assert.equal(draftWith(draft.text, 'typed'), `${draft.text}typed`)
  const calls = []
  const input = { state: { getSnapshot: () => ({ draft: '' }) }, setDraft: t => calls.push(['text', t]), addReferences: r => { calls.push(['refs', r.map(x => x.label)]); return true }, focus: () => {} }
  assert.equal(await openWithDraft({ sessionId: 'n', ...draft, openSession: async () => true, inputFor: () => input }), true)
  assert.deepEqual(calls, [['text', 'Do it\n'], ['refs', ['A']]])
})
