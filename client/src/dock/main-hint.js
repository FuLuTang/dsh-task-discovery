// Wording of the new-conversation hint when the main conversation is missing. Pure.

/** Dictionary key for the main-missing hint of a given state (null = generic). Pure. */
export function mainHintKey(state) {
  switch (state) {
    case 'never-created': return 'hint.main.never-created'
    case 'archived': return 'hint.main.archived'
    case 'workspace-missing': return 'hint.main.workspace-missing'
    case 'log-missing': return 'hint.main.log-missing'
    default: return 'hint.mainMissing'
  }
}
