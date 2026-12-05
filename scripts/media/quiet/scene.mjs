// GIF 3 — "suggestions stay out of your way" (mouse only, one loop):
//   1. existing conversation (ROW_PAGE row above the composer): click the composer, type
//      TYPING.sendInConversation → the row hides as soon as the draft is non-empty; send → the
//      message appears (plus a "working" indicator), the row stays hidden (sentHere).
//   2. sidebar → New conversation: the new-conversation page shows NEW_PAGE (stack).
//   3. type TYPING.newPageDraft → the stack hides. 4. pause.
//   5. sidebar → back to CURRENT_CONVERSATION: the Dock mounts again for that session; more than
//      REMOUNT_GRACE_MS (1.5 s) after it unmounted, so its baseline already holds the earlier
//      request id and the row shows again (client/src/dock/Dock.jsx sentRef, visibility.js).
//   6. the pointer returns to where it started; render.mjs cross-fades into the first frame.
//
// Uses the shared toolchain (../lib) and shell (../shell, ../dock-demo) unchanged. The only
// addition is a text-free "assistant is working" indicator (three pulsing dots) appended to the
// shell's message column from here — content.js has no assistant reply copy for GIF 3.

import { buildDemo } from '../lib/build.mjs'
import { demoConfig, loadContent } from '../lib/config.mjs'
import { Recorder } from '../lib/recorder.mjs'
import { demo, rect, SEL } from '../lib/shell-api.mjs'
import { KEYS, MOVE, PAUSE } from '../lib/pacing.mjs'
import { DPR, FRAMING } from '../lib/output.mjs'
import { recordingFontCss } from '../lib/fonts.mjs'

/** Pacing: shared constants (lib/pacing.mjs). */
const T = {
  intro: PAUSE.state,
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
  backHome: MOVE.far,
  tail: PAUSE.gap,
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

/** Three pulsing dots after the last message: the assistant has started on the reply. */
function addWorkingIndicator() {
  if (!document.getElementById('quiet-pending-style')) {
    const style = document.createElement('style')
    style.id = 'quiet-pending-style'
    style.textContent = `
      .quiet-pending { display: flex; gap: 6px; align-items: center; height: 24px; }
      .quiet-pending i { width: 7px; height: 7px; border-radius: 50%; background: var(--dsw-alias-label-tertiary, #9a9ca5);
        animation: quiet-pulse 1.2s ease-in-out infinite; }
      .quiet-pending i:nth-child(2) { animation-delay: 0.2s; }
      .quiet-pending i:nth-child(3) { animation-delay: 0.4s; }
      @keyframes quiet-pulse { 0%, 80%, 100% { opacity: 0.25; transform: scale(0.85); } 40% { opacity: 1; transform: scale(1); } }`
    document.head.appendChild(style)
  }
  const column = document.querySelector('[data-shell-region="messages"]')
  if (!column || column.querySelector('.quiet-pending')) return
  const el = document.createElement('div')
  el.className = 'sh-assistant quiet-pending'
  el.innerHTML = '<i></i><i></i><i></i>'
  column.appendChild(el)
  const scroller = document.querySelector('.sh-scroll-body')
  if (scroller) scroller.scrollTop = scroller.scrollHeight
}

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
  const perChar = lang === 'zh' ? T.charZh : T.charEn
  const config = await demoConfig({ lang, hover: true, page: 'row' })
  const rec = new Recorder(browser, { name, width, height, dpr: DPR, clip: FRAMING.quiet.clip, extraCss: recordingFontCss(), hover: true, label: config.labels?.mouse ?? null })
  const keyframes = []
  let n = 0
  const kf = async (what) => { n += 1; keyframes.push(await rec.keyframe(`${String(n).padStart(2, '0')}-${what}`)) }
  const check = async (cond, message) => { if (!cond) throw new Error(`[${name}] ${message}`) }

  await rec.open(url, config)
  await check(await rec.page.evaluate(rowShown), 'row not shown at start')

  // Resting spot: over the transcript, above the composer's left third (clear of the chips).
  const card = await rect(rec.page, SEL.composerCard)
  const rest = { x: Math.round(card.left + card.width * 0.42), y: Math.round(card.top - 150) }
  await rec.mouseAt(rest.x, rest.y)
  await rec.hold(T.intro)
  await kf('conversation-with-row')

  // ---- 1. type in the conversation: the row hides; send: it stays hidden ----
  await glideTo(rec, SEL.composerInput, T.glide, { fx: 0.62 })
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
  await rec.page.evaluate(addWorkingIndicator)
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
  await glideTo(rec, SEL.sessionRow(title), T.toSidebar, { fx: 0.8 })
  await rec.hold(T.onTarget)
  await kf('pointer-on-conversation')
  const away = (await rec.now()) - leftRowAt
  await check(away > REMOUNT_GRACE_MS, `returned after ${away} ms, within the ${REMOUNT_GRACE_MS} ms remount grace`)
  await rec.click()
  await holdUntil(rec, rowShown, 600)
  await rec.page.evaluate(addWorkingIndicator) // the reply is still being written
  await rec.hold(T.backInRow)
  await check((await demo.page(rec.page)) === 'row', 'not back in the conversation')
  await kf('row-back-after-switch')

  // ---- 6. pointer home for the loop ----
  await rec.moveTo(rest.x, rest.y, T.backHome)
  await rec.hold(T.tail)
  await kf('loop-end')

  const frames = rec.frames
  await rec.close()
  return { frames, keyframes, awayMs: away }
}
