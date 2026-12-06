// GIF 3 — "suggestions stay out of your way" (mouse only, one loop):
//   1. existing conversation (ROW_PAGE row above the composer): click the composer, type
//      TYPING.sendInConversation → the row hides as soon as the draft is non-empty; send → the
//      message appears, the row stays hidden (sentHere).
//   2. sidebar → New conversation: the new-conversation page shows NEW_PAGE (stack).
//   3. type TYPING.newPageDraft → the stack hides. 4. pause.
//   5. sidebar → back to CURRENT_CONVERSATION, shown as at the start (the sent message is not
//      kept, __demo.resetConversation): the Dock mounts again for that session; more than
//      REMOUNT_GRACE_MS (1.5 s) after it unmounted, so its baseline already holds the earlier
//      request id and the row shows again (client/src/dock/Dock.jsx sentRef, visibility.js).
//   6. the pointer starts the opening glide again (sidebar row → composer); the GIF is cut in
//      the middle of the opening and closing glides, so it loops with the pointer moving, no fade.
//
// Uses the shared toolchain (../lib) and shell (../shell, ../dock-demo).

import { buildDemo } from '../lib/build.mjs'
import { demoConfig, loadContent } from '../lib/config.mjs'
import { Recorder } from '../lib/recorder.mjs'
import { demo, rect, SEL } from '../lib/shell-api.mjs'
import { KEYS, MOVE, PAUSE } from '../lib/pacing.mjs'
import { DPR, FPS, FRAMING, MOTION } from '../lib/output.mjs'
import { recordingFontCss } from '../lib/fonts.mjs'

/** Pacing: shared constants (lib/pacing.mjs). */
const T = {
  loopGlide: MOVE.far, // sidebar row → composer, at both ends of the loop
  glide: MOVE.near,
  afterFocus: PAUSE.gap,
  charZh: KEYS.charZh,
  charEn: KEYS.charEn,
  afterTyping: PAUSE.gap,
  afterSend: PAUSE.state,
  toSidebar: MOVE.far,
  onTarget: PAUSE.gap,
  newPage: PAUSE.state,
  draftTyped: PAUSE.state, // step 4: the pause after typing two characters
  backInRow: PAUSE.state,
}

const REMOUNT_GRACE_MS = 1500 // client/src/dock/visibility.js

async function holdUntil(rec, fn, maxMs, arg) {
  let waited = 0
  while (waited < maxMs) {
    if (await rec.page.evaluate(fn, arg)) return waited
    await rec.step()
    waited += rec.dt
  }
  throw new Error(`[${rec.name}] condition not met within ${maxMs}ms: ${fn}`)
}
const dockGone = () => !document.querySelector('.tdx-dock')
const rowShown = () => document.querySelectorAll('.tdx-row [data-chip-index]').length > 0
const stackShown = () => document.querySelectorAll('.tdx-stack-item').length > 0

/** Type `text` one character at a time (insertText: no IME candidate window). */
async function typeText(rec, text, perChar) {
  for (const ch of text) {
    await rec.page.keyboard.insertText(ch)
    await rec.hold(perChar)
  }
}

/** Glide to the centre of `selector` (optionally offset) and return the point. */
async function glideTo(rec, selector, ms, { dx = 0, dy = 0, fx = 0.5 } = {}) {
  const r = await rect(rec.page, selector)
  if (!r) throw new Error(`[${rec.name}] ${selector} not found`)
  const x = Math.round(r.left + r.width * fx + dx)
  const y = Math.round(r.cy + dy)
  await rec.moveTo(x, y, ms)
  return { x, y }
}

/**
 * @param {import('playwright-core').Browser} browser
 * @param {{name:string, lang:'zh'|'en', width?:number, height?:number}} options
 * @returns {Promise<{frames:{buf:Buffer,ms:number}[], keyframes:string[]}>}
 */
export async function recordQuiet(browser, { name, lang, width = FRAMING.quiet.width, height = FRAMING.quiet.height }) {
  const { url } = await buildDemo()
  const content = await loadContent()
  const typing = content.TYPING[lang]
  const title = content.CURRENT_CONVERSATION[lang]
  const perChar = lang === 'zh' || lang === 'ja' ? T.charZh : T.charEn
  const config = await demoConfig({ lang, hover: true, page: 'row' })
  const rec = new Recorder(browser, { name, width, height, ...MOTION, fps: FPS.quiet, dpr: DPR, clip: FRAMING.quiet.clip, extraCss: recordingFontCss(), hover: true, label: config.labels?.mouse ?? null })
  const keyframes = []
  let n = 0
  const kf = async (what) => { n += 1; keyframes.push(await rec.keyframe(`${String(n).padStart(2, '0')}-${what}`)) }
  const check = async (cond, message) => { if (!cond) throw new Error(`[${name}] ${message}`) }

  await rec.open(url, config)
  await check(await rec.page.evaluate(rowShown), 'row not shown at start')

  // Seamless loop: the take starts with the pointer on the sidebar row of this conversation and
  // gliding to the composer (G1); it ends back on that row after the switch, starting the same
  // glide again (G2). The GIF is cut from the middle of G1 to the middle of G2, so the last frame
  // runs straight into the first one, pointer in full motion, with no fade.
  const at = async (selector, fx) => {
    const r = await rect(rec.page, selector)
    if (!r) throw new Error(`[${name}] ${selector} not found`)
    return { x: Math.round(r.left + r.width * fx), y: Math.round(r.cy) }
  }
  const rowPt = await at(SEL.sessionRow(title), 0.8)
  // Into the composer near its left edge: the straight path from the sidebar then passes left of
  // the suggestion row instead of hovering (and expanding) its chips on the way.
  const input = await rect(rec.page, SEL.composerInput)
  const inputPt = { x: Math.round(input.left + 14), y: Math.round(input.cy) }
  await rec.mouseAt(rowPt.x, rowPt.y)
  const g1 = rec.frames.length
  await rec.moveTo(inputPt.x, inputPt.y, T.loopGlide)
  const g1n = rec.frames.length - g1
  await kf('conversation-with-row')

  // ---- 1. type in the conversation: the row hides; send: it stays hidden ----
  await rec.click()
  await rec.hold(T.afterFocus)
  const first = [...typing.sendInConversation][0]
  await rec.page.keyboard.insertText(first)
  await rec.hold(perChar)
  await holdUntil(rec, dockGone, 300)
  await typeText(rec, typing.sendInConversation.slice(first.length), perChar)
  await rec.hold(T.afterTyping)
  await check(await rec.page.evaluate(dockGone), 'row visible while typing')
  await kf('typing-row-hidden')

  await glideTo(rec, SEL.send, T.glide)
  await rec.click()
  await check((await demo.draft(rec.page)) === '', 'send did not clear the draft')
  await rec.hold(T.afterSend)
  await check(await rec.page.evaluate(dockGone), 'row came back after sending')
  await kf('sent-row-stays-hidden')
  const leftRowAt = await rec.now()

  // ---- 2. new conversation: the stack shows ----
  await glideTo(rec, SEL.newSession, T.toSidebar, { fx: 0.42 })
  await rec.hold(T.onTarget)
  await kf('pointer-on-new-conversation')
  await rec.click()
  await holdUntil(rec, stackShown, 600)
  await rec.hold(T.newPage)
  await check((await demo.page(rec.page)) === 'new', 'not on the new-conversation page')
  await kf('new-page-suggestions')

  // ---- 3. two characters: the stack hides. 4. pause ----
  await glideTo(rec, SEL.composerInput, T.glide, { fx: 0.5 })
  await rec.click()
  await rec.hold(T.afterFocus)
  await typeText(rec, typing.newPageDraft, perChar * 2)
  await holdUntil(rec, dockGone, 300)
  await rec.hold(T.draftTyped)
  await kf('draft-hides-suggestions')

  // ---- 5. back to the conversation: the row shows again ----
  await rec.moveTo(rowPt.x, rowPt.y, T.toSidebar)
  await rec.hold(T.onTarget)
  await kf('pointer-on-conversation')
  const away = (await rec.now()) - leftRowAt
  await check(away > REMOUNT_GRACE_MS, `returned after ${away} ms, within the ${REMOUNT_GRACE_MS} ms remount grace`)
  // The conversation comes back exactly as the GIF opened (the message sent in step 1 is not
  // shown), so the take reads as one loop; reset while the new-conversation page is on screen.
  await rec.page.evaluate(() => window.__demo.resetConversation())
  await rec.click()
  await holdUntil(rec, rowShown, 600)
  await rec.hold(T.backInRow) // the pause of the loop: the row has grown back
  await check((await demo.page(rec.page)) === 'row', 'not back in the conversation')
  await kf('row-back-after-switch')

  // ---- 6. the same glide as at the start (G2); the loop is cut in its middle ----
  const g2 = rec.frames.length
  await rec.moveTo(inputPt.x, inputPt.y, T.loopGlide)
  const g2n = rec.frames.length - g2
  await check(g1n === g2n && g1n >= 4, `loop glides differ (${g1n} / ${g2n} frames)`)
  const cut1 = g1 + Math.floor(g1n / 2)
  const cut2 = g2 + Math.floor(g2n / 2)

  const frames = rec.frames.slice(cut1, cut2)
  await rec.close()
  return { frames, keyframes, awayMs: away }
}
