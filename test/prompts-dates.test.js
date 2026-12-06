import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const src = p => readFile(new URL(`../${p}`, import.meta.url), 'utf8')

test('suggestion dates: weekday and day of the month over yesterday / today / tomorrow', async () => {
  // The rule lives once, in td_event_create's "Writing a suggestion" list (CONTRACT §17).
  assert.match(await src('host/tools-main.js'), /- Dates: weekday and day of the month \(month or year when needed\); a suggestion stays up for days, so yesterday \/ today \/ tomorrow soon read wrong\./)
  assert.doesNotMatch(await src('host/prompts.js'), /yesterday \/ today \/ tomorrow/)
})

test('one task per suggestion', async () => {
  assert.match(await src('host/tools-main.js'), /- One task per suggestion\./)
  assert.doesNotMatch(await src('host/prompts.js'), /One task per suggestion/)
})
