// Layout values stay in CSS pixels. Only viewport coordinates cross this boundary.
export function layoutBox(el, style = getComputedStyle(el)) {
  const px = key => parseFloat(style[key]) || 0
  const horizontal = px('borderLeftWidth') + px('borderRightWidth') + px('paddingLeft') + px('paddingRight')
  const vertical = px('borderTopWidth') + px('borderBottomWidth') + px('paddingTop') + px('paddingBottom')
  const borderBox = style.boxSizing === 'border-box'
  const width = px('width') + (borderBox ? 0 : horizontal)
  const height = px('height') + (borderBox ? 0 : vertical)
  return { width, height, contentWidth: Math.max(0, width - horizontal) }
}

export function localX(el, clientX, rect = el.getBoundingClientRect()) {
  return rect.width ? (clientX - rect.left) * layoutBox(el).width / rect.width : 0
}
