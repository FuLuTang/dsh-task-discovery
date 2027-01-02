import test from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const fixture = `
  import { createRoot } from 'react-dom/client'
  import { AdminContext } from './client/src/admin/context.js'
  import { Channels } from './client/src/admin/sections/Channels.jsx'
  import zh from './client/src/i18n/admin-zh.js'
  const channels = [
    { id:'mail', name:'邮箱', effectiveScriptMin:15, effectiveWakeHours:2, pendingCount:3,
      scripts:[{ lastRunAt:Date.now(), lastError:'登录已过期' }], failStreak:1 },
    { id:'conversation', builtin:'conversation', enabled:false, effectiveWakeHours:1 },
  ]
  window.fetch = async () => Response.json({ channels })
  const env = { t:key=>zh[key] || key, localeId:'zh', actions:{ refreshDock(){} } }
  createRoot(document.querySelector('main')).render(<AdminContext.Provider value={env}><Channels /></AdminContext.Provider>)
`

test('channel history, switch and card-wide editor remain independent', { skip: process.env.TDX_BROWSER !== '1' }, async t => {
  const { chromium } = await import('playwright')
  const { build } = await import('esbuild')
  const bundle = await build({ stdin: { contents: fixture, loader: 'jsx', resolveDir: root }, bundle:true, jsx:'automatic', write:false })
  const browser = await chromium.launch({ channel: process.env.TDX_BROWSER_CHANNEL })
  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 280, height: 800 } })
  page.setDefaultTimeout(4000)
  await page.route('**/*', route => route.fulfill({ contentType:'text/html', body:'<!doctype html><main class="tda-page"></main>' }))
  await page.goto('https://channels.invalid/')
  await page.addStyleTag({ path: root + 'client/src/styles/admin.css' })
  await page.addScriptTag({ content: bundle.outputFiles[0].text })
  const cards = page.locator('.tda-ch-card')
  const mail = cards.first()
  const history = mail.getByRole('button', { name:'检查记录' })
  assert.equal(await history.getAttribute('aria-expanded'), 'false')
  assert.equal(await mail.getByText('登录已过期', { exact:true }).isVisible(), true)
  assert.deepEqual(await mail.locator('dd').allTextContents(), ['15 分钟', '2 小时'])
  assert.equal(await cards.last().locator('dd, .tda-ch-card-delete').count(), 0)
  const remove = mail.locator('.tda-ch-card-delete')
  assert.equal(await remove.isVisible(), false)
  await history.click()
  await remove.waitFor()
  assert.equal(await page.evaluate(() => document.body.scrollWidth <= innerWidth), true)
  await history.press('Space')
  await remove.waitFor({ state:'hidden' })
  await mail.getByRole('switch').click()
  await mail.locator('dd').first().waitFor({ state:'detached' })
  assert.equal(await page.getByRole('dialog').count(), 0)
  await mail.locator('.tda-ch-card-name').click({ force:true })
  await page.getByRole('dialog').waitFor()
})
