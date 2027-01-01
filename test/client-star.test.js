import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createStarSource, starDue, STAR_DELAY_MS, withDockExtra } from '../client/src/dock/star.js'
import { planStrip, planSuggestionStrip } from '../client/src/dock/row-layout.js'

const start = 1_800_000_000_000
const due = start + 72 * 60 * 60 * 1000

function makeBrowser() {
  const data = new Map()
  return Object.assign(new EventTarget(), {
    localStorage: {
      getItem: key => data.get(key) ?? null,
      setItem: (key, value) => data.set(key, value),
      removeItem: key => data.delete(key),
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

test('star: a due timestamp in read-only storage stays hidden across reloads', () => {
  for (const fail of [() => { throw new Error('denied') }, () => {}]) {
    const browser = makeBrowser()
    createStarSource(browser, () => start)
    const write = browser.localStorage.setItem
    browser.localStorage.setItem = fail
    assert.equal(createStarSource(browser, () => due).getSnapshot(), false)
    assert.equal(createStarSource(browser, () => due + 1).getSnapshot(), false)
    browser.localStorage.setItem = write
    assert.equal(createStarSource(browser, () => due + 2).getSnapshot(), true)
  }
})

test('star: a trailing reminder never folds real chips into +N', () => {
  const real = [{ id: 'a' }, { id: 'b' }]
  const candidates = [...real, { projectStar: true }]
  const measured = { naturals: [270, 270, 280], actions: [20, 21, 22], minWidth: 240, moreWidth: 65 }
  assert.equal(planStrip({ ...measured, available: 560, gap: 8 }).hidden, 2)
  for (const available of [320, 560, 735, 736, 750, 795]) {
    const row = planSuggestionStrip(candidates, measured, available, 8)
    assert.deepEqual(row.items, real)
    assert.deepEqual(row.natural.actions, [20, 21])
    assert.deepEqual(row.plan, planStrip({ ...measured, naturals: [270, 270], available, gap: 8 }))
  }
  assert.deepEqual(planSuggestionStrip(candidates, null, 560, 8).items, real)
  assert.equal(planSuggestionStrip(candidates, measured, 796, 8).items, candidates)
  assert.equal(planSuggestionStrip(candidates, measured, 836, 8).items, candidates)
})

test('star: append locally only when a real item and a free slot coexist', () => {
  const items = Object.freeze([{ id: 'real', scope: 'workspace' }, { id: 'global', scope: 'global' }])
  const data = { state: 'ok', max: 3, items }
  const feed = { status: 'ready', data, items, offer: null }
  const t = key => key
  const shown = withDockExtra(feed, true, t)
  assert.equal(shown.data, data)
  assert.deepEqual(shown.items.slice(0, -1), items)
  assert.equal(shown.items.at(-1).scope, 'global')
  assert.equal(shown.items.at(-1).projectStar, true)
  assert.equal(withDockExtra(feed, false, t), feed)
  for (const skip of [{ items: [] }, { status: 'loading' }, { data: { ...data, max: 2 } }, { data: { ...data, state: 'disabled' } }]) {
    const input = { ...feed, ...skip }
    assert.equal(withDockExtra(input, true, t), input)
  }
})
