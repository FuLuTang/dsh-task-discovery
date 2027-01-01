import { test } from 'node:test'
import assert from 'node:assert/strict'
import { followSliderPointer } from '../client/src/vendor/chatgpt-model-selector.js'

function gesture() {
  const view = new EventTarget()
  const slider = { ownerDocument: { defaultView: view }, setPointerCapture() { throw new Error('unavailable') } }
  const events = []
  const stop = followSliderPointer(slider, 7, e => events.push(e.clientX), ok => events.push(ok))
  const send = (type, clientX, pointerId = 7) => view.dispatchEvent(Object.assign(new Event(type), { pointerId, clientX }))
  return { send, events, stop }
}

test('slider follows one pointer through capture loss and samples release even without a last move', () => {
  const { send, events } = gesture()
  send('pointermove', 10)
  send('lostpointercapture')
  send('pointermove', 25, 8)
  send('pointerup', 30, 8)
  send('pointerup', 90)
  send('pointermove', 100)
  send('pointerup', 101)
  assert.deepEqual(events, [10, 90, true])
})

test('slider cancels on blur or pointercancel and unmount silently drops the gesture', () => {
  for (const reason of ['blur', 'pointercancel', 'unmount']) {
    const { send, events, stop } = gesture()
    if (reason === 'unmount') stop()
    else send(reason)
    send('pointerup', 95)
    assert.deepEqual(events, reason === 'unmount' ? [] : [false])
  }
})
