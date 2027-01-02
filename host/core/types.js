// Shared JSDoc type definitions. The data shapes mirror docs/CONTRACT.md section 2;
// change them only together with the contract.

/** @typedef {'active'|'skipped'|'clicked'|'invalid'} EventStatus */
/** @typedef {'anchor-closed'|'closed-by-agent'|'closed-by-user'|'workspace-removed'|'not-interested'|null} StatusReason ('not-interested' only on skipped) */

/**
 * @typedef {object} TdAnchor
 * @property {string} externalId
 * @property {string|null} url
 */

/** @typedef {'reminder'|'discovery'} EventKind a reminder is a thing to do or follow; a discovery is something checked against the material that the user would not have looked for */

/**
 * @typedef {object} TdEvent
 * @property {string} id
 * @property {string} title
 * @property {string|null} prompt for the agent: pasted into the input on click (null: detail is pasted)
 * @property {string|null} [detail] for the person: shown in the card (null or absent: prompt is shown)
 * @property {EventKind} [kind] absent (events from before kinds): reminder
 * @property {string} [trigger] why now; absent on legacy items
 * @property {string} [action] intended action
 * @property {string} [urgency] time horizon
 * @property {TdLogEntry['turnSource']} [origin] turn that first created the event
 * @property {string} [downReason] optional explanation of not-interested
 * @property {'time_passed'|'done'|'replaced'|'mistaken'} [closeReason] reason for an agent closure
 * @property {{scope:string, workspaceId:string|null}} [downContext] original list and workspace for late explanations
 * @property {{scope:string, workspaceId:string|null}} [clickContext] original list and workspace for late send feedback
 * @property {boolean} [sentAfterClick]
 * @property {number} [linkOpenedAt] first title link open (epoch ms)
 * @property {boolean} [linkClicked] legacy open without a known timestamp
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
 * @property {'user'|'agent'|'channel'} [setBy]
 * @property {{base:number, step:number}} [recheck]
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
 * @property {string} [reasoningEffort]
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
 * @property {'conversation'|'machine'|null} builtin
 * @property {'user'|'agent'|null} [enabledBy] who last switched it on or off; a user switch is changed by the main agent only in a turn the user started
 * @property {string|null} sessionId     the channel's conversation: an ordinary session in the plugin workspace
 * @property {string|null} [sessionTitle] title the conversation was created with
 * @property {number} [deletedAt]        set on tombstones
 * @property {number|null} lastWakeAt
 * @property {number|null} [lastReadAt] latest successful script or channel turn, not the latest attempt
 * @property {number|null} lastActivityAt
 * @property {number|null} [lastNewReportAt] when a report of this channel last carried something new (a report not marked with td_nothing_new)
 * @property {string|null} [briefedSessionId] the channel conversation that last gave the main agent its picture of the source (null: owed; see briefOwed)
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
 * @property {string} text up to four attributed messages in chronological order, or a script notice
 * @property {string|null} error legacy queued failure description
 * @property {'plugin'|'user'|'other'} origin who started the turn
 * @property {boolean} [quiet] td_nothing_new: delivered without waking the main conversation
 * @property {boolean} [urgent] the channel supplied evidence for an earlier work window
 * @property {number} [queuedSlot] virtual start of a price-aware collection window
 * @property {boolean} [background] context for later work, never a wake trigger by itself
 * @property {'script-blocked'} [kind] a notice from the plugin, not a channel turn: a script was stopped by the command allowlist
 */

/**
 * @typedef {object} TdFeedback
 * @property {number} at
 * @property {'clicked'|'skipped'|'link_click'} kind
 * @property {number} [linkOpenedAt] first title link open (epoch ms)
 * @property {boolean} [linkClicked] legacy open without a known timestamp
 * @property {boolean} [sent]
 * @property {boolean} [sentOnly]
 * @property {number} [sent_chars_added]
 * @property {number} [sent_chars_removed]
 * @property {'skip'|'not-interested'} [reason] for skipped: skipped this time, or not interested in this kind of suggestion (missing = skip)
 * @property {string} [downReason] optional explanation of not-interested
 * @property {boolean} [reasonOnly] explanation for an earlier dismissal, not a second dismissal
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
 * @property {number} [cacheWriteTokens]
 * @property {string|number} [timeZone]
 * @property {number} [used]
 * @property {number} [unknown]
 * @property {number} [turns]
 * @property {number} [compactions]
 * @property {boolean} [partial]
 * @property {Record<string, TdUsageDay & {hour:number,offset:number}>} [hours]
 * @property {Record<string, TdUsageDay & {name:string}>} [sources]
 */

/**
 * @typedef {object} TdState
 * @property {TdLists} lists
 * @property {string} notes
 * @property {string|null} mainSessionId
 * @property {string|null} mainWorkspaceId
 * @property {number|null} lastScriptRoundAt
 * @property {number} [lastUserSeenAt]
 * @property {string} [uiLocale] Last active DSH interface language reported by a client.
 * @property {number} [lastVisitHour]
 * @property {number} [lastResultAt]
 * @property {{since:number,days:Record<string,any>}} [paceHistory]
 * @property {{at:number,elapsed:number,rate:number}} [paceClock]
 * @property {number} [lastSlot]
 * @property {number} [mainSlot]
 * @property {number} [reviewSlot]
 * @property {number} [discoverySlot]
 * @property {number} [mainWindowEnd]
 * @property {number} [exhaustedUntil]
 * @property {number} [lastHeartbeatAt]
 * @property {number} [lastChannelBatchAt]
 * @property {{since:number, at:number, roundDone:boolean, retry?:string[]}|null} [catchUp]
 * @property {{channelId:string, name:string, at:number, text:string}[]} [awayReports]
 * @property {{at:number, channels:Record<string,any>, changes?:object, reports?:object}} [paceRates]
 * @property {string} [changeDay]
 * @property {string[]} [changedIds]
 * @property {number|null} lastDiscoveryAt
 * @property {boolean} firstDiscoveryDone
 * @property {{mainSessionId:string, mode:'init'|'existing', at:number, afterFreeze?:boolean}|null} [kickoffPending] configuration request owed to a just-created main conversation
 * @property {TdRelay[]} [pendingRelays] channel turn results waiting for a valid main conversation
 * @property {number} [pendingRelaysDropped] relays discarded because the queue was full
 * @property {number|null} mainLastWakeAt
 * @property {number|null} mainLastActivityAt
 * @property {number|null} mainLastCompactedAt
 * @property {TdCompaction|null} lastCompaction
 * @property {string|null} extraCompactionDay
 * @property {TdFeedback[]} feedbackQueue
 * @property {Record<string,TdUsageDay>} usage
 * @property {number[]} [reviewAts] when the last review wakes ran (newest last, a few kept)
 * @property {boolean} [openingReviewOwed] a review is owed once the channels' reports of a fresh start are in (new main conversation, resume after a pause)
 * @property {number} rev
 */

/** @typedef {'open'|'closed'} LeadStatus */
/** @typedef {'told'|'noted'|'nothing'|'dropped'} LeadOutcome */
/** @typedef {'open'|'offered'|'accepted'|'declined'|'resolved'|'dropped'} GapStatus */

/**
 * A note that something is worth finding out but has not been found out yet,
 * with where to look (the lead pool).
 * @typedef {object} TdLead
 * @property {string} id 'ld_' + 12 characters
 * @property {string} question what to find out, one sentence (1-300 characters)
 * @property {string} why why it may matter to the user (0-600)
 * @property {string} where where to look, free text (0-1200)
 * @property {string|null} notBefore local date 'YYYY-MM-DD' before which it is not worth looking again
 * @property {{kind:'channel', channelId:string}|{kind:'main'}} from who put it in the pool
 * @property {number} createdAt
 * @property {LeadStatus} status
 * @property {number} statusAt
 * @property {LeadOutcome|null} outcome how it was closed
 * @property {string|null} conclusion what was found, kept on record (at most 4000 characters, longer text is cut and marked)
 * @property {string|null} eventId the suggestion made from it (can be set later)
 */

/**
 * A durable record of a source or tool gap and its supporting observations.
 * @typedef {object} TdGap
 * @property {string} id
 * @property {string} what
 * @property {string} [kind]
 * @property {{at:number, sessionId:string, note:string}[]} sightings
 * @property {GapStatus} status
 * @property {number} statusAt
 * @property {string} [statusReason]
 * @property {{title:string, detail:string, prompt:string}} [offer]
 * @property {number} [offeredAt]
 * @property {number} [firstShownAt]
 */

/**
 * @typedef {{at:number,target:string,source:'auto'|'manual'|'host',status:'success'|'failed'|'skipped',beforeTokens:number|null,afterTokens:number|null,error:string|null,reason:string|null}} TdCompaction
 */

/**
 * @typedef {object} TdLogEntry
 * @property {number} at
 * @property {'ui'|'main-agent'|'system'} actor
 * @property {'user'|'report'|'feedback'|'discovery'|'schedule'|'review'|null} turnSource
 * @property {'channel'|'workspace'|'config'|'event'|'tombstone'|'notes'|'lead'|'compaction'} target
 * @property {TdCompaction} [compaction]
 * @property {string} targetId
 * @property {string} action
 * @property {string} summary
 */

/**
 * Plugin configuration (CONTRACT section 2, config table).
 * @typedef {object} TdConfig
 * @property {1|2|3} telemetryLevel
 * @property {boolean} telemetryUserSet
 * @property {boolean} enabled
 * @property {TdModelRef|null} mainModel
 * @property {TdModelRef|null} channelModel
 * @property {'frugal'|'balanced'|'active'} intensity
 * @property {boolean} slowEnabled
 * @property {number} slowFactor
 * @property {string} slowTimeZone
 * @property {ReadonlyArray<{days:readonly number[],startMin:number,endMin:number}>} slowPeriods
 * @property {string[]} [paceOverrides]
 * @property {number} scriptIntervalMin
 * @property {number} quietWakeHours
 * @property {number} conversationWakeHours
 * @property {number} feedbackWakeHours
 * @property {number} discoveryIntervalDays
 * @property {number} budgetUnits
 * @property {string|null} timeZone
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
 * @property {number} investigationsPerDay how many review wakes the main agent gets per day (0-2); follows the intensity presets (frugal 1, balanced 1, active 2)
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
 * @property {string} [reasoningEffort] Unsupported effort on a listed model.
 */

/**
 * Display item returned by GET /items.
 * @typedef {object} ItemView
 * @property {string} id
 * @property {string} title
 * @property {string} prompt what a click pastes: the event's prompt, else its detail
 * @property {string} detail what the card shows: the event's detail, else its prompt
 * @property {EventKind} kind
 * @property {string} icon
 * @property {string} channelName
 * @property {string|null} channelIcon
 * @property {number} verifiedAt
 */

export {}
