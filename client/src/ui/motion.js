export const ROW_MOTION_MS = 180
export const WIDTH_MOTION_MS = 160
export const motionStyle = {
  '--tdx-row-duration': `${ROW_MOTION_MS}ms`,
  '--tdx-width-duration': `${WIDTH_MOTION_MS}ms`,
}

export function prefersReducedMotion() {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
}
