// Hard guarantee that the plugin's own conversations (the main conversation
// and every channel conversation) leave the state of the user's other
// software alone: a DSH tool guard (`tools.guard`, evaluated after
// pre-execute policy and before the tool body; it can only deny) on each of
// those agents. Mail: a message may be read only without marking it read;
// tools that send, file, flag or delete mail are refused. Shell commands
// (bash, pwsh) run only when every part matches the command allowlist
// (host/core/cli-allow.js). Pure: the caller registers it and supplies how to
// tell whether email_read can peek and the rules in force.

import { checkCommand } from './core/cli-allow.js'

/** Shell tools whose commands are checked against the allowlist. */
export const SHELL_TOOLS = Object.freeze(['bash', 'pwsh'])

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
 * @param {{peekSupported:(exec:any)=>boolean, cliRules?:()=>{pattern:string}[], role?:'main'|'channel'}} deps
 * @returns {(exec:any)=>({reason:string, info?:{name:string, code:string}}|undefined)}
 */
export function createStateGuard({ peekSupported, cliRules = () => [], role = 'channel' }) {
  return (exec) => {
    const name = String(exec?.name ?? '')
    if (SHELL_TOOLS.includes(name)) {
      const command = String(exec?.arguments?.command ?? '')
      /** @type {{pattern:string}[]} */
      let rules = []
      try {
        rules = cliRules() ?? []
      } catch {
        rules = []
      }
      const res = checkCommand(command, rules)
      if (res.ok) return undefined
      const where = res.part ? `"${res.part.slice(0, 200)}": ` : ''
      const how = role === 'main'
        ? 'If every command a narrow rule would match leaves outside state unchanged (no unread/read flags, notifications or remote data), add it with td_cli_allow and say why; while its effect is unclear, use another way to read.'
        : 'If you need it, ask the main agent in your report to allow it: give the exact command and what it is for; it adds a rule only when the command changes no outside state.'
      return {
        reason: `Command refused — ${where}${res.why}. The plugin's conversations may run only commands on its allowlist, because many reads change state on a server (fetching a list can clear its unread count) and the file sandbox cannot see that. ${how}`,
        info: { name: 'TaskDiscoveryCommandNotAllowed', code: 'TD_CLI_NOT_ALLOWED' },
      }
    }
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
