// Smoke test of index.js wiring against a minimal fake cordis ctx. The real
// DSH runtime is not available here; see docs/host-notes.md.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { mkdtemp, rm, writeFile, mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

function fakeCtx({ workspaces = [] } = {}) {
  const disposers = []
  const listeners = {}
  const routes = []
  const registry = { list: () => workspaces, get: id => workspaces.find(w => w.id === id) }
  const ctx = {
    logger: () => ({ info() {}, warn() {}, error() {}, debug() {} }),
    effect(fn) {
      const d = fn()
      if (typeof d === 'function') disposers.push(d)
      return d
    },
    webServer: {
      register(route) {
        routes.push(route)
        return () => routes.splice(routes.indexOf(route), 1)
      },
    },
    get: (name) => (name === 'workspaceRegistry' ? registry : undefined),
    inject(deps, cb) {
      cb({ ...ctx, workspaceRegistry: registry, on: ctx.on, effect: ctx.effect })
    },
    on(name, fn) {
      ;(listeners[name] ??= []).push(fn)
    },
    emit(name, ...args) {
      for (const fn of listeners[name] ?? []) fn(...args)
    },
  }
  // Disposers may be async (the plugin's shutdown): wait for all of them.
  return { ctx, routes, dispose: async () => { for (const d of disposers.reverse()) await d() } }
}

async function serve(t, route) {
  const server = http.createServer((req, res) => route.handler(req, res))
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  t.after(() => new Promise((r) => { server.closeAllConnections?.(); server.close(r) }))
  return `http://127.0.0.1:${server.address().port}`
}

test('apply registers routes, opens the store and syncs workspaces', async (t) => {
  const home = await mkdtemp(join(tmpdir(), 'td-home-'))
  const prev = process.env.DSH_HOME
  process.env.DSH_HOME = home
  const { apply, name } = await import('../index.js')
  assert.equal(name, 'dsh-task-discovery')
  const f = fakeCtx({ workspaces: [{ id: 'w1', path: '/p', title: 'P', sessionIds: ['s1'] }] })
  apply(f.ctx)
  // Shut the plugin down before removing its directory (its script rounds write there).
  t.after(async () => {
    try {
      await f.dispose()
      await rm(home, { recursive: true, force: true })
    } finally {
      if (prev === undefined) delete process.env.DSH_HOME
      else process.env.DSH_HOME = prev
    }
  })
  assert.equal(f.routes.length, 1)
  assert.equal(f.routes[0].path, '/task-discovery/api')
  assert.equal(f.routes[0].kind, 'prefix')
  const base = await serve(t, f.routes[0])
  const st = await (await fetch(`${base}/task-discovery/api/status`)).json()
  assert.equal(st.state, 'unconfigured')
  assert.equal(st.version, '0.3.0')
  let chans
  for (let i = 0; i < 50; i++) {
    chans = await (await fetch(`${base}/task-discovery/api/channels`)).json()
    if (chans.channels.length) break
    await new Promise((r) => setTimeout(r, 10))
  }
  assert.equal(chans.channels[0].id, 'conversation')
  for (let i = 0; i < 50; i++) {
    const ws = await (await fetch(`${base}/task-discovery/api/workspaces`)).json()
    if (ws.workspaces?.length) {
      assert.equal(ws.workspaces[0].id, 'w1')
      assert.equal(ws.workspaces[0].path, '/p')
      break
    }
    await new Promise((r) => setTimeout(r, 10))
  }
})

test('DSH 0.4 resolves the internal workspace through its default environment', async (t) => {
  const home = await mkdtemp(join(tmpdir(), 'td-home-'))
  const prev = process.env.DSH_HOME
  process.env.DSH_HOME = home
  const f = fakeCtx({ workspaces: [{ id: 'w1', defaultEnvironmentId: 'env1', sessionIds: [] }] })
  t.after(async () => {
    if (prev === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prev
    await f.dispose()
    await rm(home, { recursive: true, force: true })
  })
  const path = join(home, 'data', 'dsh-task-discovery', 'workspace')
  f.ctx.get('workspaceRegistry').environments = { mainDirectory: id => id === 'env1' ? path : undefined }
  const { apply } = await import('../index.js')
  apply(f.ctx)
  const base = await serve(t, f.routes[0])
  const { workspaces: [ws] } = await (await fetch(`${base}/task-discovery/api/workspaces`)).json()
  assert.equal(ws.path, path)
  assert.equal(ws.internal, true)
  assert.equal(ws.type, 'excluded')
})

for (const [source, state] of [['saved ID', { mainWorkspaceId: 'own' }], ['legacy session membership', { mainSessionId: 's_main' }]]) {
  test(`DSH 0.4 excludes only the workspace identified by ${source} in a shared directory`, t => checkSharedDirectory(t, state))
}

async function checkSharedDirectory(t, state) {
  const home = await mkdtemp(join(tmpdir(), 'td-home-'))
  const prev = process.env.DSH_HOME
  process.env.DSH_HOME = home
  const f = fakeCtx({ workspaces: ['other', 'own'].map(id => ({ id, defaultEnvironmentId: id, sessionIds: id === 'own' ? ['s_main'] : [] })) })
  t.after(async () => {
    if (prev === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prev
    await f.dispose()
    await rm(home, { recursive: true, force: true })
  })
  const dir = join(home, 'data', 'dsh-task-discovery')
  await mkdir(join(dir, 'store'), { recursive: true })
  await writeFile(join(dir, 'store', 'state.json'), JSON.stringify(state))
  f.ctx.get('workspaceRegistry').environments = { mainDirectory: () => join(dir, 'workspace') }
  const { apply } = await import('../index.js')
  apply(f.ctx)
  const base = await serve(t, f.routes[0])
  const { workspaces } = await (await fetch(`${base}/task-discovery/api/workspaces`)).json()
  assert.deepEqual(workspaces.map(w => [w.id, w.internal, w.type]), [['other', false, 'general'], ['own', true, 'excluded']])
}

test('apply with a corrupt store still answers /status with store-failed', async (t) => {
  const home = await mkdtemp(join(tmpdir(), 'td-home-'))
  t.after(() => rm(home, { recursive: true, force: true }))
  const dir = join(home, 'data', 'dsh-task-discovery', 'store')
  await mkdir(dir, { recursive: true })
  await writeFile(join(dir, 'state.json'), '{not json')
  const prev = process.env.DSH_HOME
  process.env.DSH_HOME = home
  t.after(() => { if (prev === undefined) delete process.env.DSH_HOME; else process.env.DSH_HOME = prev })
  const { apply } = await import('../index.js')
  const f = fakeCtx()
  apply(f.ctx)
  t.after(() => f.dispose())
  const base = await serve(t, f.routes[0])
  const st = await (await fetch(`${base}/task-discovery/api/status`)).json()
  assert.equal(st.state, 'error')
  assert.equal(st.problems[0].code, 'store-failed')
  const items = await (await fetch(`${base}/task-discovery/api/items`)).json()
  assert.deepEqual(items.items, [])
})
