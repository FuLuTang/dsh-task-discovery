// Wire values shared by the dock and Host. Neither dismissal nor an unsent
// message is a choice the client can submit as a reason or a delay.
export const DOWN_REASONS = Object.freeze(['done', 'not_important', 'irrelevant', 'incorrect'])
// Old clients and pending telemetry can still submit bad_timing.
export const ACCEPTED_DOWN_REASONS = Object.freeze([...DOWN_REASONS, 'bad_timing'])

// Exclusive upper bounds in milliseconds; the last bucket has no timer.
export const SEND_BUCKETS = Object.freeze([
  [30_000, 'lt_30s'], [120_000, '30s_2m'], [300_000, '2_5m'], [Infinity, 'gte_5m'],
].map(Object.freeze))
export const DETAIL_BUCKETS = Object.freeze([
  [1000, 'lt_1s'], [3000, '1_3s'], [10_000, '3_10s'], [Infinity, 'gte_10s'],
].map(Object.freeze))

export const timeBucket = (table, ms) => table.find(([until]) => ms < until) ?? table.at(-1)
