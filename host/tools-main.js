// The main agent's td_ tools. Every write goes through host/ops.js (one
// transaction + change log, actor 'main-agent' and the current turn source).
// Specs are plain objects; agents.js wraps them with DSH defineTool.

import * as ops from './ops.js'
import { HOW_TO_USE_REMINDER, channelReminders, cliRuleReminders, missingHowToUse, withReminders } from './core/reminders.js'
import { ACTIONS, CLOSE_REASONS, TRIGGERS, URGENCIES, searchTombstones, normalizeText, eventOutcome } from './core/events.js'
import { getList, GLOBAL_SCOPE, WORKSPACE_TYPES } from './core/lists.js'
import { formatLocalTime, formatAgo } from './core/wake.js'
import { ICON_NAMES } from './core/icon-names.generated.js'
import { brandSlugs } from './icon-assets.js'
import { compact, fitList, gapTools, leadAddTool, sessionReadTools } from './tools-channel.js'
import { localDateKey } from './core/budget.js'
import { LEAD_OUTCOMES, leadNotYet } from './core/leads.js'
import { CARD_DATES, clip, TITLE_TIMING } from './prompts.js'
import { isPlainObject } from './core/util.js'
import { NOTES_MAX } from './core/notes.js'
import { activeRules } from './core/cli-allow.js'
import { checkScript } from './core/script-check.js'

/** @typedef {import('./tools-channel.js').ToolSpec} ToolSpec */
/** @typedef {import('./core/types.js').TdEvent} TdEvent */
/** @typedef {import('./core/types.js').TdChannel} TdChannel */

/**
 * @typedef {object} MainToolDeps
 * @property {import('./store.js').Store} store
 * @property {import('./config.js').ConfigService} config
 * @property {()=>number} now
 * @property {import('./core/budget.js').TzOffset} tz
 * @property {(prefix:string)=>string} [newId]
 * @property {()=>'user'|'report'|'feedback'|'discovery'|'schedule'} turnSource
 * @property {()=>boolean} isUserTurn true only when the open turn was started by the user's own message
 * @property {(channelId:string)=>{scripts:string, state:string}} channelDirs
 * @property {(channelId:string)=>Promise<void>} ensureChannelDirs
 * @property {(channelId:string)=>Promise<unknown>} runChannelScripts
 * @property {(channelId:string)=>{woken:boolean, reason:string}} trialWake
 * @property {(channelId:string)=>Promise<string>} ensureChannelSession the channel's conversation (created when it has none usable); returns its session id
 * @property {(channelId:string)=>'ok'|'archived'|'missing'|'none'} channelSessionState
 * @property {(channelId:string, question:string, signal?:AbortSignal)=>Promise<{ok:boolean, answer:string, error?:string|null, calls:number, code?:string, stopped?:string}>} askChannel
 * @property {(channelId:string, opts:{mergeInto?:string|null, actor?:any, turnSource?:any})=>Promise<any>} deleteChannel
 * @property {(args:{from:string, to:string, scriptIds:string[], actor?:any, turnSource?:any})=>Promise<any>} moveScripts
 * @property {()=>{name:string, description:string}[]|null} listTools tools a channel can be given (null when unknown)
 * @property {()=>Promise<{id:string, path:string, title:string, internal?:boolean, sessionCount?:number}[]>|{id:string, path:string, title:string, internal?:boolean, sessionCount?:number}[]} listWorkspaces
 * @property {()=>any} conversation
 */

/** Config keys that only a user-started turn may change (the user's commitments). */
export const USER_ONLY_CONFIG_KEYS = Object.freeze(['budgetUnits', 'timeZone', 'guardCalls', 'guardMin', 'intensity', 'investigationsPerDay', 'debug'])

/**
 * One-line channel summary for td_channel_list.
 * @param {TdChannel} c
 * @param {()=>number} now
 * @param {string|null} [session] state of its conversation
 */
export function channelLine(c, now, session = null) {
  const ago = (/** @type {number|null} */ ms) => (ms === null ? 'never' : formatAgo(ms, now()))
  const parts = [`${c.id} "${c.name}" ${c.enabled ? 'enabled' : 'disabled'}${c.enabledBy ? ` (by ${c.enabledBy})` : ''}`]
  if (session) parts.push(`conversation=${session}${c.sessionTitle ? ` "${c.sessionTitle}"` : ''}`)
  parts.push(c.scripts.length ? `scripts=${c.scripts.map((s) => s.id + (s.lastError ? '(error)' : '')).join(',')}` : 'no scripts')
  parts.push(`tools=${c.tools === null ? 'all' : c.tools.length}`)
  if (c.shell) parts.push('shell')
  parts.push(`lastWake ${ago(c.lastWakeAt)}`)
  if (c.failStreak) parts.push(`failStreak=${c.failStreak}`)
  if (c.pending.length) parts.push(`pending=${c.pending.length}`)
  if (missingHowToUse(c)) parts.push(HOW_TO_USE_REMINDER)
  return parts.join(' ')
}

/** Most tools td_tools_list returns per call. */
export const TOOLS_LIST_MAX = 120

/**
 * Group of a tool name: the MCP server for mcp__<server>__<tool>, otherwise
 * the first word of the name (email_list -> email).
 * @param {string} name
 */
export function toolGroup(name) {
  const m = /^mcp__([^_]+(?:_[^_]+)*?)__/.exec(name)
  if (m) return `mcp:${m[1]}`
  const i = name.indexOf('_')
  return i > 0 ? name.slice(0, i) : name
}

/**
 * Tool names of a whitelist that are not available here.
 * @param {string[]|null|undefined} whitelist
 * @param {{name:string}[]|null|undefined} available
 */
export function unknownToolNames(whitelist, available) {
  if (!Array.isArray(whitelist) || !Array.isArray(available)) return []
  const names = new Set(available.map((t) => t.name))
  return whitelist.filter((n) => !names.has(n))
}

/**
 * Brand names the client loads online from theSVG (client/src/ui/remote-brands.js
 * REMOTE_BRANDS, CONTRACT §16; kept equal by a test — client/src is not shipped).
 */
export const REMOTE_BRAND_NAMES = Object.freeze(['outlook', 'outlook-calendar', 'onenote', 'teams', 'onedrive', 'excel', 'word', 'powerpoint', 'sharepoint', 'microsoft-todo', 'microsoft', 'skype', 'slack', 'line', 'asana', 'todoist', 'evernote', 'wecom', 'dingtalk', 'feishu', 'lark'])

/** pushGlobal parameter help (CONTRACT §19). */
const PUSH_GLOBAL_HELP = 'Dedicated workspace items only (ignored on global ones). true also shows this item in every other workspace (except excluded ones); clicking the card there opens a new conversation in this item\'s workspace with the prompt filled in, and the conversations linked in the title go along as references. Use it only for what matters beyond this workspace; a discovery worth seeing in every workspace can use it too. Do not overuse it. Default false.'
const LIST_SCOPE_HELP = 'Use the classified dedicated workspace id if the item belongs there. Otherwise use "global", even when there is a general workspace. General, unclassified and excluded workspaces do not display their own lists.'

/** kind parameter help. */
const KIND_HELP = 'reminder (default): something to do or follow up. discovery: something the user would not look at themselves but that would change what they do next once known, confirmed by reading the material rather than guessed; it may have no channelId.'

/** @param {boolean} required */
function classificationFields(required) {
  return {
    trigger: { type: 'string', ...(required ? { required: true } : {}), enum: [...TRIGGERS], description: 'Why now? incoming: someone contacted the user. deadline: a deadline or scheduled commitment is due. mismatch: a cross-check revealed a specific conflict or omission. external_change: something outside the user’s control changed and affects them. stale: something has sat untouched and is now out of date. opportunity: a new possibility arose without anyone asking. A fresh request is incoming even if it mentions a deadline; an existing due date is deadline. A check prompted by a due date is deadline, not mismatch, unless it uncovered a concrete discrepancy.' },
    action: { type: 'string', ...(required ? { required: true } : {}), enum: [...ACTIONS], description: 'What would the user do? reply: answer a message. submit: deliver work to someone else. fix: check or correct something. decide: make a choice or schedule something. follow_up: seek progress on something pending. aware: just take note. A correction that must be delivered externally is submit; a private revision is fix.' },
    urgency: { type: 'string', ...(required ? { required: true } : {}), enum: [...URGENCIES], description: 'When is action due? overdue: the deadline has passed. within_48h: due in the next 48 hours. this_week: due later than that but still this week. none_or_later: no deadline or due later.' },
  }
}

/** Field help shared by td_event_create and td_event_update: who reads each field. */
const PROMPT_HELP = 'Pasted into the chat input when the user clicks the card; not shown on the card. Write the request in the user\'s voice so an agent with no prior context can help: what they want and the facts it needs. Precise sources, ids, paths, exact times, when the facts were checked and any limits on what the agent may do go here, and only here.'
const DETAIL_HELP = 'Shown on the card when the user hovers. Tell them in one or two plain sentences why this matters now: what the title leaves out — what is at stake, or what stays stuck until it is done — including any uncertainty that affects their choice. The card already shows the source channel and the verification date.'
const TITLE_HELP = `${TITLE_TIMING} Give the user a short line they recognize at a glance. When it is not obvious, say what you found or what the user gains by acting. Link words already in the title to the relevant conversation whenever there is one, even in the same workspace, so the user can resume the work. Never link to this plugin's main or channel conversations. Link to the original page when relevant. Links: [text](https://…) or [text](dsh://session/<sessionId>) (opens the conversation, not a message; session ids come from td_sessions_changed or td_session_tail); percent-encode spaces and parentheses.`
const EVENT_WRITING = `One suggestion per task. ${CARD_DATES} When the situation changes, rewrite the title and detail from scratch for someone seeing this for the first time, and keep the prompt current.`

const EVENT_ICON_HELP = 'The icon shows what the suggestion is about. The source channel is shown separately.'

/** Icon help, with the brand slugs of the icon data read at start. */
const iconHelp = () => {
  const slugs = brandSlugs()
  const brand = slugs.length ? ` It can also be brand:<slug> to use the source's brand logo; available slugs: ${slugs.join(', ')}. Beyond that list, ${REMOTE_BRAND_NAMES.map((n) => `brand:${n}`).join(', ')} are loaded online in the browser, showing a letter tile when they cannot be loaded.` : ''
  return `A built-in icon name or any single emoji. Built-in names: ${ICON_NAMES.join(', ')}.${brand} Emoji and common icon names are shown as colour icons.`
}

/**
 * Compact event view for tool results.
 * @param {TdEvent} e
 * @param {import('./core/budget.js').TzOffset} tz
 * @param {{prompt?:boolean, fullPrompt?:boolean}} [opts]
 */
export function eventView(e, tz, { prompt = false, fullPrompt = false } = {}) {
  const t = (/** @type {number|null} */ ms) => (ms === null || ms === undefined ? null : formatLocalTime(ms, tz))
  /** @type {Record<string, unknown>} */
  const v = { id: e.id, title: e.title, channel: e.channelId }
  if (e.kind === 'discovery') v.kind = 'discovery'
  for (const key of /** @type {const} */ (['trigger', 'action', 'urgency'])) if (e[key]) v[key] = e[key]
  if (e.icon) v.icon = e.icon
  if (e.pushGlobal) v.pushGlobal = true
  if (e.anchor) {
    v.anchor = e.anchor.externalId
    if (e.anchor.url) v.url = e.anchor.url
  }
  if (prompt) {
    if (e.prompt !== null) {
      v.prompt = fullPrompt ? e.prompt : clip(e.prompt, 1500)
      if (!fullPrompt && e.prompt.length > 1500) v.promptTruncated = true
    }
    if (e.detail) v.detail = e.detail
  }
  v.created = t(e.createdAt)
  v.verified = t(e.verifiedAt)
  const outcome = eventOutcome(e)
  if (outcome !== e.status) v.outcome = outcome
  if (e.status === 'active') {
    v.firstShown = t(e.firstShownAt)
    v.lastShown = t(e.lastShownAt)
    v.shownDays = e.shownDays
  } else {
    v.status = e.status
    if (e.statusReason) v.reason = e.statusReason
    v.statusAt = t(e.statusAt)
  }
  return v
}

/**
 * Failed op result → Error with a compact message (and data when useful).
 * @param {any} res
 */
export function opFailure(res) {
  const { ok: _ok, code, message, errors, ...rest } = res ?? {}
  const parts = [String(code ?? 'error')]
  if (message) parts.push(message)
  if (errors) parts.push(errors.map((/** @type {any} */ e) => `${e.field || e.key}: ${e.reason}`).join('; '))
  if (Object.keys(rest).length) parts.push(JSON.stringify(rest))
  return new Error(parts.join(' — '))
}

/**
 * Channel view for the main agent (scripts with their last result, paths).
 * @param {TdChannel} c
 * @param {{scripts:string, state:string}} dirs
 * @param {import('./core/budget.js').TzOffset} tz
 * @param {string|null} [session] state of its conversation
 */
export function channelView(c, dirs, tz, session = null) {
  const t = (/** @type {number|null} */ ms) => (ms === null || ms === undefined ? null : formatLocalTime(ms, tz))
  return {
    id: c.id,
    name: c.name,
    icon: c.icon,
    enabled: c.enabled,
    enabledBy: c.enabledBy ?? null,
    builtin: c.builtin ?? undefined,
    conversation: { state: session ?? (c.sessionId ? 'ok' : 'none'), sessionId: c.sessionId ?? null, title: c.sessionTitle ?? null },
    instructions: c.instructions,
    howToUse: c.howToUse ?? '',
    scripts: c.scripts.map((s) => ({ id: s.id, argv: s.argv, mode: s.mode, description: s.description, timeoutSec: s.timeoutSec, lastRunAt: t(s.lastRunAt), lastError: s.lastError })),
    tools: c.tools,
    shell: c.shell,
    passEnv: c.passEnv,
    writablePaths: c.writablePaths,
    model: c.model,
    minWakeIntervalMin: c.minWakeIntervalMin,
    lastWakeAt: t(c.lastWakeAt),
    failStreak: c.failStreak,
    pendingCount: c.pending.length,
    scriptsDir: dirs.scripts,
    stateDir: dirs.state,
  }
}

/**
 * @param {Pick<MainToolDeps, 'store'|'tz'|'conversation'|'listWorkspaces'> & Partial<Pick<MainToolDeps, 'turnSource'>>} deps
 * @returns {ToolSpec[]}
 */
export function workspaceTools(deps) {
  const { store, tz } = deps
  return [
    {
      name: 'td_workspace_list',
      description: "List the user's DSH workspaces with type, description, active event count and when the user last sent a message there.",
      parameters: {},
      async execute() {
        const dsh = await deps.listWorkspaces()
        const src = deps.conversation()
        /** @type {Record<string, number|null>} */
        const activity = (src ? await src.workspaceActivity() : null) ?? {}
        const { lists } = store.getState()
        const rows = dsh.map((w) => {
          const e = Object.hasOwn(lists.workspaces, w.id) ? lists.workspaces[w.id] : null
          return {
            id: w.id,
            title: w.title,
            path: w.path,
            type: e?.type ?? (w.internal ? 'excluded' : 'general'),
            classified: e?.classified ?? Boolean(w.internal),
            setBy: e?.setBy ?? null,
            description: e?.description ?? '',
            active: e ? e.eventIds.length : 0,
            lastUserMessage: activity[w.id] ? formatLocalTime(/** @type {number} */ (activity[w.id]), tz) : null,
            ...(w.internal ? { internal: true } : {}),
          }
        })
        const fit = fitList(rows, { hint: 'td_list_get with a workspace id shows one workspace' })
        return JSON.stringify(fit.omitted ? { workspaces: fit.items, omitted: fit.omitted, more: fit.more } : fit.items)
      },
    },
    {
      name: 'td_workspace_set',
      description: "Set a workspace's type and/or description; marks it classified. Internal workspaces are read-only. Never change a type set by the user.",
      parameters: {
        id: { type: 'string', required: true, description: 'Workspace id.' },
        type: { type: 'string', enum: [...WORKSPACE_TYPES] },
        description: { type: 'string', description: 'What the workspace is for (helps you choose lists).' },
      },
      async execute(a) {
        const patch = {}
        if (a.type !== undefined) /** @type {any} */ (patch).type = a.type
        if (a.description !== undefined) /** @type {any} */ (patch).description = a.description
        const dsh = await deps.listWorkspaces()
        const hit = dsh.find((w) => w.id === a.id)
        if (hit && !Object.hasOwn(store.getState().lists.workspaces, a.id)) {
          await ops.syncWorkspacesOp(store, { workspaces: dsh, internalIds: dsh.filter((w) => w.internal).map((w) => w.id) })
        }
        const res = await ops.updateWorkspaceOp(store, {
          id: a.id, patch, internal: Boolean(hit?.internal), sessionCount: hit?.sessionCount,
          actor: deps.turnSource ? 'main-agent' : 'system', turnSource: deps.turnSource?.(),
        })
        if (!res.ok) throw opFailure(res)
        return compact({ id: res.workspace.id, type: res.workspace.type, description: res.workspace.description, setBy: res.workspace.setBy })
      },
    },
  ]
}

/**
 * @param {MainToolDeps} deps
 * @returns {ToolSpec[]}
 */
export function mainToolSpecs(deps) {
  const { store, config, now, tz } = deps
  const actor = () => ({ actor: /** @type {const} */ ('main-agent'), turnSource: deps.turnSource(), ...(deps.newId ? { newId: deps.newId } : {}) })
  const view = (/** @type {TdEvent} */ e, /** @type {{prompt?:boolean}} */ o = {}) => eventView(e, tz, o)
  /**
   * Check scripts the main agent sets against the command allowlist.
   * @param {unknown} scripts
   */
  const refusedScripts = (scripts) => {
    /** @type {{command:string, why:string}[]} */
    const refused = []
    if (!Array.isArray(scripts)) return refused
    const rules = activeRules(/** @type {any} */ (store.getState()))
    for (const sc of scripts) refused.push(...checkScript(/** @type {any} */ (sc), rules).refused)
    return refused
  }

  /** unknownTools of a channel's whitelist (omitted when none or when the tool list is unknown). @param {TdChannel} c */
  const unknownOf = (c) => {
    const unknown = unknownToolNames(c.tools, deps.listTools())
    return unknown.length ? { unknownTools: unknown } : {}
  }

  /** @type {ToolSpec[]} */
  const tools = [
    {
      name: 'td_event_create',
      description: `Create a suggestion in a list. When an active event already has the same anchorId, that event is updated instead (omitted fields keep their values; it stays where it is). A full list rejects the call and returns its contents. The result names related tombstones. Verify uncertain claims against the original or another reliable source. ${EVENT_WRITING}`,
      parameters: {
        scope: { type: 'string', required: true, description: LIST_SCOPE_HELP },
        prompt: { type: 'string', description: PROMPT_HELP },
        detail: { type: 'string', description: DETAIL_HELP },
        title: { type: 'string', required: true, description: TITLE_HELP },
        channelId: { type: 'string', description: 'Channel the information came from. Required for a reminder; a discovery may omit it.' },
        kind: { type: 'string', enum: ['reminder', 'discovery'], description: KIND_HELP },
        ...classificationFields(true),
        leadId: { type: 'string', description: 'Lead this suggestion comes from; its eventId is set to the new event.' },
        icon: { type: 'string', required: true, description: `${EVENT_ICON_HELP} ${iconHelp()}` },
        anchorId: { type: 'string', description: 'External id of the tracked object (issue, mail, session id...), as the channel reports it.' },
        anchorUrl: { type: 'string', description: 'http(s) address of the tracked object, handed to the channel scripts; needs anchorId. It is not shown to the user: links for the user go inline in the title.' },
        pushGlobal: { type: 'boolean', description: PUSH_GLOBAL_HELP },
        position: { type: 'integer', description: 'Index to insert at; default the end.' },
      },
      async execute(a) {
        const input = { title: a.title, prompt: a.prompt, detail: a.detail, channelId: a.channelId, trigger: a.trigger, action: a.action, urgency: a.urgency, ...(a.kind !== undefined ? { kind: a.kind } : {}), ...(a.icon !== undefined ? { icon: a.icon } : {}), ...(a.pushGlobal !== undefined ? { pushGlobal: a.pushGlobal } : {}) }
        if (a.anchorId !== undefined) /** @type {any} */ (input).anchor = { externalId: a.anchorId, ...(a.anchorUrl !== undefined ? { url: a.anchorUrl } : {}) }
        else if (a.anchorUrl !== undefined) throw new Error('anchorUrl needs anchorId')
        const res = await ops.createEventOp(store, { input, scope: a.scope, config: config.get(), position: a.position, ...actor() })
        if (!res.ok) throw opFailure(res)
        // The event exists either way; a failed link is reported next to it, not thrown.
        let leadLink
        if (a.leadId !== undefined) {
          const linked = await ops.setLeadEventOp(store, { id: String(a.leadId), eventId: res.event.id, ...actor() })
          leadLink = linked.ok ? { leadId: String(a.leadId), linked: true } : { leadId: String(a.leadId), linked: false, error: opFailure(linked).message }
        }
        if (res.updated) return compact({ updated: true, note: 'An active event with this anchor existed; it was updated in place.', event: view(res.event), leadLink })
        const stones = fitList((res.relatedTombstones ?? []).map((s) => ({ ...s, statusAt: formatLocalTime(s.statusAt, tz) })), { maxChars: 8000, hint: 'td_event_search with status "tombstone" lists them all' })
        return JSON.stringify({ created: true, event: view(res.event), relatedTombstones: stones.items, ...(leadLink ? { leadLink } : {}), ...(stones.omitted ? { tombstonesOmitted: stones.omitted, more: stones.more } : {}) })
      },
    },
    {
      name: 'td_event_update',
      description: `Edit an active event; also marks it verified now. ${EVENT_WRITING}`,
      parameters: {
        id: { type: 'string', required: true, description: 'Event id.' },
        scope: { type: 'string', description: `Move to this list; omit to keep the current list. ${LIST_SCOPE_HELP}` },
        ...classificationFields(false),
        prompt: { type: 'string', description: PROMPT_HELP },
        detail: { type: 'string', description: DETAIL_HELP },
        title: { type: 'string', description: TITLE_HELP },
        kind: { type: 'string', enum: ['reminder', 'discovery'], description: KIND_HELP },
        icon: { oneOf: [{ type: 'string' }, { type: 'null' }], description: `${EVENT_ICON_HELP} Built-in name, emoji or brand:<slug> (see td_event_create for names, including those loaded online in the browser). Null clears the icon.` },
        anchorUrl: { type: 'string', description: 'New http(s) address of the anchor (not shown; links for the user go in the title).' },
        pushGlobal: { type: 'boolean', description: PUSH_GLOBAL_HELP },
      },
      async execute(a) {
        /** @type {Record<string, unknown>} */
        const patch = {}
        for (const k of ['title', 'prompt', 'detail', 'kind', 'trigger', 'action', 'urgency', 'icon', 'anchorUrl', 'pushGlobal']) if (a[k] !== undefined) patch[k] = a[k]
        const res = await ops.updateEventOp(store, { id: a.id, patch, scope: a.scope, listCap: config.get().listCap, ...actor() })
        if (!res.ok) throw opFailure(res)
        return compact({ updated: true, event: view(/** @type {TdEvent} */ (res.event)) })
      },
    },
    {
      name: 'td_event_close',
      description: 'Close active events that are no longer worth showing. They become tombstones (reason closed-by-agent) and leave their lists.',
      parameters: {
        items: {
          type: 'array', required: true, description: '1–100 events and their individual closure reasons.',
          items: {
            type: 'object', additionalProperties: false,
            properties: {
              id: { type: 'string', required: true, description: 'Event id.' },
              reason: { type: 'string', required: true, enum: [...CLOSE_REASONS], description: 'time_passed: the event is no longer relevant because its time has passed. done: the task is already complete. replaced: a newer event has replaced this one. mistaken: the original suggestion was a mistake.' },
            },
          },
        },
      },
      async execute(a) {
        if (!Array.isArray(a.items) || !a.items.length || a.items.length > 100) throw new Error('items must contain 1–100 events')
        for (const item of a.items) {
          if (typeof item?.id !== 'string' || !item.id.trim()) throw new Error('Each item requires an event id')
          if (!CLOSE_REASONS.includes(item.reason)) throw new Error(`reason must be one of ${CLOSE_REASONS.join(', ')}`)
        }
        /** @type {Record<string, string>} */
        const out = {}
        for (const { id, reason } of a.items) {
          const res = await ops.transitionEventOp(store, { id, to: 'invalid', reason: 'closed-by-agent', closeReason: reason, ...actor() })
          out[id] = res.ok ? (res.changed ? 'closed' : `already ${res.event.status}`) : String(/** @type {any} */ (res).code)
        }
        return compact(out)
      },
    },
    {
      name: 'td_event_search',
      description: 'Search events, including tombstones. Newest first; prompts are shortened to 200 characters unless `ids` is given, which returns those events with their full prompts.',
      parameters: {
        ids: { type: 'array', items: { type: 'string' }, description: 'Return exactly these events (any status) with full prompts; other filters are ignored.' },
        query: { type: 'string', description: 'Text matched against title, detail, prompt and anchor; empty matches everything.' },
        status: { type: 'string', enum: ['active', 'tombstone', 'all'], description: 'Default all.' },
        channelId: { type: 'string', description: 'Only this channel.' },
        limit: { type: 'integer', description: '1-50; default 10.' },
      },
      execute(a) {
        if (Array.isArray(a.ids) && a.ids.length) {
          const found = a.ids.slice(0, 50).map((id) => store.getEvent(String(id))).filter(Boolean)
          const fit = fitList(found.map((e) => view(/** @type {TdEvent} */ (e), { prompt: true, fullPrompt: true })))
          const missing = a.ids.filter((id) => !store.getEvent(String(id)))
          return JSON.stringify({ events: fit.items, ...(missing.length ? { notFound: missing } : {}), ...(fit.omitted ? { omitted: fit.omitted, more: 'ask for fewer ids at a time' } : {}) })
        }
        const limit = Math.max(1, Math.min(50, Number.isInteger(a.limit) ? a.limit : 10))
        const status = a.status ?? 'all'
        let events = store.listEvents()
        if (a.channelId) events = events.filter((e) => e.channelId === a.channelId)
        /** @type {TdEvent[]} */
        let hits = []
        if (status !== 'active') hits.push(...searchTombstones(events, { q: a.query ?? '', limit: 10_000 }).items)
        if (status !== 'tombstone') {
          const needle = normalizeText(a.query ?? '')
          hits.push(...events.filter((e) => e.status === 'active' && (!needle || [e.title, e.prompt, e.detail, e.anchor?.externalId, e.anchor?.url].some((s) => s && normalizeText(s).includes(needle)))))
        }
        const time = (/** @type {TdEvent} */ e) => (e.status === 'active' ? e.verifiedAt : e.statusAt ?? e.createdAt)
        hits = hits.sort((x, y) => time(y) - time(x))
        const fit = fitList(hits.slice(0, limit).map((e) => ({ ...view(e), prompt: clip(e.prompt ?? e.detail ?? '', 200) })))
        return JSON.stringify({ total: hits.length, events: fit.items, ...(fit.omitted || hits.length > limit ? { omitted: fit.omitted + Math.max(0, hits.length - limit), more: 'narrow the query or channelId' } : {}) })
      },
    },
    {
      name: 'td_list_get',
      description: 'Read one list in display order, with each event\'s prompt and display facts.',
      parameters: {
        scope: { type: 'string', required: true, description: '"global" or a workspace id.' },
      },
      execute(a) {
        const lists = store.getState().lists
        const ids = getList(lists, a.scope)
        if (!ids) throw new Error(`unknown scope ${a.scope}`)
        const ws = a.scope === GLOBAL_SCOPE ? null : lists.workspaces[a.scope]
        const listed = ids.map((id) => store.getEvent(id)).filter((e) => e && e.status === 'active')
        const fit = fitList(listed.map((e) => view(/** @type {TdEvent} */ (e), { prompt: true })))
        const keptIds = new Set(fit.items.map((e) => /** @type {any} */ (e).id))
        const left = listed.map((e) => /** @type {TdEvent} */ (e).id).filter((id) => !keptIds.has(id))
        if (left.length) fit.more = `td_event_search with ids ${JSON.stringify(left)} returns them`
        if (fit.items.some((e) => /** @type {any} */ (e).truncated || /** @type {any} */ (e).promptTruncated)) fit.more = `${fit.more ? `${fit.more}; ` : ''}prompts marked truncated: td_event_search with their ids returns them in full`
        return JSON.stringify({
          scope: a.scope,
          ...(ws ? { type: ws.type, classified: ws.classified, description: ws.description } : {}),
          cap: config.get().listCap,
          events: fit.items,
          ...(fit.omitted ? { omitted: fit.omitted } : {}),
          ...(fit.more ? { more: fit.more } : {}),
        })
      },
    },
    {
      name: 'td_list_set',
      description: 'Set the complete order of one list. Ids now in another list move here. Every id currently in this list must stay; to drop one, close it or move it into another list.',
      parameters: {
        scope: { type: 'string', required: true, description: LIST_SCOPE_HELP },
        eventIds: { type: 'array', required: true, items: { type: 'string' }, description: 'Active event ids in display order.' },
      },
      async execute(a) {
        const res = await ops.setListOp(store, { scope: a.scope, eventIds: a.eventIds, listCap: config.get().listCap, ...actor() })
        if (!res.ok) throw opFailure(res)
        return 'ok'
      },
    },
    {
      name: 'td_channel_list',
      description: 'List channels, one line each: enabled or disabled and who switched it last (user = the user in the admin page, agent = you), the state and title of its conversation, scripts, last wake, failures, pending items. Disabled channels are listed too. With id, return that channel\'s full settings, script results and directories.',
      parameters: { id: { type: 'string', description: 'Channel to show in full.' } },
      execute(a) {
        const session = (/** @type {string} */ cid) => deps.channelSessionState(cid)
        if (a?.id) {
          const c = store.getChannel(a.id)
          if (!c || c.deleted) throw new Error(`channel ${a.id} not found`)
          const v = channelView(c, deps.channelDirs(c.id), tz, session(c.id))
          const scripts = fitList(v.scripts, { maxChars: 12_000, hint: 'the script files are in scriptsDir' })
          const full = { ...v, instructions: clip(v.instructions, 6000), scripts: scripts.items, ...(scripts.omitted ? { scriptsOmitted: scripts.omitted, more: scripts.more } : {}) }
          return JSON.stringify(missingHowToUse(c) ? { ...full, reminder: HOW_TO_USE_REMINDER } : full)
        }
        const channels = store.listChannels().filter((c) => !c.deleted).sort((x, y) => x.createdAt - y.createdAt)
        return channels.map((c) => channelLine(c, now, session(c.id))).join('\n') || '(no channels)'
      },
    },
    {
      name: 'td_channel_upsert',
      description: `Create a channel (omit id) or change one; fields you omit keep their values. A new channel is enabled (unless enabled:false) and, when enabled, gets its conversation at once. The result has the channel's scripts and state directories — write script files there, then set \`scripts\` — and unknownTools (td_tools_list lists the real names). Changes apply from the channel's next turn.
Setting up a channel:
- One source per channel, usually one account or store; a new project is not a new channel.
- Give it the tools its content needs (PDF or Office documents, images, archives, web pages, JSON or HTML), or shell with a converter on this machine; the file-reading tool reads text only.
- Instructions ask for the content of changes (what a message says, what a document now says, what a change contains), not only that something changed or whether the user must act; a channel that reports only status gives you nothing to compare.
- Instructions also say what the channel needs to know about the user to judge what matters to them in this source; update them when that changes.
- Scripts notice when an item changes, not only that it exists: at least modification time, size, version or revision id, better what was added; no full copies needed.
- For non-built-in channels, fill howToUse so other conversations know where to find this source.
- After changing scripts, instructions or tools, try it: td_channel_run_scripts with wake, then read the report.`,
      parameters: {
        id: { type: 'string', description: 'Channel to change; omit to create one.' },
        name: { type: 'string', description: 'Display name; required when creating.' },
        icon: { type: 'string', description: `Icon for the source channel. ${iconHelp()}` },
        instructions: { type: 'string', description: 'What the channel watches and what its conversation should report; given to it on every turn.' },
        howToUse: { type: 'string', description: 'For non-built-in channels, one line (at most 300 characters) for every other conversation: what the source holds and how to reach it. Shown with the channel name in their context while the channel is enabled.' },
        scripts: {
          type: 'array',
          description: 'Complete script list (replaces the old one). Scripts run every script round without a model, as argv without a shell. A script is a node or Python program (argv[0] "node" means the host Node; "python3" or "python") or a single allowed command; other interpreters (bash, sh, ruby, perl…) are refused, because the runtime protection fully covers only Node and Python. Working directory channels/<id>/, sandboxed: writes allowed only in the state directory and writablePaths. stdin is JSON {progress, anchors:[{externalId,url}], now} (times are epoch milliseconds). json mode prints {"items":[{"externalId","url","time","text"}], "anchors":{"<externalId>":"open"|"closed"|"unknown"}, "progress":<any>}: items are new findings (empty = nothing new); anchors omitted = no change, closed removes the event, open marks it verified; progress is passed back next run. Emit integers outside the JavaScript safe integer range as JSON strings. snapshot mode prints any text; the first run only records its hash, a later change becomes one item. A failed run (non-zero exit, timeout, invalid JSON, output over 256 KB) does not advance progress. Every run that reports new items starts a turn in the channel conversation and spends model calls, so a script that always reports something is a timer; channels without scripts are woken every quiet interval anyway.',
          items: {
            type: 'object',
            additionalProperties: false,
            properties: {
              id: { type: 'string', description: 'Keep the existing id to keep its progress.' },
              argv: { type: 'array', required: true, items: { type: 'string' } },
              mode: { type: 'string', enum: ['json', 'snapshot'], description: 'Default json.' },
              description: { type: 'string' },
              timeoutSec: { type: 'integer', description: '1-600; default 60.' },
            },
          },
        },
        tools: {
          oneOf: [{ type: 'array', items: { type: 'string' } }, { type: 'null' }],
          description: 'Tool names the channel conversation may use. null = no limit, which sends all 200+ host tool definitions with every model call; prefer a short list such as ["read","grep","web_fetch"].',
        },
        shell: { type: 'boolean', description: 'Allow the channel conversation bash (or PowerShell on Windows), for example to run a converter for content the other tools cannot read. Default false.' },
        passEnv: { type: 'array', items: { type: 'string' }, description: 'Environment variable names passed to scripts (credential-like variables are stripped otherwise).' },
        writablePaths: { type: 'array', items: { type: 'string' }, description: 'Absolute directories that scripts and the channel conversation may also write.' },
        model: { oneOf: [{ type: 'object', additionalProperties: false, properties: { provider: { type: 'string', required: true }, model: { type: 'string', required: true }, reasoningEffort: { type: 'string' } } }, { type: 'null' }], description: 'Model of the channel conversation; null = the configured channel model. Omit reasoningEffort for the model default.' },
        minWakeIntervalMin: { type: 'number', description: 'Minimum minutes between wakes for new items; default 0.' },
        enabled: { type: 'boolean', description: 'Switch the channel on or off; recorded as switched by you. A channel the user switched (enabledBy user in td_channel_list) is changed only when the user asks here. A disabled channel keeps its conversation and settings but does not run.' },
      },
      async execute(a) {
        const { id, ...body } = a ?? {}
        for (const k of Object.keys(body)) if (body[k] === undefined) delete body[k]
        // Scripts are command lines too: every command they start must be on the command allowlist.
        const refused = refusedScripts(body.scripts)
        if (refused.length) {
          throw new Error(`scripts refused: ${refused.map((r) => `"${r.command.slice(0, 200)}" (${r.why})`).join('; ')}. Scripts may start only commands on the command allowlist (td_cli_list), because many reads change state on a server; add a narrow rule with td_cli_allow when you are sure a command changes no outside state.`)
        }
        if (id && typeof body.enabled === 'boolean') {
          const cur = store.getChannel(id)
          if (cur && !cur.deleted && cur.enabledBy === 'user' && cur.enabled !== body.enabled && !deps.isUserTurn()) {
            throw new Error(`The user switched this channel ${cur.enabled ? 'on' : 'off'} in the admin page (enabledBy user); in a turn the user did not start, only the user changes that. Nothing was changed.`)
          }
        }
        if (!id) {
          const res = await ops.createChannelOp(store, { body, ...actor() })
          if (!res.ok) throw opFailure(res)
          await deps.ensureChannelDirs(res.channel.id).catch(() => {})
          /** @type {string|null} */
          let conversationError = null
          try {
            if (res.channel.enabled) await deps.ensureChannelSession(res.channel.id)
          } catch (err) {
            conversationError = String(/** @type {any} */ (err)?.message ?? err)
          }
          const fresh = store.getChannel(res.channel.id) ?? res.channel
          return compact(withReminders({ created: true, ...(conversationError ? { conversationError: `its conversation was not created yet (created when the channel first runs): ${conversationError}` } : {}), ...unknownOf(fresh), channel: channelView(fresh, deps.channelDirs(res.channel.id), tz, deps.channelSessionState(fresh.id)) }, channelReminders(fresh)))
        }
        const res = await ops.updateChannelOp(store, { id, body, ...actor() })
        if (!res.ok) throw opFailure(res)
        await deps.ensureChannelDirs(res.channel.id).catch(() => {})
        return compact(withReminders({ updated: true, ...unknownOf(res.channel), channel: channelView(res.channel, deps.channelDirs(res.channel.id), tz, deps.channelSessionState(res.channel.id)) }, channelReminders(res.channel)))
      },
    },
    {
      name: 'td_channel_delete',
      description: "Delete a channel for good: its conversation is stopped and archived, its scripts and files are removed. Do it only when the user asks for it (merging channels included). With mergeInto, its active events (and their anchors) move to that channel first; move scripts worth keeping beforehand with td_channel_scripts_move. Built-in channels cannot be deleted, only switched off.",
      parameters: {
        id: { type: 'string', required: true, description: 'Channel to delete.' },
        mergeInto: { type: 'string', description: 'Channel that takes over its active events.' },
      },
      async execute(a) {
        if (!deps.isUserTurn()) throw new Error('Channels are deleted only at the user\'s request, and this turn was not started by the user. Nothing was deleted; note it and ask the user.')
        const res = await deps.deleteChannel(String(a.id), { mergeInto: a.mergeInto ?? null, ...actor() })
        if (!res.ok) throw opFailure(res)
        return JSON.stringify({ deleted: true, archived: res.archived, filesRemoved: res.filesRemoved, ...(a.mergeInto ? { eventsMoved: res.moved } : {}) })
      },
    },
    {
      name: 'td_channel_scripts_move',
      description: "Move scripts from one channel to another with their progress and last results; items they found that are still pending go along. Files the scripts name inside the source channel's directory are copied to the same place under the target (other files they read, and data in the source's state directory, are not).",
      parameters: {
        from: { type: 'string', required: true, description: 'Source channel id.' },
        to: { type: 'string', required: true, description: 'Target channel id.' },
        scriptIds: { type: 'array', required: true, items: { type: 'string' }, description: 'Ids of the scripts to move.' },
      },
      async execute(a) {
        if (!Array.isArray(a.scriptIds) || !a.scriptIds.length) throw new Error('scriptIds must be a non-empty array')
        const res = await deps.moveScripts({ from: String(a.from), to: String(a.to), scriptIds: a.scriptIds.map(String), ...actor() })
        if (!res.ok) throw opFailure(res)
        return JSON.stringify({ moved: res.scripts, filesCopied: res.copied, ...(res.failed?.length ? { filesNotCopied: res.failed } : {}) })
      },
    },
    {
      name: 'td_channel_ask',
      description: "Ask a channel a question and wait for its answer (it can look things up with its own tools); the answer is this tool's result and is not relayed again. Several channels can be asked at the same time. A disabled channel cannot be asked.",
      timeoutMs: 45 * 60_000,
      parameters: {
        id: { type: 'string', required: true, description: 'Channel id.' },
        question: { type: 'string', required: true, description: 'The question.' },
      },
      async execute(a, exec) {
        const id = String(a.id)
        const ch = store.getChannel(id)
        if (!ch || ch.deleted) throw new Error(`channel ${id} not found`)
        if (!ch.enabled) throw new Error(`channel ${id} is disabled${ch.enabledBy === 'user' ? ' (switched off by the user)' : ''}; it cannot be asked while it is off`)
        const res = await deps.askChannel(id, String(a.question ?? ''), exec?.signal)
        if (!res.ok && !res.answer) throw new Error(`channel did not answer: ${res.code === 'busy' ? 'it is busy with another turn; ask again later' : res.error ?? 'unknown error'}`)
        // A turn that failed after writing something: its text, with how it ended.
        if (!res.ok) return compact(`${res.answer}\n\n[the channel's turn did not complete: ${res.error ?? res.stopped ?? 'unknown'}${/did not end in time/.test(String(res.error ?? '')) ? '; the rest arrives later as a channel report' : ''}]`)
        return compact(res.answer || '(no answer text)')
      },
    },
    {
      name: 'td_cli_list',
      description: 'List the command allowlist: the rules (regular expressions over a whole command part) that shell commands in your conversation and in channel conversations, and the commands channel scripts start, must match. Each rule shows its source (builtin, agent, user) and why it changes no outside state.',
      parameters: { query: { type: 'string', description: 'Only rules whose pattern or reason contains this text.' } },
      execute(a) {
        const q = String(a?.query ?? '').toLowerCase()
        const rules = activeRules(/** @type {any} */ (store.getState())).filter((r) => !q || `${r.pattern} ${r.reason}`.toLowerCase().includes(q))
        return rules.map((r) => `${r.id} [${r.source}] /${r.pattern}/ — ${r.reason}`).join('\n') || '(no rules)'
      },
    },
    {
      name: 'td_cli_allow',
      description: "Add a rule to the command allowlist: a regular expression over a whole command part (one command between ; && || |). Add one once you have checked that every command it matches leaves outside state unchanged (read/unread flags, notifications, remote data, the user's files); some reads change state on the server, as fetching a list can clear its unread count. Keep the pattern narrow and give the reason; while a command's effect is unclear, tell the channel and suggest another way to read. The user sees every rule in the admin page and can remove it.",
      parameters: {
        pattern: { type: 'string', required: true, description: 'Regular expression (JavaScript syntax) matched against the whole command part, e.g. "mailtool list( --[a-z-]+)*".' },
        reason: { type: 'string', required: true, description: 'Why every command it matches changes no outside state.' },
      },
      async execute(a) {
        const res = await ops.addCliRuleOp(store, { pattern: a.pattern, reason: a.reason, ...actor() })
        if (!res.ok) throw opFailure(res)
        return JSON.stringify(withReminders({ added: !res.existed, rule: res.rule }, cliRuleReminders(String(a.pattern ?? ''))))
      },
    },
    {
      name: 'td_tools_list',
      description: 'List the tools available on this machine that a channel can be given in its `tools` whitelist, grouped by MCP server or name prefix, each with one line of description. Read-only.',
      parameters: {
        query: { type: 'string', description: 'Only tools whose name, group or description contains these words (all of them, case-insensitive).' },
        group: { type: 'string', description: 'Only this group (as shown in the result, e.g. "mcp:github" or "email").' },
      },
      execute(a) {
        const all = deps.listTools()
        if (!all) throw new Error('The tool list is not available right now (no live main conversation).')
        const words = String(a?.query ?? '').toLowerCase().split(/\s+/).filter(Boolean)
        const rows = all
          .filter((t) => !t.name.startsWith('td_'))
          .map((t) => ({ group: toolGroup(t.name), name: t.name, description: String(t.description ?? '').replace(/\s+/g, ' ').trim().slice(0, 140) }))
          .filter((t) => !a?.group || t.group === a.group)
          .filter((t) => words.every((w) => `${t.name} ${t.group} ${t.description}`.toLowerCase().includes(w)))
          .sort((x, y) => x.group.localeCompare(y.group) || x.name.localeCompare(y.name))
        const shown = rows.slice(0, TOOLS_LIST_MAX)
        /** @type {Record<string, string[]>} */
        const groups = {}
        for (const t of shown) (groups[t.group] ??= []).push(`${t.name}: ${t.description}`)
        const head = `${rows.length} tools${rows.length > shown.length ? ` (first ${shown.length}; narrow with query or group)` : ''}`
        return [head, ...Object.entries(groups).map(([g, lines]) => `[${g}]\n${lines.join('\n')}`)].join('\n')
      },
    },
    {
      name: 'td_channel_run_scripts',
      description: "Run a channel's scripts now and return each script's result and output. Findings are queued for the channel conversation as in a normal round. With wake, the channel conversation is then woken at once to handle them (a channel without scripts checks its source); this call does not wait for that turn, whose result reaches you as a channel report inserted into your current turn at its next step, so there is no need to wait for it (no sleep). The limit on channels running at once applies; the result says whether the channel was woken or why not. A channel not woken because too many are running keeps its findings and is woken at the next script round.",
      parameters: {
        id: { type: 'string', required: true, description: 'Channel id.' },
        wake: { type: 'boolean', description: 'Wake the channel conversation right after the scripts ran. Default false.' },
      },
      async execute(a) {
        const ch = store.getChannel(a.id)
        if (!ch || ch.deleted) throw new Error(`channel ${a.id} not found`)
        const results = await deps.runChannelScripts(a.id)
        const fit = fitList(Array.isArray(results) ? results : [results])
        /** @type {any} */
        let wake
        if (a.wake) {
          const w = deps.trialWake(a.id)
          const why = { stopped: 'the plugin is stopping', 'main-missing': 'there is no main conversation', disabled: 'the channel is switched off', gone: 'the channel no longer exists', budget: "today's weighted token budget is used up", concurrency: 'the most channels allowed at once are already running; it keeps its findings and is woken at the next script round, and channel reports reach your current turn by themselves, so there is no need to wait (no sleep)', busy: 'the channel conversation is already running a turn', nothing: 'it has nothing to handle', unavailable: 'waking is not available' }
          wake = w.woken ? { woken: true, reason: w.reason, note: 'its result arrives as a channel report' } : { woken: false, reason: w.reason, why: /** @type {any} */ (why)[w.reason] ?? w.reason }
        }
        return JSON.stringify({ results: fit.items, ...(fit.omitted ? { omitted: fit.omitted } : {}), ...(wake ? { wake } : {}) })
      },
    },
    ...workspaceTools(deps),
    {
      name: 'td_notes_write',
      description: `Write your notes (at most 20000 characters in all; shown to you on every turn). They hold what you know about the user's projects, plans, who does what and deadlines, each with its source and the date it was last verified. Notes are Markdown split into sections by "## Name" headings. With section, only that section's body is replaced (a new name adds it at the end; empty text removes it) and the others stay as they are; without section, text replaces the whole notes and what you leave out is gone.`,
      parameters: {
        section: { type: 'string', description: 'Section name (the heading without "## "); omit to replace the whole notes.' },
        text: { type: 'string', required: true, description: 'With section: the section body, without its heading. Without section: the complete notes.' },
      },
      async execute(a) {
        const text = typeof a.text === 'string' ? a.text : ''
        if (typeof a.section === 'string' && a.section.trim()) {
          const res = await ops.writeNotesSectionOp(store, { section: a.section, text, ...actor() })
          if (!res.ok) throw new Error(`notes would be ${res.length} characters, over ${NOTES_MAX}; shorten this or another section`)
          return `section ${res.action} (notes ${res.length} chars)`
        }
        if (text.length > NOTES_MAX) throw new Error(`notes must be at most ${NOTES_MAX} characters`)
        await ops.writeNotesOp(store, { text, ...actor() })
        return `saved (${text.length} chars)`
      },
    },
    {
      name: 'td_config',
      description: 'Read the plugin configuration; with patch, change keys first and return the new configuration. budgetUnits (weighted tokens per day), timeZone (IANA), guardCalls, guardMin, intensity, investigationsPerDay and debug are the user\'s limits: they can be changed only in a turn the user started.',
      parameters: {
        patch: {
          type: 'object',
          additionalProperties: true,
          description: 'intensity frugal/balanced/active selects a preset for check intervals and investigationsPerDay.',
        },
      },
      async execute(a) {
        if (a?.patch !== undefined) {
          if (!isPlainObject(a.patch)) throw new Error('patch must be an object')
          const blocked = Object.keys(a.patch).filter((k) => USER_ONLY_CONFIG_KEYS.includes(k))
          if (blocked.length && !deps.isUserTurn()) {
            throw new Error(`${blocked.join(', ')} can be changed only in a turn the user started (here, or in the plugin settings page); nothing was changed`)
          }
          const { config: next, changed } = await config.update(a.patch, { actor: 'main-agent', turnSource: deps.turnSource() })
          return compact({ changed, config: next })
        }
        return compact(config.get())
      },
    },
    ...sessionReadTools({ conversation: deps.conversation, now }),
    ...leadTools(deps),
    ...gapTools(store),
    {
      name: 'td_gap_set',
      description: 'Write a suggestion card explaining what a proposed tool would read. For a replacement, the prompt must ask for a comparison with the current tool before any switch. Alternatively, mark the gap resolved or dropped with a reason.',
      parameters: {
        gapId: { type: 'string', required: true, description: 'Gap id from td_gap_list.' },
        offer: {
          type: 'object', additionalProperties: false,
          properties: {
            title: { type: 'string', required: true, description: 'Short card title.' },
            detail: { type: 'string', required: true, description: 'What the user would gain and what the tool would read.' },
            prompt: { type: 'string', required: true, description: 'Message prefilled in the main conversation for the user to review.' },
          },
        },
        status: { type: 'string', enum: ['resolved', 'dropped'] },
        reason: { type: 'string', description: 'Why the gap is resolved or no longer worth pursuing.' },
      },
      async execute({ gapId, offer, status, reason }) {
        const card = isPlainObject(offer) && status === undefined && reason === undefined
        const close = offer === undefined && ['resolved', 'dropped'].includes(status) && typeof reason === 'string' && reason.trim()
        if (!card && !close) throw new Error('Provide either offer or status with reason.')
        const res = await ops.setGapOp(store, offer ? { gapId, offer } : { gapId, status, reason })
        if (!res.ok) throw new Error(res.code)
        return compact({ id: res.gap.id, status: res.gap.status })
      },
    },
  ]
  return tools
}

/** Characters of a closed lead's conclusion shown by td_lead_list. */
export const LEAD_CONCLUSION_PREVIEW = 300

/**
 * Lead view for td_lead_list and the review wake.
 * @param {import('./core/types.js').TdLead} l
 * @param {import('./core/budget.js').TzOffset} tz
 * @param {number} now
 */
export function leadView(l, tz, now) {
  return {
    id: l.id,
    status: l.status,
    question: l.question,
    ...(l.why ? { why: l.why } : {}),
    ...(l.where ? { where: l.where } : {}),
    ...(l.notBefore ? { notBefore: l.notBefore } : {}),
    ...(leadNotYet(l, localDateKey(now, tz)) ? { notYet: true } : {}),
    from: l.from.kind === 'channel' ? l.from.channelId : 'main',
    added: formatLocalTime(l.createdAt, tz),
    ...(l.status === 'closed' ? { closed: formatLocalTime(l.statusAt, tz), outcome: l.outcome } : {}),
    ...(l.conclusion ? { conclusion: clip(l.conclusion, LEAD_CONCLUSION_PREVIEW) } : {}),
    ...(l.eventId ? { eventId: l.eventId } : {}),
  }
}

/**
 * td_lead_add, td_lead_list, td_lead_close.
 * @param {MainToolDeps} deps
 * @returns {ToolSpec[]}
 */
export function leadTools(deps) {
  const { store, now, tz } = deps
  const actor = () => ({ actor: /** @type {const} */ ('main-agent'), turnSource: deps.turnSource() })
  return [
    leadAddTool({
      add: (input) => ops.addLeadOp(store, { input: { ...input, from: { kind: 'main' } }, ...actor(), ...(deps.newId ? { newId: deps.newId } : {}) }),
      whenFull: 'Close leads that are no longer worth finding out (td_lead_close), then add this one again if it is worth more than them.',
    }),
    {
      name: 'td_lead_list',
      description: 'List leads, oldest first: question, why, where to look, who added it, its not-before date (notYet while that date is ahead); closed ones with their outcome and the start of their conclusion. Closed leads show what was already found out.',
      parameters: {
        status: { type: 'string', enum: ['open', 'closed', 'all'], description: 'Default open.' },
        query: { type: 'string', description: 'Text matched against question, why, where and conclusion; empty matches everything.' },
      },
      execute(a) {
        const status = a?.status ?? 'open'
        const q = typeof a?.query === 'string' ? a.query.trim().toLowerCase() : ''
        const t = now()
        const leads = store.listLeads()
          .filter((l) => status === 'all' || l.status === status)
          .filter((l) => !q || [l.question, l.why, l.where, l.conclusion ?? ''].some((x) => String(x).toLowerCase().includes(q)))
        const fit = fitList(leads.map((l) => leadView(l, tz, t)), { hint: 'narrow it with query or status' })
        return JSON.stringify({ leads: fit.items, ...(fit.omitted ? { omitted: fit.omitted, more: fit.more } : {}) })
      },
    },
    {
      name: 'td_lead_close',
      description: 'Close an open lead with how it ended and what was found. The conclusion stays on record (td_lead_list with status closed), so the same question is not looked into twice.',
      parameters: {
        id: { type: 'string', required: true, description: 'Lead id.' },
        outcome: { type: 'string', required: true, enum: [...LEAD_OUTCOMES], description: 'told: found out, and the user was told (a suggestion; give it leadId); noted: true, but not worth interrupting the user (kept in your notes); nothing: nothing to it; dropped: no longer worth finding out.' },
        conclusion: { type: 'string', required: true, description: 'What was found and what it rests on, or why it was dropped (at most 4000 characters).' },
      },
      async execute(a) {
        const res = await ops.closeLeadOp(store, { id: String(a.id ?? ''), outcome: a.outcome, conclusion: a.conclusion, ...actor() })
        if (res.ok) return compact({ closed: true, lead: leadView(res.lead, tz, now()) })
        if (res.code === 'not-found') throw new Error(`lead ${a.id} not found`)
        if (res.code === 'not-open') throw new Error(`lead ${a.id} is already closed`)
        throw new Error(`${res.code}${res.message ? ` — ${res.message}` : ''}`)
      },
    },
  ]
}

/** Names of every main-agent tool (stable order). */
export const MAIN_TOOL_NAMES = Object.freeze([
  'td_event_create', 'td_event_update', 'td_event_close', 'td_event_search',
  'td_list_get', 'td_list_set',
  'td_channel_list', 'td_channel_upsert', 'td_channel_delete', 'td_channel_scripts_move', 'td_channel_ask', 'td_cli_list', 'td_cli_allow', 'td_tools_list', 'td_channel_run_scripts',
  'td_workspace_list', 'td_workspace_set',
  'td_notes_write', 'td_config',
  'td_sessions_changed', 'td_session_tail',
  'td_lead_add', 'td_lead_list', 'td_lead_close',
  'td_gap_list', 'td_gap_note', 'td_gap_set',
])
