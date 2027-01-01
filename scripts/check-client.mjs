#!/usr/bin/env node
// Validate the built client.js against DSH's Client module rules:
//  - registers exactly one factory through window.__ModuleLoader__.load
//  - its id equals the package name
//  - require() only reaches the browser module table entries we allow (no Harness Client packages)
//  - reasonable size
// Usage: node scripts/check-client.mjs [path]   (defaults to ./client.js)

import { readFile } from 'node:fs/promises'
import { spawnSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')

/** Modules the DSH shell's frozen module table provides and this bundle may require. */
export const ALLOWED_REQUIRES = Object.freeze(['react', 'react/jsx-runtime', 'react-dom', 'react-dom/client'])
// Unminified on purpose (readable HMR artifact); ~320 KiB with the management page (revision 4).
// 448 KiB (was 400): the build is deliberately unminified (readable in DevTools and reviews);
// colour icons, link / × tips and the card's "Not interested" took it past 400 KiB (2026-12-05).
// 512 KiB (was 448): the vendored ChatGPT-style effort slider (MIT) took it past 448 KiB (2026-12-28).
// 576 KiB (was 512): the two-column settings page, the usage page and the pace display took it past 512 KiB (2026-12-31).
export const MAX_BYTES = 576 * 1024

/**
 * @param {string} source - client.js text.
 * @param {string} packageName
 * @returns {{ok: boolean, errors: string[], requires: string[], bytes: number}}
 */
export function checkClientBundle(source, packageName) {
  const errors = []
  const bytes = Buffer.byteLength(source, 'utf8')
  const head = source.replace(/^(\s*(\/\*[\s\S]*?\*\/|\/\/[^\n]*))*\s*/, '')
  if (!head.startsWith('window.__ModuleLoader__.load({')) {
    errors.push('client.js must start with window.__ModuleLoader__.load({ (after leading comments)')
  }
  const loads = source.match(/__ModuleLoader__\.load\(/g) ?? []
  if (loads.length !== 1) errors.push(`expected exactly one __ModuleLoader__.load call, found ${loads.length}`)
  const id = /__ModuleLoader__\.load\(\{\s*id:\s*(['"])([^'"]+)\1/.exec(source)?.[2]
  if (id !== packageName) errors.push(`module id is ${JSON.stringify(id)}, expected ${JSON.stringify(packageName)}`)
  if (!/factory\s*\(\s*require\s*\)/.test(source)) errors.push('missing factory(require)')

  const requires = [...new Set([...source.matchAll(/\brequire\(\s*(['"])([^'"]+)\1\s*\)/g)].map(m => m[2]))]
  for (const spec of requires) {
    if (spec.startsWith('@deepseek-ai/')) errors.push(`requires a Harness package: ${spec}`)
    else if (!ALLOWED_REQUIRES.includes(spec)) errors.push(`requires a module outside the allowed table: ${spec}`)
  }
  if (/\bimport\s*\(/.test(source)) errors.push('dynamic import() is not supported by the module loader')
  if (/@deepseek-ai\/dsh-client/.test(source)) errors.push('mentions a DSH Client package')
  if (bytes > MAX_BYTES) errors.push(`bundle is ${bytes} bytes, above the ${MAX_BYTES} byte budget`)
  return { ok: errors.length === 0, errors, requires, bytes }
}

async function main() {
  const file = process.argv[2] ?? join(root, 'client.js')
  const pkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'))
  const source = await readFile(file, 'utf8')
  const result = checkClientBundle(source, pkg.name)
  const syntax = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' })
  if (syntax.status !== 0) result.errors.push(`node --check failed:\n${syntax.stderr}`)
  if (result.errors.length > 0) {
    console.error(`check-client: ${file}\n  - ${result.errors.join('\n  - ')}`)
    process.exitCode = 1
    return
  }
  console.log(`check-client: ok (${(result.bytes / 1024).toFixed(1)} KiB, requires: ${result.requires.join(', ')})`)
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((error) => {
    console.error(error)
    process.exitCode = 1
  })
}
