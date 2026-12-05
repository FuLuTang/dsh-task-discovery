// Checking channel scripts against the command allowlist when the main agent
// sets them (td_channel_upsert). A script whose argv is itself a command line
// is judged exactly like a shell command. A script run by an interpreter
// (node, python…) cannot be judged reliably: its file is scanned for the
// commands it starts; literal calls are checked, dynamic ones, absolute
// paths and eval are reported. Pure: file contents are passed in.

import { checkCommand } from './cli-allow.js'

/** argv[0] values that run a script file rather than being the command. */
export const INTERPRETERS = Object.freeze(['node', 'nodejs', 'deno', 'bun', 'python', 'python3', 'perl', 'ruby', 'php', 'sh', 'bash', 'zsh', 'pwsh', 'powershell'])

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
  if (/^python(?:3(?:\.\d+)?)?$/.test(base)) return 'python'
  if (INTERPRETERS.includes(base) || /^(?:ba|z|da|k|c|tc|fi)?sh$|^(?:pwsh|powershell|ruby|perl\d*|php\d*|deno|bun|lua\d*|tclsh|osascript|cscript|wscript|cmd)$/.test(base)) return 'refused'
  return 'command'
}

/** Why a script's interpreter is refused (model-facing). @param {string[]} argv */
export function refusedRunnerReason(argv) {
  const base = String(argv?.[0] ?? '').split(/[\\/]/).pop()
  return `"${base}" scripts are not allowed: channel scripts are node or Python programs, or a single allowed command, because the runtime protection fully covers only Node and Python; rewrite it in node or Python`
}

/** @param {string} a */
const quote = (a) => (/^[A-Za-z0-9_@%+=:,./-]+$/.test(a) ? a : `'${a.replace(/'/g, `'\\''`)}'`)

/**
 * Whether argv runs an interpreter on a script file.
 * @param {string[]} argv
 */
export function isInterpreted(argv) {
  const base = String(argv?.[0] ?? '').split(/[\\/]/).pop() ?? ''
  return INTERPRETERS.includes(base.replace(/\.exe$/i, ''))
}

/**
 * Whether some command starting with `program` can match the rule.
 * @param {string} pattern
 * @param {string} program
 */
function startsAllowed(pattern, program) {
  try {
    const re = new RegExp(`^(?:${pattern})`)
    return re.test(program) || re.test(`${program} `) || new RegExp(`^(?:${pattern})`).source.includes(program.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  } catch {
    return false
  }
}

/** Literal calls: execFileSync('gh', ['api', 'x']) / spawn("git", [...]) / execSync('git status'). */
const CALL_RE = /\b(execFileSync|execFile|spawnSync|spawn|execSync|exec|execa)\s*\(\s*(['"`])((?:\\.|(?!\2).)*)\2\s*(?:,\s*\[([^\]]*)\])?/g

/**
 * Scan an interpreted script's text.
 * @param {string} text
 * @param {{pattern:string}[]} rules
 * @returns {{refused:{command:string, why:string}[], warnings:string[]}}
 */
export function scanScriptText(text, rules) {
  /** @type {{command:string, why:string}[]} */
  const refused = []
  /** @type {string[]} */
  const warnings = []
  const src = String(text ?? '')
  for (const m of src.matchAll(CALL_RE)) {
    const fn = m[1]
    const head = m[3]
    if (m[2] === '`' && head.includes('${')) {
      warnings.push(`${fn}(\`${head.slice(0, 80)}\`) builds its command at run time; it cannot be checked`)
      continue
    }
    /** @type {string} */
    let command
    if (fn === 'execSync' || fn === 'exec') command = head
    else {
      const rawArgs = m[4]
      const after = src.slice(/** @type {number} */ (m.index) + m[0].length).trimStart()
      if (rawArgs === undefined && after.startsWith(',')) {
        warnings.push(`${fn}('${head}', …) passes arguments computed at run time; only the program name "${head}" could be checked`)
        if (!rules.some((x) => startsAllowed(x.pattern, head))) refused.push({ command: head, why: 'no allowlist rule starts with this program' })
        continue
      }
      if (rawArgs === undefined) command = head
      else {
        const items = rawArgs.split(',').map((x) => x.trim()).filter(Boolean)
        const literal = items.every((x) => /^(['"])(?:\\.|(?!\1).)*\1$/.test(x))
        if (!literal) {
          warnings.push(`${fn}('${head}', […]) passes arguments computed at run time; only the program name "${head}" could be checked`)
          // The program must at least be one the allowlist knows.
          if (!rules.some((x) => startsAllowed(x.pattern, head))) refused.push({ command: head, why: 'no allowlist rule starts with this program' })
          continue
        }
        command = [head, ...items.map((x) => x.slice(1, -1))].map(quote).join(' ')
      }
    }
    if (command.startsWith('/') || /^[A-Za-z]:\\/.test(command)) warnings.push(`${fn} runs "${command.split(' ')[0]}" by absolute path`)
    const r = checkCommand(command, rules)
    if (!r.ok) refused.push({ command, why: r.why })
  }
  if (/\beval\s*\(|new\s+Function\s*\(/.test(src)) warnings.push('the script uses eval/new Function')
  if (/['"`]\/(?:usr\/)?(?:local\/)?s?bin\/[A-Za-z0-9_.-]+/.test(src)) warnings.push('the script names a program by absolute path')
  return { refused, warnings }
}

/**
 * Check one script definition.
 * @param {{argv:string[]}} script
 * @param {{pattern:string}[]} rules
 * @param {(relPath:string)=>string|null} readFile text of a file the argv names (relative to the channel directory), or null
 * @returns {{ok:boolean, refused:{command:string, why:string}[], warnings:string[]}}
 */
export function checkScript(script, rules, readFile) {
  const argv = Array.isArray(script?.argv) ? script.argv.map(String) : []
  if (!argv.length) return { ok: true, refused: [], warnings: [] }
  if (scriptRunner(argv) === 'refused') return { ok: false, refused: [{ command: argv.map(quote).join(' ').slice(0, 200), why: refusedRunnerReason(argv) }], warnings: [] }
  if (!isInterpreted(argv)) {
    const command = argv.map(quote).join(' ')
    const r = checkCommand(command, rules)
    return r.ok ? { ok: true, refused: [], warnings: [] } : { ok: false, refused: [{ command, why: r.why }], warnings: [] }
  }
  if (argv.some((a) => a === '-e' || a === '-c' || a === '--eval' || a === '-p' || a === '--print')) {
    return { ok: false, refused: [{ command: argv.map(quote).join(' '), why: 'inline code cannot be checked; put it in a script file' }], warnings: [] }
  }
  /** @type {{command:string, why:string}[]} */
  const refused = []
  /** @type {string[]} */
  const warnings = []
  const files = argv.slice(1).filter((a) => !a.startsWith('-') && /\.(?:m?js|cjs|ts|py|sh|pl|rb|php)$/.test(a))
  if (!files.length) warnings.push('no script file found in argv to scan')
  for (const f of files) {
    const text = readFile(f)
    if (text === null) {
      warnings.push(`${f} could not be read for checking`)
      continue
    }
    const r = scanScriptText(text, rules)
    refused.push(...r.refused)
    warnings.push(...r.warnings.map((w) => `${f}: ${w}`))
  }
  return { ok: refused.length === 0, refused, warnings }
}
