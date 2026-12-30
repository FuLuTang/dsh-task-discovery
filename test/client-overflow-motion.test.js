import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { motionTrack, settle } from '../client/src/dock/overflow-motion.js'

test('outside and Escape closures follow resized layouts while the list stays open', async () => {
  const source = await readFile(new URL('../client/src/dock/OverflowRow.jsx', import.meta.url), 'utf8')
  const effect = source.match(/useEffect\(\(\) => \{\s*if \(!open\) return([\s\S]*?)\}, \[([^\]]*)\]\)/)
  assert.match(effect[1], /'pointerdown', outside/)
  assert.match(effect[1], /'keydown', escape/)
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
