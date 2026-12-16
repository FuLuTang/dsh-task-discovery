// Floating card placement. Pure: covered by test/client-position.test.js.
//
// The dock sits right above the composer, so the card prefers the space above its
// anchor and falls back below. Horizontally it starts at the anchor's left edge and
// is clamped into the viewport.

/**
 * @param {object} input
 * @param {{left:number, top:number, right:number, bottom:number}} input.anchor - viewport rect.
 * @param {{width:number, height:number}} input.card - natural card size.
 * @param {{width:number, height:number}} input.viewport
 * @param {number} [input.gap] - distance from the anchor.
 * @param {number} [input.margin] - distance kept from viewport edges.
 * @param {'above'|'below'} [input.prefer] - side tried first (the other one when it does not fit).
 * @param {{left:number, right:number}|null} [input.bounds] - horizontal limits the card stays
 *   inside when it fits (the composer card's edges); the viewport margin always applies.
 * @returns {{left:number, top:number, maxHeight:number, placement:'above'|'below'}}
 */
export function placeCard({ anchor, card, viewport, gap = 8, margin = 8, prefer = 'above', bounds = null }) {
  const roomAbove = anchor.top - gap - margin
  const roomBelow = viewport.height - anchor.bottom - gap - margin
  const first = prefer === 'below' ? 'below' : 'above'
  const second = first === 'above' ? 'below' : 'above'
  const room = { above: roomAbove, below: roomBelow }
  let placement
  if (card.height <= room[first]) placement = first
  else if (card.height <= room[second]) placement = second
  else placement = room[first] >= room[second] ? first : second

  const maxHeight = Math.max(0, placement === 'above' ? roomAbove : roomBelow)
  const height = Math.min(card.height, maxHeight)
  const top = placement === 'above' ? anchor.top - gap - height : anchor.bottom + gap

  let lo = margin
  let hi = viewport.width - margin - card.width
  if (bounds && bounds.right - bounds.left >= card.width) {
    lo = Math.max(lo, bounds.left)
    hi = Math.min(hi, bounds.right - card.width)
  }
  const left = Math.max(lo, Math.min(anchor.left, hi))
  return { left: Math.round(left), top: Math.round(top), maxHeight: Math.floor(maxHeight), placement }
}

/**
 * Placement beside the mouse pointer (new-conversation list): horizontally the card starts
 * `offset` px right of the pointer (flipped to its left when the right side has no room);
 * vertically it sits `gap` px below the hovered row's bottom edge, so it never covers that row
 * or its × (flipped above the row's top edge when there is no room below). Clamped into the
 * viewport both ways. Computed once when the card opens.
 * Without a point (keyboard focus, long press) callers use placeCard.
 * @param {object} input
 * @param {{x:number, y:number}} input.point - pointer, viewport coordinates.
 * @param {{left:number, top:number, right:number, bottom:number}} input.anchor - the hovered row.
 * @param {{width:number, height:number}} input.card - natural card size.
 * @param {{width:number, height:number}} input.viewport
 * @param {number|null} [input.floor] - y the card must not cross (the composer's top edge): below
 *   the row it gets at most the room down to it; with too little room there it goes above.
 * @returns {{left:number, top:number, maxHeight:number, placement:'right'|'left', vertical:'below'|'above'}}
 */
export function placeCardAtPointer({ point, anchor, card, viewport, offset = 12, gap = 4, margin = 8, floor = null }) {
  let placement = 'right'
  let left = point.x + offset
  if (left + card.width > viewport.width - margin) {
    const flipped = point.x - offset - card.width
    if (flipped >= margin) {
      placement = 'left'
      left = flipped
    } else {
      // Fits on neither side: keep the side with more room, clamped.
      placement = point.x > viewport.width / 2 ? 'left' : 'right'
      left = placement === 'left' ? margin : viewport.width - margin - card.width
    }
  }
  left = Math.max(margin, Math.min(left, viewport.width - margin - card.width))

  const bottomLimit = Number.isFinite(floor) ? Math.min(viewport.height - margin, floor - gap) : viewport.height - margin
  const roomBelow = bottomLimit - (anchor.bottom + gap)
  const roomAbove = anchor.top - gap - margin
  let vertical
  if (card.height <= roomBelow) vertical = 'below'
  else if (card.height <= roomAbove) vertical = 'above'
  else vertical = roomBelow >= roomAbove ? 'below' : 'above'
  const maxHeight = Math.max(0, vertical === 'below' ? roomBelow : roomAbove)
  const height = Math.min(card.height, maxHeight)
  let top = vertical === 'below' ? anchor.bottom + gap : anchor.top - gap - height
  top = Math.max(margin, Math.min(top, (vertical === 'below' ? bottomLimit : viewport.height - margin) - height))
  return { left: Math.round(left), top: Math.round(top), maxHeight: Math.floor(maxHeight), placement, vertical }
}

/**
 * Safe triangle for the hover bridge: while the pointer travels from where it left the row
 * (`apex`) towards the card's near edge (`a`–`b`), it is inside this triangle and the card stays.
 * @returns {boolean}
 */
export function inSafeTriangle(p, apex, a, b) {
  const sign = (p1, p2, p3) => (p1.x - p3.x) * (p2.y - p3.y) - (p2.x - p3.x) * (p1.y - p3.y)
  const d1 = sign(p, apex, a)
  const d2 = sign(p, a, b)
  const d3 = sign(p, b, apex)
  const neg = d1 < 0 || d2 < 0 || d3 < 0
  const pos = d1 > 0 || d2 > 0 || d3 > 0
  return !(neg && pos)
}

/**
 * Bridge triangle from the point where the pointer left the row to the card's near edge. The
 * card starts 12px right of the pointer, so the edge is widened leftwards to the leave point:
 * a straight-down or diagonal crossing of the 4px gap is covered too.
 * @returns {[{x:number,y:number},{x:number,y:number},{x:number,y:number}]}
 */
export function bridgeTriangle(apex, cardRect, anchorRect) {
  const [a, b] = nearEdge(cardRect, anchorRect)
  return [apex, { x: Math.min(a.x, apex.x - 4), y: a.y }, b]
}

/** The card edge facing the row (top edge when the card is below, bottom edge when above). */
export function nearEdge(cardRect, anchorRect) {
  const below = cardRect.top >= anchorRect.bottom - 1
  const y = below ? cardRect.top : cardRect.bottom
  return [{ x: cardRect.left, y }, { x: cardRect.right, y }]
}

/**
 * Pick the placement: beside the pointer when the card was opened by a hover and the caller
 * allows it; otherwise above / below the anchor as before.
 */
export function placeFloatingCard({ point, anchor, card, viewport, floor = null, cap = CARD_MAX_HEIGHT, prefer = 'above', gap = 8, bounds = null }) {
  // The card never grows past `cap` (a long prompt scrolls and fades inside it): the placement
  // only ever lowers that limit when the room is smaller. The inline max-height this returns
  // replaces the stylesheet's, so it must carry the cap itself.
  const capped = { width: card.width, height: Math.min(card.height, cap) }
  const pos = point ? placeCardAtPointer({ point, anchor, card: capped, viewport, floor }) : placeCard({ anchor, card: capped, viewport, prefer, gap, bounds })
  return { ...pos, maxHeight: Math.min(pos.maxHeight, cap) }
}

/** Tallest a detail card gets (also the stylesheet's max-height for .tdx-card). */
export const CARD_MAX_HEIGHT = 400

/**
 * Whether the mouse (last known point) is still over the item or its card: a reported leave
 * without real movement must not close the card.
 */
export function pointerStillOver(point, anchor, card, doc = typeof document === 'undefined' ? null : document) {
  if (!point || !doc || typeof doc.elementFromPoint !== 'function') return false
  const hit = doc.elementFromPoint(point.x, point.y)
  if (!hit) return false
  return !!(anchor?.contains(hit) || card?.contains(hit))
}
