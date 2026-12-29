import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createStarSource, starDue, STAR_DELAY_MS, withStar } from '../client/src/dock/star.js'

const start = 1_800_000_000_000
const due = start + 72 * 60 * 60 * 1000

function makeBrowser() {
  const data = new Map()
  return Object.assign(new EventTarget(), {
    localStorage: {
      getItem: key => data.get(key) ?? null,
      setItem: (key, value) => data.set(key, value),
    },
    opened: [],
    open(...args) { this.opened.push(args) },
  })
}

test('star: first use starts one 72-hour wait across reloads', () => {
  const browser = makeBrowser()
  assert.equal(STAR_DELAY_MS, due - start)
  assert.equal(starDue(start, due - 1), false)
  assert.equal(starDue(start, due), true)
  assert.equal(starDue(null, due), false)
  assert.equal(createStarSource(browser, () => start).getSnapshot(), false)
  assert.equal(createStarSource(browser, () => due - 1).getSnapshot(), false)
  assert.equal(createStarSource(browser, () => due).getSnapshot(), true)
})

for (const open of [true, false]) {
  test(`star: ${open ? 'click' : 'dismiss'} is permanent across reloads and repeated clicks`, () => {
    const browser = makeBrowser()
    createStarSource(browser, () => start)
    const source = createStarSource(browser, () => due)
    const seen = []
    const stop = source.subscribe(() => seen.push(source.getSnapshot()))
    source.finish(open)
    source.finish(true)
    stop()
    assert.deepEqual(seen, [false])
    assert.equal(createStarSource(browser, () => due + STAR_DELAY_MS).getSnapshot(), false)
    assert.deepEqual(browser.opened, open ? [['https://github.com/FuLuTang/dsh-task-discovery', '_blank', 'noopener,noreferrer']] : [])
  })
}

test('star: blocked storage hides it, blocked popup never retries', () => {
  const blocked = () => { throw new Error('denied') }
  for (const browser of [{}, { get localStorage() { blocked() } }, { localStorage: { getItem: () => null, setItem: blocked } }]) {
    assert.equal(createStarSource(browser).getSnapshot(), false)
  }
  const browser = makeBrowser()
  createStarSource(browser, () => start)
  browser.open = blocked
  createStarSource(browser, () => due).finish(true)
  assert.equal(createStarSource(browser, () => due).getSnapshot(), false)
})

test('star: append locally only when a real item and a free slot coexist', () => {
  const items = Object.freeze([{ id: 'real', scope: 'workspace' }, { id: 'global', scope: 'global' }])
  const data = { state: 'ok', max: 3, items }
  const feed = { status: 'ready', data, items }
  const t = key => key
  const shown = withStar(feed, true, t)
  assert.equal(shown.data, data)
  assert.deepEqual(shown.items.slice(0, -1), items)
  assert.equal(shown.items.at(-1).scope, 'global')
  assert.equal(shown.items.at(-1).projectStar, true)
  assert.equal(withStar(feed, false, t), feed)
  for (const skip of [{ items: [] }, { status: 'loading' }, { data: { ...data, max: 2 } }, { data: { ...data, state: 'disabled' } }]) {
    const input = { ...feed, ...skip }
    assert.equal(withStar(input, true, t), input)
  }
})
