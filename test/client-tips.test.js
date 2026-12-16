import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { siteOf, tipFor } from '../client/src/dock/tips.js'
import { sessionTitle } from '../client/src/session-open.js'
import zh from '../client/src/i18n/zh.js'
import en from '../client/src/i18n/en.js'
import adminZh from '../client/src/i18n/admin-zh.js'
import adminEn from '../client/src/i18n/admin-en.js'

const t = (k, p = {}) => (zh[k] ?? k).replace(/\{(\w+)\}/g, (_, n) => p[n] ?? '')
const el = (tip, extra = {}) => ({ dataset: { tip, ...extra.data }, getAttribute: n => extra[n] ?? null })
const src = p => readFile(new URL(`../${p}`, import.meta.url), 'utf8')

test('tips say where a link goes, which conversation opens, and what × does', () => {
  assert.equal(siteOf('https://www.github.com/a/b'), 'github.com')
  assert.equal(siteOf('not a url'), '')
  assert.deepEqual(tipFor(el('link', { href: 'https://github.com/x/pull/128' }), t), { kind: 'link', text: '跳转至 github.com' })
  assert.deepEqual(tipFor(el('link', { href: 'nope' }), t), { kind: 'link', text: '打开链接' })
  const titles = id => (id === 's1' ? '修登录 bug' : null)
  assert.equal(tipFor(el('session', { data: { sessionId: 's1' } }), t, titles).text, '打开对话「修登录 bug」')
  assert.equal(tipFor(el('session', { data: { sessionId: 's9' } }), t, titles).text, '打开对话', 'no title known')
  assert.equal(tipFor(el('skip'), t).text, '跳过')
  assert.equal(tipFor(el(undefined), t), null)
  for (const k of ['tip.link', 'tip.linkNoSite', 'tip.session', 'tip.sessionNoTitle', 'tip.skip', 'card.notInterested', 'card.notInterestedLabel']) assert.ok(zh[k] && en[k], k)
  assert.equal(en['tip.skip'], 'Skip')
  assert.equal(en['card.notInterested'], 'Not interested')
  assert.equal(en['card.notInterestedLabel'], 'Not interested: {title}')
  assert.equal(adminEn['status.notInterested'], en['card.notInterested'], 'same words on the card and in the management page')
  assert.equal(adminZh['status.notInterested'], zh['card.notInterested'])
  for (const dict of [en, adminEn]) assert.ok(!Object.values(dict).some(v => /not for me/i.test(v)), 'no "Not for me" left')
  assert.equal(zh['card.notInterested'], '不感兴趣')
})

test('conversation titles come from the client session list; unknown or untitled → null', () => {
  const sessions = { list: { getSnapshot: () => ({ byId: { a: { title: ' 周报 ' }, b: { displayTitle: 'repo' } } }) } }
  assert.equal(sessionTitle(sessions, 'a'), '周报')
  assert.equal(sessionTitle(sessions, 'b'), null, 'displayTitle may be a folder name: not used')
  assert.equal(sessionTitle(undefined, 'a'), null)
})

test('no browser title tooltips on links; links, × carry data-tip; × keeps the card shut, a link does not (0.3)', async () => {
  const rich = await src('client/src/dock/RichTitle.jsx')
  assert.doesNotMatch(rich, /\btitle=\{/)
  assert.match(rich, /data-tip="session"/)
  assert.match(rich, /data-tip="link"/)
  assert.match(rich, /aria-label=\{t\('dock\.openLink'/, 'screen readers keep the label')
  const item = await src('client/src/dock/SuggestionItem.jsx')
  assert.match(item, /data-tip="skip"/)
  assert.match(item, /card\.suppress\(!!tipTarget && tipTarget\.dataset\?\.tip === 'skip'\)/)
  assert.match(item, /\{tip && !card\.open \? <ItemTip/)
  const hover = await src('client/src/ui/useHoverCard.js')
  assert.match(hover, /if \(suppressed\.current \|\| openTimer\.current !== null\) return/)
  const css = await src('client/src/styles/dock.css')
  assert.match(css, /\.tdx-card\.tdx-tip \{[^}]*pointer-events: none;/, 'same surface as the card, never takes the pointer')
})

test('"Not interested": a quiet thumbs-down at the card foot, no outline at rest, red + tip on hover / focus; Host told the reason', async () => {
  const details = await src('client/src/dock/ItemDetails.jsx')
  assert.ok(details.indexOf('tdx-card-scope') < details.indexOf('tdx-card-source'), 'scope first, bottom left')
  assert.match(details, /className="tdx-not-interested"[\s\S]*onClick=\{onNotInterested\}/)
  assert.match(details, /<ThumbsDownGlyph size=\{14\} \/>/)
  assert.match(details, /aria-label=\{t\('card\.notInterestedLabel', \{ title: plainTitle\(item\.title\) \}\)\}/)
  assert.match(details, /onPointerEnter=\{\(event\) => \{ if \(event\.pointerType !== 'touch'\) showTip\(true\) \}\}/, 'no hover tip on touch: a tap acts at once')
  assert.match(details, /<ItemTip target=\{niRef\.current\} tip=\{\{ kind: 'not-interested', text: t\('card\.notInterested'\) \}\}/)
  const css = await src('client/src/styles/dock.css')
  const rule = css.match(/\.tdx-not-interested \{[^}]*\}/)[0]
  assert.match(rule, /height: 24px;/)
  assert.match(rule, /border: 1px solid transparent;/, 'no outline at rest (0.3)')
  assert.match(rule, /border-radius: 999px;/)
  assert.match(rule, /background: transparent;/)
  assert.match(rule, /color: var\(--dsw-alias-label-secondary\);/)
  assert.match(rule, /--tdx-ni-fill: rgb\(0 0 0 \/ 0\.05\);/, 'light theme: a dark-based fill that shows on the pale card')
  const dark = css.match(/\[data-ds-dark-theme\] \.tdx-not-interested \{[^}]*\}/)[0]
  assert.match(dark, /--tdx-ni-fill: rgb\(255 255 255 \/ 0\.08\);/, 'dark theme: 8% white (option A)')
  assert.match(dark, /--tdx-ni-red: #f2766e;/)
  const hover = css.match(/\.tdx-not-interested:hover,\s*\.tdx-not-interested:focus-visible,[^{]*\{[^}]*\}/)[0]
  assert.match(hover, /background: var\(--tdx-ni-fill-hover\);/)
  assert.match(hover, /color: var\(--tdx-ni-red\);/)
  assert.match(hover, /border-color: var\(--tdx-ni-line\);/)
  for (const fill of [rule.match(/--tdx-ni-fill(-hover)?: [^;]*/g), dark.match(/--tdx-ni-fill(-hover)?: [^;]*/g)].flat()) assert.doesNotMatch(fill, /224 96 90|242 118 110|#/, `no red in the fill: ${fill}`)
  assert.match(css, /\.tdx-not-interested:hover svg,\s*\.tdx-not-interested:focus-visible svg \{ fill: currentColor; \}/, 'hover: the hand turns solid red')
  assert.match(css, /\.tdx-not-interested::before \{ content: ''; position: absolute; inset: -3px -2px; \}/)
  assert.doesNotMatch(css, /--tdx-user-red|#ff0000/i, 'the pure red is gone')
  const item = await src('client/src/dock/SuggestionItem.jsx')
  assert.match(item, /reason: 'not-interested'/)
  const dock = await src('client/src/dock/Dock.jsx')
  assert.match(dock, /actions\.markSkipped\(item\.id, sessionId, info\?\.reason === 'not-interested' \? 'not-interested' : 'skip'\)/)
  const store = await src('client/src/api/feed-store.js')
  assert.match(store, /body: reason \? \{ reason \} : undefined/)
})

test('touch: the first long-pressed card names the icon once, beside it', async () => {
  const { notInterestedHintDue } = await import('../client/src/dock/tips.js')
  const m = new Map()
  const storage = { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) }
  assert.equal(notInterestedHintDue(storage), true)
  assert.equal(notInterestedHintDue(storage), false, 'only once')
  assert.equal(notInterestedHintDue(null), true)
  const item = await src('client/src/dock/SuggestionItem.jsx')
  assert.match(item, /onLongPress: \(\) => \{ setByTouch\(true\)/)
  const details = await src('client/src/dock/ItemDetails.jsx')
  assert.match(details, /if \(!byTouch \|\| !notInterestedHintDue\(globalThis\.localStorage\)\) return undefined/)
})

test('tombstones tell "skipped for now" from "not interested" (both status skipped)', async () => {
  const { tombLabel: label } = await import('../client/src/admin/format.js')
  assert.equal(label({ status: 'skipped', statusReason: null }), 'status.skippedForNow')
  assert.equal(label({ status: 'skipped', statusReason: 'not-interested' }), 'status.notInterested')
  assert.equal(label({ status: 'clicked', statusReason: null }), 'status.clicked')
  assert.equal(adminZh['status.skippedForNow'], '跳过')
  assert.equal(adminZh['status.notInterested'], '不感兴趣')
  assert.ok(adminEn['status.skippedForNow'] && adminEn['status.notInterested'])
  const tomb = await src('client/src/admin/sections/Tombstones.jsx')
  assert.match(tomb, /\{t\(tombLabel\(ev\)\)\}/)
})

test('card foot: one line, kind · scope · source · short date, button centred; long sources give way', async () => {
  const { formatShortDate } = await import('../client/src/i18n/index.js')
  const now = Date.parse('2026-12-05T12:00:00Z')
  assert.equal(formatShortDate(Date.parse('2026-12-05T08:00:00Z'), 'zh', now), '12月5日')
  assert.equal(formatShortDate(Date.parse('2026-12-05T08:00:00Z'), 'en', now), 'Dec 5')
  assert.match(formatShortDate(Date.parse('2025-12-20T08:00:00Z'), 'zh', now), /^2025年12月20日$/, 'another year: with the year')
  assert.equal(formatShortDate(NaN, 'zh', now), '')
  assert.equal(zh['card.checked'], '{date} 核实')
  assert.equal(en['card.checked'], 'checked {date}')
  const css = await src('client/src/styles/dock.css')
  assert.match(css, /\.tdx-card-foot \{[^}]*align-items: center;/)
  assert.doesNotMatch(css.match(/\.tdx-card-foot \{[^}]*\}/)[0], /wrap/, 'never two rows')
  assert.match(css, /\.tdx-card-meta \{[^}]*overflow: hidden;[^}]*white-space: nowrap;/)
  assert.match(css, /\.tdx-card-meta > \.tdx-card-source \{ flex: 0 1 auto;[^}]*text-overflow: ellipsis;/)
  assert.match(css, /\.tdx-card-meta > span \{ flex: none; \}/)
  assert.doesNotMatch(css, /\.tdx-card-scope \{/, 'no scope pill: plain text in the meta line')
  const details = await src('client/src/dock/ItemDetails.jsx')
  assert.ok(details.indexOf('tdx-card-kind') < details.indexOf('tdx-card-scope'), 'kind first')
})
