import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createScriptRunner, resolveArgv, buildScriptEnv, validateRunSpec, classifyConfineError } from '../host/probe.js'

/** A fake DSH subprocess handle driven by `behaviour`. */
function fakeSubprocess(behaviour) {
  const calls = []
  return {
    calls,
    spawn(spec) {
      calls.push(spec)
      let resolveDone
      let rejectDone
      const done = new Promise((res, rej) => ((resolveDone = res), (rejectDone = rej)))
      let exited = false
      const out = { text: '', nextOffset: 0, lossy: false }
      const err = { text: '', nextOffset: 0, lossy: false }
      const finish = (o) => {
        if (exited) return
        exited = true
        resolveDone(o)
      }
      spec.signal?.addEventListener('abort', () => finish({ exitCode: null, signal: 'SIGTERM' }), { once: true })
      queueMicrotask(() => behaviour({ spec, out, err, finish, fail: (e) => rejectDone(e) }))
      return {
        done,
        collected: { stdout: { readFrom: () => ({ ...out }) }, stderr: { readFrom: () => ({ ...err }) } },
        waitForExit: async () => true,
        terminate() {},
      }
    },
  }
}

const sandbox = (impl) => ({ calls: [], async confine(argv, policy) { this.calls.push({ argv, policy }); return impl ? impl(argv, policy) : { argv: ['runner', '--', ...argv], enforcement: 'full', denialSignatures: [], runnerFailureRules: [{ fatalSignatures: ['landlock: boom'] }] } } })
const spec = (over = {}) => ({ argv: ['node', 'x.js'], stdin: '{"a":1}', cwd: '/tmp/td/ch', writableRoots: ['/tmp/td/ch/state', '/extra'], env: { A: '1' }, timeoutMs: 1000, maxBytes: 100, ...over })
const runner = (sb, sp, extra = {}) => createScriptRunner({ getSandbox: () => sb, getSubprocess: () => sp, nodePath: '/usr/bin/node-host', ensureDir: async () => {}, loadSandboxModule: async () => ({ classifyRunnerFailure: (code, stderr, rules) => (code !== 0 && rules.some((r) => r.fatalSignatures.some((f) => stderr.includes(f))) ? stderr.trim() : undefined) }), ...extra })

test('helpers', () => {
  assert.deepEqual(resolveArgv(['node', 'a.js'], '/n'), ['/n', 'a.js'])
  assert.deepEqual(resolveArgv(['gh', 'pr'], '/n'), ['gh', 'pr'])
  assert.deepEqual(buildScriptEnv({ passEnv: ['GH_TOKEN', 'MISSING'], hostEnv: { GH_TOKEN: 't', OTHER: 'x' }, extra: { TD_CHANNEL_ID: 'c' } }), { GH_TOKEN: 't', TD_CHANNEL_ID: 'c' })
  assert.equal(validateRunSpec(spec()), null)
  assert.match(validateRunSpec(spec({ writableRoots: [] })), /writableRoots/)
  assert.match(validateRunSpec(spec({ argv: [] })), /argv/)
  assert.equal(classifyConfineError({ code: 'SANDBOX_UNAVAILABLE' }), 'sandbox-unavailable')
  assert.equal(classifyConfineError({ code: 'SANDBOX_PREPARATION_FAILED' }), 'sandbox-preparation')
})

test('successful run: confine policy, spawn spec, stdin, env, output', async () => {
  const sb = sandbox()
  const sp = fakeSubprocess(({ out, finish }) => {
    out.text = '{"items":[]}'
    out.nextOffset = 12
    finish({ exitCode: 0, signal: null })
  })
  const r = await runner(sb, sp).run(spec())
  assert.equal(r.ok, true)
  assert.equal(r.stdout, '{"items":[]}')
  assert.deepEqual(sb.calls[0].argv, ['/usr/bin/node-host', 'x.js'])
  assert.deepEqual(sb.calls[0].policy, { mode: 'workspace-write', workspaceRoot: '/tmp/td/ch/state', additionalWritableRoots: ['/extra'] })
  const s = sp.calls[0]
  assert.deepEqual(s.argv, ['runner', '--', '/usr/bin/node-host', 'x.js'])
  assert.equal(s.cwd, '/tmp/td/ch')
  assert.deepEqual(s.stdio, { stdin: { data: '{"a":1}' }, stdout: { maxBytes: 100 }, stderr: { maxBytes: 16384 } })
  assert.deepEqual(s.env, { A: '1' })
  assert.equal(s.graceMs, 2000)
  // single writable root -> no additionalWritableRoots key
  await runner(sb, sp).run(spec({ writableRoots: ['/only'] }))
  assert.ok(!('additionalWritableRoots' in sb.calls[1].policy))
})

test('non-zero exit, truncation, timeout, caller abort', async () => {
  const fail = await runner(sandbox(), fakeSubprocess(({ err, finish }) => { err.text = 'oops'; finish({ exitCode: 3, signal: null }) })).run(spec())
  assert.deepEqual([fail.ok, fail.exitCode, fail.stderr, fail.error], [false, 3, 'oops', undefined])
  const big = await runner(sandbox(), fakeSubprocess(({ out, finish }) => { out.text = 'tail'; out.nextOffset = 500; out.lossy = true; finish({ exitCode: 0, signal: null }) })).run(spec())
  assert.deepEqual([big.ok, big.truncated], [false, true])
  const slow = fakeSubprocess(() => {}) // never finishes until aborted
  const t = await runner(sandbox(), slow).run(spec({ timeoutMs: 20 }))
  assert.deepEqual([t.ok, t.timedOut, t.aborted, t.signal], [false, true, false, 'SIGTERM'])
  const ac = new AbortController()
  const p = runner(sandbox(), fakeSubprocess(() => {})).run(spec({ signal: ac.signal, timeoutMs: 10_000 }))
  setTimeout(() => ac.abort(), 10)
  const a = await p
  assert.deepEqual([a.ok, a.timedOut, a.aborted], [false, false, true])
  const pre = new AbortController()
  pre.abort()
  assert.equal((await runner(sandbox(), fakeSubprocess(() => {})).run(spec({ signal: pre.signal }))).aborted, true)
})

test('sandbox unavailable, preparation and runner failures never run unconfined', async () => {
  const sp = fakeSubprocess(({ finish }) => finish({ exitCode: 0, signal: null }))
  const un = await runner(sandbox(() => { throw Object.assign(new Error('no backend'), { code: 'SANDBOX_UNAVAILABLE' }) }), sp).run(spec())
  assert.deepEqual([un.ok, un.errorCode], [false, 'sandbox-unavailable'])
  assert.equal(sp.calls.length, 0, 'never spawned')
  const prep = await runner(sandbox(() => { throw Object.assign(new Error('acl'), { code: 'SANDBOX_PREPARATION_FAILED' }) }), sp).run(spec())
  assert.equal(prep.errorCode, 'sandbox-preparation')
  const missing = await runner(null, sp).run(spec())
  assert.equal(missing.errorCode, 'sandbox-unavailable')
  const rf = await runner(sandbox(), fakeSubprocess(({ err, finish }) => { err.text = 'landlock: boom\n'; finish({ exitCode: 1, signal: null }) })).run(spec())
  assert.deepEqual([rf.ok, rf.errorCode], [false, 'runner-failed'])
  const spawnErr = await runner(sandbox(), fakeSubprocess(({ fail }) => fail(new Error('ENOENT')))).run(spec())
  assert.deepEqual([spawnErr.errorCode, spawnErr.error], ['spawn-failed', 'ENOENT'])
  const throwing = await runner(sandbox(), { spawn() { throw new Error('bad spec') } }).run(spec())
  assert.equal(throwing.errorCode, 'spawn-failed')
  const dirFail = await runner(sandbox(), sp, { ensureDir: async () => { throw new Error('EACCES') } }).run(spec())
  assert.match(dirFail.error, /EACCES/)
  assert.equal((await runner(sandbox(), sp).run({ argv: [] })).errorCode, 'invalid-spec')
})

test('available() checks services and caches', async () => {
  let t = 0
  let confines = 0
  const sb = { async confine() { confines++; return { argv: [] } } }
  const r = createScriptRunner({ getSandbox: () => sb, getSubprocess: () => ({}), now: () => t })
  assert.equal(await r.available(), true)
  assert.equal(await r.available(), true)
  assert.equal(confines, 1)
  const warn = []
  const bad = createScriptRunner({ getSandbox: () => ({ async confine() { throw new Error('nope') } }), getSubprocess: () => ({}), logger: { warn: (m) => warn.push(m) } })
  assert.equal(await bad.available(), false)
  assert.match(warn[0], /nope/)
  assert.equal(await createScriptRunner({ getSandbox: () => undefined, getSubprocess: () => ({}) }).available(), false)
  assert.equal(await createScriptRunner({ ctx: { get: () => { throw new Error('x') } } }).available(), false)
})
