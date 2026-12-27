// The Host creates built-in channels with English names (host/core/channels.js)
// and records no "renamed" flag, so the name is
// translated only while it is still that default; a name the user changed is shown as is.
// Pure: covered by test/client-channel-name.test.js.

export const CONVERSATION_CHANNEL_ID = 'conversation'
export const DEFAULT_CONVERSATION_NAME = 'Conversations'
export const CONVERSATION_NAME_KEY = 'channel.builtin.conversation'

const DEFAULT_MACHINE_NAME = 'Local environment'
const MACHINE_NAME_KEY = 'channel.builtin.machine'
const isDefault = (name, original) => typeof name !== 'string' || name.trim() === '' || name.trim() === original

/**
 * A channel's name for display (GET /channels view: {id, name, builtin}).
 * @param {{id?:string, name?:string, builtin?:string|null}|null|undefined} channel
 * @param {(key:string) => string} t
 * @returns {string}
 */
export function channelDisplayName(channel, t) {
  const kind = channel?.builtin || channel?.id
  if (kind === CONVERSATION_CHANNEL_ID && isDefault(channel?.name, DEFAULT_CONVERSATION_NAME)) return t(CONVERSATION_NAME_KEY)
  if (kind === 'machine' && isDefault(channel?.name, DEFAULT_MACHINE_NAME)) return t(MACHINE_NAME_KEY)
  return typeof channel?.name === 'string' ? channel.name : ''
}

/**
 * The source channel name on a suggestion (GET /items channelName: the channel's name only, no
 * id): the built-in channel's default name is translated.
 * @param {string} name
 * @param {(key:string) => string} t
 */
export function itemChannelName(name, t) {
  if (typeof name !== 'string' || name === '') return ''
  if (name.trim() === DEFAULT_MACHINE_NAME) return t(MACHINE_NAME_KEY)
  return name.trim() === DEFAULT_CONVERSATION_NAME ? t(CONVERSATION_NAME_KEY) : name
}
