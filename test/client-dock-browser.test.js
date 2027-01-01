// Optional real-DOM suite: install playwright, react, react-dom alongside esbuild and
// Playwright Chromium, then TDX_BROWSER=1 node --test test/client-dock-browser.test.js.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const fixture = `
  import { createRoot } from 'react-dom/client'
  import { createPortal } from 'react-dom'
  import { useState } from 'react'
  import { RowStrip } from './client/src/dock/RowStrip.jsx'
  import { ReasonRow } from './client/src/dock/ReasonRow.jsx'
  import zh from './client/src/i18n/zh.js'
  const t = key => zh[key] || key
  const Portal = ({children}) => createPortal(children, document.body)
  const dockRef = { current: document.querySelector('main') }
  const root = createRoot(dockRef.current)
  function Fixture({mode}) {
    const [feedback, setFeedback] = useState(null)
    const touch = mode === 'touch'
    const titles = mode === 'mixed' ? ['Alpha', 'Bravo', 'Charlie'] : Array(4).fill('Review the outstanding documentation changes')
    const items = titles.map((title, i) => ({id: String(i), title, detail: title, icon: 'mail', prompt: title}))
    const env = { t, localeId: 'zh', Portal, hoverCapable: !touch, focusComposer() {},
      use() { window.used = true },
      dismiss(item, index, info) {
        window.removed = item.id
        if (info.reason) setFeedback({ ...info, id: item.id, index, sample: true })
        else return false
      } }
    return <div className='tdx-dock' data-input={touch ? 'touch' : 'hover'}>
      <RowStrip items={items} env={env}/>
      {feedback && <ReasonRow feedback={feedback} Portal={Portal} t={t} close={() => setFeedback(null)}
        dockRef={dockRef} focusComposer={env.focusComposer}/>}
    </div>
  }
  root.render(<Fixture mode={location.pathname.slice(1)}/>)
`

test('dock in Chromium', { skip: process.env.TDX_BROWSER !== '1' && 'set TDX_BROWSER=1 to run Chromium' }, async t => {
  const { chromium } = await import('playwright')
  const { build } = await import('esbuild')
  const bundle = await build({ stdin: { contents: fixture, loader: 'jsx', resolveDir: root },
    bundle: true, jsx: 'automatic', write: false })
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const run = (name, mode, check) => t.test(name, async sub => {
    const page = await browser.newPage({ viewport: { width: 900, height: 600 }, hasTouch: true })
    sub.after(() => page.close())
    page.setDefaultTimeout(4000)
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    await page.route('**/*', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><main></main>' }))
    await page.goto('https://dock.invalid/' + mode)
    await page.addStyleTag({ path: root + 'client/src/styles/dock.css' })
    await page.addStyleTag({ content: '*{box-sizing:border-box}main{position:absolute;left:100px;bottom:40px;width:650px}body,button{font:14px sans-serif}' })
    await page.addScriptTag({ content: bundle.outputFiles[0].text })
    const first = page.locator('[data-chip-index="0"] .tdx-item-hit')
    await first.waitFor()
    const toggle = page.locator('.tdx-overflow > .tdx-more')
    const detail = page.locator('.tdx-card-inner')
    if (mode === 'open') {
      await toggle.click()
      await page.mouse.move(0, 0)
      await page.locator('.tdx-overflow[data-moving="false"] .tdx-more[aria-expanded="true"]').waitFor()
      await first.hover()
      await detail.waitFor()
    }
    await check(page, { first, toggle, detail })
    assert.deepEqual(errors, [])
  })

  await run('Escape closes detail, then folds and focuses +N', 'open', async (page, { toggle, detail }) => {
    await page.keyboard.press('Escape')
    await detail.waitFor({ state: 'detached' })
    assert.equal(await toggle.getAttribute('aria-expanded'), 'true')
    await page.keyboard.press('Escape')
    await page.locator('.tdx-overflow[data-moving="false"] .tdx-more[aria-expanded="false"]:focus').waitFor()
  })
  await run('portaled negative feedback and reason stay inside the open list', 'open', async (page, { toggle }) => {
    await page.locator('.tdx-not-interested').click()
    await page.locator('.tdx-reasons button').first().click()
    await page.locator('.tdx-reasons').waitFor({ state: 'detached' })
    assert.equal(await toggle.getAttribute('aria-expanded'), 'true')
    await page.mouse.click(0, 0)
    await page.locator('.tdx-more[aria-expanded="false"]').waitFor()
  })
  await run('750ms touch release leaves the card open without using the item', 'touch', async (page, { first, detail }) => {
    const client = await page.context().newCDPSession(page)
    const { x, y } = await first.boundingBox()
    await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x + 24, y: y + 10 }] })
    await page.waitForTimeout(750)
    assert.ok(await detail.isVisible())
    await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await page.waitForTimeout(250)
    assert.ok(await detail.isVisible())
    assert.equal(await page.evaluate(() => !!window.used), false)
  })
  for (const hoverFirst of [true, false]) {
    await run(hoverFirst ? 'hover B then Tab to A ×' : 'Tab to A × then hover B', 'mixed', async page => {
      const b = page.locator('[data-chip-index="1"]')
      const a = page.locator('[data-chip-index="0"] .tdx-dismiss')
      if (hoverFirst) await b.hover()
      await page.keyboard.press('Tab')
      await page.keyboard.press('Tab')
      if (!hoverFirst) await b.hover()
      await page.locator('.tdx-tip').waitFor()
      assert.ok(await a.evaluate(el => el.matches(':focus-visible') && getComputedStyle(el).opacity === '1'))
      assert.equal(await page.locator('[data-chip-index][data-show-dismiss]').count(), 1)
      assert.equal(await b.getAttribute('data-show-dismiss'), null)
      await page.keyboard.press('Enter')
      assert.equal(await page.evaluate(() => window.removed), '0')
    })
  }
})
