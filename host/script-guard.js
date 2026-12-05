// Runtime guard of channel scripts (REVISION-5 follow-up). Before a script
// runs, the plugin writes the command allowlist and a directory of PATH shims
// into <workspace>/.td-guard/ (outside every channel's writable directory),
// and runs the script with:
// - NODE_OPTIONS=--require preload.cjs: child_process calls judged, fetch/
//   http/https requests other than GET/HEAD refused;
// - PYTHONPATH=…/python (sitecustomize.py): subprocess, os.system/popen,
//   os.exec*/spawn*/posix_spawn* judged; http.client (urllib, urllib3,
//   requests) requests other than GET/HEAD refused;
// - PATH=<guard>/bin:…: shims named like the tools the allowlist mentions and
//   common network tools judge the whole command before running the real one.
// A refusal ends the run with exit code 97 and a "TD-BLOCKED:" line on stderr.

import { chmodSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { delimiter, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = join(dirname(fileURLToPath(import.meta.url)), 'runtime-guard')
export const PRELOAD = join(HERE, 'preload.cjs')
export const SHIM = join(HERE, 'shim.cjs')
export const PYTHON_DIR = join(HERE, 'python')
export const BLOCKED_EXIT = 97
export const BLOCKED_MARK = 'TD-BLOCKED:'

/** Network tools shimmed even when no rule names them (they are then refused). */
export const NETWORK_TOOLS = Object.freeze(['curl', 'wget', 'http', 'https', 'httpie', 'aria2c', 'nc', 'ncat', 'socat', 'ssh', 'scp', 'sftp', 'rsync', 'ftp', 'telnet'])

/** Program names a shim must never shadow (the guard itself depends on them). */
const NEVER_SHIM = new Set(['node', 'sh', 'bash', 'env', 'cd', 'true', 'false', 'test', 'command', 'echo', 'printf', 'type'])

/**
 * Program names a set of rules mentions at their start (literal words or
 * alternatives such as (?:ls|cat|…)).
 * @param {{pattern:string}[]} rules
 * @returns {string[]}
 */
export function programsOf(rules) {
  /** @type {Set<string>} */
  const out = new Set()
  for (const r of rules) {
    const p = String(r.pattern ?? '')
    const alt = /^\(\?:([^()]*)\)/.exec(p)
    const heads = alt ? alt[1].split('|') : [p]
    for (const h of heads) {
      const m = /^([A-Za-z0-9_.+-]+)/.exec(h)
      if (m && !NEVER_SHIM.has(m[1])) out.add(m[1])
    }
  }
  return [...out]
}

/**
 * Write the rules and the shims for this run.
 * @param {string} guardDir
 * @param {{pattern:string}[]} rules
 * @param {{platform?:string}} [opts]
 */
export function prepareGuardDir(guardDir, rules, { platform = process.platform } = {}) {
  const bin = join(guardDir, 'bin')
  mkdirSync(bin, { recursive: true })
  writeFileSync(join(guardDir, 'rules.json'), JSON.stringify({ rules: rules.map((r) => ({ pattern: r.pattern })) }))
  if (platform === 'win32') return { bin, shims: [] }
  const want = new Set([...programsOf(rules), ...NETWORK_TOOLS])
  for (const f of readdirSync(bin)) {
    if (!want.has(f)) rmSync(join(bin, f), { force: true })
  }
  for (const tool of want) {
    const file = join(bin, tool)
    writeFileSync(file, `#!/bin/sh\nexec "$TD_GUARD_NODE" "${SHIM}" "${tool}" "$@"\n`)
    chmodSync(file, 0o755)
  }
  return { bin, shims: [...want] }
}

/**
 * Environment of a guarded run.
 * @param {{guardDir:string, nodePath:string, hostPath?:string, platform?:string}} args
 * @returns {Record<string,string>}
 */
export function guardEnv({ guardDir, nodePath, hostPath = process.env.PATH ?? '', platform = process.platform }) {
  const bin = join(guardDir, 'bin')
  const pythonPath = [PYTHON_DIR, process.env.PYTHONPATH].filter(Boolean).join(delimiter)
  return {
    NODE_OPTIONS: `--require ${JSON.stringify(PRELOAD).slice(1, -1).includes(' ') ? JSON.stringify(PRELOAD) : PRELOAD}`,
    PYTHONPATH: pythonPath,
    // No __pycache__ next to the guard (it lives in the plugin's own folder).
    PYTHONDONTWRITEBYTECODE: '1',
    TD_GUARD_RULES: join(guardDir, 'rules.json'),
    TD_GUARD_NODE: nodePath,
    TD_GUARD_DIR: guardDir,
    ...(platform === 'win32' ? {} : { PATH: `${bin}${delimiter}${hostPath}` }),
  }
}

/**
 * The run's error when the guard stopped it, or null.
 * @param {number|null} exitCode
 * @param {string} stderr
 */
export function blockedError(exitCode, stderr) {
  void exitCode
  const line = String(stderr ?? '').split('\n').reverse().find((l) => l.startsWith(BLOCKED_MARK))
  return line ? `blocked by the command allowlist: ${line.slice(BLOCKED_MARK.length).trim()}` : null
}
