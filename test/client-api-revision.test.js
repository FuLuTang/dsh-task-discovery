import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { adminView } from '../client/src/admin/compatibility.js'
import { API_REVISION } from '../host/core/api-revision.js'

test('a stale Host never opens usage, even when the tab was already selected', () => {
  for (const status of [{ state: 'ok' }, { api: API_REVISION - 1 }, { api: API_REVISION + 1 }]) {
    const view = adminView(status, 'usage')
    assert.equal(view.restart, true)
    assert.equal(view.compatible, false)
    assert.equal(view.tab, 'general')
    assert.equal(view.tabs.includes('usage'), false)
    for (const tab of view.tabs) assert.equal(adminView(status, tab).tab, tab)
  }
  assert.equal(adminView(null, 'general').restart, false)
  assert.equal(adminView({ api: API_REVISION }, 'usage').tab, 'usage')
})

test('only restoring a lost main conversation needs a second channel list for takeover', async () => {
  const settings = await readFile(new URL('../client/src/admin/sections/Settings.jsx', import.meta.url), 'utf8')
  assert.match(settings, /const restoring = !!state && state !== 'ok' && state !== 'never-created'/)
  assert.match(settings, /useResource\(adminApi\.channels, \{ rev, enabled: restoring \}\)/)
})

test('new usage requests, charts and config editors are gated together', async () => {
  const src = file => readFile(new URL(`../client/src/admin/${file}.jsx`, import.meta.url), 'utf8')
  const page = await src('AdminPage')
  const settings = await src('sections/Settings')
  assert.match(page, /useResource\(adminApi\.usage, \{ rev, enabled: compatible \}/)
  assert.match(page, /compatible && !firstUse && <Usage/)
  assert.match(page, /if \(compatible\) usage\.reload/)
  assert.match(settings, /compatible && <NumberRow field="budgetUnits"/)
  assert.match(settings, /compatible && <ZoneRow/)
  assert.match(settings, /compatible && <Section title=\{t\('pace.base'\)\}/)
  assert.match(settings, /compatible && <PaceCard/)
  assert.equal(settings.match(/<PaceCard/g)?.length, 1)
})
