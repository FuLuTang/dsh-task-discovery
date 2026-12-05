// Hard guarantee that the plugin's own conversations (the main conversation
// and every channel conversation) leave the state of the user's other
// software alone: a DSH tool guard (`tools.guard`, evaluated after
// pre-execute policy and before the tool body; it can only deny) on each of
// those agents. Mail: a message may be read only without marking it read;
// tools that send, file, flag or delete mail are refused. Pure: the caller
// registers it and supplies how to tell whether email_read can peek.

/** Mail tools that change mailbox state or send mail: refused outright. */
export const MAIL_WRITE_TOOLS = Object.freeze([
  'email_mark',
  'email_folder_create',
  'email_folder_delete',
  'email_folder_purge',
  'email_folder_rename',
  'email_send',
  'email_reply',
  'email_draft',
  'email_schedule',
])

const WRITE_SET = new Set(MAIL_WRITE_TOOLS)

/**
 * Whether a tool definition's parameters declare `markRead` (dsh-email with
 * the peek option).
 * @param {any} definition
 */
export function declaresMarkRead(definition) {
  if (!definition) return false
  const p = definition.parameters ?? definition.inputSchema ?? definition.schema ?? null
  try {
    if (p?.properties && Object.hasOwn(p.properties, 'markRead')) return true
    return JSON.stringify(p ?? {}).includes('"markRead"')
  } catch {
    return false
  }
}

/**
 * The guard function.
 * @param {{peekSupported:(exec:any)=>boolean}} deps
 * @returns {(exec:any)=>({reason:string, info?:{name:string, code:string}}|undefined)}
 */
export function createStateGuard({ peekSupported }) {
  return (exec) => {
    const name = String(exec?.name ?? '')
    if (WRITE_SET.has(name)) {
      return {
        reason: `${name} is not available in the task-discovery plugin's conversations: they only observe the user's mail and must not send, file, flag or delete anything. Report what the user should do instead; reading stays possible with email_list, email_search and email_read with markRead: false.`,
        info: { name: 'TaskDiscoveryReadOnly', code: 'TD_READ_ONLY' },
      }
    }
    if (name === 'email_read') {
      let supported = false
      try {
        supported = Boolean(peekSupported(exec))
      } catch {
        supported = false
      }
      if (!supported) {
        return {
          reason: 'email_read is not available here: this version of the mail plugin can only read a message by marking it read, and the task-discovery plugin must not change the user\'s unread state. Use email_list or email_search (sender, subject, date and preview) instead.',
          info: { name: 'TaskDiscoveryReadOnly', code: 'TD_READ_ONLY' },
        }
      }
      const args = exec?.arguments ?? {}
      if (args.markRead !== false) {
        return {
          reason: 'email_read must be called with markRead: false here, so the message stays as read or unread as it was (the task-discovery plugin must not change the user\'s unread state). Call it again with markRead: false.',
          info: { name: 'TaskDiscoveryReadOnly', code: 'TD_READ_ONLY' },
        }
      }
    }
    return undefined
  }
}
