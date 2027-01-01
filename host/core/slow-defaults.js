export const MAX_SLOW_PERIODS = 32
export const SLOW_FACTORS = Object.freeze([4, 2, 1.25])
const weekdays = Object.freeze([1, 2, 3, 4, 5])
export const SLOW_DEFAULTS = Object.freeze({
  slowEnabled: false,
  slowFactor: 2,
  slowTimeZone: 'Asia/Shanghai',
  slowPeriods: Object.freeze([
    Object.freeze({ days: weekdays, startMin: 540, endMin: 720 }),
    Object.freeze({ days: weekdays, startMin: 840, endMin: 1080 }),
  ]),
})
