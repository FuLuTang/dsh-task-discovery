// HTTP helpers for the plugin's Host routes (CONTRACT §4).
// Requests resolve against document.baseURI so a GUI served under a sub-path works,
// and carry the login cookie with credentials: 'same-origin'.

import { API_ROOT } from '../constants.js'

/** Error with the Host's machine-readable code when it sent one. */
export class ApiError extends Error {
  constructor(message, { status = 0, code = 'network', cause, details } = {}) {
    super(message, cause === undefined ? undefined : { cause })
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.details = details
  }
}

/**
 * Build an absolute API URL.
 * @param {string} path - path below the API root, without a leading slash.
 * @param {Record<string,string|number|null|undefined>} [query]
 * @param {string} [base] - defaults to document.baseURI.
 */
export function apiUrl(path, query, base) {
  const url = new URL(API_ROOT + path.replace(/^\/+/, ''), base ?? document.baseURI)
  if (query) {
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== null && value !== '') url.searchParams.set(key, String(value))
    }
  }
  return url
}

/**
 * JSON request. Resolves with the parsed body; rejects with ApiError.
 * @param {'GET'|'POST'|'PUT'|'DELETE'} method
 * @param {string} path
 * @param {{query?:object, body?:unknown, signal?:AbortSignal}} [options]
 */
export async function apiRequest(method, path, options = {}) {
  const init = {
    method,
    credentials: 'same-origin',
    cache: 'no-store',
    headers: { accept: 'application/json' },
    signal: options.signal,
  }
  if (options.body !== undefined) {
    init.headers['content-type'] = 'application/json'
    init.body = JSON.stringify(options.body)
  }
  let response
  try {
    response = await fetch(apiUrl(path, options.query), init)
  } catch (cause) {
    if (options.signal?.aborted) throw cause
    throw new ApiError('network request failed', { cause })
  }
  let payload = null
  const text = await response.text().catch(() => '')
  if (text !== '') {
    try { payload = JSON.parse(text) } catch { payload = null }
  }
  if (!response.ok) {
    const err = payload && typeof payload === 'object' ? payload.error : null
    throw new ApiError(err?.message || `HTTP ${response.status}`, {
      status: response.status,
      details: err?.details,
      code: typeof err?.code === 'string' ? err.code : `http-${response.status}`,
    })
  }
  return payload
}
