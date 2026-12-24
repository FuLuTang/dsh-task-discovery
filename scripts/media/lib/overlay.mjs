// Recording overlay, installed as an init script: a mouse arrow or a finger dot (with press and
// ripple states), a small corner label ("Mouse" / "Touch") and keycaps. pointer-events: none on
// everything, top-most z-index; it only draws what the recorder's real input events do.
//
// Page API: window.__overlay.set({
//   pointer: { kind: 'mouse'|'finger', x, y, pressed?: boolean, ripple?: number /* 0..1 */ } | null,
//   label: string | null, keys: string[] | null,
//   keysAt: { x, y } | { selector, dx, dy } | null })

function installOverlay() {
  if (window.__overlay) return
  const state = { pointer: null, label: null, keys: null, keysAt: null }
  let root = null
  const els = {}
  const css = `
    #__media_overlay { position: fixed; inset: 0; z-index: 2147483647; pointer-events: none; }
    #__media_overlay * { pointer-events: none; }
    #__media_overlay [hidden] { display: none !important; }
    #__media_overlay .mo-cursor { position: absolute; width: 22px; height: 28px; margin: -2px 0 0 -3px; filter: drop-shadow(0 1px 1.5px rgb(0 0 0 / 0.35)); }
    #__media_overlay .mo-cursor[data-pressed='true'] { transform: scale(0.92); transform-origin: 3px 2px; }
    #__media_overlay .mo-cursor[data-shape='hand'] { margin: -1px 0 0 -7px; }
    #__media_overlay .mo-cursor[data-shape='hand'][data-pressed='true'] { transform-origin: 7px 1px; }
    #__media_overlay .mo-finger { position: absolute; width: 36px; height: 36px; margin: -18px 0 0 -18px; border-radius: 50%;
      background: rgb(70 70 78 / 0.32); border: 1.5px solid rgb(255 255 255 / 0.7); box-shadow: 0 1px 4px rgb(0 0 0 / 0.18); }
    #__media_overlay .mo-finger[data-pressed='true'] { background: rgb(45 45 52 / 0.55); transform: scale(0.9); }
    #__media_overlay .mo-ripple { position: absolute; width: 36px; height: 36px; margin: -18px 0 0 -18px; border-radius: 50%;
      border: 2px solid rgb(45 45 52 / 0.5); }
    #__media_overlay .mo-label { position: absolute; top: 12px; right: 14px; padding: 2px 9px; border-radius: 999px;
      background: rgb(20 22 30 / 0.06); color: rgb(20 22 30 / 0.5); font: 500 11px/18px var(--dsw-font-family, sans-serif); letter-spacing: 0.02em; }
    #__media_overlay .mo-keys { position: absolute; display: flex; gap: 6px; transform: translate(-100%, -100%); }
    #__media_overlay .mo-key { min-width: 26px; padding: 3px 9px; border: 1px solid rgb(0 0 0 / 0.14); border-bottom-width: 2px; border-radius: 7px;
      background: rgb(255 255 255 / 0.96); color: rgb(30 32 40); font: 600 12px/18px ui-sans-serif, system-ui, 'Noto Sans', sans-serif;
      text-align: center; box-shadow: 0 2px 6px rgb(0 0 0 / 0.08); }
  `
  const HAND = '<svg viewBox="0 0 22 26" width="22" height="26"><path d="M7.2 2.2c1 0 1.8.8 1.8 1.8v7.1l.5-.1V8.6c0-1 .8-1.7 1.7-1.7s1.7.7 1.7 1.7V11l.5-.1V9.8c0-1 .8-1.7 1.7-1.7s1.7.7 1.7 1.7v1.8l.4-.1c0-.9.8-1.5 1.6-1.5.9 0 1.6.7 1.6 1.6v5.2c0 4.2-2.8 7.2-6.8 7.2h-1.6c-2.3 0-3.9-1-5.2-2.9L2.3 15.6c-.5-.8-.3-1.8.4-2.3.8-.5 1.8-.4 2.4.3l.3.4V4c0-1 .8-1.8 1.8-1.8z" fill="#fff" stroke="#111" stroke-width="1.3" stroke-linejoin="round"/><path d="M10.9 15.5v4M13.9 15.5v4M16.9 15.5v4" stroke="#111" stroke-width="1.1" stroke-linecap="round"/></svg>'
  const ARROW = '<svg viewBox="0 0 22 28" width="22" height="28"><path d="M3 2v20.5l5.2-4.9 3.4 7.9 3.4-1.5-3.4-7.7h7.2z" fill="#111" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>'

  function mount() {
    if (root || !document.body) return
    const style = document.createElement('style')
    style.textContent = css
    document.head.appendChild(style)
    root = document.createElement('div')
    root.id = '__media_overlay'
    root.innerHTML = `<div class="mo-ripple" hidden></div><div class="mo-finger" hidden></div><div class="mo-cursor" data-shape="arrow" hidden>${ARROW}</div><div class="mo-keys" hidden></div><div class="mo-label" hidden></div>`
    document.body.appendChild(root)
    for (const name of ['ripple', 'finger', 'cursor', 'keys', 'label']) els[name] = root.querySelector(`.mo-${name}`)
    render()
  }

  function place(el, x, y) { el.style.left = `${x}px`; el.style.top = `${y}px` }

  function render() {
    if (!root) return
    const p = state.pointer
    els.cursor.hidden = !(p && p.kind === 'mouse')
    els.finger.hidden = !(p && p.kind === 'finger')
    els.ripple.hidden = !(p && p.kind === 'finger' && typeof p.ripple === 'number' && p.ripple < 1)
    if (p) {
      const el = p.kind === 'mouse' ? els.cursor : els.finger
      place(el, p.x, p.y)
      el.dataset.pressed = p.pressed ? 'true' : 'false'
      if (p.kind === 'mouse') {
        // Arrow or hand, as the browser would draw it: the computed cursor under the point.
        const under = document.elementFromPoint(p.x, p.y)
        const shape = under && getComputedStyle(under).cursor === 'pointer' ? 'hand' : 'arrow'
        if (el.dataset.shape !== shape) {
          el.dataset.shape = shape
          el.innerHTML = shape === 'hand' ? HAND : ARROW
        }
      }
      if (!els.ripple.hidden) {
        place(els.ripple, p.x, p.y)
        const k = p.ripple
        els.ripple.style.transform = `scale(${1 + k * 1.3})`
        els.ripple.style.opacity = String(0.9 * (1 - k))
      }
    }
    els.label.hidden = !state.label
    els.label.textContent = state.label ?? ''
    els.keys.hidden = !(state.keys && state.keys.length && state.keysAt)
    if (!els.keys.hidden) {
      els.keys.innerHTML = state.keys.map(k => `<span class="mo-key">${k.replace(/[<&]/g, c => (c === '<' ? '&lt;' : '&amp;'))}</span>`).join('')
      // keysAt: a point, or {selector, dx, dy, from: 'top'|'bottom'} = offset from that element's
      // top-right (default) or bottom-right corner, re-measured every frame so the keycaps follow
      // layout changes. The point is the keycaps' bottom-right corner.
      let at = state.keysAt
      if (at.selector) {
        const r = document.querySelector(at.selector)?.getBoundingClientRect()
        at = r ? { x: r.right + (at.dx ?? 0), y: (at.from === 'bottom' ? r.bottom : r.top) + (at.dy ?? 0) } : { x: -999, y: -999 }
      }
      place(els.keys, at.x, at.y)
    }
  }

  window.__overlay = {
    set(patch) { Object.assign(state, patch); mount(); render() },
    get: () => ({ ...state }),
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount)
  else mount()
}

export const OVERLAY_SCRIPT = `(${installOverlay.toString()})();`
