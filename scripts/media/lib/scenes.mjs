// GIF 1 (new-conversation page, StackList) and GIF 2 (existing conversation, RowStrip):
// a mouse pass then a touch pass, each: default → details of item 1 → use item 1 (fills the
// composer, the dock hides) → clear the draft (the dock comes back).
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
  afterFill: PAUSE.state * SHORT,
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
function tipAnchor(page, itemSel, kind) {
  return page.evaluate(({ itemSel, kind }) => {
    for (const item of document.querySelectorAll(itemSel)) {
      const box = item.getBoundingClientRect()
      for (const el of item.querySelectorAll(`[data-tip="${kind}"]`)) {
        const r = el.getBoundingClientRect()
        const x = Math.round(r.left + r.width / 2), y = Math.round(r.top + r.height / 2)
        if (r.width > 0 && r.right <= box.right && item.contains(document.elementFromPoint(x, y))) return { x, y }
      }
    }
    return null
}, { itemSel, kind }).then((p) => { if (!p) throw new Error(`no visible [data-tip=${kind}]`); return p })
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
 * @param {{name:string, lang:'zh'|'en', layout:'stack'|'row', width?:number, height?:number}} options
 * @returns {Promise<{buf:Buffer, ms:number}[]>}
 */
export async function recordSuggestions(browser, { name, lang, layout }) {
  const frame = FRAMING[layout === 'stack' ? 'new' : 'row']
  const { width, height, clip } = frame
  const { url } = await buildDemo()
  const page = layout === 'stack' ? 'new' : 'row'
  const itemSel = layout === 'stack' ? SEL.stackItem : SEL.chip
  // Point on item 1's body: towards its start (a row chip grows to the right from a fixed left edge).
  const fraction = layout === 'stack' ? 0.3 : 0.2
  const frames = []
  let n = 0
  const keyframes = []

  // ---------- mouse pass ----------
  {
    const config = await demoConfig({ lang, hover: true, page })
    const rec = new Recorder(browser, { name, width, height, ...MOTION, fps: FPS[layout === 'stack' ? 'new' : 'row'], dpr: DPR, clip, extraCss: recordingFontCss(), hover: true, label: config.labels?.mouse ?? null })
    const kf = async (what) => { n += 1; keyframes.push(await rec.keyframe(`${String(n).padStart(2, '0')}-${what}`)) }
    await rec.open(url, config)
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

    // GIF 1: the inline link's own tip first (the detail card stays shut while it shows).
    if (layout === 'stack') {
      const link = await tipAnchor(rec.page, itemSel, 'link')
      await rec.moveTo(link.x, link.y, T.glide)
      await holdUntil(rec, tipVisible, 1200)
      await rec.hold(T.tipRead / 2)
      await assertCardInside(rec, SEL.tip)
      await kf('hover-link-tip')
      await rec.hold(T.tipRead / 2)
    }

    const target = await bodyPoint(rec.page, itemSel, 0, fraction)
    await rec.moveTo(target.x, target.y, layout === 'stack' ? T.hop : T.glide)
    if (layout === 'row') {
      await rec.hold(rec.dt * 3)
      await kf('hover-expanded')
    }
    await holdUntil(rec, cardVisible, 1500)
    await rec.hold(T.readCard / 2)
    await assertCardInside(rec)
    await kf('hover-card')
    await rec.hold(T.readCard / 2)

    // GIF 2: the × tip ("Skip"), then back onto the chip to use it.
    if (layout === 'row') {
      const skip = await tipAnchor(rec.page, itemSel, 'skip')
      await rec.moveTo(skip.x, skip.y, T.hop)
      await holdUntil(rec, tipVisible, 1200)
      await rec.hold(T.tipRead / 2)
      await assertCardInside(rec, SEL.tip)
      await kf('hover-skip-tip')
      await rec.hold(T.tipRead / 2)
      const back = await bodyPoint(rec.page, itemSel, 0, fraction)
      await rec.moveTo(back.x, back.y, T.hop)
    }

    // Click where the pointer rests (re-measured: a row chip may have grown under it).
    await rec.click()
    await holdUntil(rec, dockGone, 600)
    await rec.hold(T.afterFill)
    if ((await demo.draft(rec.page)) === '') throw new Error(`[${name}] click did not fill the composer`)
    await kf('filled')

    // Out of the way for the keyboard part: onto the composer's toolbar row (the dock never
    // covers the composer, wherever the layout moves it).
    const card = await rect(rec.page, SEL.composerCard)
    await rec.moveTo(Math.round(card.left + card.width * 0.6), Math.round(card.bottom - 22), T.away)
    await clearDraft(rec, kf)
    await kf('restored')
    frames.push(...rec.frames)
    await rec.close()
  }

  // ---------- touch pass ----------
  {
    const config = await demoConfig({ lang, hover: false, page })
    const rec = new Recorder(browser, { name, width, height, ...MOTION, fps: FPS[layout === 'stack' ? 'new' : 'row'], dpr: DPR, clip, extraCss: recordingFontCss(), hover: false, label: config.labels?.touch ?? null })
    const kf = async (what) => { n += 1; keyframes.push(await rec.keyframe(`${String(n).padStart(2, '0')}-touch-${what}`)) }
    await rec.open(url, config)
    await rec.hold(T.touchIntro)
    await kf('default')

    // Long press: details (and, in the row, the chip at full width); nothing is filled.
    const target = await bodyPoint(rec.page, itemSel, 0, fraction)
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
    await kf('card-after-release')

    // Tap: fills the composer.
    const tapAt = await bodyPoint(rec.page, itemSel, 0, fraction)
    await rec.tap(tapAt.x, tapAt.y)
    await holdUntil(rec, dockGone, 600)
    await rec.hold(T.fingerLinger)
    rec.finger(null)
    await rec.hold(T.afterFill)
    if ((await demo.draft(rec.page)) === '') throw new Error(`[${name}] tap did not fill the composer`)
    await kf('tap-filled')

    await clearDraft(rec, kf)
    await kf('restored')
    frames.push(...rec.frames)
    await rec.close()
  }
  return { frames, keyframes }
}
