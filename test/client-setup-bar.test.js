import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import zh from '../client/src/i18n/zh.js'
import en from '../client/src/i18n/en.js'

const src = p => readFile(new URL(`../${p}`, import.meta.url), 'utf8')

test('unconfigured notice: a bar with icon, a full sentence and a button that opens the plugin settings', async () => {
  const hint = await src('client/src/dock/ConfigHint.jsx')
  assert.match(hint, /<button type="button" className="tdx-hint-action" onClick=\{openConfig\}>\{t\('hint\.button'\)\}<\/button>/)
  assert.doesNotMatch(hint, /tdx-hint-link/, 'no dotted link any more')
  assert.match(hint, /lead = t\('hint\.bar\.lead'\)/)
  assert.match(hint, /key === 'hint\.mainMissing' \? 'hint\.bar\.mainMissing' : key/)
  assert.equal(zh['hint.button'], '去配置')
  assert.equal(en['hint.button'], 'Set up')
  for (const d of [zh, en]) assert.ok(!/前往$|go to\s*$/.test(d['hint.bar.lead']), 'the sentence stands alone')
  const css = await src('client/src/styles/dock.css')
  const bar = css.match(/\.tdx-hint \{[^}]*\}/)[0]
  assert.match(bar, /display: flex;/)
  assert.match(bar, /border-radius: 14px;/)
  assert.match(bar, /background: color-mix\(in srgb, var\(--dsw-alias-label-primary\) 4%, transparent\);/)
  const btn = css.match(/\.tdx-hint-action \{[^}]*\}/)[0]
  assert.match(btn, /height: 28px;/, 'DSH compact button height')
  assert.match(btn, /border-radius: 8px;/)
  assert.match(btn, /background: var\(--dsw-alias-brand-primary\);/)
  assert.match(btn, /color: var\(--dsw-alias-label-primary-inverted, var\(--tdx-inverse-fallback\)\);/)
})
