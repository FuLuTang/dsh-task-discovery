// The main agent's td_ tools. Every write goes through host/ops.js (one
// transaction + change log, actor 'main-agent' and the current turn source).
// Specs are plain objects; agents.js wraps them with DSH defineTool.

import * as ops from './ops.js'
import { HOW_TO_USE_REMINDER, channelReminders, cliRuleReminders, missingHowToUse, withReminders } from './core/reminders.js'
import { searchTombstones, normalizeText } from './core/events.js'
import { getList, GLOBAL_SCOPE, WORKSPACE_TYPES } from './core/lists.js'
import { formatLocalTime, formatAgo } from './core/wake.js'
import { ICON_NAMES } from './core/icon-names.generated.js'
import { brandSlugs } from './icon-assets.js'
import { compact, fitList, leadAddTool, sessionReadTools } from './tools-channel.js'
import { INVESTIGATION_MIN_BUDGET, investigationQuota, investigationsToday } from './core/due.js'
import { dailyStatus } from './core/budget.js'
import { INVESTIGATION_MAX_MIN } from './investigate.js'
import { clip } from './prompts.js'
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
 * @property {()=>Promise<{id:string, path:string, title:string, internal?:boolean}[]>|{id:string, path:string, title:string, internal?:boolean}[]} listWorkspaces
 * @property {()=>any} conversation
 * @property {(args:{leadId:string, focus?:string|null, signal?:AbortSignal})=>Promise<any>} [investigate] run one investigation (agents.js)
 */

/** Config keys that only a user-started turn may change (the user's commitments). */
export const USER_ONLY_CONFIG_KEYS = Object.freeze(['budgetDaily', 'guardCalls', 'guardMin', 'intensity', 'investigationsPerDay', 'debug'])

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
const PUSH_GLOBAL_HELP = 'Workspace items only (ignored on global ones). true also shows this item in every other workspace (except excluded ones); clicked there, it opens a new conversation in this item\'s workspace with the prompt filled in, and the conversations linked in the title go along as references. Use it only for what matters beyond this workspace, such as a deadline that is close or something with consequences if left undone; do not overuse it. Default false.'

/** kind / shortTitle / actionLabel parameter help (lengths are display widths: Chinese, Japanese and fullwidth characters count 2, others 1). */
const KIND_HELP = 'reminder (default): something to do or follow up. discovery: something an investigation found and confirmed, offered to look at; it may have no channel.'
const SHORT_TITLE_HELP = 'Optional shorter title for narrow columns, same language as the title and complete on its own. Chinese about 14 characters (display width about 28). Plain text, no links. Omit when the title is already short.'
const ACTION_LABEL_HELP = 'Optional text on the card button: a verb plus the concrete object. Chinese 4–9 characters (display width about 20). Omit for the default button.'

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
  if (e.shortTitle) v.shortTitle = e.shortTitle
  if (e.actionLabel) v.actionLabel = e.actionLabel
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
      description: `Create a suggestion in a list. When an active event already has the same anchorId, that event is updated instead (omitted fields keep their values; it stays where it is). A full list rejects the call and returns its contents. The result names related tombstones.
Writing a suggestion:
- Keep separate tasks in separate suggestions where you can.
- Title links go where the fact lives, where you can: the source, the matching conversation in another workspace, or the web address a person would normally open, composed even when the content reached this machine another way. Avoid links into conversations of the plugin's own workspace (the main conversation and the channel conversations): those are where agents process reports.
- Dates: prefer the weekday or the date (with the month or year when needed); use yesterday / today / tomorrow sparingly, since a suggestion stays up for days and they soon read wrong.
- The prompt is self-contained, says when its facts were verified, and says as precisely as it can where on this machine they came from (how they were obtained, where to find them again).
- 标题、detail、prompt 各管一件事：标题让人一眼认出是什么事；detail 写给人看，说清来龙去脉；prompt 写给 Agent，点击后才填进输入框。
- A title reads as what is so, then what to do: "<observation>. <action>", the key fact first. No date or channel prefix ("Mail of Dec 15:"), no source in brackets at the end, no brackets repeating a time or spelling out an abbreviation.
- The detail is two or three short paragraphs for a person and does not repeat the title. A reminder: what happened (who, when, the key words) and why it matters now. A discovery: what the user did, what checking it against the other side showed, why it is worth acting on now. Ids, commit hashes, paths and steps for the agent go into the prompt, not the detail. In Chinese, put a space between Chinese and Latin words or numbers.
- A channel may misread what a message means: before suggesting what it found, try to confirm it yourself, from the original item or another way. A confirmed one can rank a little higher; one you cannot confirm is suggested or not on your own judgement, as usual.`,
      parameters: {
        scope: { type: 'string', required: true, description: '"global" or a workspace id.' },
        title: { type: 'string', required: true, description: '卡片上的一行标题，长度适中：中文 8–25 字；其他语言按显示宽度算（汉字、假名、全角字符算 2，其余字符算 1），总宽 16–50；太长会被截成省略号。One line (hard limit 200 visible characters; link targets do not count). Links: [text](https://…) or [text](dsh://session/<sessionId>) (opens the conversation, not a message; session ids come from td_sessions_changed, td_session_tail, td_channel_list); percent-encode spaces and parentheses; other targets stay plain text.' },
        prompt: { type: 'string', description: '给 Agent 的指令，点击后填进输入框，卡片上不显示。see Writing a suggestion.' },
        detail: { type: 'string', description: '给人看的说明，显示在卡片上：这是什么事、来龙去脉、你已经做了什么、接下来打算查什么。1–3 句，中文约 150 字以内。' },
        channelId: { type: 'string', description: 'Channel the information came from. Required for a reminder; a discovery may omit it.' },
        kind: { type: 'string', enum: ['reminder', 'discovery'], description: KIND_HELP },
        shortTitle: { type: 'string', description: SHORT_TITLE_HELP },
        actionLabel: { type: 'string', description: ACTION_LABEL_HELP },
        leadId: { type: 'string', description: 'Lead this suggestion comes from; its eventId is set to the new event.' },
        icon: { type: 'string', description: `${iconHelp()} Omit to use the channel icon.` },
        anchorId: { type: 'string', description: 'External id of the tracked object (issue, mail, session id...), as the channel reports it.' },
        anchorUrl: { type: 'string', description: 'http(s) address of the tracked object, handed to the channel scripts; needs anchorId. It is not shown to the user: links for the user go inline in the title.' },
        pushGlobal: { type: 'boolean', description: PUSH_GLOBAL_HELP },
        position: { type: 'integer', description: 'Index to insert at; default the end.' },
      },
      async execute(a) {
        const input = { title: a.title, prompt: a.prompt, detail: a.detail, channelId: a.channelId, ...(a.kind !== undefined ? { kind: a.kind } : {}), ...(a.shortTitle !== undefined ? { shortTitle: a.shortTitle } : {}), ...(a.actionLabel !== undefined ? { actionLabel: a.actionLabel } : {}), ...(a.icon !== undefined ? { icon: a.icon } : {}), ...(a.pushGlobal !== undefined ? { pushGlobal: a.pushGlobal } : {}) }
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
      description: 'Edit an active event; also marks it verified now. Writing rules as in td_event_create.',
      parameters: {
        id: { type: 'string', required: true, description: 'Event id.' },
        title: { type: 'string', description: 'New title (same link rules as td_event_create).' },
        prompt: { type: 'string', description: '新的给 Agent 的指令。' },
        detail: { type: 'string', description: '新的给人看的说明。' },
        kind: { type: 'string', enum: ['reminder', 'discovery'], description: KIND_HELP },
        shortTitle: { type: 'string', description: SHORT_TITLE_HELP },
        actionLabel: { type: 'string', description: ACTION_LABEL_HELP },
        icon: { oneOf: [{ type: 'string' }, { type: 'null' }], description: 'New icon (see td_event_create: a built-in name, an emoji, or brand:<slug> for the source\'s brand logo — including the names loaded online in the browser, shown as a letter tile when they cannot be loaded), or null for the channel icon. Emoji and common icon names are shown as colour icons.' },
        anchorUrl: { type: 'string', description: 'New http(s) address of the anchor (not shown; links for the user go in the title).' },
        pushGlobal: { type: 'boolean', description: PUSH_GLOBAL_HELP },
      },
      async execute(a) {
        /** @type {Record<string, unknown>} */
        const patch = {}
        for (const k of ['title', 'prompt', 'detail', 'kind', 'shortTitle', 'actionLabel', 'icon', 'anchorUrl', 'pushGlobal']) if (a[k] !== undefined) patch[k] = a[k]
        const res = await ops.updateEventOp(store, { id: a.id, patch, ...actor() })
        if (!res.ok) throw opFailure(res)
        return compact({ updated: true, event: view(/** @type {TdEvent} */ (res.event)) })
      },
    },
    {
      name: 'td_event_close',
      description: 'Close active events that are no longer worth showing. They become tombstones (reason closed-by-agent) and leave their lists.',
      parameters: {
        ids: { type: 'array', required: true, items: { type: 'string' }, description: 'Event ids.' },
      },
      async execute(a) {
        const ids = Array.isArray(a.ids) ? a.ids.slice(0, 100) : []
        /** @type {Record<string, string>} */
        const out = {}
        for (const id of ids) {
          const res = await ops.transitionEventOp(store, { id: String(id), to: 'invalid', reason: 'closed-by-agent', ...actor() })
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
      description: 'Set the complete order of one list; suggestions you confirmed against the original item can rank a little higher. Ids now in another list move here. Every id currently in this list must stay; to drop one, close it or move it into another list.',
      parameters: {
        scope: { type: 'string', required: true, description: '"global" or a workspace id.' },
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
- Instructions ask for the content of changes (what a commit changed, what a mail asks, what a document now says), not only whether the user must act; a channel that reports only status gives you nothing to check.
- Scripts notice when an item changes, not only that it exists: at least modification time, size, version or revision id, better what was added; no full copies needed.
- Fill howToUse: every other conversation on this machine sees it, so a task there that needs this source knows where to look instead of searching elsewhere.
- After changing scripts, instructions or tools, try it: td_channel_run_scripts with wake, then read the report.`,
      parameters: {
        id: { type: 'string', description: 'Channel to change; omit to create one.' },
        name: { type: 'string', description: 'Display name; required when creating.' },
        icon: { type: 'string', description: `Icon for the channel and its events. ${iconHelp()}` },
        instructions: { type: 'string', description: 'What the channel watches and what its conversation should report; given to it on every turn.' },
        howToUse: { type: 'string', description: 'One line (at most 300 characters) for every other conversation: what the source holds and how to reach it — the command, tool or path, with what it needs (for example "courses, assignments and deadlines: `moodle courses`, `moodle assignments <course>`"). Shown with the channel name in their context while the channel is enabled.' },
        scripts: {
          type: 'array',
          description: 'Complete script list (replaces the old one). Scripts run every script round without a model, as argv without a shell. A script is a node or Python program (argv[0] "node" means the host Node; "python3" or "python") or a single allowed command; other interpreters (bash, sh, ruby, perl…) are refused, because the runtime protection fully covers only Node and Python. Working directory channels/<id>/, sandboxed: writes allowed only in the state directory and writablePaths. stdin is JSON {progress, anchors:[{externalId,url}], now} (times are epoch milliseconds). json mode prints {"items":[{"externalId","url","time","text"}], "anchors":{"<externalId>":"open"|"closed"|"unknown"}, "progress":<any>}: items are new findings (empty = nothing new); anchors omitted = no change, closed removes the event, open marks it verified; progress is passed back next run. snapshot mode prints any text; the first run only records its hash, a later change becomes one item. A failed run (non-zero exit, timeout, invalid JSON, output over 256 KB) does not advance progress. Every run that reports new items starts a turn in the channel conversation and spends model calls, so a script that always reports something is a timer; channels without scripts are woken every quiet interval anyway.',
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
        model: { oneOf: [{ type: 'object', additionalProperties: false, properties: { provider: { type: 'string', required: true }, model: { type: 'string', required: true } } }, { type: 'null' }], description: 'Model of the channel conversation; null = the configured channel model.' },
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
      description: "Delete a channel for good: its conversation is stopped and archived, its scripts and files are removed. Do it only when the user asks for it (merging channels included). With mergeInto, its active events (and their anchors) move to that channel first; move scripts worth keeping beforehand with td_channel_scripts_move. The built-in conversation channel cannot be deleted, only switched off.",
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
      description: "Ask a channel a question and wait for its answer (it can look things up with its own tools); the answer is this tool's result and is not relayed again. A disabled channel cannot be asked. Costs model calls from today's budget.",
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
        pattern: { type: 'string', required: true, description: 'Regular expression (JavaScript syntax) matched against the whole command part, e.g. "bili feed notifications( --[a-z-]+)*".' },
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
      description: "Run a channel's scripts now and return each script's result and output. Findings are queued for the channel conversation as in a normal round. With wake, the channel conversation is then woken at once to handle them (a channel without scripts checks its source); this call does not wait for that turn, whose result reaches you as a channel report inserted into your current turn at its next step, so there is no need to wait for it (no sleep). The daily budget and the limit on channels running at once apply; the result says whether the channel was woken or why not. A channel not woken because too many are running keeps its findings and is woken at the next script round.",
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
          const why = { stopped: 'the plugin is stopping', 'main-missing': 'there is no main conversation', disabled: 'the channel is switched off', gone: 'the channel no longer exists', budget: "today's model-call budget is used up", concurrency: 'the most channels allowed at once are already running; it keeps its findings and is woken at the next script round, and channel reports reach your current turn by themselves, so there is no need to wait (no sleep)', busy: 'the channel conversation is already running a turn', nothing: 'it has nothing to handle', unavailable: 'waking is not available' }
          wake = w.woken ? { woken: true, reason: w.reason, note: 'its result arrives as a channel report' } : { woken: false, reason: w.reason, why: /** @type {any} */ (why)[w.reason] ?? w.reason }
        }
        return JSON.stringify({ results: fit.items, ...(fit.omitted ? { omitted: fit.omitted } : {}), ...(wake ? { wake } : {}) })
      },
    },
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
            type: e?.type ?? 'general',
            classified: e?.classified ?? false,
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
      description: "Set a workspace's type and/or description; marks it classified.",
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
        const res = await ops.updateWorkspaceOp(store, { id: a.id, patch, internal: Boolean(hit?.internal), ...actor() })
        if (!res.ok) throw opFailure(res)
        return compact({ id: res.workspace.id, type: res.workspace.type, description: res.workspace.description })
      },
    },
    {
      name: 'td_notes_write',
      description: `Write your notes (at most 20000 characters in all; shown to you on every turn). They hold what you know about the user's projects, plans, who does what and deadlines, each with its source and the date it was last verified. Notes are Markdown split into sections by "## Name" headings. With section, only that section's body is replaced (a new name adds it at the end; empty text removes it) and the others stay as they are; without section, text replaces the whole notes and what you leave out is gone.
One section worth keeping is "Project materials": for each active project, where its requirements, its implementation, how it is shown to others (CV, portfolio, report) and its upstream live, and its key dates. When one side changes, it tells you which other side to check, and it gives td_lead_add and td_investigate the places to look.`,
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
      description: 'Read the plugin configuration; with patch, change keys first and return the new configuration. budgetDaily, guardCalls, guardMin, intensity, investigationsPerDay and debug are the user\'s limits: they can be changed only in a turn the user started.',
      parameters: {
        patch: {
          type: 'object',
          additionalProperties: true,
          description: 'Keys to change, e.g. {"budgetDaily":200}. intensity frugal/balanced/active rewrites scriptIntervalMin, quietWakeHours, conversationWakeHours, feedbackWakeHours, discoveryIntervalDays, budgetDaily and investigationsPerDay; changing one of those sets intensity to custom.',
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
  ]
  return tools
}

/** Characters of a lead's last result shown by td_lead_list. */
export const LEAD_RESULT_PREVIEW = 300

/**
 * Lead view for td_lead_list.
 * @param {import('./core/types.js').TdLead} l
 * @param {import('./core/budget.js').TzOffset} tz
 */
export function leadView(l, tz) {
  return {
    id: l.id,
    status: l.status,
    question: l.question,
    ...(l.why ? { why: l.why } : {}),
    ...(l.materials ? { materials: l.materials } : {}),
    from: l.from.kind === 'channel' ? l.from.channelId : 'main',
    created: formatLocalTime(l.createdAt, tz),
    statusAt: formatLocalTime(l.statusAt, tz),
    checks: l.checks,
    ...(l.result ? { result: clip(l.result, LEAD_RESULT_PREVIEW) } : {}),
    ...(l.eventId ? { eventId: l.eventId } : {}),
  }
}

/**
 * td_lead_add, td_lead_list, td_lead_close, td_investigate.
 * @param {MainToolDeps} deps
 * @returns {ToolSpec[]}
 */
export function leadTools(deps) {
  const { store, config, now, tz } = deps
  const actor = () => ({ actor: /** @type {const} */ ('main-agent'), turnSource: deps.turnSource() })
  return [
    leadAddTool({
      add: (input) => ops.addLeadOp(store, { input: { ...input, from: { kind: 'main' } }, ...actor(), ...(deps.newId ? { newId: deps.newId } : {}) }),
      whenFull: 'Close leads that are no longer worth checking (td_lead_close), then add this one again if it is worth more than them.',
    }),
    {
      name: 'td_lead_list',
      description: 'List leads in the pool, oldest first: question, why, materials, who added it, how many checks finished, the start of the last result.',
      parameters: {
        status: { type: 'string', enum: ['active', 'open', 'checking', 'found', 'nothing', 'dropped', 'all'], description: 'active (default) = open and checking.' },
      },
      execute(a) {
        const status = a?.status ?? 'active'
        const leads = store.listLeads().filter((l) => status === 'all' || (status === 'active' ? l.status === 'open' || l.status === 'checking' : l.status === status))
        const fit = fitList(leads.map((l) => leadView(l, tz)), { hint: 'ask for one status at a time' })
        const q = investigationQuota(config.get())
        return JSON.stringify({ leads: fit.items, ...(fit.omitted ? { omitted: fit.omitted, more: fit.more } : {}), investigationsToday: `${investigationsToday(store.listLeads(), now(), tz)} of ${q}` })
      },
    },
    {
      name: 'td_lead_close',
      description: 'Drop open leads that are not worth checking (any more). They stay in the pool as dropped.',
      parameters: {
        ids: { type: 'array', required: true, items: { type: 'string' }, description: 'Lead ids.' },
      },
      async execute(a) {
        const ids = Array.isArray(a.ids) ? a.ids.slice(0, 100) : []
        /** @type {Record<string, string>} */
        const out = {}
        for (const id of ids) {
          const res = await ops.transitionLeadOp(store, { id: String(id), to: 'dropped', ...actor() })
          out[id] = res.ok ? 'dropped' : res.code === 'invalid-transition' ? `not open (${res.status})` : String(res.code)
        }
        return compact(out)
      },
    },
    {
      name: 'td_investigate',
      description: `Investigate one lead now: a separate conversation on the main model reads the original material on both sides and reports back; this call waits for it (up to ${INVESTIGATION_MAX_MIN} minutes) and its calls count against today's budget. One runs at a time. The result has the outcome — found (worth showing the user; a draft suggestion is included), keep (verified, not worth interrupting; stored only), nothing (the sides agree) — the investigator's summary with its evidence, and the draft. The lead ends as found (found and keep) or nothing; an investigation that does not report puts it back to open. You decide what to do with a found one: check the draft against the list and create the suggestion with td_event_create, or not.`,
      timeoutMs: (INVESTIGATION_MAX_MIN + 5) * 60_000,
      parameters: {
        leadId: { type: 'string', required: true, description: 'Lead id (open, or nothing to check again).' },
        focus: { type: 'string', description: 'One sentence on what to look at in particular.' },
      },
      async execute(a, exec) {
        if (!deps.investigate) throw new Error('Investigations are not available right now.')
        // Without the user asking, the daily quota and budget floor apply.
        if (!deps.isUserTurn()) {
          const cfg = config.get()
          const quota = investigationQuota(cfg)
          const done = investigationsToday(store.listLeads(), now(), tz)
          if (done >= quota) throw new Error(`Today's investigations are used up (${done} of ${quota}); the user can still ask for one.`)
          const left = dailyStatus(store.getState().usage, cfg.budgetDaily, now(), tz).remaining
          if (left < INVESTIGATION_MIN_BUDGET) throw new Error(`Too little of today's budget is left for an investigation (${left} calls, at least ${INVESTIGATION_MIN_BUDGET} needed).`)
        }
        const res = await deps.investigate({ leadId: String(a.leadId ?? ''), focus: typeof a.focus === 'string' ? a.focus : null, signal: exec?.signal })
        if (!res.ok) throw new Error(res.message ?? res.code ?? 'the investigation failed')
        return compact(res.view)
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
  'td_lead_add', 'td_lead_list', 'td_lead_close', 'td_investigate',
])
