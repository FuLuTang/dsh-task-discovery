import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const src = p => readFile(new URL(`../${p}`, import.meta.url), 'utf8')

test('suggestion dates: the weekday or the date, relative days sparingly', async () => {
  assert.match(await src('host/tools-main.js'), /- Dates: prefer the weekday or the date \(with the month or year when needed\); use yesterday \/ today \/ tomorrow sparingly/)
})

test('separate tasks in separate suggestions where possible', async () => {
  assert.match(await src('host/tools-main.js'), /- Keep separate tasks in separate suggestions where you can\./)
})
