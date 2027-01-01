import { test } from 'node:test'
import assert from 'node:assert/strict'
import { watchPresence } from '../client/src/api/watch-presence.js'
import en from '../client/src/i18n/admin-en.js'
import zh from '../client/src/i18n/admin-zh.js'

test('presence: page load and foreground only, no retry or repeat for one hour', async t => {
  const page = Object.assign(new EventTarget(), { baseURI: 'https://example.test/', visibilityState: 'visible' })
  globalThis.document = page
  t.after(() => { delete globalThis.document })
  let now = 3_599_998
  t.mock.method(Date, 'now', () => now)
  const requests = t.mock.method(globalThis, 'fetch', async () => { throw new Error('offline') })
  let active = 'zh'
  const stop = watchPresence({ getSnapshot: () => ({ active }) })
  const change = state => {
    page.visibilityState = state
    page.dispatchEvent(new Event('visibilitychange'))
  }
  const [url, init] = requests.mock.calls[0].arguments
  assert.equal(url.pathname, '/task-discovery/api/presence')
  assert.equal(init.method, 'POST')
  assert.equal(init.credentials, 'same-origin')
  assert.deepEqual(JSON.parse(init.body), { timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone, uiLocale: 'zh' })
  await Promise.resolve()
  now++
  change('hidden')
  change('visible')
  now++
  change('hidden')
  assert.equal(requests.mock.callCount(), 1)
  change('visible')
  change('visible')
  assert.equal(requests.mock.callCount(), 2)
  active = 'fr'
  change('visible')
  assert.equal(JSON.parse(requests.mock.calls[2].arguments[1].body).uiLocale, 'fr')
  stop()
  now += 3_600_000
  change('visible')
  assert.equal(requests.mock.callCount(), 3)
})

test('all pace levels and reasons have Chinese and English copy', () => {
  for (const dictionary of [en, zh]) {
    for (let n = 1; n <= 5; n++) assert.ok(dictionary[`pace.level.${n}`])
    for (const reason of ['absent_long', 'absent_short', 'low_feedback', 'busy_engaged', 'quiet_sources', 'queue_stale', 'noisy_channels', 'steady']) {
      assert.ok(dictionary[`pace.reason.${reason}`])
    }
  }
})
