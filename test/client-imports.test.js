import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'

// A React hook used but not imported only fails at render time (e.g. when the detail card
// opens), and the bundler does not catch it. Check every client source file statically.
const REACT_API = [
  'useState', 'useEffect', 'useLayoutEffect', 'useRef', 'useCallback', 'useMemo', 'useId', 'useReducer', 'useContext',
  'useSyncExternalStore', 'useImperativeHandle', 'useTransition', 'useDeferredValue', 'use',
  'forwardRef', 'memo', 'createContext', 'createElement', 'startTransition', 'Component', 'Fragment',
]
const REACT_DOM_API = ['createPortal', 'flushSync']

async function files(dir) {
  const out = []
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) out.push(...await files(path))
    else if (/\.(jsx?|mjs)$/.test(entry.name)) out.push(path)
  }
  return out
}

function importedFrom(src, module) {
  const names = new Set()
  const re = new RegExp(`import\\s*\\{([^}]*)\\}\\s*from\\s*['"]${module.replace('/', '\\/')}['"]`, 'g')
  for (const m of src.matchAll(re)) {
    for (const name of m[1].split(',')) names.add(name.trim().split(/\s+as\s+/).pop())
  }
  return names
}

function stripCode(src) {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1').replace(/(['"`])(?:\\.|(?!\1).)*\1/g, '""')
}

function usesApi(code, name) {
  // Calls (name(...)), JSX tags (<Fragment>), `extends Component`, or a bare reference passed on.
  return new RegExp(`(^|[^.\\w$])${name}\\s*\\(|<${name}[\\s>/]|extends\\s+${name}\\b`).test(code)
}

import { fileURLToPath } from 'node:url'

test('every React / ReactDOM API used in client/src is imported from its module', async () => {
  const root = fileURLToPath(new URL('../client/src', import.meta.url))
  for (const file of await files(root)) {
    const src = await readFile(file, 'utf8')
    const code = stripCode(src)
    const fromReact = importedFrom(src, 'react')
    const fromDom = new Set([...importedFrom(src, 'react-dom'), ...importedFrom(src, 'react-dom/client')])
    const defined = name => new RegExp(`(function|const|let|class)\\s+${name}\\b`).test(code)
      || new RegExp(`import\\s*\\{[^}]*\\b${name}\\b[^}]*\\}\\s*from\\s*['"]\\.`).test(src)
    for (const api of REACT_API) {
      if (usesApi(code, api) && !defined(api)) assert.ok(fromReact.has(api), `${file.slice(root.length + 1)} uses ${api} without importing it from react`)
    }
    for (const api of REACT_DOM_API) {
      if (usesApi(code, api) && !defined(api)) assert.ok(fromDom.has(api), `${file.slice(root.length + 1)} uses ${api} without importing it from react-dom`)
    }
  }
})

test('the import check itself catches a missing hook import', () => {
  const src = "import { useState } from 'react'\nexport function X() { const r = useRef(null); return <Fragment>{useState(0)}</Fragment> }"
  const code = stripCode(src)
  const fromReact = importedFrom(src, 'react')
  assert.equal(usesApi(code, 'useRef') && !fromReact.has('useRef'), true)
  assert.equal(usesApi(code, 'Fragment') && !fromReact.has('Fragment'), true)
  assert.equal(usesApi(code, 'useState') && !fromReact.has('useState'), false)
  assert.equal(usesApi(stripCode('const a = x.use(1); // use(2)'), 'use'), false, 'method calls and comments do not count')
})
