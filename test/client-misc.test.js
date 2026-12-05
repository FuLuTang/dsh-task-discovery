import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { placeCard } from '../client/src/ui/position.js'
import { resolveIconName } from '../client/src/ui/icon-name.js'
import { DEFAULT_ICON, ICON_NAMES } from '../client/src/icons.generated.js'
import * as hostIcons from '../host/core/icon-names.generated.js'
import { checkClientBundle } from '../scripts/check-client.mjs'

const viewport = { width: 1200, height: 800 }

test('card prefers the space above its anchor', () => {
  const pos = placeCard({ anchor: { left: 100, top: 600, right: 300, bottom: 630 }, card: { width: 340, height: 200 }, viewport })
  assert.equal(pos.placement, 'above')
  assert.equal(pos.top, 600 - 8 - 200)
  assert.equal(pos.left, 100)
})

test('card flips below when there is no room above', () => {
  const pos = placeCard({ anchor: { left: 100, top: 50, right: 300, bottom: 80 }, card: { width: 340, height: 200 }, viewport })
  assert.equal(pos.placement, 'below')
  assert.equal(pos.top, 88)
})

test('card is clamped into the viewport horizontally and limited in height', () => {
  const pos = placeCard({ anchor: { left: 1100, top: 300, right: 1190, bottom: 330 }, card: { width: 340, height: 900 }, viewport })
  assert.equal(pos.left, 1200 - 8 - 340)
  assert.equal(pos.placement, 'below')
  assert.equal(pos.maxHeight, 800 - 330 - 16)
  assert.equal(pos.top, 330 + 8)
})

test('icon names resolve, alias, and fall back', () => {
  assert.equal(resolveIconName('mail'), 'mail')
  assert.equal(resolveIconName(' Mail '), 'mail')
  assert.equal(resolveIconName('lucide:github'), 'github')
  assert.equal(resolveIconName('email'), 'mail')
  assert.equal(resolveIconName('git_pull_request'), 'git-pull-request')
  assert.equal(resolveIconName('no-such-icon'), DEFAULT_ICON)
  assert.equal(resolveIconName(null), DEFAULT_ICON)
  assert.equal(resolveIconName('constructor'), DEFAULT_ICON)
})

test('Host and Client icon lists agree and stay near 60', () => {
  assert.deepEqual([...hostIcons.ICON_NAMES], [...ICON_NAMES].sort())
  assert.equal(hostIcons.DEFAULT_ICON, DEFAULT_ICON)
  assert.ok(ICON_NAMES.length >= 50 && ICON_NAMES.length <= 80)
})

test('bundle checker accepts the right shape and rejects Harness requires', () => {
  const good = "window.__ModuleLoader__.load({\n  id: \"dsh-task-discovery\",\n  factory(require) { require('react'); return {} },\n});\n"
  assert.equal(checkClientBundle(good, 'dsh-task-discovery').ok, true)
  const bad = good.replace("require('react')", "require('@deepseek-ai/dsh-client-ui-primitives')")
  assert.equal(checkClientBundle(bad, 'dsh-task-discovery').ok, false)
  assert.equal(checkClientBundle(good, 'other').ok, false)
})

test('built client.js passes the bundle check', { skip: !existsSync(new URL('../client.js', import.meta.url)) }, async () => {
  const source = await readFile(new URL('../client.js', import.meta.url), 'utf8')
  const result = checkClientBundle(source, 'dsh-task-discovery')
  assert.deepEqual(result.errors, [])
})

import { isEmoji, resolveIcon } from '../client/src/ui/icon-name.js'

test('icons accept emoji and fall back event → channel → default', () => {
  for (const e of ['📧', '👨‍👩‍👧', '👍🏽', '🇫🇷', '1️⃣', '❤️']) assert.equal(isEmoji(e), true, e)
  for (const e of ['mail', 'a', '😀😀', '1', '#', '', null]) assert.equal(isEmoji(e), false, String(e))
  assert.deepEqual(resolveIcon(' 🚀 '), { kind: 'emoji', text: '🚀' })
  assert.deepEqual(resolveIcon('nope', 'github'), { kind: 'lucide', name: 'github' })
  assert.deepEqual(resolveIcon('nope', '📬'), { kind: 'emoji', text: '📬' })
  assert.deepEqual(resolveIcon(null, 'also-nope'), { kind: 'lucide', name: DEFAULT_ICON })
})
