// Keep text until Save: native time inputs cannot represent the end of day (24:00).
export const clockText = min => [Math.floor(min / 60), min % 60].map(n => String(n).padStart(2, '0')).join(':')

function minutes(text) {
  const parts = /^(\d{1,2})[:：]([0-5]\d)$/.exec(text.trim())
  return parts ? Number(parts[1]) * 60 + Number(parts[2]) : NaN
}

export function readPeriod({ days, start, end }) {
  const startMin = minutes(start)
  const endMin = minutes(end)
  return days.length && startMin < endMin && endMin <= 1440 ? { days, startMin, endMin } : null
}
