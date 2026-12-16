// Colour icon data and routes (CONTRACT §12).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { brandSlugs, findBrandIcon, findColorIcon, loadIconAssets } from '../host/icon-assets.js'

const real = loadIconAssets()

test('the shipped data loads; both files share one version', () => {
  assert.ok(real.brand && real.color)
  assert.equal(real.brand.version, real.color.version)
  assert.ok(brandSlugs(real).length >= 40)
  assert.deepEqual(brandSlugs(real), [...brandSlugs(real)].sort())
})

test('lookups: brand by slug; colour icon by code point, then by Lucide name; anything else is null', () => {
  const slug = brandSlugs(real)[0]
  const b = findBrandIcon(real, slug)
  assert.deepEqual(Object.keys(b.icon), ['slug', 'title', 'hex', 'path'])
  assert.match(b.icon.hex, /^[0-9A-F]{6}$/)
  assert.equal(findBrandIcon(real, 'nope-not-a-brand'), null)
  assert.equal(findBrandIcon(real, '__proto__'), null)
  const cal = findColorIcon(real, '1f4c5')
  assert.equal(cal.icon.key, '1f4c5')
  assert.equal(cal.icon.viewBox, real.color.viewBox)
  const viaLucide = findColorIcon(real, 'calendar')
  assert.equal(viaLucide.icon.key, 'calendar', 'the requested key is returned')
  assert.equal(viaLucide.icon.body, real.color.icons[real.color.lucide.calendar].body)
  for (const k of ['UPPER', 'a b', 'x'.repeat(65), '../x', 'constructor', 'zz-not-there']) assert.equal(findColorIcon(real, k), null, k)
})

test('missing files: no data, no brands, lookups null', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'td-icons-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const warned = []
  const none = loadIconAssets({ dir, warn: (m) => warned.push(m) })
  assert.deepEqual(none, { brand: null, color: null })
  assert.equal(warned.length, 2)
  assert.deepEqual(brandSlugs(none), [])
  assert.equal(findColorIcon(none, '1f4c5'), null)
})
