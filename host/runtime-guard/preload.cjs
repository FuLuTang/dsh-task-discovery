// Node preload for channel scripts (NODE_OPTIONS=--require …): every
// child_process call is judged against the command allowlist (absolute paths
// and commands built at run time included), and fetch/http/https requests
// other than GET/HEAD are refused. A refusal ends the run (exit 97).
'use strict'

// Inside a command the allowlist already let through (its own helpers), nothing more is judged.
if (process.env.TD_GUARD_TRUSTED === '1') return

const cp = require('node:child_process')
const http = require('node:http')
const https = require('node:https')
const { judge, block } = require('./shared.cjs')

/** Environment every child keeps, so nested runs stay guarded. */
const GUARD_KEYS = ['NODE_OPTIONS', 'TD_GUARD_RULES', 'TD_GUARD_NODE', 'TD_GUARD_DIR', 'PYTHONPATH', 'PATH']

/**
 * Child environment of an allowed command: the guard settings kept (PATH
 * shims), and marked trusted so the command's own helpers are not judged.
 * @param {any} options
 */
function keepGuardEnv(options) {
  const base = options && typeof options === 'object' ? options : {}
  const env = { ...(base.env ?? process.env), TD_GUARD_TRUSTED: '1' }
  for (const k of GUARD_KEYS) {
    if (k === 'PATH') continue
    if (process.env[k] !== undefined) env[k] = process.env[k]
  }
  const shim = process.env.TD_GUARD_DIR ? require('node:path').join(process.env.TD_GUARD_DIR, 'bin') : null
  if (shim) {
    const cur = String(env.PATH ?? process.env.PATH ?? '')
    if (!cur.split(require('node:path').delimiter).includes(shim)) env.PATH = `${shim}${require('node:path').delimiter}${cur}`
  }
  return { ...base, env }
}

/** Node module children (fork) stay guarded. @param {any} options */
function keepGuardEnvUntrusted(options) {
  const o = keepGuardEnv(options)
  delete o.env.TD_GUARD_TRUSTED
  return o
}

/** @param {string} label @param {string[]|string} cmd */
function check(label, cmd) {
  const r = judge(cmd)
  if (!r.ok) block(`${label} "${r.command}"`, r.why)
}

/** Split (file, args?, options?) of spawn/execFile-style calls. */
function argvOf(file, args, options) {
  const list = Array.isArray(args) ? args : []
  const opts = Array.isArray(args) ? options : args
  return { list, opts }
}

for (const name of ['spawn', 'spawnSync', 'execFile', 'execFileSync']) {
  const orig = cp[name]
  cp[name] = function guarded(file, args, options, ...rest) {
    const { list, opts } = argvOf(file, args, options)
    if (opts && typeof opts === 'object' && opts.shell) check(name, [String(file), ...list].join(' '))
    else check(name, [String(file), ...list.map(String)])
    if (Array.isArray(args)) return orig.call(this, file, args, keepGuardEnv(options), ...rest)
    if (args === undefined || args === null || typeof args === 'object') return orig.call(this, file, keepGuardEnv(args), options, ...rest)
    return orig.call(this, file, args, options, ...rest)
  }
}
for (const name of ['exec', 'execSync']) {
  const orig = cp[name]
  cp[name] = function guarded(command, options, ...rest) {
    check(name, String(command))
    if (typeof options === 'function') return orig.call(this, command, keepGuardEnv(undefined), options, ...rest)
    return orig.call(this, command, keepGuardEnv(options), ...rest)
  }
}
{
  // fork runs another Node module: it inherits this preload through NODE_OPTIONS.
  const orig = cp.fork
  cp.fork = function guarded(modulePath, args, options) {
    if (Array.isArray(args)) return orig.call(this, modulePath, args, keepGuardEnvUntrusted(options))
    return orig.call(this, modulePath, keepGuardEnvUntrusted(args))
  }
}

const SAFE = new Set(['GET', 'HEAD'])

/** @param {string} label @param {unknown} method @param {string} target */
function checkMethod(label, method, target) {
  const m = String(method || 'GET').toUpperCase()
  if (!SAFE.has(m)) block(`${label} ${m} ${target}`, 'write requests (anything but GET or HEAD) are not allowed')
}

for (const [mod, label] of [[http, 'http'], [https, 'https']]) {
  const origRequest = mod.request
  mod.request = function guarded(a, b, c) {
    const opts = typeof a === 'string' || a instanceof URL ? (b && typeof b === 'object' && !(typeof b === 'function') ? b : {}) : a || {}
    const target = typeof a === 'string' ? a : a instanceof URL ? a.href : `${opts.hostname ?? opts.host ?? ''}${opts.path ?? ''}`
    checkMethod(label, opts.method, target)
    return origRequest.call(this, a, b, c)
  }
  // get() always sends GET; it calls request internally only in some versions.
}

if (typeof globalThis.fetch === 'function') {
  const origFetch = globalThis.fetch
  globalThis.fetch = function guarded(input, init) {
    const method = init?.method ?? (input && typeof input === 'object' && 'method' in input ? input.method : 'GET')
    const target = typeof input === 'string' ? input : input?.url ?? String(input)
    checkMethod('fetch', method, target)
    return origFetch.call(this, input, init)
  }
}
