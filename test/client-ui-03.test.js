import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { linksAsText, logSummaryText } from '../client/src/admin/log-text.js'
import { actionLabel, chipTitle, detailParagraphs, itemKind } from '../client/src/dock/tips.js'
import { placeCard } from '../client/src/ui/position.js'
import { STACK_OPEN_DELAY_MS } from '../client/src/constants.js'
import zhAdmin from '../client/src/i18n/admin-zh.js'

const src = p => readFile(new URL(`../${p}`, import.meta.url), 'utf8')
const tz = (k, p) => (zhAdmin[k] ?? k).replace(/\{(\w+)\}/g, (_, n) => p?.[n] ?? `{${n}}`)

test('item fields of 0.3: kind defaults to reminder; short title and action label trimmed or null', () => {
  assert.equal(itemKind({}), 'reminder')
  assert.equal(itemKind({ kind: 'something-new' }), 'reminder')
  assert.equal(itemKind({ kind: 'discovery' }), 'discovery')
  assert.equal(chipTitle({ shortTitle: '  RCW 报告 ' }), 'RCW 报告')
  assert.equal(chipTitle({ shortTitle: '   ' }), null)
  assert.equal(chipTitle({}), null)
  assert.equal(actionLabel({ actionLabel: '起草消息' }), '起草消息')
  assert.equal(actionLabel({ actionLabel: null }), null)
})

test('Markdown links read as their text in the management page', () => {
  assert.equal(linksAsText('回信表达意愿（[IUT 邮箱](https://outlook.office.com/x)）'), '回信表达意愿（IUT 邮箱）')
  assert.equal(linksAsText('接着 [封面会话](dsh://session/session-567a50d5-7d39)'), '接着 封面会话')
  assert.equal(linksAsText(null), '')
})

test('change log: machine summaries become short sentences, ids and links gone', () => {
  assert.equal(logSummaryText({ target: 'workspace', action: 'update', summary: 'type=dedicated' }, tz), '类型改为「专用」')
  assert.equal(logSummaryText({ target: 'workspace', action: 'create', summary: 'workspace discovered' }, tz), '发现新工作区')
  assert.equal(logSummaryText({ target: 'notes', action: 'update', summary: '4085 chars' }, tz), '笔记已更新，共 4085 字')
  assert.equal(logSummaryText({ target: 'notes', action: 'update', summary: 'section "RCW" replace, 312 chars' }, tz), '笔记「RCW」已更新')
  assert.equal(logSummaryText({ target: 'config', action: 'update', summary: 'changed debug' }, tz), '修改了 debug')
  assert.equal(logSummaryText({ target: 'event', action: 'create', summary: 'global: Behar 来信（[IUT 邮箱](https://x.test)）' }, tz), 'Behar 来信（IUT 邮箱）')
  assert.equal(logSummaryText({ target: 'event', action: 'create', summary: '318dddae-8f32-4da3-a327-68735eb9d623: 【测试2】推送条目' }, tz), '【测试2】推送条目')
  assert.equal(logSummaryText({ target: 'event', action: 'update', summary: 'RCW: 截止改到周五' }, tz), 'RCW: 截止改到周五', 'an update summary is the title itself')
  assert.equal(logSummaryText({ target: 'event', action: 'reorder', summary: 'global: 3 items, moved a' }, tz), '调整了顺序，共 3 条')
  assert.equal(logSummaryText({ target: 'config', action: 'create', summary: 'main conversation session-abcdef12' }, tz), '已创建主对话')
  assert.equal(logSummaryText({ target: 'cli', action: 'create', summary: 'git status — read only' }, tz), 'git status — read only', 'unknown shapes pass through')
  assert.equal(logSummaryText({ summary: '' }, tz), '—')
})

test('card: title only when the row does not show it whole; action button; pushed item buttons in one row', async () => {
  const item = await src('client/src/dock/SuggestionItem.jsx')
  assert.match(item, /showTitle=\{!!short \|\| titleCut\}/)
  assert.match(item, /if \(variant === 'stack'\) return \{ prefer: 'below', gap: 4, bounds \}/, 'vertical list: right under the row')
  assert.match(item, /return \{ anchor, prefer: 'above', gap: 8, bounds \}/, 'single row: above the whole dock, preview bar included')
  assert.match(item, /openDelayMs: variant === 'stack' \? STACK_OPEN_DELAY_MS : undefined/)
  const details = await src('client/src/dock/ItemDetails.jsx')
  assert.match(details, /data-primary="true" onClick=\{\(\) => onUseIn\(undefined\)\}/, 'primary = a click on the row')
  assert.doesNotMatch(details, /card\.other\.note|card\.other\.open/)
  const row = await src('client/src/dock/RowStrip.jsx')
  assert.doesNotMatch(row, /if \(step\.decision === 'expand'\) tryExpand/, 'hovering never widens a chip')
})

test('investigations per day sits with the intensity values on the settings page', async () => {
  const settings = await src('client/src/admin/sections/Settings.jsx')
  assert.match(settings, /\{PRESET_FIELDS\.map\(key => <NumberRow/)
  assert.ok(zhAdmin['field.investigationsPerDay.label'] && zhAdmin['field.investigationsPerDay.desc'])
})

test('round 2: card placement — below the row when asked, kept inside the composer edges', () => {
  const viewport = { width: 1440, height: 900 }
  const row = { left: 470, top: 390, right: 1240, bottom: 420 }
  const below = placeCard({ anchor: row, card: { width: 372, height: 200 }, viewport, prefer: 'below', gap: 4 })
  assert.equal(below.placement, 'below')
  assert.equal(below.top, 424)
  const low = placeCard({ anchor: { ...row, top: 800, bottom: 830 }, card: { width: 372, height: 200 }, viewport, prefer: 'below', gap: 4 })
  assert.equal(low.placement, 'above', 'no room below: above')
  // A chip near the right end: the card's right edge meets the composer's right edge.
  const chip = { left: 1000, top: 740, right: 1100, bottom: 768 }
  const right = placeCard({ anchor: chip, card: { width: 372, height: 200 }, viewport, bounds: { left: 326, right: 1100 } })
  assert.equal(right.left, 1100 - 372)
  // Bounds narrower than the card: only the viewport applies.
  const tight = placeCard({ anchor: chip, card: { width: 372, height: 200 }, viewport, bounds: { left: 900, right: 1100 } })
  assert.equal(tight.left, 1000)
  assert.equal(STACK_OPEN_DELAY_MS, 180)
})

test('round 2: explanation paragraphs split at blank lines; scope only for pushed items; narrow row keeps two chips', async () => {
  assert.deepEqual(detailParagraphs('A\n\nB\nb2\n \n\nC'), ['A', 'B\nb2', 'C'])
  assert.deepEqual(detailParagraphs(null), [])
  const details = await src('client/src/dock/ItemDetails.jsx')
  assert.match(details, /item\.scope === 'other' \? <span className="tdx-card-scope"/)
  const css = await src('client/src/styles/dock.css')
  assert.match(css, /\.tdx-card-prompt \{[^}]*max-height: 220px;/)
  assert.match(css, /\.tdx-card-prompt-text p \+ p \{ margin-top: 6px; \}/)
  assert.match(css, /\[data-ds-dark-theme\] \.tdx-card \{[^}]*--tdx-btn-bg: rgb\(255 255 255 \/ 0\.12\);/, 'primary button: translucent, not white')
  const row = await src('client/src/dock/RowStrip.jsx')
  assert.match(row, /export const NARROW_MAX = 2/)
  assert.match(row, /className="tdx-more tdx-plus"/)
})

test('round 3: light card values, light preview bar and links, queue rows, narrow threshold', async () => {
  const css = await src('client/src/styles/dock.css')
  const card = css.match(/\/\* Card surface and text levels[^*]*\*\/\s*\.tdx-card \{([^}]*)\}/)?.[1] ?? ''
  assert.match(card, /--tdx-card-bg: #ffffff;/)
  assert.match(card, /--tdx-card-body: #262930;/)
  assert.match(card, /--tdx-card-meta: #6b7280;/)
  assert.match(css, /\.tdx-card-foot \{[^}]*border-top: 1px solid var\(--tdx-card-rule\);/, 'the rule above the meta line, buttons or not')
  assert.match(css, /--tdx-btn-ink: #111827;/)
  assert.match(css, /--tdx-btn-cool-ink: #364fc7;/)
  assert.match(css, /--tdx-btn2-bg: transparent;/)
  assert.match(css, /\.tdx-preview-badge \{\s*--tdx-pv-bg: rgb\(217 119 6 \/ 0\.09\);\s*--tdx-pv-ink: #7c4a03;/)
  assert.match(css, /--tdx-link-line: rgb\(0 0 0 \/ 0\.3\);/)
  const admin = await src('client/src/styles/admin.css')
  assert.match(admin, /\.tda-queue-actions \{ flex: none; flex-wrap: nowrap; gap: 6px; \}/)
  const queue = await src('client/src/admin/sections/Queue.jsx')
  assert.match(queue, /<TrashGlyph size=\{15\} \/>/)
  assert.match(queue, /: <span className="tda-queue-move" aria-hidden="true" \/>/, 'a placeholder keeps the columns aligned')
  const row = await src('client/src/dock/RowStrip.jsx')
  assert.match(row, /export const NARROW_ROW_PX = 740/)
  assert.equal(zhAdmin['banner.runHint'], '立即查全部渠道，不计入每日上限')
  assert.ok(!/projetwebdjango|projetrcw/.test(Object.values(zhAdmin).join('\n')), 'sample names never collide with real workspaces')
})
