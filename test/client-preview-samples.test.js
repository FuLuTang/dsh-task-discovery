import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { samplePool } from '../client/src/dock/preview.js'
import { parseInlineLinks, plainTitle } from '../client/src/dock/inline-links.js'
import en from '../client/src/i18n/en.js'
import zh from '../client/src/i18n/zh.js'

test('all eight preview dictionaries have separate card copy and self-contained drafts', async () => {
  const now = new Date(2026, 6, 6, 10).getTime()
  for (const lang of ['en', 'zh', 'de', 'es', 'fr', 'ja', 'pt', 'ru']) {
    const dict = { en, zh }[lang] ?? JSON.parse(await readFile(new URL(`../assets/i18n/${lang}.json`, import.meta.url)))
    const t = (key, p) => dict[key].replace(/\{(\w+)\}/g, (_, name) => p?.[name] ?? `{${name}}`)
    const pool = samplePool(t, now, { sessionLinkId: 'demo-session' })
    assert.equal(pool.length, 8)
    for (const item of pool) {
      assert.equal(item.kind, item.id === 'preview:8' ? 'discovery' : 'reminder')
      assert.ok(item.channelName && item.detail && item.title)
      assert.notEqual(item.prompt, item.detail)
      assert.match(item.prompt, /2026-07-06/)
      assert.doesNotMatch(item.prompt, /demo-session/)
      assert.doesNotMatch(item.title + item.detail, /2026-07-06|\{\w+\}/)
      if (lang === 'zh') assert.ok(plainTitle(item.title).length >= 8 && plainTitle(item.title).length <= 25)
      if (['preview:4', 'preview:7'].includes(item.id)) {
        assert.ok(parseInlineLinks(item.title).some(part => part.sessionId === 'demo-session'), lang)
      }
    }
    assert.equal(plainTitle(pool[2].title), samplePool(t, now)[2].title)
  }
})
