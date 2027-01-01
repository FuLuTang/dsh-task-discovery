import { test } from 'node:test'
import assert from 'node:assert/strict'
import { settingsLayout } from '../client/src/admin/settings-layout.js'

const model = { provider: 'p', model: 'm' }
const cfg = { mainModel: model, channelModel: model }
const normal = { order: ['pace', 'models'], repairModels: false, repairMain: false }
const modelsFirst = { order: ['models', 'pace'], repairModels: true, repairMain: false }
const both = { order: ['models', 'main', 'pace'], repairModels: true, repairMain: true }

test('only model problems move and outline models; clearing them restores the normal order', () => {
  for (const code of ['no-main-model', 'no-channel-model', 'model-unavailable']) {
    assert.deepEqual(settingsLayout({ problems: [{ code }] }, cfg, null, false, true), modelsFirst)
  }
  assert.deepEqual(settingsLayout({}, cfg, [], false, true), modelsFirst)
  assert.deepEqual(settingsLayout({ problems: [{ code: 'store-failed' }] }, cfg, null, false, true), normal)
  assert.deepEqual(settingsLayout({}, cfg, [model], false, true), normal)
})

test('unsupported saved effort needs repair even if a missing conversation masks model errors', () => {
  const saved = { ...cfg, channelModel: { ...model, reasoningEffort: 'high' } }
  const list = [{ ...model, reasoningEfforts: ['low'] }]
  assert.deepEqual(settingsLayout({}, saved, list, false, true), modelsFirst)
  assert.deepEqual(settingsLayout({ main: { state: 'archived' } }, saved, list, false, true), both)
  assert.deepEqual(settingsLayout({}, saved, [model], false, false), normal)
  assert.deepEqual(settingsLayout({}, cfg, list, false, true), normal)
})

for (const state of ['archived', 'log-missing', 'workspace-missing']) {
  test(`only the main binding moves and gets an outline for ${state} unless models also need repair`, () => {
    const status = { state: 'unconfigured', main: { state }, problems: [{ code: 'main-missing' }] }
    assert.deepEqual(settingsLayout(status, cfg, [model], false, true), {
      order: ['main', 'pace', 'models'], repairModels: false, repairMain: true,
    })
    assert.deepEqual(settingsLayout(status, cfg, [], false, true), both)
    assert.deepEqual(settingsLayout({ main: { state: 'ok' } }, cfg, [model], false, true), normal)
  })
}

test('first use still leads with both steps even after selecting models', () => {
  assert.deepEqual(settingsLayout({ main: { state: 'never-created' } }, cfg, [model], true, true), both)
})
