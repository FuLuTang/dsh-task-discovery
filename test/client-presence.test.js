import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { PRESENCE_MS, presenceInitial, presenceSettle, presenceStep } from '../client/src/dock/presence.js'

test('hide: shown → leave (last content collapses) → gone; never unmounted in the same frame', () => {
  assert.equal(presenceStep('shown', false, false), 'leave')
  assert.equal(presenceSettle('leave'), 'gone')
  assert.equal(presenceStep('leave', false, false), 'leave', 'stays collapsing until the timer')
  assert.equal(presenceStep('gone', false, false), 'gone')
})

test('show: gone → enter (grows in) → shown; a mount that is visible grows in too', () => {
  assert.equal(presenceStep('gone', true, false), 'enter')
  assert.equal(presenceSettle('enter'), 'shown')
  assert.equal(presenceStep('shown', true, false), 'shown')
  assert.equal(presenceInitial(true, false), 'enter', 'switching back to a conversation')
  assert.equal(presenceInitial(false, false), 'gone')
})

test('reversal mid-way: typing then deleting at once turns the collapse back into a grow', () => {
  assert.equal(presenceStep('leave', true, false), 'enter')
  assert.equal(presenceStep('enter', false, false), 'leave')
})

test('reduced motion: switches at once, no animated phase', () => {
  assert.equal(presenceStep('shown', false, true), 'gone')
  assert.equal(presenceStep('gone', true, true), 'shown')
  assert.equal(presenceInitial(true, true), 'shown')
})

test('CSS: same 180ms as an entry removal, collapses to no space (gap included), off with reduced motion', async () => {
  assert.equal(PRESENCE_MS, 180)
  const css = await readFile(new URL('../client/src/styles/dock.css', import.meta.url), 'utf8')
  assert.match(css.replaceAll('var(--tdx-row-duration, 180ms)', `${PRESENCE_MS}ms`), /\.tdx-presence \{[^}]*display: grid;[^}]*grid-template-rows: 1fr;[^}]*transition: grid-template-rows 180ms ease, opacity 180ms ease, margin-top 180ms ease;/)
  assert.match(css, /\.tdx-presence\[data-phase='leave'\] \{[^}]*grid-template-rows: 0fr;[^}]*margin-top: calc\(-1 \* var\(--tdx-stack-gap, 0px\)\);[^}]*opacity: 0;[^}]*pointer-events: none;/)
  assert.match(css, /@keyframes tdx-presence-in \{\s*from \{ grid-template-rows: 0fr; margin-top: calc\(-1 \* var\(--tdx-stack-gap, 0px\)\); opacity: 0; \}/)
  assert.match(css, /\.tdx-presence-inner \{\s*min-width: 0;\s*min-height: 0;\s*padding-inline: var\(--dsh-composer-side-clearance, 16px\);/)
  assert.match(css, /\.tdx-dock \{[^}]*width: 100%;\s*max-width: var\(--dsh-composer-card-max-width/)
  const reduced = css.slice(css.indexOf('@media (prefers-reduced-motion: reduce)'))
  assert.match(reduced, /\.tdx-presence \{\s*transition: none;/)
  assert.match(reduced, /\.tdx-presence,\s*\n\s*\.tdx-card,/)
})

test('Dock keeps the last content mounted and inert while it collapses', async () => {
  const src = await readFile(new URL('../client/src/dock/Dock.jsx', import.meta.url), 'utf8')
  assert.match(src, /body = lastBody\.current/)
  assert.match(src, /inert=\{nextPresence === 'leave' \? true : undefined\}/)
  assert.doesNotMatch(src, /if \(sentHere\) return null/, 'no instant unmount on hide')
})
