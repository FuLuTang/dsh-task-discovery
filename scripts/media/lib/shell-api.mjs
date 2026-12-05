// Geometry and state helpers for scenes (all measured from the live DOM; never hard-code
// positions, so a copy change only needs a re-run).

/** Selectors of the shell and of the plugin's dock. */
export const SEL = {
  main: '[data-shell-region="main"]',
  sidebar: '[data-shell-region="sidebar"]',
  newSession: '[data-shell="new-session"]',
  workspaceRow: key => `[data-row-key="workspace:${key}"]`,
  sessionRow: title => `[data-session-title="${title.replace(/"/g, '\\"')}"]`,
  composerCard: '[data-composer-card]',
  composerInput: '[data-shell="composer-input"]',
  send: '[data-shell="send"]',
  dock: '.tdx-dock',
  stackItem: '.tdx-stack-item',
  chip: '.tdx-row [data-chip-index]',
  card: '.tdx-card:not(.tdx-tip)',
  tip: '.tdx-tip',
}

/** Bounding rect {x,y,width,height,left,top,right,bottom,cx,cy} of the n-th match, or null. */
export function rect(page, selector, index = 0) {
  return page.evaluate(({ selector, index }) => {
    const el = document.querySelectorAll(selector)[index]
    if (!el) return null
    const r = el.getBoundingClientRect()
    return { x: r.x, y: r.y, width: r.width, height: r.height, left: r.left, top: r.top, right: r.right, bottom: r.bottom, cx: r.left + r.width / 2, cy: r.top + r.height / 2 }
  }, { selector, index })
}

export const count = (page, selector) => page.evaluate(s => document.querySelectorAll(s).length, selector)

/**
 * A point on a suggestion's fill body (not on an inline link, not on ×), on its vertical centre,
 * as close as possible to `fraction` of its width. Works for stack rows and row chips.
 */
export function bodyPoint(page, selector, index = 0, fraction = 0.3) {
  return page.evaluate(({ selector, index, fraction }) => {
    const el = document.querySelectorAll(selector)[index]
    if (!el) return null
    const r = el.getBoundingClientRect()
    const y = Math.round(r.top + r.height / 2)
    const target = r.left + r.width * fraction
    let best = null
    for (let x = Math.ceil(r.left + 6); x < r.right - 6; x += 2) {
      const hit = document.elementFromPoint(x, y)
      if (!hit || !el.contains(hit) || hit.closest('.tdx-inline-link, .tdx-item-action')) continue
      if (best === null || Math.abs(x - target) < Math.abs(best - target)) best = x
    }
    return best === null ? null : { x: best, y }
  }, { selector, index, fraction })
}

/** Shell state through window.__demo (see dock-demo/entry.jsx). */
export const demo = {
  page: p => p.evaluate(() => window.__demo.page()),
  goto: (p, page) => p.evaluate(x => window.__demo.goto(x), page),
  draft: p => p.evaluate(() => window.__demo.draft()),
  setDraft: (p, text) => p.evaluate(x => window.__demo.setDraft(x), text),
  submit: p => p.evaluate(() => window.__demo.submit()),
  focusInput: p => p.evaluate(() => window.__demo.focusInput()),
}
