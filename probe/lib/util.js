/**
 * 探针共用工具：文件 I/O（原子写）、日志、结果记录器、超时与取消。
 * 这里的函数都不会向外抛出 I/O 错误（日志写失败只吞掉），以免影响宿主。
 */
import { appendFile, mkdir, readFile, rename, writeFile, rm, readdir, stat } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const ROOT = '/tmp/td-probe'
export const WS = join(ROOT, 'ws')
export const STATE = join(ROOT, 'state')
// Request/result files live inside the repo: the agent that drives the probe runs in a sandbox
// with a private /tmp and cannot see the host's /tmp/td-probe.
export const IO = process.env.TD_PROBE_IO ?? fileURLToPath(new URL('../results', import.meta.url))
export const REQUEST = join(IO, 'request.json')
export const READY = join(IO, 'ready.json')
export const RESULTS = join(IO, 'results.json')
export const LOG = join(IO, 'log.txt')
export const DEFAULT_TIMEOUT_MS = 120_000

export { randomUUID, mkdir, readFile, writeFile, rm, readdir, stat, join }

/** 确保根目录存在。 */
export async function ensureRoot() {
  await mkdir(ROOT, { recursive: true })
  await mkdir(IO, { recursive: true })
}

/** 追加一行日志；失败静默。 */
export async function log(...parts) {
  try {
    await ensureRoot()
    const line = `[${new Date().toISOString()}] ${parts.map(p => typeof p === 'string' ? p : safeStringify(p)).join(' ')}\n`
    await appendFile(LOG, line, 'utf8')
  } catch { /* 日志失败不影响探针 */ }
}

/** 原子写 JSON：先写临时文件再 rename。 */
export async function atomicWriteJson(path, data) {
  await ensureRoot()
  const tmp = `${path}.${process.pid}.${randomUUID()}.tmp`
  await writeFile(tmp, JSON.stringify(data, null, 2) + '\n', 'utf8')
  await rename(tmp, path)
}

/** 读 JSON；不存在或损坏时返回 fallback。 */
export async function readJson(path, fallback) {
  try {
    return JSON.parse(await readFile(path, 'utf8'))
  } catch {
    return fallback
  }
}

/** 写 results.json 的串行队列，避免并发合并相互覆盖。 */
let resultQueue = Promise.resolve()
export function mergeResult(name, value) {
  const next = resultQueue.then(async () => {
    const all = await readJson(RESULTS, {})
    all[name] = value
    await atomicWriteJson(RESULTS, all)
  })
  resultQueue = next.catch(() => undefined)
  return next.catch(error => { void log('写 results.json 失败', errInfo(error)) })
}

/** 合并更新某个探针结果中的部分字段（不存在则创建）。 */
export function patchResult(name, patch) {
  const next = resultQueue.then(async () => {
    const all = await readJson(RESULTS, {})
    all[name] = { ...(all[name] ?? {}), ...patch }
    await atomicWriteJson(RESULTS, all)
  })
  resultQueue = next.catch(() => undefined)
  return next.catch(error => { void log('patch results.json 失败', errInfo(error)) })
}

/** 把错误转成可序列化对象。 */
export function errInfo(error) {
  if (error instanceof Error) {
    const out = { name: error.name, message: error.message }
    if (error.code !== undefined) out.code = String(error.code)
    if (error.stack) out.stack = error.stack.split('\n').slice(0, 6).join('\n')
    if (error.cause !== undefined) out.cause = error.cause instanceof Error ? error.cause.message : safeJson(error.cause, 2)
    return out
  }
  return { message: String(error) }
}

/**
 * 把任意值转成 JSON 安全的结构：限制深度、截断长字符串、处理循环、函数、bigint、Error。
 * @param {unknown} value
 * @param {number} depth
 */
export function safeJson(value, depth = 4, seen = new WeakSet()) {
  if (value === null || value === undefined) return value ?? null
  const t = typeof value
  if (t === 'string') return value.length > 2000 ? value.slice(0, 2000) + `…(${value.length} 字符)` : value
  if (t === 'number' || t === 'boolean') return value
  if (t === 'bigint') return value.toString()
  if (t === 'function') return `[function ${value.name || 'anonymous'}]`
  if (t === 'symbol') return value.toString()
  if (value instanceof Error) return errInfo(value)
  if (t === 'object') {
    if (seen.has(value)) return '[循环引用]'
    if (depth <= 0) return Array.isArray(value) ? `[数组 ${value.length} 项]` : `[对象 ${value.constructor?.name ?? 'Object'}]`
    seen.add(value)
    if (Array.isArray(value)) {
      const arr = value.slice(0, 50).map(v => safeJson(v, depth - 1, seen))
      if (value.length > 50) arr.push(`…共 ${value.length} 项`)
      return arr
    }
    if (value instanceof Map) return safeJson(Object.fromEntries([...value.entries()].slice(0, 50)), depth, seen)
    if (value instanceof Set) return safeJson([...value], depth, seen)
    const out = {}
    let count = 0
    for (const key of Object.keys(value)) {
      if (count++ >= 60) { out['…'] = '更多键已省略'; break }
      try { out[key] = safeJson(value[key], depth - 1, seen) } catch (e) { out[key] = `[读取失败 ${String(e)}]` }
    }
    return out
  }
  return String(value)
}

export function safeStringify(value) {
  try { return JSON.stringify(safeJson(value, 3)) } catch { return String(value) }
}

/** 在 signal 触发时让 promise 立即以 signal.reason 失败；原 promise 的 rejection 已被接住。 */
export function raceAbort(promise, signal) {
  promise.catch(() => undefined)
  if (signal === undefined) return promise
  if (signal.aborted) return Promise.reject(signal.reason ?? new Error('aborted'))
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(signal.reason ?? new Error('aborted'))
    signal.addEventListener('abort', onAbort, { once: true })
    promise.then(
      value => { signal.removeEventListener('abort', onAbort); resolve(value) },
      error => { signal.removeEventListener('abort', onAbort); reject(error) },
    )
  })
}

export function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) { reject(signal.reason ?? new Error('aborted')); return }
    const h = setTimeout(() => { signal?.removeEventListener('abort', onAbort); resolve() }, ms)
    const onAbort = () => { clearTimeout(h); reject(signal.reason ?? new Error('aborted')) }
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

/** 合并父 signal 与额外超时。 */
export function withDeadline(signal, ms) {
  const timeout = AbortSignal.timeout(ms)
  return signal === undefined ? timeout : AbortSignal.any([signal, timeout])
}

/** 探针会话 id 一律以 session-tdprobe- 开头。 */
export function probeSessionId(tag) {
  return `session-tdprobe-${tag}-${randomUUID()}`
}

/** 从内容块里取纯文本。 */
export function textOf(content) {
  if (!Array.isArray(content)) return ''
  return content.filter(b => b && b.type === 'text' && typeof b.text === 'string').map(b => b.text).join('')
}

/**
 * 单个探针的结果记录器。steps 实时追加；residue 记录清不掉的残留。
 */
export class Recorder {
  constructor(name) {
    this.name = name
    this.startedAt = new Date().toISOString()
    this.steps = []
    this.residue = []
    this.notes = {}
  }

  /** 记录一个已知结论的步骤。 */
  check(name, ok, detail) {
    this.steps.push({ name, ok: Boolean(ok), detail: safeJson(detail, 5) })
    void log(`[${this.name}] ${ok ? '✓' : '✗'} ${name}`, detail === undefined ? '' : safeStringify(detail))
    return Boolean(ok)
  }

  /**
   * 运行一个步骤：成功时 detail 为返回值，异常时记为失败并返回 undefined，不向外抛。
   * @returns {Promise<{ok: boolean, value?: any, error?: any}>}
   */
  async try(name, fn) {
    try {
      const value = await fn()
      this.check(name, true, value)
      return { ok: true, value }
    } catch (error) {
      this.check(name, false, errInfo(error))
      return { ok: false, error }
    }
  }

  /** 记录一项附加信息（写进 steps，ok 恒为 true，用于“记录实际值”）。 */
  note(name, detail) {
    this.notes[name] = safeJson(detail, 5)
    this.steps.push({ name: `记录：${name}`, ok: true, detail: safeJson(detail, 5) })
    void log(`[${this.name}] · ${name}`, safeStringify(detail))
  }

  leftover(text) {
    this.residue.push(text)
  }
}

/** 动态 import，失败返回 {error}。 */
export async function tryImport(specifier) {
  try {
    return { mod: await import(specifier) }
  } catch (error) {
    return { error }
  }
}

/** 取可选服务；取不到返回 undefined（不抛）。 */
export function service(ctx, name) {
  try {
    return ctx.get(name)
  } catch {
    return undefined
  }
}

/** 抛出“服务缺失”错误，供探针在开头使用。 */
export function requireServices(ctx, names) {
  const missing = names.filter(n => service(ctx, n) === undefined)
  if (missing.length > 0) throw new Error(`缺少宿主服务：${missing.join(', ')}`)
  return Object.fromEntries(names.map(n => [n, service(ctx, n)]))
}

/** 列出目录（不存在返回 []）。 */
export async function listDir(path) {
  try { return await readdir(path) } catch { return [] }
}

export async function exists(path) {
  try { await stat(path); return true } catch { return false }
}
