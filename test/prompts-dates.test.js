import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { SUGGESTION_REMINDER } from '../host/prompts.js'

const src = p => readFile(new URL(`../${p}`, import.meta.url), 'utf8')

test('suggestion dates: action first, essential timing last, weekdays within a week', () => {
  assert.match(SUGGESTION_REMINDER, /Lead the title with the action/)
  assert.match(SUGGESTION_REMINDER, /Timing belongs in the detail unless it is essential to the decision, in which case it goes last in the title/)
  assert.match(SUGGESTION_REMINDER, /In the title and detail, a weekday is enough within a week; use a date beyond it/)
})

test('one suggestion per task; updates rewrite the title and detail', async () => {
  const s = await src('host/tools-main.js')
  assert.match(s, /One suggestion per task\./)
  assert.match(s, /rewrite the title and detail from scratch/)
})
