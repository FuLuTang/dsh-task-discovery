// Channel turn results for the main agent (REVISION-4, "回传"). Every turn of
// a channel conversation is collected from the session log: the visible text
// of its assistant messages, in order (no thinking, no tool calls), and how it
// ended. At the turn's end one relay is produced — except for a blocked turn
// (a disabled channel's turn stopped before any model call) and for a turn
// started by td_channel_ask (its answer is the tool's result). A turn whose
// agent called td_nothing_new is flagged so it can be delivered without
// waking. Delivery is the caller's part. No DSH imports; text extraction is
// injected.

/**
 * @typedef {import('./core/types.js').TdRelay} TdRelay
 * @typedef {{turn:number, texts:string[], seenStart:boolean, nothingNew?:boolean, urgentNote?:string, background?:boolean}} TurnBuf
 */

/** Most characters of one relayed turn's text; the rest stays in the channel conversation. */
export const RELAY_TEXT_MAX = 16_000

/**
 * Cancellation reasons of turns the plugin itself stopped for its own
 * housekeeping (reload, channel deletion, a plugin turn's bookkeeping). Those
 * turns are not relayed. The runaway guard is not among them: its stop is
 * relayed, quietly.
 */
export const PLUGIN_STOP_REASONS = Object.freeze({
  stopping: 'plugin stopping',
  deleted: 'channel deleted',
  aborted: 'aborted',
  noTurnEnd: 'no turn end',
  turnEnded: 'plugin turn ended',
})
const PLUGIN_STOP_TEXTS = new Set(Object.values(PLUGIN_STOP_REASONS).map((r) => `task-discovery: ${r}`))

/** True when the plugin itself cancelled the turn for housekeeping. @param {any} reason */
export function stoppedByPlugin(reason) {
  return reason?.kind === 'aborted' && PLUGIN_STOP_TEXTS.has(String(reason.reason?.reason ?? ''))
}

/**
 * Clip a relayed text, saying where the rest is.
 * @param {string} text
 * @param {number} [max]
 */
export function clipRelayText(text, max = RELAY_TEXT_MAX) {
  if (text.length <= max) return text
  return `${text.slice(0, max)}\n\n[… truncated: ${text.length - max} more characters; the full text is in the channel conversation]`
}

/**
 * How a turn ended, for the main agent, or null when it completed normally.
 * Errors (balance, rate limit, transport, refusal …) carry their code and
 * message; compaction notices are not turn ends and never appear here.
 * @param {any} reason turn/end reason
 * @returns {string|null}
 */
export function describeTurnEnd(reason) {
  const kind = reason?.kind
  if (!kind || kind === 'completed' || kind === 'forked') return null
  if (kind === 'error') {
    const e = reason.error ?? {}
    const code = typeof e.code === 'string' ? e.code : typeof e.kind === 'string' ? e.kind : 'error'
    const message = typeof e.message === 'string' ? e.message : ''
    return `error: ${code}${message ? `: ${message}` : ''}`.slice(0, 2000)
  }
  if (kind === 'interrupted') return 'interrupted'
  if (kind === 'max-tokens') return 'stopped at the output token limit'
  if (kind === 'blocked') return 'stopped: the channel was switched off during the turn'
  if (kind === 'aborted') {
    const why = reason.reason?.reason ?? reason.reason?.kind ?? ''
    return `aborted${why ? ` (${String(why).slice(0, 200)})` : ''}`
  }
  return String(kind)
}

/** True when the turn was stopped by the plugin's runaway guard. @param {any} reason */
export function stoppedByGuard(reason) {
  return reason?.kind === 'aborted' && /runaway guard/.test(String(reason.reason?.reason ?? ''))
}

/**
 * @param {object} deps
 * @param {(sid:string)=>{id:string, name:string}|undefined} deps.channelOf channel whose conversation this is
 * @param {(sid:string, turn:number)=>{skip:boolean, origin:'plugin'|'user'|'other', question?:string}} deps.turnInfo read before the turn's end is processed elsewhere
 * @param {(sid:string, turn:number)=>string[]|null} [deps.readTurnTexts] texts of a turn from the session log (turns that started before this instance)
 * @param {(content:any)=>string} deps.extractText text blocks of an assistant message
 * @param {(relay:TdRelay, ctx:{guardStopped:boolean, nothingNew:boolean})=>void} deps.onRelay
 * @param {()=>number} deps.now
 * @param {()=>string} deps.newId
 */
export function createRelayCollector(deps) {
  /** @type {Map<string, TurnBuf>} */
  const turns = new Map()

  /**
   * @param {any} session
   * @param {any} event
   */
  function onEvent(session, event) {
    const sid = session?.id
    if (!sid || !event) return
    const type = event.type
    if (type !== 'turn/start' && type !== 'assistant/message' && type !== 'turn/end') return
    const channel = deps.channelOf(sid)
    if (!channel) {
      turns.delete(sid)
      return
    }
    const data = event.data ?? {}
    if (type === 'turn/start') {
      turns.set(sid, { turn: data.turn, texts: [], seenStart: true })
      return
    }
    if (type === 'assistant/message') {
      let buf = turns.get(sid)
      if (!buf || buf.turn !== data.turn) {
        buf = { turn: data.turn, texts: [], seenStart: false }
        turns.set(sid, buf)
      }
      const text = deps.extractText(data.message?.content ?? []).trim()
      if (text) buf.texts.push(text)
      return
    }
    // turn/end
    const buf = turns.get(sid)
    turns.delete(sid)
    const reason = data.reason ?? null
    if (stoppedByPlugin(reason)) return
    const info = deps.turnInfo(sid, data.turn)
    if (info.skip) return
    let texts = buf && buf.turn === data.turn ? buf.texts : []
    if (!buf?.seenStart || buf.turn !== data.turn) {
      // The turn began before this instance saw it: read it from the log.
      const fromLog = deps.readTurnTexts?.(sid, data.turn) ?? null
      if (fromLog) texts = fromLog
    }
    // A disabled channel's turn stopped before any model call is not relayed;
    // one switched off midway relays what it had already written.
    if (reason?.kind === 'blocked' && !texts.length) return
    const error = describeTurnEnd(reason)
    const nothingNew = Boolean(buf?.nothingNew && buf.turn === data.turn && !error)
    const marked = !error && !nothingNew && texts.length && buf?.turn === data.turn ? buf : undefined
    const note = marked?.urgentNote
    const body = [note, info.question && `Question: ${info.question}`, ...texts].filter(Boolean).join('\n\n')
    const relay = {
      id: deps.newId(),
      channelId: channel.id,
      name: channel.name,
      at: deps.now(),
      text: clipRelayText(body),
      urgent: Boolean(note),
      ...(marked?.background && !note ? { background: true } : {}),
      error,
      origin: info.origin,
    }
    deps.onRelay(relay, { guardStopped: stoppedByGuard(reason), nothingNew })
  }

  return {
    onEvent,
    /** @param {string} sid */
    markBackground(sid) {
      const buf = turns.get(sid)
      if (!buf || buf.nothingNew || buf.urgentNote) return false
      buf.background = true
      return true
    },
    /** @param {string} sid @param {string} note */
    markUrgent(sid, note) {
      const buf = turns.get(sid)
      if (!buf || buf.nothingNew || !note.trim()) return false
      buf.urgentNote = note
      return true
    },
    /**
     * td_nothing_new: mark the session's running turn (its tool call is
     * already logged, so the turn is known). False when no turn is open.
     * @param {string} sid
     */
    markNothingNew(sid) {
      const buf = turns.get(sid)
      if (!buf) return false
      buf.nothingNew = true
      return true
    },
    /** Forget a session (disposed). @param {string} sid */
    forget: (sid) => turns.delete(sid),
  }
}

/**
 * Visible texts of one turn from a session log.
 * @param {readonly any[]|null|undefined} events
 * @param {number} turn
 * @param {(content:any)=>string} extractText
 * @returns {string[]|null}
 */
export function turnTextsFromLog(events, turn, extractText) {
  if (!Array.isArray(events)) return null
  /** @type {string[]} */
  const out = []
  let seen = false
  for (const e of events) {
    if (e?.type === 'turn/start' && e.data?.turn === turn) seen = true
    if (e?.type === 'assistant/message' && e.data?.turn === turn) {
      seen = true
      const t = extractText(e.data?.message?.content ?? []).trim()
      if (t) out.push(t)
    }
  }
  return seen ? out : null
}
