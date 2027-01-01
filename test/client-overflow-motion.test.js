import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { groupWidths, motionTrack, settle } from '../client/src/dock/overflow-motion.js'

test('outside and Escape closures follow resized layouts while the list stays open', async () => {
  const source = await readFile(new URL('../client/src/dock/OverflowRow.jsx', import.meta.url), 'utf8')
  const effect = source.match(/useEffect\(\(\) => \{\s*if \(!open\) return([\s\S]*?)\}, \[([^\]]*)\]\)/)
  assert.match(effect[1], /watchLayer\(root.current/)
  assert.match(effect[1], /outside:[\s\S]*escape:/)
  assert.ok(effect[2].split(',').map(s => s.trim()).includes('layout'), 'toggle(false) must capture the latest layout key')
})

test('both directions ease into motion and overshoot only at the destination', () => {
  for (const closing of [false, true]) {
    const height = t => motionTrack(t, closing)(34, 114)
    assert.equal(height(0), closing ? 114 : 34)
    assert.equal(height(1), closing ? 34 : 114)
    assert.ok(Math.abs(height(0.001) - height(0)) < 0.001)
    assert.ok(Math.abs(height(0.999) - height(1)) < 0.001)
    assert.ok(Math.abs(height(0.76) - (closing ? 30.8 : 117.2)) < 1e-6)
    assert.equal(motionTrack(0.76, closing)(510, 0), closing ? 514 : -4)
  }
  assert.equal(settle(34, 34, 0.76), 34)
})

test('interrupted tracks resume at the rendered value and land in the folded pose', () => {
  for (const t of [0, 0.05, 0.3, 0.5, 0.76, 0.99]) {
    for (const args of [[34, 114], [310, 0, 0.06, 0.54], [0, 1, 0.49, 0.61, false]]) {
      const current = [motionTrack(t, false)(...args)]
      assert.equal(motionTrack(0, true, t, current)(...args), current[0])
      assert.equal(motionTrack(1, true, t, current)(...args), args[0])
      const reversing = [motionTrack(0.39, true, t, current)(...args)]
      assert.equal(motionTrack(0, false, t * 0.61, reversing)(...args), reversing[0])
      assert.equal(motionTrack(1, false, t * 0.61, reversing)(...args), args[1])
    }
  }
})

test('group ends immediately after folded chips; open rows share the widest width, the last one plus the button', () => {
  const natural = { naturals: [269, 282, 360], moreWidth: 54 }
  assert.deepEqual(groupWidths([269], natural, 500, 6), { folded: 329, expanded: 400 })
  assert.deepEqual(groupWidths([269, 282], natural, 700, 6), { folded: 617, expanded: 400 })
  assert.deepEqual(groupWidths([269], { naturals: [420, 282, 300], moreWidth: 54 }, 700, 6), { folded: 329, expanded: 420 })
  assert.deepEqual(groupWidths([250], natural, 310, 6), { folded: 310, expanded: 310 })
})

test('overflow layout anchors toggle to bottom-right and keeps expanded chips content-sized and left-aligned', async () => {
  const [css, jsx] = await Promise.all([
    readFile(new URL('../client/src/styles/dock.css', import.meta.url), 'utf8'),
    readFile(new URL('../client/src/dock/OverflowRow.jsx', import.meta.url), 'utf8'),
  ])
  assert.doesNotMatch(css, /--tdx-toggle-inset|translateX\(-2px\)/)
  assert.doesNotMatch(jsx, /--tdx-toggle-inset|data-center/)
  const toggleRule = css.match(/\.tdx-dock \.tdx-overflow > \.tdx-more \{([^}]*)\}/)?.[1] ?? ''
  assert.match(toggleRule, /position:\s*absolute/)
  assert.match(toggleRule, /right:\s*0;/)
  assert.match(toggleRule, /bottom:\s*0;/)
  assert.doesNotMatch(toggleRule, /height:/, 'use the same chip height for touch and mouse')
  const openToggleRule = css.match(/\.tdx-dock \.tdx-overflow > \.tdx-more\[aria-expanded='true'\] \{([^}]*)\}/)?.[1] ?? ''
  assert.match(openToggleRule, /width:\s*var\(--tdx-toggle-collapsed\)/)
  assert.match(openToggleRule, /gap:\s*0/)
  assert.doesNotMatch(openToggleRule, /height:/, 'expanded toggle keeps the last row height')
  const listRule = css.match(/\.tdx-overflow\[data-stacked='true'\] \.tdx-overflow-list \{([^}]*)\}/)?.[1] ?? ''
  assert.match(listRule, /flex-direction:\s*column/)
  assert.match(listRule, /align-items:\s*flex-start/)
  const chips = css.match(/\.tdx-overflow\[data-stacked='true'\] \.tdx-overflow-list > \.tdx-chip \{([^}]*)\}/)?.[1] ?? ''
  assert.match(chips, /max-width:\s*100%/)
  assert.match(css, /\.tdx-overflow-list > \.tdx-chip:last-child \{\s*max-width: calc\(100% - var\(--tdx-toggle-collapsed\) - var\(--tdx-overflow-gap, 6px\)\)/)
  assert.match(css, /\.tdx-overflow \{[^}]*width: var\(--tdx-group-width\)/)
})
