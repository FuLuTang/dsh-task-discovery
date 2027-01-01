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
  putChannel: (chId, patch) => apiRequest('PUT', `channels/${id(chId)}`, { body: patch }),
  deleteChannel: chId => apiRequest('DELETE', `channels/${id(chId)}`),
  /** Switch a channel on or off as the user (the Host records enabledBy: 'user'). */
  setChannelEnabled: (chId, enabled) => apiRequest('PATCH', `channels/${id(chId)}`, { body: { enabled } }),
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
  createMain: uiLocale => apiRequest('POST', 'main/create', { body: { uiLocale } }),
  wakeChannel: chId => apiRequest('POST', `channels/${id(chId)}/wake`),
  cliRules: () => apiRequest('GET', 'cli-rules'),
  addCliRule: ({ pattern, reason }) => apiRequest('POST', 'cli-rules', { body: { pattern, reason } }),
  deleteCliRule: ruleId => apiRequest('DELETE', `cli-rules/${id(ruleId)}`),
})
