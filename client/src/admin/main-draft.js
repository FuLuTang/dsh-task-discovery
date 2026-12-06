// "New channel" asks the main conversation to create one: open it and leave a starting sentence in
// its composer, never sent. Pure apart from what is passed in; covered by node:test.

/**
 * The draft to leave: the sentence, followed by what the user had already typed there (kept, not
 * replaced).
 * @param {string} sentence
 * @param {string|undefined|null} existing
 */
export function draftWith(sentence, existing) {
  const rest = typeof existing === 'string' ? existing.trim() : ''
  if (!rest) return sentence
  if (rest.startsWith(sentence.trim())) return existing
  return `${sentence}${rest}`
}

/**
 * Open a conversation and fill its composer. The composer of a conversation that was not on screen
 * appears a few frames after the switch, so it is looked up again for a short while.
 * @param {{sessionId:string, text:string, openSession:(id:string)=>Promise<boolean>,
 *   inputFor:(id:string)=>any, wait?:(ms:number)=>Promise<void>, tries?:number}} opts
 * @returns {Promise<boolean>} true when the draft was written.
 */
export async function openWithDraft({ sessionId, text, openSession, inputFor, wait = ms => new Promise(r => setTimeout(r, ms)), tries = 20 }) {
  if (!sessionId || !(await openSession(sessionId))) return false
  for (let i = 0; i < tries; i += 1) {
    const input = inputFor(sessionId)
    if (input && typeof input.setDraft === 'function') {
      let existing = ''
      try { existing = input.state?.getSnapshot?.()?.draft ?? '' } catch {}
      input.setDraft(draftWith(text, existing))
      try { input.focus?.() } catch {}
      return true
    }
    await wait(100)
  }
  return false
}
