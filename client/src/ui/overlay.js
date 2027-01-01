// Portals are visual descendants of their anchor, not DOM descendants.
const layers = new Set()

export function ownedLayer(root) {
  if (!root) return null
  for (const layer of layers) if (layer.anchor && root.contains(layer.anchor)) return layer.node
  return null
}

export function belongsTo(root, target) {
  if (!root || !target) return false
  if (root.contains(target)) return true
  for (const layer of layers) {
    if (layer.anchor && root.contains(layer.anchor) && layer.node.contains(target)) return true
  }
  return false
}

export function consumeEscape(event, dismiss) {
  if (event.key !== 'Escape' || event.defaultPrevented || event.nativeEvent?.defaultPrevented) return false
  event.preventDefault()
  event.stopPropagation()
  dismiss(event)
  return true
}

export function watchLayer(node, { anchor, outside, escape, capture = false, includeAnchor = true }) {
  if (!node) return
  const doc = node.ownerDocument
  const layer = { node, anchor, escape }
  layers.add(layer)
  const down = event => {
    if (!belongsTo(node, event.target) && !(includeAnchor && anchor?.contains(event.target))) outside(event)
  }
  const key = event => {
    if (event.key !== 'Escape') return
    // A parent listener may have been installed before its portaled child.
    const child = [...layers].reverse().find(other => other !== layer && other.escape && other.anchor && node.contains(other.anchor))
    consumeEscape(event, child?.escape ?? escape)
  }
  doc.addEventListener('pointerdown', down, true)
  if (escape) doc.addEventListener('keydown', key, capture)
  return () => {
    layers.delete(layer)
    doc.removeEventListener('pointerdown', down, true)
    if (escape) doc.removeEventListener('keydown', key, capture)
  }
}
