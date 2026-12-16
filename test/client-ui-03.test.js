import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { linksAsText, logSummaryText } from '../client/src/admin/log-text.js'
import { actionLabel, chipTitle, itemKind } from '../client/src/dock/tips.js'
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
  assert.match(item, /placeRef=\{variant === 'stack' \? groupRef : null\}/, 'vertical list: the card floats above the group')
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
