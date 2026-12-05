/**
 * 探针 4：storage-domain
 * 从本 bundle 动态 import '@deepseek-ai/dsh-storage-domain'、'zod'、'@deepseek-ai/dsh-home-paths'；
 * defineDomain（global + 一张表）→ open → put → update → 读回 → domain/changed → close；报告落盘位置并删除自己的数据。
 *
 * 源码出处：
 * - defineDomain / domainTable / DomainSpec{name, version, layout?, global?{schema, initial}, tables}：dsh-storage-domain/src/spec.ts
 * - 域名正则 /^[a-z][a-z0-9_]*$/（不允许连字符！）：dsh-storage/src/backend.ts:10，spec.ts 用 UNIT_NAME_RE 校验
 * - open/put/update/global.set/close、domain/changed 载荷 {domain, table, key, operation, value?}：dsh-storage-domain/src/domain.ts、events.ts
 * - json 后端根目录 dshHomePath('storages')，单文件布局 <root>/<name>.json，per-record 为目录：dsh-base/cordis.patch.yml:187-195、dsh-storage-json/src/per-record-unit.ts:57,126
 * - dshPath(category, ...segments) = join(resolveDshHome(), category, ...)：dsh-home-paths/src/index.ts:211-214
 */
import { join } from 'node:path'
import { homedir } from 'node:os'
import { rm } from 'node:fs/promises'
import { listDir, service, tryImport } from '../lib/util.js'

export default async function storageDomain(pc) {
  const { ctx, rec } = pc
  const sd = await tryImport('@deepseek-ai/dsh-storage-domain')
  const zod = await tryImport('zod')
  const hp = await tryImport('@deepseek-ai/dsh-home-paths')
  rec.check("import('@deepseek-ai/dsh-storage-domain')", !sd.error, sd.error ? String(sd.error) : Object.keys(sd.mod))
  rec.check("import('zod')", !zod.error, zod.error ? String(zod.error) : { hasZ: typeof (zod.mod.z ?? zod.mod.default)?.object })
  rec.check("import('@deepseek-ai/dsh-home-paths')", !hp.error, hp.error ? String(hp.error) : Object.keys(hp.mod))

  let storagesRoot = join(process.env.DSH_HOME ?? join(homedir(), '.dsh'), 'storages')
  if (!hp.error) {
    await rec.try("dshPath('data','dsh-task-discovery-probe')", async () => hp.mod.dshPath('data', 'dsh-task-discovery-probe'))
    await rec.try("dshHomePath('storages')", async () => { storagesRoot = hp.mod.dshHomePath('storages'); return storagesRoot })
  }
  if (sd.error || zod.error) return { ok: false, conclusion: '依赖解析失败；退路：自己在 DSH 数据目录下用原子写 JSON 文件。' }

  const facility = service(ctx, 'storageDomain')
  if (facility === undefined) throw new Error('缺少 storageDomain 服务')
  const z = zod.mod.z ?? zod.mod.default
  const { defineDomain, domainTable } = sd.mod

  await rec.try("defineDomain({ name: 'td-probe' })（预期因连字符被拒）", async () => {
    try {
      defineDomain({ name: 'td-probe', version: 1, tables: { items: domainTable(z.object({ n: z.number() })) } })
      return '居然通过了'
    } catch (e) {
      return { rejected: true, message: String(e?.message ?? e) }
    }
  })

  const NAME = 'td_probe'
  const spec = defineDomain({
    name: NAME,
    version: 1,
    global: { schema: z.object({ count: z.number() }), initial: { count: 0 } },
    tables: { items: domainTable(z.object({ title: z.string(), done: z.boolean() })) },
  })
  const beforeFiles = await listDir(storagesRoot)
  const changes = []
  const off = ctx.on('domain/changed', (change) => {
    try { if (change?.domain === NAME) changes.push({ table: change.table, key: change.key, operation: change.operation }) } catch { /* ignore */ }
  })
  let domain
  let ok = true
  try {
    const opened = await rec.try(`storageDomain.open('${NAME}')`, async () => { domain = await facility.open(spec); return 'ok' })
    if (!opened.ok) return { ok: false, conclusion: 'open 失败；退路：自己写原子 JSON 文件。' }
    const items = domain.table('items')
    await rec.try('put', async () => { await items.put('t1', { title: 'hello', done: false }); return items.get('t1') })
    await rec.try('update', async () => items.update('t1', r => ({ ...r, done: true })))
    await rec.try('global.set', async () => { await domain.global.set({ count: 1 }); return domain.global.get() })
    await rec.try('update 不存在的键（预期 missing-key）', async () => {
      try { await items.update('nope', r => r); return '没有报错' } catch (e) { return { code: e?.code, message: String(e?.message ?? e) } }
    })
    const readBack = { item: items.get('t1'), global: domain.global.get(), size: items.size }
    ok = rec.check('读回', readBack.item?.done === true && readBack.global?.count === 1, readBack) && ok
    ok = rec.check('domain/changed 事件', changes.length >= 3, changes) && ok
  } finally {
    off()
    if (domain) await rec.try('close', async () => { await domain.close(); return 'ok' })
  }
  const afterFiles = await listDir(storagesRoot)
  const created = afterFiles.filter(f => !beforeFiles.includes(f))
  const mine = afterFiles.filter(f => f === NAME || f === `${NAME}.json` || f.startsWith(`${NAME}.`))
  rec.note('数据落盘位置', { storagesRoot, newEntries: created, matching: mine.map(f => join(storagesRoot, f)) })
  for (const f of mine) {
    await rec.try(`删除自己的数据 ${f}`, async () => { await rm(join(storagesRoot, f), { recursive: true, force: true }); return 'ok' })
  }
  return {
    ok,
    conclusion: ok
      ? `第三方 bundle 可解析并使用 dsh-storage-domain 与 zod。注意域名只能是 /^[a-z][a-z0-9_]*$/（不能有连字符），主插件应改用如 task_discovery。数据落在 ${storagesRoot}/<name>.json。`
      : '有步骤失败；退路：自己在 dshPath(\'data\', ...) 下用原子写 JSON 文件。',
  }
}
