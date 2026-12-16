// Brand icon data and routes (CONTRACT §12).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { brandSlugs, findBrandIcon, loadIconAssets } from '../host/icon-assets.js'

const real = loadIconAssets()

test('the shipped brand data loads; brand data only (no colour emoji)', () => {
  assert.ok(real.brand)
  assert.deepEqual(Object.keys(real), ['brand'])
  assert.ok(brandSlugs(real).length >= 40)
  assert.deepEqual(brandSlugs(real), [...brandSlugs(real)].sort())
})

test('lookups: brand by slug; anything else is null', () => {
  const slug = brandSlugs(real)[0]
  const b = findBrandIcon(real, slug)
  assert.deepEqual(Object.keys(b.icon), ['slug', 'title', 'hex', 'path'])
  assert.match(b.icon.hex, /^[0-9A-F]{6}$/)
  assert.equal(findBrandIcon(real, 'nope-not-a-brand'), null)
  assert.equal(findBrandIcon(real, '__proto__'), null)
})

test('missing file: no data, no brands, lookups null', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'td-icons-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const warned = []
  const none = loadIconAssets({ dir, warn: (m) => warned.push(m) })
  assert.deepEqual(none, { brand: null })
  assert.equal(warned.length, 1)
  assert.deepEqual(brandSlugs(none), [])
  assert.equal(findBrandIcon(none, 'github'), null)
})
