// Suggestions pushed from another workspace (CONTRACT §19): clicked, they open a new conversation
// in their own workspace with the prompt followed by references to the conversations linked in
// the title. Pure: covered by node:test.

import { parseInlineLinks } from './inline-links.js'

/** DSH reads at most this many referenced conversations per message (dsh-session-reference). */
export const MAX_SESSION_REFERENCES = 3

/**
 * Conversation links of a title, first occurrence of each conversation, in order.
 * @param {unknown} title
 * @returns {{text:string, sessionId:string}[]}
 */
export function titleSessionLinks(title) {
  const seen = new Set()
  const out = []
  for (const segment of parseInlineLinks(title)) {
    if (segment.type !== 'session' || seen.has(segment.sessionId)) continue
    seen.add(segment.sessionId)
    out.push({ text: segment.text, sessionId: segment.sessionId })
  }
  return out
}

/**
 * `dsh-session:` URI of a conversation, as dsh-session-reference writes it: the JSON string of the
 * id, UTF-8, base64url without padding.
 * @param {string} sessionId
 */
export function sessionReferenceUri(sessionId) {
  let binary = ''
  for (const byte of new TextEncoder().encode(JSON.stringify(sessionId))) binary += String.fromCharCode(byte)
  return `dsh-session:${btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}`
}

/**
 * A conversation mention `@[label](dsh-session:…)`; `\` and `]` in the label are escaped.
 * @param {string} label
 * @param {string} sessionId
 */
export function sessionMention(label, sessionId) {
  return `@[${label.replace(/[\\\]]/g, match => `\\${match}`)}](${sessionReferenceUri(sessionId)})`
}

/**
 * Draft for the new conversation: the prompt, then on a new line a reference chip for each
 * conversation linked in the title (at most MAX_SESSION_REFERENCES), in the shape the composer's
 * `addReferences` takes (the same as an `@` pick of a session). Without such links, the prompt alone.
 * @param {string} prompt
 * @param {unknown} title
 * @returns {{text:string, references:{source:string, ref:string, label:string, appearance:'session', clipboardText:string}[]}}
 */
export function otherWorkspaceDraft(prompt, title) {
  const references = titleSessionLinks(title).slice(0, MAX_SESSION_REFERENCES).map((link) => {
    const mention = sessionMention(link.text, link.sessionId)
    return { source: 'reference', ref: mention, label: link.text, appearance: /** @type {const} */ ('session'), clipboardText: mention }
  })
  return { text: references.length ? `${prompt}\n` : prompt, references }
}
