// Lead investigations (CONTRACT §23): the investigator's prompt and report
// tool, the quota and the daily request decision, the config key.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { INVESTIGATOR_ROLE_SECTION, investigationGuard, investigationReportTool, leadResultText, leadStatusOf, renderInvestigationMessage, validateReport, investigationTitle } from '../host/investigate.js'
import { INVESTIGATION_MIN_BUDGET, investigationDecision, investigationQuota, investigationsToday } from '../host/core/due.js'
import { DEFAULT_CONFIG, applyConfigPatch, normalizeConfig, validateConfigValue } from '../host/core/config-schema.js'
import { renderInvestigationWakeMessage } from '../host/prompts.js'

const DAY = 24 * 3600_000
const T = Date.UTC(2026, 11, 16, 10)
const lead = { id: 'ld_1', question: 'Q?', why: 'W', materials: 'M', from: { kind: 'main' }, createdAt: T, status: 'open', statusAt: T, result: null, eventId: null, checks: 0 }

test('investigator prompt: both sides, nothing is valid, plain detail with one good and one bad example', () => {
  for (const re of [/both sides yourself/, /"Nothing" is a valid/, /td_investigation_report/, /no commit hashes|commit hashes, ids, uids and file paths go into summary/, /A good detail/, /A bad detail/, /space between Chinese and Latin/]) assert.match(INVESTIGATOR_ROLE_SECTION, re)
})

test('investigation message: the lead, an earlier result, the focus, the working directory and the language', () => {
  const m = renderInvestigationMessage({ lead: { ...lead, result: '[nothing] agree' }, focus: ' the PDF ', workDir: '/d', today: '2026-12-16', languageName: 'Simplified Chinese' })
  for (const s of ['lead ld_1', 'Today is 2026-12-16', 'Question: Q?', 'Why it is worth checking: W', 'Where the material is: M', '[nothing] agree', 'Focus of this check: the PDF', '/d is writable', 'in Simplified Chinese']) assert.ok(m.includes(s), s)
  assert.match(renderInvestigationMessage({ lead: { ...lead, why: '', materials: '' }, workDir: '/d', today: 'x', languageName: 'English' }), /not given; find it yourself/)
  assert.equal(investigationTitle({ ...lead, question: 'a  b\nc' }), '🔎 a b c')
  assert.ok(investigationTitle({ ...lead, question: 'x'.repeat(100) }).endsWith('…'))
})

test('report: shape only; found needs title, detail and prompt; the tool keeps the last report', () => {
  assert.equal(validateReport({ outcome: 'maybe', summary: 's' }).ok, false)
  assert.equal(validateReport({ outcome: 'nothing', summary: ' ' }).ok, false)
  assert.deepEqual(validateReport({ outcome: 'keep', summary: ' s ', title: 'ignored' }), { ok: true, report: { outcome: 'keep', summary: 's', draft: null } })
  assert.match(validateReport({ outcome: 'found', summary: 's', title: 't', detail: 'd' }).message, /prompt is required/)
  assert.match(validateReport({ outcome: 'found', summary: 's', title: 't', detail: 'd', prompt: 'p', shortTitle: 3 }).message, /shortTitle must be a string/)
  const ok = validateReport({ outcome: 'found', summary: 's', title: 't', detail: 'd', prompt: 'p' })
  assert.deepEqual(ok.report.draft, { title: 't', shortTitle: null, detail: 'd', actionLabel: null, prompt: 'p' })
  const got = []
  const tool = investigationReportTool({ onReport: (r) => got.push(r) })
  assert.throws(() => tool.execute({ outcome: 'found', summary: 's' }), /title is required/)
  tool.execute({ outcome: 'nothing', summary: 'a' })
  tool.execute({ outcome: 'keep', summary: 'b' })
  assert.deepEqual(got.map((r) => r.outcome), ['nothing', 'keep'])
})

test('outcome to lead status and stored result; guard wider than a channel, 20 minutes', () => {
  assert.deepEqual(['found', 'keep', 'nothing'].map(leadStatusOf), ['found', 'found', 'nothing'])
  assert.equal(leadResultText({ outcome: 'keep', summary: 's', draft: null }), '[keep] s')
  assert.match(leadResultText({ outcome: 'found', summary: 's', draft: { title: 't', shortTitle: 'st', detail: 'd', actionLabel: null, prompt: 'p' } }), /^\[found\] s\n\nDraft suggestion: t \(st\)\nd$/)
  assert.deepEqual(investigationGuard({ budgetDaily: 300, guardCalls: 100, guardMin: 40 }), { budgetDaily: 300, guardCalls: 200, guardMin: 20 })
})

test('quota and today\'s count: finished today (found / nothing) plus the running one', () => {
  assert.equal(investigationQuota({ investigationsPerDay: 2 }), 2)
  assert.equal(investigationQuota({ investigationsPerDay: 0 }), 0)
  const leads = [
    { status: 'found', statusAt: T - 3600_000 },
    { status: 'nothing', statusAt: T - DAY },
    { status: 'checking', statusAt: T - DAY },
    { status: 'dropped', statusAt: T },
    { status: 'open', statusAt: T },
  ]
  assert.equal(investigationsToday(leads, T, 0), 2)
})

test('daily request decision: once a local day, open leads, quota left, budget, main idle, user not active', () => {
  const base = { quota: 1, doneToday: 0, openLeads: 2, lastRequestAt: null, remainingBudget: 200, mainBusy: false, mainLastUserMessageAt: null, userActiveWindowMin: 15, now: T, tz: 0 }
  assert.deepEqual(investigationDecision(base), { due: true, reason: null })
  assert.equal(investigationDecision({ ...base, quota: 0 }).reason, 'no-quota')
  assert.equal(investigationDecision({ ...base, lastRequestAt: T - 3600_000 }).reason, 'requested-today')
  assert.equal(investigationDecision({ ...base, lastRequestAt: T - DAY }).due, true)
  assert.equal(investigationDecision({ ...base, openLeads: 0 }).reason, 'no-leads')
  assert.equal(investigationDecision({ ...base, doneToday: 1 }).reason, 'quota-used')
  assert.equal(investigationDecision({ ...base, remainingBudget: INVESTIGATION_MIN_BUDGET - 1 }).reason, 'budget')
  assert.equal(investigationDecision({ ...base, mainBusy: true }).reason, 'main-busy')
  assert.equal(investigationDecision({ ...base, mainLastUserMessageAt: T - 60_000 }).reason, 'user-active')
})

test('config: investigationsPerDay 0-2 follows the intensity presets without joining the six admin keys', () => {
  assert.equal(DEFAULT_CONFIG.investigationsPerDay, 1)
  assert.equal(validateConfigValue('investigationsPerDay', 3).ok, false)
  assert.equal(validateConfigValue('investigationsPerDay', 1.5).ok, false)
  assert.equal(applyConfigPatch({ intensity: 'active' }, DEFAULT_CONFIG).config.investigationsPerDay, 2)
  assert.equal(applyConfigPatch({ intensity: 'frugal', investigationsPerDay: 0 }, DEFAULT_CONFIG).config.investigationsPerDay, 1, 'the preset wins in the same patch')
  const r = applyConfigPatch({ investigationsPerDay: 0 }, DEFAULT_CONFIG)
  assert.deepEqual([r.config.investigationsPerDay, r.config.intensity], [0, 'custom'])
  const c = applyConfigPatch({ intensity: 'custom', investigationsPerDay: 2 }, DEFAULT_CONFIG)
  assert.deepEqual([c.config.investigationsPerDay, c.config.intensity], [2, 'custom'])
  // stored before the key existed: it takes its preset's value
  assert.equal(normalizeConfig({ intensity: 'active' }).config.investigationsPerDay, 2)
  assert.equal(normalizeConfig({ intensity: 'custom' }).config.investigationsPerDay, 1)
  assert.equal(normalizeConfig({ intensity: 'active', investigationsPerDay: 0 }).config.investigationsPerDay, 0)
})

test('the daily request names the numbers and what to do with each outcome', () => {
  const m = renderInvestigationWakeMessage({ quota: 2, done: 0, openLeads: 5 })
  for (const s of ['Plugin wake (investigation)', 'Leads waiting: 5. Investigations today: 0 of 2.', 'td_lead_list', 'td_lead_close', 'td_investigate', 'td_event_create']) assert.ok(m.includes(s), s)
})

test('investigation interval: every 3 skipped discoveries in a row add a day, at most 4; a resting day is not due', async () => {
  const { investigationIntervalDays, INVESTIGATION_MAX_INTERVAL_DAYS } = await import('../host/core/due.js')
  assert.deepEqual([0, 2, 3, 5, 6, 9, 30].map(investigationIntervalDays), [1, 1, 2, 2, 3, 4, 4])
  assert.equal(INVESTIGATION_MAX_INTERVAL_DAYS, 4)
  const day = 86_400_000
  const now = Date.parse('2026-12-16T10:00:00Z')
  const base = { quota: 1, doneToday: 0, openLeads: 3, remainingBudget: 200, mainBusy: false, mainLastUserMessageAt: null, userActiveWindowMin: 10, now, tz: 0 }
  assert.deepEqual(investigationDecision({ ...base, lastRequestAt: now - day, intervalDays: 2 }), { due: false, reason: 'resting' })
  assert.equal(investigationDecision({ ...base, lastRequestAt: now - 2 * day, intervalDays: 2 }).due, true)
  assert.equal(investigationDecision({ ...base, lastRequestAt: now - day }).due, true, 'default interval is one day')
})
