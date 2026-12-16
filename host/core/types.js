// Shared JSDoc type definitions. The data shapes mirror docs/CONTRACT.md section 2;
// change them only together with the contract.

/** @typedef {'active'|'skipped'|'clicked'|'invalid'} EventStatus */
/** @typedef {'anchor-closed'|'closed-by-agent'|'closed-by-user'|'workspace-removed'|'not-interested'|null} StatusReason ('not-interested' only on skipped) */

/**
 * @typedef {object} TdAnchor
 * @property {string} externalId
 * @property {string|null} url
 */

/** @typedef {'reminder'|'discovery'} EventKind a reminder is a thing to do or follow; a discovery is something an investigation found, to look at */

/**
 * @typedef {object} TdEvent
 * @property {string} id
 * @property {string} title
 * @property {string|null} prompt for the agent: pasted into the input on click (null: detail is pasted)
 * @property {string|null} [detail] for the person: shown in the card (null or absent: prompt is shown)
 * @property {EventKind} [kind] absent (events from before kinds): reminder
 * @property {string|null} [shortTitle] narrow-column title (Chinese about 14 characters, display width about 28)
 * @property {string|null} [actionLabel] label of the card button: verb plus concrete object (Chinese 4–9 characters, display width about 20)
 * @property {string|null} channelId null only for a discovery that came from no channel
 * @property {string|null} icon
 * @property {TdAnchor|null} anchor
 * @property {number} createdAt
 * @property {number} verifiedAt
 * @property {number|null} firstShownAt
 * @property {number|null} lastShownAt
 * @property {number} shownDays
 * @property {EventStatus} status
 * @property {StatusReason} statusReason
 * @property {number|null} statusAt
 * @property {boolean} [pushGlobal] workspace items only: also shown in every other workspace (CONTRACT §19); absent = false
 */

/** @typedef {'dedicated'|'general'|'excluded'} WorkspaceType */

/**
 * @typedef {object} TdWorkspace
 * @property {string} id
 * @property {WorkspaceType} type
 * @property {string} description
 * @property {boolean} classified
 * @property {string[]} eventIds
 */

/**
 * @typedef {object} TdLists
 * @property {string[]} global
 * @property {Record<string,TdWorkspace>} workspaces
 */

/**
 * @typedef {object} TdScript
 * @property {string} id
 * @property {string[]} argv
 * @property {'json'|'snapshot'} mode
 * @property {string} description
 * @property {number} timeoutSec
 * @property {unknown} progress
 * @property {number|null} lastRunAt
 * @property {string|null} lastError
 */

/**
 * @typedef {object} TdPendingItem
 * @property {string} scriptId
 * @property {number} at
 * @property {string|null} externalId
 * @property {string|null} url
 * @property {number|null} time
 * @property {string} text
 */

/**
 * @typedef {object} TdModelRef
 * @property {string} provider
 * @property {string} model
 */

/**
 * @typedef {object} TdChannel
 * @property {string} id
 * @property {string} name
 * @property {string} icon
 * @property {string} instructions
 * @property {string} [howToUse] one line for every other conversation: what the source holds and how to reach it (empty or absent = not written yet)
 * @property {TdScript[]} scripts
 * @property {string[]|null} tools null = no restriction
 * @property {boolean} shell
 * @property {string[]} passEnv
 * @property {string[]} writablePaths absolute paths
 * @property {TdModelRef|null} model
 * @property {number} minWakeIntervalMin
 * @property {boolean} enabled
 * @property {boolean} deleted
 * @property {'conversation'|null} builtin
 * @property {'user'|'agent'|null} [enabledBy] who last switched it on or off; a user switch is changed by the main agent only in a turn the user started
 * @property {string|null} sessionId     the channel's conversation: an ordinary session in the plugin workspace
 * @property {string|null} [sessionTitle] title the conversation was created with
 * @property {number} [deletedAt]        set on tombstones
 * @property {number|null} lastWakeAt
 * @property {number|null} lastActivityAt
 * @property {number} failStreak
 * @property {TdPendingItem[]} pending
 * @property {number} createdAt
 * @property {unknown} [progress] probe watermark of the built-in conversation channel (not exposed over HTTP)
 */

/**
 * One channel turn's result, relayed to the main conversation.
 * @typedef {object} TdRelay
 * @property {string} id
 * @property {string} channelId
 * @property {string} name channel name at the time
 * @property {number} at
 * @property {string} text the turn's visible text, in order ('' when none)
 * @property {string|null} error how the turn ended when it did not complete normally
 * @property {'plugin'|'user'|'other'} origin who started the turn
 * @property {boolean} [quiet] delivered without waking the main conversation (stopped by the runaway guard, or the channel agent called td_nothing_new)
 * @property {'script-blocked'} [kind] a notice from the plugin, not a channel turn: a script was stopped by the command allowlist
 */

/**
 * @typedef {object} TdFeedback
 * @property {number} at
 * @property {'clicked'|'skipped'} kind
 * @property {'skip'|'not-interested'} [reason] for skipped: skipped this time, or not interested in this kind of suggestion (missing = skip)
 * @property {string} eventId
 * @property {string} title
 * @property {string} scope 'global' or workspace id the event was listed in
 * @property {string|null} workspaceId workspace of the session where it happened
 */

/**
 * @typedef {object} TdUsageDay
 * @property {number} calls
 * @property {number} inputTokens
 * @property {number} outputTokens
 * @property {number} cacheReadTokens
 */

/**
 * @typedef {object} TdState
 * @property {TdLists} lists
 * @property {string} notes
 * @property {string|null} mainSessionId
 * @property {string|null} mainWorkspaceId
 * @property {number|null} lastScriptRoundAt
 * @property {number|null} lastDiscoveryAt
 * @property {boolean} firstDiscoveryDone
 * @property {{mainSessionId:string, mode:'init'|'existing', at:number, afterFreeze?:boolean}|null} [kickoffPending] configuration request owed to a just-created main conversation
 * @property {TdRelay[]} [pendingRelays] channel turn results waiting for a valid main conversation
 * @property {number} [pendingRelaysDropped] relays discarded because the queue was full
 * @property {number|null} mainLastWakeAt
 * @property {number|null} mainLastActivityAt
 * @property {number|null} mainLastCompactedAt
 * @property {TdFeedback[]} feedbackQueue
 * @property {Record<string,TdUsageDay>} usage
 * @property {number} rev
 */

/** @typedef {'open'|'checking'|'found'|'nothing'|'dropped'} LeadStatus */

/**
 * A question worth checking that nobody has checked yet (the lead pool).
 * @typedef {object} TdLead
 * @property {string} id 'ld_' + 12 characters
 * @property {string} question what to check, one sentence (1-300 characters)
 * @property {string} why why it is worth checking (0-600)
 * @property {string} materials where the materials on both ends are, free text (0-1200)
 * @property {{kind:'channel', channelId:string}|{kind:'main'}} from who put it in the pool
 * @property {number} createdAt
 * @property {LeadStatus} status
 * @property {number} statusAt
 * @property {string|null} result the finding; required for found / nothing (at most 4000 characters, longer text is cut and marked)
 * @property {string|null} eventId the suggestion created from it (can be set later)
 * @property {number} checks how many investigations finished (found or nothing)
 */

/**
 * @typedef {object} TdLogEntry
 * @property {number} at
 * @property {'ui'|'main-agent'|'system'} actor
 * @property {'user'|'report'|'feedback'|'discovery'|'schedule'|null} turnSource
 * @property {'channel'|'workspace'|'config'|'event'|'tombstone'|'notes'|'lead'} target
 * @property {string} targetId
 * @property {string} action
 * @property {string} summary
 */

/**
 * Plugin configuration (CONTRACT section 2, config table).
 * @typedef {object} TdConfig
 * @property {boolean} enabled
 * @property {TdModelRef|null} mainModel
 * @property {TdModelRef|null} channelModel
 * @property {'frugal'|'balanced'|'active'|'custom'} intensity
 * @property {number} scriptIntervalMin
 * @property {number} quietWakeHours
 * @property {number} conversationWakeHours
 * @property {number} feedbackWakeHours
 * @property {number} discoveryIntervalDays
 * @property {number} budgetDaily
 * @property {number} idleCompactMin
 * @property {number} compactMinTokens
 * @property {number} compactMinPercent plugin-started compaction also needs the context at or above this share (%) of the model's context window
 * @property {number} userActiveWindowMin
 * @property {number} maxItems
 * @property {number} listCap
 * @property {number} scriptConcurrency
 * @property {number} agentConcurrency
 * @property {number} guardCalls
 * @property {number} guardMin
 * @property {number} investigationsPerDay how many leads may be investigated per day without the user asking (0-2); follows the intensity presets (frugal 1, balanced 1, active 2)
 * @property {'auto'|'zh'|'en'|'de'|'es'|'fr'|'ja'|'pt'|'ru'} outputLanguage
 * @property {boolean} debug
 */

/** @typedef {'ok'|'unconfigured'|'error'|'disabled'} PluginState */

/**
 * @typedef {'no-main-model'|'no-channel-model'|'main-missing'|'model-unavailable'|'sandbox-unavailable'|'sandbox-partial'|'preset-failed'|'store-failed'} ProblemCode
 */

/**
 * @typedef {object} Problem
 * @property {ProblemCode|string} code
 * @property {string} message
 */

/**
 * Display item returned by GET /items.
 * @typedef {object} ItemView
 * @property {string} id
 * @property {string} title
 * @property {string} prompt what a click pastes: the event's prompt, else its detail
 * @property {string} detail what the card shows: the event's detail, else its prompt
 * @property {EventKind} kind
 * @property {string|null} shortTitle
 * @property {string|null} actionLabel
 * @property {string} icon
 * @property {string} channelName
 * @property {string|null} channelIcon
 * @property {number} verifiedAt
 */

export {}
