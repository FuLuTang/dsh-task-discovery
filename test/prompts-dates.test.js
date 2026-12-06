import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const src = p => readFile(new URL(`../${p}`, import.meta.url), 'utf8')

test('suggestion dates: weekday and day of the month over yesterday / today / tomorrow', async () => {
  assert.match(await src('host/prompts.js'), /yesterday \/ today \/ tomorrow soon read wrong; use them sparingly and prefer the weekday and the day of the month \(with the month or the year when needed\)/)
  assert.match(await src('host/tools-main.js'), /Prefer the weekday and the day of the month over yesterday \/ today \/ tomorrow/)
})

test('one task per suggestion', async () => {
  assert.match(await src('host/prompts.js'), /One task per suggestion: keep separate tasks in separate suggestions rather than mixing them into one\./)
  assert.match(await src('host/tools-main.js'), /One task per suggestion; separate tasks go in separate suggestions\./)
})
