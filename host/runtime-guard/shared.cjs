// Shared by the runtime guards of channel scripts (node preload, python
// sitecustomize through check.cjs, PATH shims). Loads the rules the plugin
// wrote for this run and judges a command; reports a refusal on stderr and
// ends the process with BLOCKED_EXIT. CommonJS: it runs under --require.
'use strict'

const fs = require('node:fs')
const path = require('node:path')

/** Exit code of a script run stopped by the guard. */
const BLOCKED_EXIT = 97
/** Marker of the refusal line on stderr (the plugin shows it as the run's error). */
const BLOCKED_MARK = 'TD-BLOCKED:'

let cached = null
/** @returns {{pattern:string}[]} */
function loadRules() {
  if (cached) return cached
  const file = process.env.TD_GUARD_RULES
  try {
    const data = JSON.parse(fs.readFileSync(String(file), 'utf8'))
    cached = Array.isArray(data?.rules) ? data.rules : []
  } catch {
    cached = []
  }
  return cached
}

let checker = null
function cliAllow() {
  // require(esm) (Node >= 22.12): the same rules code as the plugin.
  checker ??= require(path.join(__dirname, '..', 'core', 'cli-allow.js'))
  return checker
}

/** @param {string} a */
const quote = (a) => (/^[A-Za-z0-9_@%+=:,./-]+$/.test(a) ? a : `'${String(a).replace(/'/g, `'\\''`)}'`)

/**
 * Judge an argv (program name reduced to its base name, so an absolute path is
 * judged like the bare name) or a shell command string.
 * @param {string[]|string} cmd
 * @returns {{ok:true}|{ok:false, command:string, why:string}}
 */
function judge(cmd) {
  const { checkCommand } = cliAllow()
  let command
  if (Array.isArray(cmd)) {
    const [prog, ...rest] = cmd.map(String)
    const base = path.basename(prog || '').replace(/\.exe$/i, '')
    command = [base, ...rest].map(quote).join(' ')
  } else command = String(cmd)
  const r = checkCommand(command, loadRules())
  return r.ok ? { ok: true } : { ok: false, command: (r.part ?? command).slice(0, 300), why: r.why }
}

/**
 * Stop the run: one marked line on stderr, then exit.
 * @param {string} what
 * @param {string} why
 */
function block(what, why) {
  try {
    fs.writeSync(2, `\n${BLOCKED_MARK} ${what} — ${why}. Channel scripts may start only commands on the plugin's command allowlist and may not send write requests; the main agent can allow a command that changes no outside state.\n`)
  } catch {
    /* stderr closed */
  }
  process.exit(BLOCKED_EXIT)
}

module.exports = { BLOCKED_EXIT, BLOCKED_MARK, judge, block, loadRules, quote }
