// Runtime guard of channel scripts: real Node, Python and shell processes
// with the guard environment (no sandbox).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { BUILTIN_CLI_RULES } from '../host/core/cli-allow.js'
import { blockedError, guardEnv, prepareGuardDir, programsOf, NETWORK_TOOLS, BLOCKED_EXIT } from '../host/script-guard.js'
import { evaluateRun } from '../host/core/script-io.js'

const which = (p) => spawnSync('sh', ['-c', `command -v ${p}`]).status === 0
const HAS_PY = which('python3')
const HAS_GIT = which('git')

async function sandboxDir(t) {
  const dir = await mkdtemp(join(tmpdir(), 'td-guard-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const guard = join(dir, 'guard')
  prepareGuardDir(guard, BUILTIN_CLI_RULES)
  const env = { ...process.env, ...guardEnv({ guardDir: guard, nodePath: process.execPath }) }
  delete env.TD_GUARD_TRUSTED
  const run = (argv) => {
    const r = spawnSync(argv[0], argv.slice(1), { cwd: dir, env, encoding: 'utf8', timeout: 30_000 })
    return { code: r.status, out: r.stdout, err: r.stderr }
  }
  return { dir, run }
}

test('shims cover the programs the rules name and network tools; node, sh, env are never shadowed', () => {
  const p = programsOf(BUILTIN_CLI_RULES)
  for (const name of ['git', 'gh', 'bili', 'ls', 'cat', 'pdftotext']) assert.ok(p.includes(name), name)
  for (const name of ['node', 'sh', 'bash', 'env']) assert.ok(!p.includes(name), name)
  assert.ok(NETWORK_TOOLS.includes('curl') && NETWORK_TOOLS.includes('wget'))
})

test('node script: commands judged (absolute paths and computed arguments too); write requests refused; the run ends with the reason', async (t) => {
  const { dir, run } = await sandboxDir(t)
  await writeFile(join(dir, 'a.mjs'), "import { execFileSync } from 'node:child_process'\nconst sub = ['feed', 'rep' + 'lies']\nconsole.log('before')\nexecFileSync('/usr/bin/env', ['true'])\n")
  let r = run([process.execPath, 'a.mjs'])
  assert.equal(r.code, BLOCKED_EXIT)
  assert.match(r.err, /TD-BLOCKED: execFileSync "env true"/)
  assert.match(r.out, /before/)
  await writeFile(join(dir, 'b.mjs'), "import { execFileSync } from 'node:child_process'\nexecFileSync('bili', ['feed', 'rep' + 'lies'])\n")
  r = run([process.execPath, 'b.mjs'])
  assert.equal(r.code, BLOCKED_EXIT)
  assert.match(r.err, /"bili feed replies" — not on the command allowlist/)
  await writeFile(join(dir, 'c.mjs'), "await fetch('http://127.0.0.1:9/x', { method: 'POST', body: 'x' })\n")
  r = run([process.execPath, 'c.mjs'])
  assert.equal(r.code, BLOCKED_EXIT)
  assert.match(r.err, /fetch POST http:\/\/127\.0\.0\.1:9\/x — write requests/)
  await writeFile(join(dir, 'd.mjs'), "import http from 'node:http'\nhttp.request({ host: '127.0.0.1', port: 9, method: 'PUT', path: '/' })\n")
  r = run([process.execPath, 'd.mjs'])
  assert.match(r.err, /http PUT 127\.0\.0\.1\//)
  const ev = evaluateRun({ script: { id: 's', mode: 'json', timeoutSec: 60, progress: null }, outcome: { exitCode: r.code, stdout: '', stderr: r.err }, now: 1 })
  assert.match(ev.error, /^blocked by the command allowlist: http PUT/)
  assert.equal(blockedError(r.code, r.err), ev.error)
})

test('node script: allowed commands run, and their own helpers are not judged again', { skip: !HAS_GIT }, async (t) => {
  const { dir, run } = await sandboxDir(t)
  await writeFile(join(dir, 'e.mjs'), "import { execFileSync } from 'node:child_process'\nconsole.log(execFileSync('git', ['--version']).toString().trim())\n")
  const r = run([process.execPath, 'e.mjs'])
  assert.equal(r.code, 0, r.err)
  assert.match(r.out, /git version/)
})

test('python script: subprocess, os.system and http.client writes are judged', { skip: !HAS_PY }, async (t) => {
  const { dir, run } = await sandboxDir(t)
  await writeFile(join(dir, 'a.py'), "import subprocess\nprint('before', flush=False)\nsubprocess.run(['bili', 'feed', 'inbox'])\n")
  let r = run(['python3', 'a.py'])
  assert.equal(r.code, BLOCKED_EXIT)
  assert.match(r.err, /"bili feed inbox" — not on the command allowlist/)
  assert.match(r.out, /before/, 'output written before the refusal is kept')
  await writeFile(join(dir, 'b.py'), "import os\nos.system('rm -rf x')\n")
  r = run(['python3', 'b.py'])
  assert.equal(r.code, BLOCKED_EXIT)
  await writeFile(join(dir, 'c.py'), "import urllib.request\nurllib.request.urlopen(urllib.request.Request('http://127.0.0.1:9/x', method='DELETE'), timeout=5)\n")
  r = run(['python3', 'c.py'])
  assert.equal(r.code, BLOCKED_EXIT)
  assert.match(r.err, /request DELETE 127\.0\.0\.1/)
  if (spawnSync('python3', ['-c', 'import requests']).status === 0) {
    await writeFile(join(dir, 'd.py'), "import requests\nrequests.post('http://127.0.0.1:9/x', data='x', timeout=5)\n")
    r = run(['python3', 'd.py'])
    assert.equal(r.code, BLOCKED_EXIT, 'requests goes through http.client')
    assert.match(r.err, /request POST/)
  }
  if (HAS_GIT) {
    await writeFile(join(dir, 'e.py'), "import subprocess\nprint(subprocess.run(['git', '--version'], capture_output=True, text=True).stdout.strip())\n")
    r = run(['python3', 'e.py'])
    assert.equal(r.code, 0, r.err)
    assert.match(r.out, /git version/)
  }
})

test('shell script: shimmed tools are judged; a network tool is refused', async (t) => {
  const { dir, run } = await sandboxDir(t)
  await writeFile(join(dir, 'a.sh'), 'curl -s http://127.0.0.1:9/ >/dev/null\necho after\n')
  const r = run(['sh', 'a.sh'])
  assert.match(r.err, /TD-BLOCKED: command "curl -s http:\/\/127\.0\.0\.1:9\/"/)
  assert.doesNotMatch(r.out, /after/, 'the shell script is stopped')
  const ev = evaluateRun({ script: { id: 's', mode: 'json', timeoutSec: 60, progress: null }, outcome: { exitCode: 0, stdout: '{"items":[]}', stderr: r.err }, now: 1 })
  assert.equal(ev.ok, false, 'a run whose stderr carries a refusal fails even with exit code 0')
  assert.ok(existsSync(join(dir, 'guard', 'bin', 'curl')))
})
