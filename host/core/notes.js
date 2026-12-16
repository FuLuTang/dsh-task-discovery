// The main agent's notes are one Markdown text split into sections by
// level-2 headings ("## Name"). td_notes_write can replace one section and
// leave the rest as they are. Pure functions, no DSH imports.

/** Most characters of the whole notes text. */
export const NOTES_MAX = 20_000

/**
 * Split notes into the text before the first section and the sections.
 * @param {string} text
 * @returns {{head:string, sections:{name:string, body:string}[]}}
 */
export function splitNotes(text) {
  const lines = String(text ?? '').split('\n')
  /** @type {{name:string, body:string[]}[]} */
  const sections = []
  /** @type {string[]} */
  const head = []
  for (const line of lines) {
    const m = /^## (.+?)\s*$/.exec(line)
    if (m) sections.push({ name: m[1], body: [] })
    else if (sections.length) sections[sections.length - 1].body.push(line)
    else head.push(line)
  }
  return { head: head.join('\n').trim(), sections: sections.map((s) => ({ name: s.name, body: s.body.join('\n').trim() })) }
}

/** @param {string} name */
const keyOf = (name) => name.trim().toLowerCase()

/**
 * Replace one section's body; a new name is added at the end, an empty body
 * removes the section. Names match case-insensitively.
 * @param {string} notes
 * @param {string} name
 * @param {string} body
 * @returns {{text:string, action:'replaced'|'added'|'removed'|'absent'}}
 */
export function replaceSection(notes, name, body) {
  const title = String(name ?? '').replace(/\s+/g, ' ').trim()
  if (!title) throw new Error('section name is empty')
  const { head, sections } = splitNotes(notes)
  const next = String(body ?? '').trim()
  const i = sections.findIndex((s) => keyOf(s.name) === keyOf(title))
  /** @type {'replaced'|'added'|'removed'|'absent'} */
  let action
  if (i >= 0 && next) {
    sections[i] = { name: sections[i].name, body: next }
    action = 'replaced'
  } else if (i >= 0) {
    sections.splice(i, 1)
    action = 'removed'
  } else if (next) {
    sections.push({ name: title, body: next })
    action = 'added'
  } else {
    action = 'absent'
  }
  return { text: joinNotes(head, sections), action }
}

/**
 * @param {string} head
 * @param {{name:string, body:string}[]} sections
 */
export function joinNotes(head, sections) {
  const parts = head ? [head] : []
  for (const s of sections) parts.push(`## ${s.name}\n${s.body}`)
  return parts.join('\n\n')
}

/** Section names in order. @param {string} notes */
export const sectionNames = (notes) => splitNotes(notes).sections.map((s) => s.name)
