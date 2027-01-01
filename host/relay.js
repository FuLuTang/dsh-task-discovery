import { isOwnerMessage, textOfContent } from './turns.js'
import { MESSAGE_SOURCE_KIND } from './prompts.js'

export const RELAY_TEXT_MAX = 16_000
export const PLUGIN_STOP_REASONS = Object.freeze({
  stopping: 'plugin stopping',
  deleted: 'channel deleted',
  aborted: 'aborted',
})

/** @param {string} text */
function clipRelayText(text) {
  if (text.length <= RELAY_TEXT_MAX) return text
  return `${text.slice(0, RELAY_TEXT_MAX)}\n\n[… truncated: ${text.length - RELAY_TEXT_MAX} more characters; the full text is in the channel conversation]`
}

/** Only the last assistant message of a completed turn can be its answer.
 * @param {readonly any[]} events @param {number} turn */
export function recentMessages(events, turn) {
  const messages = []
  let answer = ''
  let finalTurn = turn
  for (let i = events.length - 1; i >= 0 && messages.length < 4; i--) {
    const { type, data } = events[i]
    if (type === 'turn/end') {
      finalTurn = data.reason.kind === 'completed' ? data.turn : -1
    } else if (type === 'assistant/message' && data.turn === finalTurn) {
      finalTurn = -1
      const { content } = data.message
      if (content.some((/** @type {any} */ b) => b.type === 'tool-call')) continue
      const text = textOfContent(content).trim()
      if (!text) continue
      if (data.turn === turn) answer = text
      messages.push(`Channel: ${clipRelayText(text)}`)
    } else if (type === 'user/message') {
      const text = textOfContent(data.content).trim()
      if (!text) continue
      if (isOwnerMessage(data)) messages.push(`User: ${clipRelayText(text)}`)
      else if (data.source?.kind === MESSAGE_SOURCE_KIND) {
        const sender = data.source.fromMain ? 'Main agent' : 'Plugin'
        messages.push(`${sender}: ${clipRelayText(text)}`)
      }
    }
  }
  return answer ? { text: messages.reverse().join('\n\n'), answer } : null
}

/** @typedef {{nothingNew?:boolean, urgentNote?:string, background?:boolean}} Marks */
export function createRelayCollector() {
  /** @type {Map<string, Marks>} */
  const turns = new Map()
  return {
    /** @param {string} sid */
    start(sid) { turns.set(sid, {}) },
    /** @param {string} sid */
    finish(sid) {
      const marks = turns.get(sid) ?? {}
      turns.delete(sid)
      return marks
    },
    /** @param {string} sid */
    markBackground(sid) {
      const marks = turns.get(sid)
      if (!marks || marks.nothingNew || marks.urgentNote) return false
      marks.background = true
      return true
    },
    /** @param {string} sid @param {string} note */
    markUrgent(sid, note) {
      const marks = turns.get(sid)
      if (!marks || marks.nothingNew || !note.trim()) return false
      marks.urgentNote = note
      delete marks.background
      return true
    },
    /** @param {string} sid */
    markNothingNew(sid) {
      if (!turns.has(sid)) return false
      turns.set(sid, { nothingNew: true })
      return true
    },
  }
}
