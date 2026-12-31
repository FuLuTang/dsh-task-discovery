import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'

// Public theme tokens: Theme.listTokens in DSH 0.2.3-alpha.3
// (dsh-client-ui-theme/src/client/index.ts, BUILTIN_INSPECT_TOKENS). Plugins may rely on these.
const PUBLIC = new Set([
  '--dsw-alias-bg-base', '--dsw-alias-bg-layer-1', '--dsw-alias-bg-layer-2', '--dsw-alias-bg-overlay',
  '--dsw-alias-border-l1', '--dsw-alias-border-l2', '--dsw-alias-brand-primary',
  '--dsw-alias-label-primary', '--dsw-alias-label-secondary',
  '--dsw-alias-state-error-primary', '--dsw-alias-state-idle-primary',
  '--dsw-alias-state-success-primary', '--dsw-alias-state-warn-primary',
  '--dsw-specific-sidebar-fill',
])

const stripComments = css => css.replace(/\/\*[\s\S]*?\*\//g, '')

test('stylesheets depend only on public tokens; optional inverted text has an opaque fallback', async () => {
  const dir = new URL('../client/src/styles/', import.meta.url)
  for (const name of (await readdir(dir)).filter(f => f.endsWith('.css'))) {
    const css = stripComments(await readFile(new URL(name, dir), 'utf8'))
    assert.doesNotMatch(css, /(?:^|[\s;{])color:\s*var\(--dsw-alias-bg-/)
    const required = css.replaceAll('var(--dsw-alias-label-primary-inverted, var(--tdx-inverse-fallback))', '')
    for (const m of required.matchAll(/var\((--dsw-[a-z0-9-]+)/g)) assert.ok(PUBLIC.has(m[1]), `${name}: ${m[1]} is not a public theme token`)
  }
})

test('literal colors only in black-based shadows and alpha masks', async () => {
  const dir = new URL('../client/src/styles/', import.meta.url)
  for (const name of (await readdir(dir)).filter(f => f.endsWith('.css'))) {
    const lines = stripComments(await readFile(new URL(name, dir), 'utf8')).split('\n')
    lines.forEach((line, i) => {
      if (!/#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(|:\s*(white|black)\b|\s(white|black)\s*[;)]/i.test(line)) return
      // The user's colours for the "Not interested" button (dock.css explains): soft red, neutral fills.
      if (/^--tdx-ni-(red|line|fill|fill-hover): (#[0-9a-f]{6}|rgb\((0 0 0|224 96 90|242 118 110|255 255 255) \/ 0\.\d+\));$/.test(line.trim())) return
      if (name === 'dock.css' && /\{ --tdx-inverse-fallback: (white|black); \}$/.test(line)) return
      const ok = /box-shadow|mask-image/.test(line) && !/rgb\((?!0 0 0)/.test(line) && !/#(?!000\b)/.test(line)
      assert.ok(ok, `${name}:${i + 1}: literal color outside a shadow/mask: ${line.trim()}`)
    })
  }
})
