import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const src = p => readFile(new URL(`../${p}`, import.meta.url), 'utf8')

test('suggestion dates: the date or weekday, not relative days, in title and detail', async () => {
  assert.match(await src('host/tools-main.js'), /in the title and detail, name the date or weekday rather than today, tonight, tomorrow or yesterday/)
})

test('one suggestion per task; updates rewrite the title and detail', async () => {
  const s = await src('host/tools-main.js')
  assert.match(s, /One suggestion per task\./)
  assert.match(s, /rewrite the title and detail from scratch/)
})
