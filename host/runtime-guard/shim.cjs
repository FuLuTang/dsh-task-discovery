// PATH shim for channel scripts in any language: bin/<tool> runs
// `node shim.cjs <tool> args…`. The full command is judged against the
// allowlist; allowed commands run the real program (the next one on PATH
// after the shim directory) with the same stdio and exit code.
'use strict'
const fs = require('node:fs')
const path = require('node:path')
const { judge, block } = require('./shared.cjs')

const [tool, ...args] = process.argv.slice(2)
// Called by a command already allowed (its own helpers): not judged again.
if (process.env.TD_GUARD_TRUSTED !== '1') {
  const r = judge([tool, ...args])
  if (!r.ok) {
    // A shell script would go on after a failed command: stop the script itself.
    try {
      process.kill(process.ppid, 'SIGTERM')
    } catch {
      /* already gone */
    }
    block(`command "${r.command}"`, r.why)
  }
}

const shimDir = path.join(String(process.env.TD_GUARD_DIR ?? ''), 'bin')
let real = null
for (const dir of String(process.env.PATH ?? '').split(path.delimiter)) {
  if (!dir || path.resolve(dir) === path.resolve(shimDir)) continue
  const candidate = path.join(dir, tool)
  try {
    fs.accessSync(candidate, fs.constants.X_OK)
    if (fs.statSync(candidate).isFile()) {
      real = candidate
      break
    }
  } catch {
    /* not here */
  }
}
if (!real) {
  process.stderr.write(`${tool}: command not found\n`)
  process.exit(127)
}
// The real program is judged already; run it directly (absolute path).
const res = require('node:child_process').spawnSync(real, args, { stdio: 'inherit', env: { ...process.env, TD_GUARD_TRUSTED: '1' } })
if (res.error) {
  process.stderr.write(`${tool}: ${res.error.message}\n`)
  process.exit(126)
}
process.exit(res.status ?? 1)
