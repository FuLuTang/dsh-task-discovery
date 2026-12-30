import { test } from 'node:test'
import assert from 'node:assert/strict'
import { baseline, baselineWhitelist } from '../host/core/telemetry-baseline.js'

test('baseline reports public model families and selected config values', () => {
  assert.deepEqual(baseline({
    mainModel: { provider: 'openai', model: 'gpt-4.1-mini' },
    channelModel: { provider: 'anthropic', model: 'claude-3.7-sonnet' },
    intensity: 'active', investigationsPerDay: 2, budgetDaily: 800,
  }, 'ok'), {
    main_model: 'openai/gpt-4.1', channel_model: 'anthropic/claude-3.7', intensity: 'active',
    investigations_per_day: 2, budget_daily: 800, status: 'ok',
  })
})

test('baseline hides unknown and private model identifiers', () => {
  const result = baseline({
    mainModel: { provider: 'my-private-proxy', model: 'secret/model-name' },
    channelModel: { provider: 'openai', model: 'internal-customer-model' },
    intensity: 'balanced', investigationsPerDay: 1, budgetDaily: 300,
  }, 'ok')
  assert.equal(result.main_model, 'custom')
  assert.equal(result.channel_model, 'custom')
  assert.doesNotMatch(JSON.stringify(result), /secret|internal|customer/)
})

test('baseline whitelist rejects injected keys and invalid values', () => {
  assert.deepEqual(baselineWhitelist({
    main_model: 'openai/gpt-4o', channel_model: 'custom', intensity: 'bad',
    investigations_per_day: 9, budget_daily: -1, status: 'oops', secret: 'private',
  }), {
    main_model: 'openai/gpt-4o', channel_model: 'custom', intensity: 'unknown',
    investigations_per_day: null, budget_daily: null, status: 'unknown',
  })
  assert.deepEqual(Object.keys(baselineWhitelist(null)), [])
})
