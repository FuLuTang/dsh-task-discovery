// Shared constants of the Client half. Pure module: safe to import from node:test.

/** npm package name; also the Client module id and the plugins.bundle.config key. */
export const PACKAGE_NAME = 'dsh-task-discovery'

/** Locale namespace for this plugin's dictionaries. */
export const LOCALE_NS = 'dshTaskDiscovery'

/** API root relative to document.baseURI (CONTRACT §4). */
export const API_ROOT = 'task-discovery/api/'

/** Dock entry registration. Order < 20 keeps it above the queue dock that hugs the input card. */
export const DOCK_SLOT = 'conversation.input.dock'
export const DOCK_ENTRY_ID = 'dsh-task-discovery.suggestions'
export const DOCK_ORDER = 15

/** The dock never shows more than this many entries, whatever the Host sends. */
export const MAX_VISIBLE = 3

/** Polling interval used while SSE is unavailable. */
export const POLL_INTERVAL_MS = 60_000
/** SSE reconnect backoff after the stream fails hard (non-200 or closed). */
export const STREAM_RETRY_MIN_MS = 5_000
export const STREAM_RETRY_MAX_MS = 5 * 60_000
/** Consecutive hard stream failures before falling back to polling. */
export const STREAM_FAILURES_BEFORE_POLL = 2

/** Hover delay before the detail card opens, and grace before it closes. */
export const CARD_OPEN_DELAY_MS = 400
export const CARD_CLOSE_GRACE_MS = 150
/** Vertical list (new-conversation page): the card opens right under the row, sooner. */
export const STACK_OPEN_DELAY_MS = 180
/** Touch long-press duration and the finger travel that cancels it. */
export const LONG_PRESS_MS = 500
export const LONG_PRESS_SLOP_PX = 10

/** Retries for click/skip marks that fail on the network. */
export const MARK_RETRY_DELAYS_MS = [1_000, 4_000]

/** Cross-tab coordination names (BroadcastChannel + Web Locks). */
export const TAB_CHANNEL = 'dsh-task-discovery'
export const STREAM_LOCK = 'dsh-task-discovery:stream'
