// Management endpoints (CONTRACT §4 "管理页用"). Thin wrappers so components read like intent.

import { apiRequest } from '../api/http.js'

const id = value => encodeURIComponent(value)

export const adminApi = Object.freeze({
  status: () => apiRequest('GET', 'status'),
  config: () => apiRequest('GET', 'config'),
  putConfig: patch => apiRequest('PUT', 'config', { body: patch }),
  models: () => apiRequest('GET', 'models'),
  workspaces: () => apiRequest('GET', 'workspaces'),
  putWorkspace: (wsId, patch) => apiRequest('PUT', `workspaces/${id(wsId)}`, { body: patch }),
  channels: () => apiRequest('GET', 'channels'),
  createChannel: body => apiRequest('POST', 'channels', { body }),
  putChannel: (chId, patch) => apiRequest('PUT', `channels/${id(chId)}`, { body: patch }),
  deleteChannel: chId => apiRequest('DELETE', `channels/${id(chId)}`),
  /** Switch a channel on or off as the user (the Host records enabledBy: 'user'). */
  async setChannelEnabled(chId, enabled) {
    try {
      return await apiRequest('PATCH', `channels/${id(chId)}`, { body: { enabled } })
    } catch (error) {
      // Hosts before REVISION-4 have no PATCH route.
      if (error?.status === 404 || error?.status === 405) return apiRequest('PUT', `channels/${id(chId)}`, { body: { enabled } })
      throw error
    }
  },
  runChannel: chId => apiRequest('POST', `channels/${id(chId)}/run`),
  openChannel: chId => apiRequest('POST', `channels/${id(chId)}/open`),
  queue: () => apiRequest('GET', 'queue'),
  putQueue: (scope, eventIds) => apiRequest('PUT', 'queue', { body: { scope, eventIds } }),
  closeEvent: evId => apiRequest('POST', `events/${id(evId)}/close`),
  tombstones: ({ q, offset, limit }) => apiRequest('GET', 'tombstones', { query: { q, offset, limit } }),
  purgeTombstones: before => apiRequest('POST', 'tombstones/purge', { body: { before } }),
  usage: () => apiRequest('GET', 'usage'),
  log: ({ offset, limit }) => apiRequest('GET', 'log', { query: { offset, limit } }),
  runNow: () => apiRequest('POST', 'run'),
  openMain: () => apiRequest('POST', 'main/open'),
  createMain: () => apiRequest('POST', 'main/create'),
  wakeChannel: chId => apiRequest('POST', `channels/${id(chId)}/wake`),
  cliRules: () => apiRequest('GET', 'cli-rules'),
  addCliRule: ({ pattern, reason }) => apiRequest('POST', 'cli-rules', { body: { pattern, reason } }),
  deleteCliRule: ruleId => apiRequest('DELETE', `cli-rules/${id(ruleId)}`),
})
