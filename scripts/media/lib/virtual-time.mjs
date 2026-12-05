// Virtual time for frame-exact recording, installed as an init script before any page code.
//
// - Date.now, setTimeout/setInterval and requestAnimationFrame run on a virtual clock that only
//   moves when the recorder calls window.__vt.advance(ms); timers fire in order, and React gets a
//   few real message-channel turns between them to commit and schedule follow-up timers.
// - CSS animations and transitions (document.getAnimations()) are paused and seeked to
//   "virtual now − the virtual time they were first seen", so they play at true speed in the
//   recording no matter how long a screenshot takes.
// - performance.now and the real timers stay available as window.__vt.real for the recorder.
//
// Browser-side input timing (Chrome's own tap / long-press gesture detection) stays real time.

/** Init-script body (runs in the page). */
function installVirtualTime() {
  if (window.__vt) return
  const real = {
    setTimeout: window.setTimeout.bind(window),
    clearTimeout: window.clearTimeout.bind(window),
    setInterval: window.setInterval.bind(window),
    clearInterval: window.clearInterval.bind(window),
    raf: window.requestAnimationFrame.bind(window),
    caf: window.cancelAnimationFrame.bind(window),
    now: Date.now.bind(Date),
  }
  let vnow = real.now()
  let seq = 1
  const timers = new Map()
  const add = (fn, ms, args, repeat) => {
    const id = seq++
    const delay = Math.max(0, Number(ms) || 0)
    timers.set(id, { id, at: vnow + delay, fn, args, repeat: repeat ? Math.max(1, delay) : 0 })
    return id
  }
  window.setTimeout = (fn, ms, ...args) => (typeof fn === 'function' ? add(fn, ms, args, false) : 0)
  window.clearTimeout = (id) => { timers.delete(id) }
  window.setInterval = (fn, ms, ...args) => (typeof fn === 'function' ? add(fn, ms, args, true) : 0)
  window.clearInterval = (id) => { timers.delete(id) }
  window.requestAnimationFrame = fn => add(() => fn(vnow), 16, [], false)
  window.cancelAnimationFrame = (id) => { timers.delete(id) }
  Date.now = () => vnow

  const turn = () => new Promise((resolve) => {
    const channel = new MessageChannel()
    channel.port1.onmessage = () => resolve()
    channel.port2.postMessage(0)
  })
  const flush = async (n = 3) => { for (let i = 0; i < n; i += 1) await turn() }
  const frame = () => new Promise(resolve => real.raf(() => resolve()))

  const starts = new WeakMap()
  function syncAnimations() {
    for (const animation of document.getAnimations()) {
      if (!starts.has(animation)) {
        starts.set(animation, vnow)
        try { animation.pause() } catch { /* ignore */ }
      }
      try { animation.currentTime = vnow - starts.get(animation) } catch { /* ignore */ }
    }
  }

  async function advance(ms) {
    const target = vnow + Math.max(0, ms)
    for (let guard = 0; guard < 10000; guard += 1) {
      await flush()
      let next = null
      for (const timer of timers.values()) {
        if (timer.at > target) continue
        if (!next || timer.at < next.at || (timer.at === next.at && timer.id < next.id)) next = timer
      }
      if (!next) break
      vnow = Math.max(vnow, next.at)
      if (next.repeat) next.at += next.repeat
      else timers.delete(next.id)
      try { next.fn(...next.args) } catch (error) { console.error(error) }
    }
    vnow = target
    await flush()
    syncAnimations()
  }

  /** Let layout, ResizeObserver and React settle on real frames, then re-seek animations. */
  async function settle() {
    for (let i = 0; i < 2; i += 1) {
      await frame()
      await flush()
      syncAnimations()
    }
  }

  window.__vt = { advance, settle, syncAnimations, now: () => vnow, real }
}

export const VIRTUAL_TIME_SCRIPT = `(${installVirtualTime.toString()})();`
