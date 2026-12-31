import { apiRequest } from '../api/http.js'

export const reasons = ['done', 'irrelevant', 'incorrect', 'bad_timing']

export async function sendReason({ sample, id, accepted }, reason, request = apiRequest) {
  if (sample || !reasons.includes(reason)) return
  try {
    if (await accepted) await request('POST', `items/${encodeURIComponent(id)}/reason`, { body: { reason } })
  } catch { /* Optional feedback never blocks dismissal. */ }
}
