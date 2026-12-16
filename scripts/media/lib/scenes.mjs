// GIF 1 (new-conversation page, StackList) and GIF 2 (existing conversation, RowStrip):
//   mouse pass: hover an entry until its detail card opens → click an entry (the prompt fills the
//               composer, the dock hides; the filled prompt stays readable) → clear the draft
//               (the dock comes back; shown once per GIF, it is a product feature).
//     GIF 1: the discovery (last entry): its card, then click it.
//     GIF 2: chip 1, the discovery pushed from another workspace (card with "do it in <X>" /
//            "this conversation"), then straight on to chip 2 and click it (using a pushed item
//            opens another workspace, which the demo page has not got).
//   touch pass (short): long press shows the card, the finger lifts, the card stays; a tap
//               beside the dock closes it again for the loop.
// Which entry does what: PLAN below.
// Every position is measured from the DOM (shell-api.mjs); every text comes from content.js.

import { buildDemo } from './build.mjs'
import { demoConfig } from './config.mjs'
import { Recorder } from './recorder.mjs'
import { bodyPoint, demo, rect, SEL } from './shell-api.mjs'
import { KEYS, MOVE, PAUSE } from './pacing.mjs'
import { DPR, FPS, FRAMING, MOTION } from './output.mjs'
import { recordingFontCss } from './fonts.mjs'

/** GIF 1 and 2 run longest: their pauses are 20% shorter than the shared ones. */
const SHORT = 0.8

/** Pacing: shared constants (pacing.mjs). Hover / long-press delays come from the plugin code. */
const T = {
  enter: MOVE.near, // pointer entering the frame at the start of the mouse pass
  glide: MOVE.near,
  readCard: PAUSE.readCard * SHORT,
  afterFill: 1800, // the filled prompt stays long enough to read (visual review, 2026-12-16)
  away: MOVE.near,
  firstPresses: 1,
  firstPressGap: KEYS.firstPressGap,
  repeatMs: KEYS.repeatMs,
  restored: PAUSE.state * SHORT,
  touchIntro: PAUSE.state * SHORT,
  afterLongPress: PAUSE.gap * SHORT, // finger still down once the card is open
  afterLift: PAUSE.state * SHORT,
  fingerLinger: PAUSE.gap * SHORT,
  gap: PAUSE.gap * SHORT,
  hop: MOVE.hop, // short pointer move between neighbours (link → body, body → ×)
  tipRead: PAUSE.tipRead * SHORT,
}

/** Entry indices per layout: hovered by the mouse (card), clicked by the mouse, used by touch. */
const PLAN = {
  stack: { hover: 2, click: 2, touch: 0 },
  row: { hover: 0, click: 1, touch: 1 },
}

/** Wait (frame by frame) until `fn` is true in the page, up to `maxMs` of virtual time. */
async function holdUntil(rec, fn, maxMs, arg) {
  let waited = 0
  while (waited < maxMs) {
    if (await rec.page.evaluate(fn, arg)) return waited
    await rec.step()
    waited += rec.dt
  }
  throw new Error(`[${rec.name}] condition not met within ${maxMs}ms: ${fn}`)
}
const cardVisible = () => {
  const card = document.querySelector('.tdx-card:not(.tdx-tip)')
  if (!card) return false
  const s = getComputedStyle(card)
  return s.visibility !== 'hidden' && Number(s.opacity) > 0.99
}
const dockGone = () => !document.querySelector('.tdx-dock')
const dockBack = () => !!document.querySelector('.tdx-dock .tdx-item')
const tipVisible = () => {
  const tip = document.querySelector('.tdx-tip')
  if (!tip) return false
  const s = getComputedStyle(tip)
  return s.visibility !== 'hidden' && Number(s.opacity) > 0.99
}
/** Centre of the first visible [data-tip=<kind>] (inline link or ×), item 1 first; an inline link
 * cut off by the title's ellipsis is skipped. */
function tipAnchor(page, itemSel, kind, only = null) {
  return page.evaluate(({ itemSel, kind, only }) => {
    for (const [index, item] of document.querySelectorAll(itemSel).entries()) {
      if (only !== null && index !== only) continue
      const box = item.getBoundingClientRect()
      for (const el of item.querySelectorAll(`[data-tip="${kind}"]`)) {
        const r = el.getBoundingClientRect()
        const x = Math.round(r.left + r.width / 2), y = Math.round(r.top + r.height / 2)
        if (r.width > 0 && r.right <= box.right && item.contains(document.elementFromPoint(x, y))) return { x, y }
      }
    }
    return null
}, { itemSel, kind, only }).then((p) => { if (!p) throw new Error(`no visible [data-tip=${kind}]`); return p })
}

/** Check that a keyframe's card is fully inside the viewport. */
async function assertCardInside(rec, selector = SEL.card) {
  const card = await rect(rec.page, selector)
  if (!card) throw new Error(`[${rec.name}] no detail card`)
  const f = rec.clip ?? { x: 0, y: 0, width: rec.width, height: rec.height }
  if (card.left < f.x || card.top < f.y || card.right > f.x + f.width || card.bottom > f.y + f.height) {
    throw new Error(`[${rec.name}] detail card clipped: ${JSON.stringify(card)}`)
  }
}

/**
 * Clear the draft with real Backspace presses, character by character, from the end (no keycaps
 * drawn). The dock comes back on its own once the draft is empty (dockMode).
 */
async function clearDraft(rec, kf) {
  await demo.focusInput(rec.page)
  await rec.page.keyboard.press('Control+End')
  const chars = async () => Array.from(await demo.draft(rec.page)).length
  const total = await chars()
  if (total === 0) throw new Error(`[${rec.name}] nothing to clear`)
  // Single presses first.
  for (let i = 0; i < T.firstPresses && (await chars()) > 0; i += 1) {
    await rec.page.keyboard.press('Backspace')
    await rec.hold(T.firstPressGap)
  }
  // Auto-repeat: the same number of presses per frame until empty.
  const frames = Math.max(1, Math.round(T.repeatMs / rec.dt))
  const perFrame = Math.max(1, Math.ceil((await chars()) / frames))
  let keyframed = false
  const half = Math.floor(total / 2)
  for (let guard = 0; (await chars()) > 0; guard += 1) {
    if (guard > 2000) throw new Error(`[${rec.name}] draft did not clear`)
    for (let k = 0; k < perFrame; k += 1) await rec.page.keyboard.press('Backspace')
    await rec.step()
    if (!keyframed && (await chars()) <= half && (await chars()) > 0) { keyframed = true; await kf('deleting') }
  }
  await holdUntil(rec, dockBack, 1000)
  await rec.hold(T.restored)
}

/**
 * Record one GIF's frames.
 * @param {import('playwright-core').Browser} browser
 * @param {{name:string, lang:string, layout:'stack'|'row'}} options
 * @returns {Promise<{frames:{buf:Buffer, ms:number}[], keyframes:string[]}>}
 */
export async function recordSuggestions(browser, { name, lang, layout }) {
  const frame = FRAMING[layout === 'stack' ? 'new' : 'row']
  const { width, height, clip } = frame
  const { url } = await buildDemo()
  const page = layout === 'stack' ? 'new' : 'row'
  const itemSel = layout === 'stack' ? SEL.stackItem : SEL.chip
  // Point on an entry's body: towards its start (a row chip grows to the right from a fixed left edge).
  const fraction = layout === 'stack' ? 0.3 : 0.2
  const plan = PLAN[layout]
  const frames = []
  let n = 0
  const keyframes = []
  const fps = FPS[layout === 'stack' ? 'new' : 'row']

  // ---------- mouse pass ----------
  {
    const config = await demoConfig({ lang, hover: true, page })
    const rec = new Recorder(browser, { name, width, height, ...MOTION, fps, dpr: DPR, clip, extraCss: recordingFontCss(), hover: true, label: config.labels?.mouse ?? null })
    const kf = async (what) => { n += 1; keyframes.push(await rec.keyframe(`${String(n).padStart(2, '0')}-${what}`)) }
    await rec.open(url, config)
    if (page === 'row') await rec.page.evaluate(() => window.__demo.alignTranscript())
    const item = await rect(rec.page, itemSel, 0)
    // Resting spot above item 1 (stack: towards its right end, beside the headline; row: above
    // chip 1, over the transcript), so the approach crosses no other entry.
    const rest = layout === 'stack'
      ? { x: Math.round(item.right - 60), y: Math.round(item.top - 90) }
      : { x: Math.round(item.left + item.width * fraction), y: Math.round(item.top - 110) }
    const restClear = await rec.page.evaluate(({ x, y }) => {
      const hit = document.elementFromPoint(x, y)
      return !!hit && !hit.closest('.tdx-dock, .tdx-card') && getComputedStyle(hit).cursor !== 'pointer'
    }, rest)
    if (!restClear) throw new Error(`[${name}] resting point ${JSON.stringify(rest)} is on an interactive element`)
    // The pointer enters from the frame's right edge already moving, through the resting spot,
    // so the loop (touch pass → mouse pass) never shows a pointer standing still at the cut.
    const f = rec.clip ?? { x: 0, y: 0, width: rec.width, height: rec.height }
    await rec.mouseAt(f.x + f.width + 24, rest.y)
    await rec.moveTo(rest.x, rest.y, T.enter, { ease: 'out' })
    await kf('default')

    // Hover: the detail card.
    const target = await bodyPoint(rec.page, itemSel, plan.hover, fraction)
    await rec.moveTo(target.x, target.y, T.glide)
    if (layout === 'row') {
      await rec.hold(rec.dt * 3)
      await kf('hover-expanded')
    }
    await holdUntil(rec, cardVisible, 1500)
    await rec.hold(T.readCard / 2)
    await assertCardInside(rec)
    await kf('hover-card')
    await rec.hold(T.readCard / 2)

    // GIF 2: straight on to the next chip and click it on arrival.
    if (plan.click !== plan.hover) {
      const next = await bodyPoint(rec.page, itemSel, plan.click, fraction)
      await rec.moveTo(next.x, next.y, T.hop)
    }
    // Click where the pointer rests.
    await rec.click()
    await holdUntil(rec, dockGone, 600)
    if ((await demo.draft(rec.page)) === '') throw new Error(`[${name}] click did not fill the composer`)
    await rec.hold(T.afterFill / 2)
    await kf('filled')
    await rec.hold(T.afterFill / 2)

    // Out of the way for the keyboard part: onto the composer's toolbar row (the dock never
    // covers the composer, wherever the layout moves it).
    const card = await rect(rec.page, SEL.composerCard)
    await rec.moveTo(Math.round(card.left + card.width * 0.6), Math.round(card.bottom - 22), T.away)
    await clearDraft(rec, kf)
    await kf('restored')
    frames.push(...rec.frames)
    await rec.close()
  }

  // ---------- touch pass (short: long press only) ----------
  {
    const config = await demoConfig({ lang, hover: false, page })
    const rec = new Recorder(browser, { name, width, height, ...MOTION, fps, dpr: DPR, clip, extraCss: recordingFontCss(), hover: false, label: config.labels?.touch ?? null })
    const kf = async (what) => { n += 1; keyframes.push(await rec.keyframe(`${String(n).padStart(2, '0')}-touch-${what}`)) }
    await rec.open(url, config)
    if (page === 'row') await rec.page.evaluate(() => window.__demo.alignTranscript())
    await rec.hold(T.gap)

    // Long press: details (and, in the row, the chip at full width); nothing is filled.
    const target = await bodyPoint(rec.page, itemSel, plan.touch, fraction)
    await rec.touchDown(target.x, target.y)
    await holdUntil(rec, cardVisible, 1200)
    await rec.hold(T.afterLongPress)
    await assertCardInside(rec)
    await kf('long-press-card')
    await rec.touchUp()
    await rec.hold(T.fingerLinger)
    rec.finger(null)
    await rec.hold(T.afterLift)
    if ((await demo.draft(rec.page)) !== '') throw new Error(`[${name}] long press filled the composer`)
    if (!(await rec.page.evaluate(cardVisible))) throw new Error(`[${name}] card closed after the long press`)
    await rec.hold(T.readCard / 2)
    await kf('card-after-release')

    // A tap beside the dock (on the page, not on an entry or the card) closes the card, so the
    // loop goes back to the plain state the mouse pass opens on.
    const item = await rect(rec.page, itemSel, 0)
    const spot = await rec.page.evaluate(({ x, y }) => {
      for (let dy = 0; dy < 200; dy += 10) {
        const hit = document.elementFromPoint(x, y - dy)
        if (hit && !hit.closest('.tdx-dock, .tdx-card, [data-composer-card], button, a')) return { x, y: y - dy }
      }
      return null
    }, { x: Math.round(f0(item).x), y: Math.round(item.top - 60) })
    if (spot) {
      await rec.tap(spot.x, spot.y)
      await rec.hold(T.fingerLinger)
      rec.finger(null)
      try { await holdUntil(rec, () => !document.querySelector('.tdx-card:not(.tdx-tip)'), 800) } catch {}
    }
    await rec.hold(T.gap)
    frames.push(...rec.frames)
    await rec.close()
  }
  return { frames, keyframes }
}

/** A point towards the right of an entry box (clear of the row's chips and of the card's left side). */
function f0(r) { return { x: r.left + r.width * 0.85 } }
