// Checking channel scripts when the main agent sets them (td_channel_upsert).
// A node or Python script is left to the runtime guard, which checks every
// command it starts; a script whose argv is itself a command line is judged
// exactly like a shell command; other interpreters are refused. Pure.

import { checkCommand } from './cli-allow.js'

/**
 * Interpreters a channel script may use: the runtime guard covers Node (preload)
 * and Python (sitecustomize) completely; other interpreters only through PATH
 * shims, which a script can bypass.
 * @param {string[]} argv
 * @returns {'node'|'python'|'command'|'refused'} what argv[0] is
 */
export function scriptRunner(argv) {
  const base = (String(argv?.[0] ?? '').split(/[\\/]/).pop() ?? '').replace(/\.exe$/i, '').toLowerCase()
  if (base === 'node' || base === 'nodejs') return 'node'
  // -I, -E and -S skip PYTHONPATH or site, and with them the sitecustomize guard.
  if (/^python(?:3(?:\.\d+)?)?$/.test(base)) {
    // Only the interpreter's own options count: they come before the first non-option.
    scan: for (let i = 1; i < argv.length; i++) {
      const a = String(argv[i])
      if (!a.startsWith('-') || a === '-' || a === '--') break
      if (a.startsWith('--')) continue
      for (let j = 1; j < a.length; j++) {
        if ('IES'.includes(a[j])) return 'refused'
        if ('cm'.includes(a[j])) break scan
        if ('WX'.includes(a[j])) {
          if (j === a.length - 1) i++
          break
        }
      }
    }
    return 'python'
  }
  if (/^(?:ba|z|da|k|c|tc|fi)?sh$|^(?:pwsh|powershell|ruby|perl\d*|php\d*|deno|bun|lua\d*|tclsh|osascript|cscript|wscript|cmd)$/.test(base)) return 'refused'
  return 'command'
}

/** Why a script's interpreter is refused (model-facing). @param {string[]} argv */
export function refusedRunnerReason(argv) {
  const base = String(argv?.[0] ?? '').split(/[\\/]/).pop()
  if (scriptRunner(argv) === 'refused' && /^python/i.test(String(base))) return `"${argv.join(' ')}": Python flags -I, -E and -S switch off the runtime protection; run the script without them`
  return `"${base}" scripts are not allowed: channel scripts are node or Python programs, or a single allowed command, because the runtime protection fully covers only Node and Python; rewrite it in node or Python`
}

/** @param {string} a */
const quote = (a) => (/^[A-Za-z0-9_@%+=:,./-]+$/.test(a) ? a : `'${a.replace(/'/g, `'\\''`)}'`)

/**
 * Check one script definition.
 * @param {{argv:string[]}} script
 * @param {{pattern:string}[]} rules
 * @returns {{ok:boolean, refused:{command:string, why:string}[]}}
 */
export function checkScript(script, rules) {
  const argv = Array.isArray(script?.argv) ? script.argv.map(String) : []
  if (!argv.length) return { ok: true, refused: [] }
  const runner = scriptRunner(argv)
  if (runner === 'refused') return { ok: false, refused: [{ command: argv.map(quote).join(' ').slice(0, 200), why: refusedRunnerReason(argv) }] }
  // node / Python: every command the program starts passes the runtime guard.
  if (runner !== 'command') return { ok: true, refused: [] }
  const command = argv.map(quote).join(' ')
  const r = checkCommand(command, rules)
  return r.ok ? { ok: true, refused: [] } : { ok: false, refused: [{ command, why: r.why }] }
}
