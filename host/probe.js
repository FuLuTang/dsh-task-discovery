// Run one channel script argv inside the DSH sandbox (CONTRACT section 7,
// PLAN section 8). Mirrors probe/probes/sandbox-spawn.js, which passed on this
// machine: ctx.sandbox.confine + ctx.subprocess.spawn, workspace-write policy
// rooted at the channel state directory plus extra writable roots, JSON on
// stdin, explicit env, bounded output, timeout / cancel via AbortSignal, then
// wait until the managed process range is empty. Never runs unconfined.

import { mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'

/**
 * @typedef {object} RunSpec
 * @property {string[]} argv            argv[0] === 'node' is replaced by the host Node binary
 * @property {string} stdin             written to the child's stdin, then closed
 * @property {string} cwd               working directory (created if missing)
 * @property {string[]} writableRoots   [0] is the sandbox workspaceRoot (the channel state dir), the rest are additional roots
 * @property {Record<string,string>} [env] explicit entries merged onto DSH's scrubbed parent env
 * @property {number} timeoutMs
 * @property {number} maxBytes          stdout cap; more output marks the run truncated
 * @property {AbortSignal} [signal]
 */

/**
 * @typedef {object} RunOutput
 * @property {boolean} ok               exit 0, not timed out / aborted / truncated, no runner failure
 * @property {number|null} exitCode
 * @property {string|null} signal
 * @property {string} stdout
 * @property {string} stderr            tail
 * @property {boolean} truncated
 * @property {boolean} timedOut
 * @property {boolean} aborted          cancelled by the caller's signal (not the timeout)
 * @property {number} durationMs
 * @property {string} [error]           spawn / sandbox / runner failure (the command did not run properly)
 * @property {'sandbox-unavailable'|'sandbox-preparation'|'spawn-failed'|'runner-failed'|'invalid-spec'} [errorCode]
 */

export const STDERR_MAX_BYTES = 16 * 1024
export const GRACE_MS = 2000
export const EXIT_WAIT_MS = 10_000
export const AVAILABILITY_TTL_MS = 5 * 60_000

/**
 * Replace a leading 'node' with the host Node executable (cross-platform).
 * @param {readonly string[]} argv
 * @param {string} nodePath
 */
export function resolveArgv(argv, nodePath = process.execPath) {
  return argv[0] === 'node' ? [nodePath, ...argv.slice(1)] : [...argv]
}

/**
 * Environment for a script: names listed in passEnv copied from the host env
 * (missing names are skipped), plus fixed TD_* facts.
 * @param {{passEnv:string[], hostEnv?:Record<string,string|undefined>, extra?:Record<string,string>}} args
 * @returns {Record<string,string>}
 */
export function buildScriptEnv({ passEnv, hostEnv = process.env, extra = {} }) {
  /** @type {Record<string,string>} */
  const env = {}
  for (const name of passEnv) {
    const v = hostEnv[name]
    if (typeof v === 'string') env[name] = v
  }
  return { ...env, ...extra }
}

/** @param {unknown} err */
const errMessage = (err) => String(/** @type {any} */ (err)?.message ?? err)

/**
 * Sandbox error code -> our code. SANDBOX_UNAVAILABLE: no usable backend
 * (dsh-sandbox/src/index.ts SANDBOX_UNAVAILABLE); preparation codes from
 * SANDBOX_PREPARATION_ERROR_CODES.
 * @param {unknown} err
 * @returns {'sandbox-unavailable'|'sandbox-preparation'}
 */
export function classifyConfineError(err) {
  const code = /** @type {any} */ (err)?.code
  return code === 'SANDBOX_PREPARATION_FAILED' || code === 'SANDBOX_INVALID_TEMP_ROOT' ? 'sandbox-preparation' : 'sandbox-unavailable'
}

/**
 * Validate a run spec.
 * @param {unknown} spec
 * @returns {string|null} error message
 */
export function validateRunSpec(spec) {
  const s = /** @type {any} */ (spec)
  if (!s || typeof s !== 'object') return 'spec must be an object'
  if (!Array.isArray(s.argv) || s.argv.length === 0 || !s.argv.every((/** @type {unknown} */ a) => typeof a === 'string') || !s.argv[0]) return 'argv must be a non-empty string array'
  if (typeof s.stdin !== 'string') return 'stdin must be a string'
  if (typeof s.cwd !== 'string' || !s.cwd) return 'cwd is required'
  if (!Array.isArray(s.writableRoots) || s.writableRoots.length === 0 || !s.writableRoots.every((/** @type {unknown} */ r) => typeof r === 'string' && r)) return 'writableRoots must list at least the state directory'
  if (!(Number.isFinite(s.timeoutMs) && s.timeoutMs > 0)) return 'timeoutMs must be positive'
  if (!(Number.isFinite(s.maxBytes) && s.maxBytes > 0)) return 'maxBytes must be positive'
  return null
}

/**
 * @param {object} opts
 * @param {any} [opts.ctx] cordis context; services are read with ctx.get('sandbox') / ctx.get('subprocess')
 * @param {{warn?:Function, debug?:Function}} [opts.logger]
 * @param {() => any} [opts.getSandbox] override for tests
 * @param {() => any} [opts.getSubprocess] override for tests
 * @param {string} [opts.nodePath]
 * @param {() => number} [opts.now]
 * @param {(dir:string) => Promise<unknown>} [opts.ensureDir]
 * @param {() => Promise<{classifyRunnerFailure?:Function}|null>} [opts.loadSandboxModule]
 */
export function createScriptRunner({
  ctx,
  logger,
  getSandbox = () => safeGet(ctx, 'sandbox'),
  getSubprocess = () => safeGet(ctx, 'subprocess'),
  nodePath = process.execPath,
  now = Date.now,
  ensureDir = (dir) => mkdir(dir, { recursive: true }),
  loadSandboxModule = defaultLoadSandboxModule,
}) {
  /** @type {{value:boolean, at:number, reason:string|null, enforcement:string|null}|null} */
  let availability = null
  /** @type {Promise<{classifyRunnerFailure?:Function}|null>|null} */
  let sandboxModule = null

  /**
   * True when sandbox + subprocess services exist and a trivial confine
   * succeeds. Cached for AVAILABILITY_TTL_MS.
   */
  async function available() {
    const t = now()
    if (availability && t - availability.at < AVAILABILITY_TTL_MS) return availability.value
    const sandbox = getSandbox()
    const subprocess = getSubprocess()
    let value = false
    /** @type {string|null} */
    let reason = null
    /** @type {string|null} */
    let enforcement = null
    if (!sandbox || !subprocess) reason = `missing service: ${!sandbox ? 'sandbox' : 'subprocess'}`
    else {
      try {
        const confined = await sandbox.confine([nodePath, '--version'], { mode: 'workspace-write', workspaceRoot: tmpdir() }, AbortSignal.timeout(20_000))
        enforcement = typeof confined?.enforcement === 'string' ? confined.enforcement : null
        value = true
      } catch (err) {
        reason = errMessage(err)
      }
    }
    if (!value) logger?.warn?.(`[task-discovery] sandbox unavailable: ${reason}`)
    availability = { value, at: t, reason, enforcement }
    return value
  }

  /** Enforcement level reported by the last successful check ('full', 'partial', ...), or null. */
  function enforcement() {
    return availability?.enforcement ?? null
  }

  /**
   * Run one argv confined. Never throws.
   * @param {RunSpec} spec
   * @returns {Promise<RunOutput>}
   */
  async function run(spec) {
    const started = now()
    /** @type {RunOutput} */
    const base = { ok: false, exitCode: null, signal: null, stdout: '', stderr: '', truncated: false, timedOut: false, aborted: false, durationMs: 0 }
    const fail = (/** @type {RunOutput['errorCode']} */ errorCode, /** @type {string} */ error, extra = {}) => ({ ...base, ...extra, errorCode, error, durationMs: now() - started })
    const invalid = validateRunSpec(spec)
    if (invalid) return fail('invalid-spec', invalid)
    if (spec.signal?.aborted) return fail('spawn-failed', 'aborted before start', { aborted: true })
    const sandbox = getSandbox()
    const subprocess = getSubprocess()
    if (!sandbox || !subprocess) return fail('sandbox-unavailable', `missing service: ${!sandbox ? 'sandbox' : 'subprocess'}`)

    const argv = resolveArgv(spec.argv, nodePath)
    const [workspaceRoot, ...additional] = spec.writableRoots
    try {
      await ensureDir(workspaceRoot)
      if (spec.cwd !== workspaceRoot) await ensureDir(spec.cwd)
    } catch (err) {
      return fail('spawn-failed', `cannot create directories: ${errMessage(err)}`)
    }

    /** @type {any} */
    let confined
    try {
      const policy = { mode: 'workspace-write', workspaceRoot, ...(additional.length ? { additionalWritableRoots: additional } : {}) }
      confined = await sandbox.confine(argv, policy, spec.signal ? AbortSignal.any([spec.signal, AbortSignal.timeout(20_000)]) : AbortSignal.timeout(20_000))
    } catch (err) {
      const code = classifyConfineError(err)
      if (code === 'sandbox-unavailable') availability = { value: false, at: now(), reason: errMessage(err) }
      return fail(code, errMessage(err))
    }

    const timeout = new AbortController()
    const timer = setTimeout(() => timeout.abort(new Error('timeout')), spec.timeoutMs)
    timer.unref?.()
    const signal = spec.signal ? AbortSignal.any([spec.signal, timeout.signal]) : timeout.signal
    /** @type {any} */
    let handle
    try {
      handle = subprocess.spawn({
        argv: confined.argv,
        cwd: spec.cwd,
        stdio: { stdin: { data: spec.stdin }, stdout: { maxBytes: spec.maxBytes }, stderr: { maxBytes: STDERR_MAX_BYTES } },
        graceMs: GRACE_MS,
        signal,
        ...(spec.env ? { env: spec.env } : {}),
      })
    } catch (err) {
      clearTimeout(timer)
      return fail('spawn-failed', errMessage(err))
    }

    /** @type {{exitCode:number|null, signal:string|null}|null} */
    let outcome = null
    /** @type {string|null} */
    let doneError = null
    try {
      outcome = await handle.done
    } catch (err) {
      doneError = errMessage(err)
    }
    clearTimeout(timer)
    // Wait until the whole managed process range is gone (bounded).
    try {
      await handle.waitForExit(AbortSignal.timeout(EXIT_WAIT_MS))
    } catch (err) {
      logger?.warn?.(`[task-discovery] waitForExit failed: ${errMessage(err)}`)
    }

    const out = readCollected(handle.collected?.stdout)
    const err = readCollected(handle.collected?.stderr)
    const truncated = out.lossy || out.nextOffset > spec.maxBytes
    const aborted = Boolean(spec.signal?.aborted)
    const timedOut = timeout.signal.aborted && !aborted
    /** @type {RunOutput} */
    const result = {
      ...base,
      exitCode: outcome?.exitCode ?? null,
      signal: outcome?.signal ?? null,
      stdout: out.text,
      stderr: err.text,
      truncated,
      timedOut,
      aborted,
      durationMs: now() - started,
    }
    if (doneError) return { ...result, errorCode: 'spawn-failed', error: doneError }
    if (result.exitCode !== 0 && !timedOut && !aborted) {
      const mod = await (sandboxModule ??= loadSandboxModule())
      const line = mod?.classifyRunnerFailure?.(result.exitCode, result.stderr, confined.runnerFailureRules ?? [])
      if (line) return { ...result, errorCode: 'runner-failed', error: `sandbox runner failed: ${line}` }
    }
    result.ok = result.exitCode === 0 && !timedOut && !aborted && !truncated
    return result
  }

  return { available, enforcement, run }
}

/** @param {any} reader */
function readCollected(reader) {
  try {
    const r = reader?.readFrom(0)
    if (r) return { text: String(r.text ?? ''), nextOffset: Number(r.nextOffset ?? 0), lossy: Boolean(r.lossy) }
  } catch {
    /* fall through */
  }
  return { text: '', nextOffset: 0, lossy: false }
}

/** @param {any} ctx @param {string} name */
function safeGet(ctx, name) {
  try {
    return ctx?.get?.(name)
  } catch {
    return undefined
  }
}

async function defaultLoadSandboxModule() {
  try {
    return await import('@deepseek-ai/dsh-sandbox')
  } catch {
    return null
  }
}

/** @typedef {ReturnType<typeof createScriptRunner>} ScriptRunner */
