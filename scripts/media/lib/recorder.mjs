// Frame recorder: one Chromium page on virtual time (virtual-time.mjs), real Playwright mouse /
// keyboard input and CDP touch input, the pointer overlay (overlay.mjs), and frame capture with
// exact per-frame durations. Identical consecutive frames are merged into one longer frame.
//
// Usage (see scenes.mjs):
//   const browser = await launchBrowser()
//   const rec = new Recorder(browser, { name: 'suggestions-new-zh', width: 960, height: 600, hover: true })
//   await rec.open(url, config)            // page with window.__DEMO_CONFIG__ = config
//   await rec.hold(1000); await rec.moveTo(x, y, 600); await rec.click(); …
//   await rec.keyframe('02-hover-card')    // last frame → /tmp/td-media/keyframes/<name>/02-hover-card.png
//   rec.frames                              // [{ buf: Buffer(png), ms }]
//   await rec.close()

import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { chromiumPath, KEYFRAME_DIR } from './paths.mjs'
import { OVERLAY_SCRIPT } from './overlay.mjs'
import { VIRTUAL_TIME_SCRIPT } from './virtual-time.mjs'

/** One browser for the whole run (2-core machine: never more than one). */
export function launchBrowser() {
  return chromium.launch({
    executablePath: chromiumPath(),
    headless: true,
    args: ['--hide-scrollbars', '--font-render-hinting=none', '--disable-lcd-text', '--force-color-profile=srgb'],
  })
}

const easeInOut = t => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2)
const RIPPLE_MS = 450
/** Virtual time run after a page opens, before the first captured frame. */
const WARMUP_MS = 600

export class Recorder {
  /**
   * @param {import('playwright-core').Browser} browser
   * @param {{name:string, width?:number, height?:number, hover?:boolean, fps?:number, label?:string|null}} options
   *   hover: true = mouse pass (fine hover pointer); false = touch pass (hasTouch context, CDP touch).
   */
  constructor(browser, { name, width = 960, height = 600, hover = true, fps = 25, label = null, dpr = 1, extraCss = '', clip = null }) {
    this.dpr = dpr
    /** Filmed part of the viewport (CSS px), or null for all of it. */
    this.clip = clip
    this.extraCss = extraCss
    this.browser = browser
    this.name = name
    this.width = width
    this.height = height
    this.hover = hover
    this.dt = 1000 / fps
    this.label = label
    this.frames = []
    this.pointer = null // {kind, x, y, pressed, rippleAt}
    this.keys = null
    this.keysAt = null
  }

  async open(url, config) {
    this.context = await this.browser.newContext({
      viewport: { width: this.width, height: this.height },
      deviceScaleFactor: this.dpr,
      hasTouch: !this.hover,
      colorScheme: 'light',
      reducedMotion: 'no-preference',
      locale: config.lang === 'zh' ? 'zh-CN' : 'en-US',
    })
    this.page = await this.context.newPage()
    await this.page.addInitScript(VIRTUAL_TIME_SCRIPT)
    await this.page.addInitScript(OVERLAY_SCRIPT)
    await this.page.addInitScript(`window.__DEMO_CONFIG__ = ${JSON.stringify(config)};`)
    this.page.on('pageerror', error => console.error(`[${this.name}] page error:`, error))
    this.page.on('console', (msg) => { if (msg.type() === 'error' || msg.type() === 'warning') console.error(`[${this.name}] console.${msg.type()}:`, msg.text()) })
    await this.page.goto(url)
    if (this.clip) {
      // The corner label sits in the filmed frame's corner, not the viewport's.
      const { x, y, width } = this.clip
      await this.page.addStyleTag({ content: `#__media_overlay .mo-label { top: ${y + 12}px; right: ${this.width - x - width + 14}px; }` })
    }
    if (this.extraCss) {
      await this.page.addStyleTag({ content: this.extraCss })
      await this.page.evaluate(async () => { document.body.offsetHeight; await document.fonts.ready })
    }
    await this.page.waitForFunction(() => window.__demo?.ready === true)
    if (!this.hover) this.cdp = await this.context.newCDPSession(this.page)
    await this.page.evaluate(() => window.__vt.settle())
    // Let mount-time motion finish before the first captured frame: the dock grows in when it
    // mounts (presence 'enter', 180 ms), which would otherwise show as a one-frame flash of an
    // empty dock wherever a pass starts (mouse → touch, and the loop back to the start).
    await this.warmup(WARMUP_MS)
    await this.overlay()
  }

  /** Advance virtual time frame by frame without capturing. */
  async warmup(ms) {
    for (let left = ms; left > 0.5; left -= this.dt) {
      await this.page.evaluate(n => window.__vt.advance(n), Math.min(this.dt, left))
      await this.page.evaluate(() => window.__vt.settle())
    }
  }

  /** Virtual now (ms) in the page. */
  now() { return this.page.evaluate(() => window.__vt.now()) }

  async overlay() {
    const p = this.pointer
    let pointer = null
    if (p) {
      const now = p.rippleAt === undefined ? 0 : await this.now()
      const ripple = p.rippleAt === undefined ? undefined : Math.min(1, (now - p.rippleAt) / RIPPLE_MS)
      pointer = { kind: p.kind, x: p.x, y: p.y, pressed: !!p.pressed, ripple }
    }
    await this.page.evaluate(state => window.__overlay.set(state), { pointer, label: this.label, keys: this.keys, keysAt: this.keysAt })
  }

  /** Advance virtual time by one frame (or `ms`) and capture it. */
  async step(ms = this.dt) {
    await this.page.evaluate(n => window.__vt.advance(n), ms)
    await this.page.evaluate(() => window.__vt.settle())
    await this.overlay()
    const buf = await this.page.screenshot({ type: 'png', caret: 'hide', animations: 'allow', ...(this.clip ? { clip: this.clip } : {}) })
    const last = this.frames[this.frames.length - 1]
    if (last && last.buf.equals(buf)) last.ms += ms
    else this.frames.push({ buf, ms })
  }

  /** Let `ms` of virtual time pass, frame by frame. */
  async hold(ms) {
    let left = ms
    while (left > 0.5) {
      const d = Math.min(this.dt, left)
      await this.step(d)
      left -= d
    }
  }

  /** Last captured frame → keyframes/<name>/<file>.png */
  async keyframe(file) {
    const dir = join(KEYFRAME_DIR, this.name)
    await mkdir(dir, { recursive: true })
    const last = this.frames[this.frames.length - 1]
    const path = join(dir, `${file}.png`)
    await writeFile(path, last.buf)
    return path
  }

  // ---------- mouse ----------

  async mouseAt(x, y) {
    this.pointer = { kind: 'mouse', x, y }
    await this.page.mouse.move(x, y)
  }

  /** Glide the mouse to (x, y) over `ms`, eased, one real move event per frame. */
  async moveTo(x, y, ms = 600) {
    if (!this.pointer) await this.mouseAt(x, y)
    const from = { x: this.pointer.x, y: this.pointer.y }
    const n = Math.max(1, Math.round(ms / this.dt))
    for (let i = 1; i <= n; i += 1) {
      const k = easeInOut(i / n)
      const px = from.x + (x - from.x) * k
      const py = from.y + (y - from.y) * k
      this.pointer = { kind: 'mouse', x: px, y: py }
      await this.page.mouse.move(px, py)
      await this.step(ms / n)
    }
  }

  async click(pressMs = 100) {
    this.pointer.pressed = true
    await this.page.mouse.down()
    await this.step(pressMs)
    this.pointer.pressed = false
    await this.page.mouse.up()
    await this.step()
  }

  // ---------- touch (CDP Input.dispatchTouchEvent → pointerType 'touch') ----------

  async touchDown(x, y) {
    this.pointer = { kind: 'finger', x, y, pressed: true, rippleAt: await this.now() }
    await this.cdp.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x, y, id: 1, radiusX: 8, radiusY: 8, force: 1 }],
    })
  }

  async touchUp() {
    await this.cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    if (this.pointer) this.pointer.pressed = false
  }

  /** Short tap: down, one frame, up. */
  async tap(x, y) {
    await this.touchDown(x, y)
    await this.step(80)
    await this.touchUp()
    await this.step()
  }

  /** Finger dot shown resting (not touching), or hidden with null. */
  finger(x, y) { this.pointer = x === null ? null : { kind: 'finger', x, y, pressed: false } }

  // ---------- keyboard ----------

  /**
   * Press a key combination and show keycaps above (x, y) for `showMs`.
   * @param {string} combo - Playwright key, e.g. 'Control+A'.
   * @param {string[]} caps - keycap labels.
   */
  async key(combo, caps, at, showMs = 600) {
    this.keys = caps
    this.keysAt = at
    await this.page.keyboard.press(combo)
    await this.hold(showMs)
    this.keys = null
  }

  async evaluate(fn, arg) { return this.page.evaluate(fn, arg) }

  async close() {
    await this.context?.close()
  }
}
