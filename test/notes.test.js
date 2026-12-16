import { test } from 'node:test'
import assert from 'node:assert/strict'
import { splitNotes, replaceSection, sectionNames } from '../host/core/notes.js'
import { createStore, createMemoryBackend } from '../host/store.js'
import * as ops from '../host/ops.js'

const NOTES = 'intro line\n\n## Projects\n- a\n- b\n\n## Deadlines\n- x on Friday'

test('notes: split into head and "## " sections', () => {
  const { head, sections } = splitNotes(NOTES)
  assert.equal(head, 'intro line')
  assert.deepEqual(sections, [{ name: 'Projects', body: '- a\n- b' }, { name: 'Deadlines', body: '- x on Friday' }])
  assert.deepEqual(splitNotes(''), { head: '', sections: [] })
  assert.deepEqual(sectionNames('### not a section\ntext'), [])
})

test('notes: replace, add, remove one section; the others stay', () => {
  const r1 = replaceSection(NOTES, 'projects', '- c')
  assert.equal(r1.action, 'replaced')
  assert.equal(r1.text, 'intro line\n\n## Projects\n- c\n\n## Deadlines\n- x on Friday')
  const r2 = replaceSection(NOTES, 'Project materials', '- bridge: requirements in Drive')
  assert.equal(r2.action, 'added')
  assert.deepEqual(sectionNames(r2.text), ['Projects', 'Deadlines', 'Project materials'])
  const r3 = replaceSection(NOTES, 'Deadlines', '  ')
  assert.equal(r3.action, 'removed')
  assert.equal(r3.text, 'intro line\n\n## Projects\n- a\n- b')
  assert.equal(replaceSection(NOTES, 'Nope', '').action, 'absent')
  assert.throws(() => replaceSection(NOTES, '  ', 'x'), /empty/)
})

test('notes: section write is one logged transaction and respects the cap', async () => {
  const store = createStore({ backend: createMemoryBackend(), now: () => 1 })
  await store.load?.()
  await ops.writeNotesOp(store, { text: NOTES, actor: 'main-agent' })
  const ok = await ops.writeNotesSectionOp(store, { section: 'Deadlines', text: '- y on Monday', actor: 'main-agent' })
  assert.equal(ok.ok, true)
  assert.match(store.getState().notes, /## Deadlines\n- y on Monday$/)
  const big = await ops.writeNotesSectionOp(store, { section: 'Big', text: 'x'.repeat(20_000), actor: 'main-agent' })
  assert.deepEqual({ ok: big.ok, code: big.code }, { ok: false, code: 'too-long' })
  assert.match(store.getState().notes, /y on Monday$/, 'refused write changes nothing')
})
