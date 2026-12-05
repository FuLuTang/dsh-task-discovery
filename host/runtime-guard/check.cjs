// `node check.cjs '<json>'`: judge an argv array or a command string for the
// python guard. Exit 0: allowed; exit 97 with the reason on stdout: refused.
'use strict'
const { judge } = require('./shared.cjs')

let input
try {
  input = JSON.parse(process.argv[2] ?? 'null')
} catch {
  input = null
}
if (!(Array.isArray(input) || typeof input === 'string')) {
  process.stdout.write('unreadable command')
  process.exit(97)
}
const r = judge(input)
if (r.ok) process.exit(0)
process.stdout.write(`"${r.command}" — ${r.why}`)
process.exit(97)
