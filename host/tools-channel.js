// The two conversation-reading tools (td_sessions_changed, td_session_tail),
// used by the built-in conversation channel and by the main agent, and
// report markers in every channel conversation. Tool specs
// are plain objects {name, description, parameters, execute}; agents.js wraps
// them with DSH defineTool. Results are compact text for the model.

import { clip, GAP_NOTE_RULE } from './prompts.js'
import { noteGapOp } from './ops.js'

/**
 * @typedef {object} ToolSpec
 * @property {string} name
 * @property {string} description
 * @property {Record<string, any>} parameters  DSH ParameterSchemaSpec
 * @property {number} [timeoutMs]
 * @property {(args:any, exec?:any)=>Promise<string>|string} execute
 */

export const SESSION_TAIL_MAX_TURNS = 20
export const TOOL_RESULT_MAX = 24_000

/**
 * Serialize a small, bounded value. Long free text is clipped as text; JSON
 * is never cut mid-structure (lists go through fitList).
 * @param {unknown} v
 */
export const compact = (v) => (typeof v === 'string' ? clip(v, TOOL_RESULT_MAX) : JSON.stringify(v))

/**
 * Bound one value: when its JSON is larger than `maxChars`, clip its long
 * string fields (longest budget first), marking each clip in the text, until
 * it fits. Objects that had text clipped carry `truncated: true`.
 * @param {unknown} value
 * @param {number} maxChars
 */
export function boundValue(value, maxChars) {
  if (JSON.stringify(value).length <= maxChars) return value
  /** @param {unknown} v @param {number} lim @returns {[unknown, boolean]} */
  const clipDeep = (v, lim) => {
    if (typeof v === 'string') return v.length > lim ? [clip(v, lim), true] : [v, false]
    if (Array.isArray(v)) {
      let any = false
      const out = v.map((x) => {
        const [y, c] = clipDeep(x, lim)
        any ||= c
        return y
      })
      return [out, any]
    }
    if (v && typeof v === 'object') {
      let any = false
      /** @type {Record<string, unknown>} */
      const out = {}
      for (const [k, x] of Object.entries(v)) {
        const [y, c] = clipDeep(x, lim)
        any ||= c
        out[k] = y
      }
      if (any) out.truncated = true
      return [out, any]
    }
    return [v, false]
  }
  let lim = Math.max(64, Math.floor(maxChars / 2))
  let out = value
  for (let i = 0; i < 12; i++) {
    out = clipDeep(value, lim)[0]
    if (JSON.stringify(out).length <= maxChars || lim <= 64) break
    lim = Math.max(64, Math.floor(lim / 2))
  }
  if (JSON.stringify(out).length > maxChars) return { truncated: true, note: 'element too large to show' }
  return out
}

/**
 * Keep whole list elements while the serialized result stays within
 * `maxChars`; report how many were left out and how to get them.
 * @template T
 * @param {T[]} items
 * @param {{maxChars?:number, from?:'start'|'end', hint?:string}} [opts]
 *   from 'end' keeps the newest (last) elements
 * @returns {{items:T[], omitted:number, more?:string}}
 */
export function fitList(items, { maxChars = TOOL_RESULT_MAX, from = 'start', hint } = {}) {
  const src = (from === 'end' ? [...items].reverse() : items).map((it) => /** @type {T} */ (boundValue(it, Math.max(256, maxChars - 2))))
  /** @type {T[]} */
  const kept = []
  let size = 2
  for (const it of src) {
    const n = JSON.stringify(it).length + 1
    if (size + n > maxChars && kept.length) break
    kept.push(it)
    size += n
  }
  const out = from === 'end' ? kept.reverse() : kept
  const omitted = items.length - out.length
  return omitted ? { items: out, omitted, ...(hint ? { more: hint } : {}) } : { items: out, omitted: 0 }
}

/**
 * Parse a time argument: ISO-8601 string or epoch milliseconds.
 * @param {unknown} v
 * @param {number} fallback
 */
export function parseTime(v, fallback) {
  if (typeof v === 'number' && Number.isFinite(v)) return v
  if (typeof v === 'string' && v.trim()) {
    const t = Date.parse(v)
    if (Number.isFinite(t)) return t
    throw new Error(`Cannot parse time "${v}"; use ISO 8601 such as 2026-12-01T09:00:00Z`)
  }
  return fallback
}

/**
 * td_sessions_changed / td_session_tail over the conversation source.
 * @param {{conversation:()=>any, now:()=>number}} deps
 * @returns {ToolSpec[]}
 */
export function sessionReadTools({ conversation, now }) {
  return [
    {
      name: 'td_sessions_changed',
      description: "List the user's DSH conversations that changed in a time window, newest first, with workspace, title and last activity. The plugin's own sessions and excluded workspaces are left out.",
      parameters: {
        since: { type: 'string', description: 'ISO 8601 start of the window; default 24 hours ago.' },
        before: { type: 'string', description: 'ISO 8601 end of the window (exclusive); default now. Use the value given in `more` to page to older sessions.' },
      },
      async execute(args) {
        const since = parseTime(args?.since, now() - 24 * 3600_000)
        const before = parseTime(args?.before, Infinity)
        const src = conversation()
        if (!src) throw new Error('Conversation reading is not available yet.')
        const list = (await src.changedSessions(since, 1000)).filter((/** @type {any} */ x) => x.updatedAt < before).sort((/** @type {any} */ a, /** @type {any} */ b) => b.updatedAt - a.updatedAt)
        const fit = fitList(list)
        if (!fit.omitted) return JSON.stringify({ sessions: fit.items })
        const oldestShown = /** @type {any} */ (fit.items.at(-1))?.updatedAt
        const more = typeof oldestShown === 'number' ? `older sessions: call again with before="${new Date(oldestShown).toISOString()}"` : 'narrow the window'
        return JSON.stringify({ sessions: fit.items, omitted: fit.omitted, more })
      },
    },
    {
      name: 'td_session_tail',
      description: 'Read the last turns of one conversation (user and assistant text; tool calls summarized).',
      parameters: {
        sessionId: { type: 'string', required: true, description: 'Session id from td_sessions_changed or an event anchor.' },
        turns: { type: 'integer', description: `Number of trailing turns, 1-${SESSION_TAIL_MAX_TURNS}; default 3.` },
      },
      async execute(args) {
        const src = conversation()
        if (!src) throw new Error('Conversation reading is not available yet.')
        const turns = Math.max(1, Math.min(SESSION_TAIL_MAX_TURNS, Number.isInteger(args?.turns) ? args.turns : 3))
        const out = await src.sessionTail(String(args?.sessionId ?? ''), turns)
        if (!out) throw new Error(`Session ${args?.sessionId} not found or not readable.`)
        if (out.ok === false) throw new Error(out.message ?? out.code ?? 'not readable')
        const fit = fitList(out.messages, { from: 'end', hint: 'oldest messages left out; ask for fewer turns' })
        return JSON.stringify({ ...out, messages: fit.items, ...(fit.omitted ? { omitted: fit.omitted, more: fit.more } : {}) })
      },
    },
  ]
}

/**
 * td_nothing_new: the channel agent declares that this turn has nothing the
 * main agent needs to know; its report is then delivered without waking.
 * @param {{mark:()=>boolean}} deps marks the current turn; false when none is open
 * @returns {ToolSpec}
 */
export function nothingNewTool({ mark }) {
  return {
    name: 'td_nothing_new',
    description: 'Declare that this turn found nothing new the main agent needs to know. Do not call it when anything is new, even if it needs no action from the user.',
    parameters: {},
    execute() {
      if (!mark()) throw new Error('No running turn to mark; write your report normally.')
      return 'Noted. End the turn with one short sentence.'
    },
  }
}

/** @param {{mark:()=>boolean}} deps @returns {ToolSpec} */
export function backgroundTool({ mark }) {
  return {
    name: 'td_mark_background',
    description: 'Mark a report as background when it adds context but nothing in it calls for attention now. It does not trigger a work session on its own. Leave reports that warrant routine attention unmarked.',
    parameters: {},
    execute() {
      if (!mark()) throw new Error('No active report to mark, or this turn is already urgent or has nothing new.')
      return 'Noted. Finish the report in this turn.'
    },
  }
}

/** @param {{mark:(note:string)=>boolean}} deps @returns {ToolSpec} */
export function urgentTool({ mark }) {
  return {
    name: 'td_mark_urgent',
    description: 'Flag this report for prompt review only if someone is waiting directly on the user or delay could cost an opportunity to act. A forwarded message or an “urgent” label alone is not evidence. Write the report as usual.',
    parameters: {
      evidence: { type: 'string', required: true, description: 'Concrete facts showing why waiting matters (up to 600 characters).' },
      source: { type: 'string', required: true, description: 'Link, path or ID of the original item (up to 1200 characters).' },
      deadline: { type: 'string', description: 'Deadline as stated, including time zone if known (up to 120 characters). Omit if unknown.' },
    },
    execute({ evidence, source, deadline }) {
      if (typeof evidence !== 'string' || !evidence.trim() || evidence.length > 600 ||
          typeof source !== 'string' || !source.trim() || source.length > 1200 ||
          (deadline !== undefined && (typeof deadline !== 'string' || deadline.length > 120))) {
        throw new Error('Provide concise evidence and the original source; omit an unknown deadline.')
      }
      const note = `Urgent: ${evidence.trim()}\nSource: ${source.trim()}${deadline?.trim() ? `\nDeadline: ${deadline.trim()}` : ''}`
      if (!mark(note)) throw new Error('No active report to mark, or this turn declared nothing new.')
      return 'Noted. Finish the report in this turn.'
    },
  }
}

/**
 * Shared only by the built-in conversation channel and the main agent.
 * @param {import('./store.js').Store} store
 * @returns {ToolSpec[]}
 */
export function gapTools(store) {
  return [
    {
      name: 'td_gap_list',
      description: 'List recorded gaps in access to sources and tools, including those the user declined and those that were dropped.',
      parameters: {
        offset: { type: 'integer', description: 'Number of entries to skip.' },
      },
      execute(a) {
        const offset = Number.isInteger(a?.offset) && a.offset > 0 ? a.offset : 0
        const gaps = store.listGaps().slice(offset).map(({ id, what, status, statusReason }) => ({ id, what, status, reason: statusReason }))
        const fit = fitList(gaps)
        return compact({ gaps: fit.items, ...(fit.omitted ? { nextOffset: offset + fit.items.length } : {}) })
      },
    },
    {
      name: 'td_gap_note',
      description: `Record when the user wanted something from a source this machine could not read, or when an existing tool kept failing and needs a replacement. Name only the source or tool, without private details. ${GAP_NOTE_RULE}`,
      parameters: {
        what: { type: 'string', required: true, description: 'The inaccessible source or unreliable tool.' },
        gapId: { type: 'string', description: 'Existing entry for the same need in td_gap_list.' },
        sessionId: { type: 'string', required: true, description: 'ID of the conversation where this happened.' },
        note: { type: 'string', required: true, description: 'Brief paraphrase of the access problem, without personal details or quotes.' },
      },
      async execute({ what, gapId, sessionId, note }) {
        const res = await noteGapOp(store, { what, gapId, sessionId, note })
        if (!res.ok) throw new Error(res.code)
        return compact({ id: res.gap.id, status: res.gap.status })
      },
    },
  ]
}

/** What a lead is and what goes in it (td_lead_add, main and channel conversations). */
export const LEAD_ADD_DESCRIPTION = 'Put an open question in the pool for the main agent\'s review: something the user is unlikely to look into themselves, where the answer could change what they do next, and where to look. Checking whether a known task got done stays with its reminder, not here. The review closes each lead with a conclusion that stays on record, so the same question is not looked into twice. When the pool is full the call is refused with the open leads listed.'

/**
 * td_lead_add. `add` writes the lead with its origin (the caller binds it).
 * @param {{add:(input:{question:unknown, why:unknown, where:unknown, notBefore:unknown})=>Promise<any>, whenFull:string}} deps
 *   whenFull: what to do when the pool is full (the main agent closes leads; a channel mentions it in its report)
 * @returns {ToolSpec}
 */
export function leadAddTool({ add, whenFull }) {
  return {
    name: 'td_lead_add',
    description: LEAD_ADD_DESCRIPTION,
    parameters: {
      question: { type: 'string', required: true, description: 'What to find out, one sentence (at most 300 characters).' },
      why: { type: 'string', description: 'What the user might do differently depending on the answer (at most 600 characters).' },
      where: { type: 'string', description: 'Where to look: the sources, and the paths, ids, links or names that find the material in them (at most 1200 characters).' },
      notBefore: { type: 'string', description: 'Optional YYYY-MM-DD, set only when looking earlier would be premature; until then the review shows the lead as not yet due.' },
    },
    async execute(a) {
      const res = await add({ question: a.question, why: a.why ?? '', where: a.where ?? '', notBefore: a.notBefore ?? null })
      if (res.ok) return JSON.stringify({ added: true, id: res.lead.id })
      if (res.code === 'list-full') return JSON.stringify({ added: false, reason: 'the lead pool is full', openLeads: fitList(res.list, { maxChars: 12_000 }).items, next: whenFull })
      throw new Error(`${res.code}${res.message ? ` — ${res.message}` : ''}`)
    },
  }
}
