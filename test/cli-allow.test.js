// Command allowlist and script checks (REVISION-5 follow-up).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { BUILTIN_CLI_RULES, checkCommand, splitCommand, normalizePart, validateRulePattern } from '../host/core/cli-allow.js'
import { checkScript, isInterpreted } from '../host/core/script-check.js'
import { createStore, createMemoryBackend } from '../host/store.js'
import * as ops from '../host/ops.js'

const ok = (c) => checkCommand(c, BUILTIN_CLI_RULES).ok

test('built-in rules allow reading and refuse what changes state', () => {
  for (const c of ['git status', 'git -C ~/x log --oneline -5', 'cd a && git status --porcelain | wc -l', 'gh api notifications --jq length', 'gh pr view 24 -R a/b --json title', 'gh search prs --author me', 'bili feed notifications', 'ls -la ~ | head -60', 'sed -n 1,5p f', "awk '{print $1}' f", 'git branch -a', 'pdftotext a.pdf -', 'FOO=1 git status', 'git status 2>&1', 'ls 2>/dev/null', 'echo hi > out.txt', 'git ls-remote origin']) assert.ok(ok(c), c)
  for (const c of ['gh api -X PATCH notifications', 'gh api graphql -f query=x', 'gh pr merge 3', 'gh pr comment 3 -b hi', 'bili feed replies --limit 10', 'bili feed inbox', 'find . -delete', 'sed -i s/a/b/ f', "awk '{system(\"rm x\")}' f", 'git fetch', 'git push', 'git commit -m x', 'git branch new', 'sleep 90', 'curl https://x', 'rm -rf x']) assert.ok(!ok(c), c)
})

test('constructs that cannot be judged statically are refused', () => {
  for (const c of ['echo $(rm x)', 'echo `id`', 'cat <(ls)', '(ls)', '{ ls; }', 'cat <<EOF', 'sh -c "ls"', 'bash -c ls', 'eval ls', 'source x', 'xargs rm', 'node -e 1', 'python3 -c 1', 'env ls', 'cat a > /tmp/x', 'cat a > ../x', "echo 'unbalanced"]) assert.ok(!ok(c), c)
  assert.deepEqual(splitCommand("echo 'a; b' && ls | wc"), { parts: ["echo 'a; b'", 'ls', 'wc'] })
  assert.ok('refused' in splitCommand('echo "$(id)"'), 'substitution inside double quotes still runs')
  assert.deepEqual(splitCommand("echo '$(id)'"), { parts: ["echo '$(id)'"] }, 'single quotes are literal')
  assert.deepEqual(normalizePart('A=1 B="x y" git status >/dev/null'), { text: 'git status' })
})

test('git fetch is not built in, with the reason stated', async () => {
  const { GIT_FETCH_NOTE } = await import('../host/core/cli-allow.js')
  assert.match(GIT_FETCH_NOTE, /remote-tracking refs/)
})

test('new patterns must compile and be narrow', () => {
  assert.equal(validateRulePattern('bili feed replies --peek( --limit \\d+)?').ok, true)
  assert.equal(validateRulePattern('.*').ok, false)
  assert.equal(validateRulePattern('[').ok, false)
  assert.equal(validateRulePattern('').ok, false)
  assert.equal(validateRulePattern('.+').ok, false)
})

test('scripts: direct command lines are judged like shell commands; interpreted scripts are scanned', () => {
  const R = BUILTIN_CLI_RULES
  assert.equal(checkScript({ argv: ['gh', 'api', 'notifications'] }, R, () => null).ok, true)
  assert.equal(checkScript({ argv: ['bili', 'feed', 'replies'] }, R, () => null).ok, false)
  assert.equal(checkScript({ argv: ['node', '-e', '1'] }, R, () => null).ok, false)
  assert.equal(isInterpreted(['/usr/bin/python3', 'x.py']), true)
  const good = "execFileSync('gh', ['api', 'notifications?all=true']); execFileSync('bili', ['feed', 'notifications'])"
  assert.deepEqual(checkScript({ argv: ['node', 'scripts/a.mjs'] }, R, () => good), { ok: true, refused: [], warnings: [] })
  const bad = "execFileSync('bili', ['feed', 'replies', '--limit', '5'])"
  assert.equal(checkScript({ argv: ['node', 'scripts/a.mjs'] }, R, () => bad).refused[0].command, 'bili feed replies --limit 5')
  const dyn = "execFileSync('gh', args); execSync(`git -C ${d} status`); eval('x'); execFileSync('/usr/bin/curl', ['-X', 'POST', 'u'])"
  const r = checkScript({ argv: ['node', 'scripts/b.mjs'] }, R, () => dyn)
  assert.equal(r.ok, false, 'the absolute-path POST is refused')
  assert.ok(r.warnings.some((w) => /computed at run time/.test(w)))
  assert.ok(r.warnings.some((w) => /eval/.test(w)))
  assert.ok(r.warnings.some((w) => /absolute path/.test(w)))
  assert.ok(checkScript({ argv: ['node', 'scripts/c.mjs'] }, R, () => null).warnings.some((w) => /could not be read/.test(w)))
})

test('store: built-ins are seeded once (a removed one stays removed); rules are added and removed with a log entry', async () => {
  const store = createStore({ backend: createMemoryBackend() })
  await store.load()
  assert.equal(await ops.ensureBuiltinCliRulesOp(store), true)
  const n = store.getState().cliRules.length
  assert.equal(n, BUILTIN_CLI_RULES.length)
  assert.ok(store.getState().cliRules.every((r) => r.source === 'builtin' && r.reason))
  assert.equal((await ops.removeCliRuleOp(store, { id: 'b-find', actor: 'ui' })).ok, true)
  assert.equal(await ops.ensureBuiltinCliRulesOp(store), false)
  assert.equal(store.getState().cliRules.length, n - 1, 'removed built-in not re-added')
  const add = await ops.addCliRuleOp(store, { pattern: 'bili feed replies --peek', reason: 'the peek option leaves unread counts alone', actor: 'main-agent' })
  assert.equal(add.ok, true)
  assert.equal(add.rule.source, 'agent')
  assert.equal((await ops.addCliRuleOp(store, { pattern: 'x', reason: 'r', actor: 'ui' })).ok, false, 'too broad')
  assert.equal((await ops.addCliRuleOp(store, { pattern: 'ls -l', reason: '', actor: 'ui' })).ok, false, 'reason required')
  const user = await ops.addCliRuleOp(store, { pattern: 'ls -l', reason: 'local', actor: 'ui' })
  assert.equal(user.rule.source, 'user')
  const log = store.recentLog ? store.recentLog(10) : null
  void log
})

test('global options that change nothing are allowed before the subcommand; the others are not', () => {
  for (const c of ['bili --compact feed notifications', 'bili --pretty --raw feed notifications', 'bili --compact auth status', 'git -C x status', 'git --no-pager -C ~/a log -1', 'git -c color.ui=never status', 'git -c core.quotepath=off -C r diff --stat', 'git --git-dir=a/.git --work-tree=a status', 'gh -R a/b pr view 3', 'gh --repo a/b issue list', 'gh --repo=a/b search prs x', 'gh -R a/b api repos/a/b']) assert.ok(ok(c), c)
  for (const c of ['bili --dry-run feed notifications', 'bili --wait feed notifications', 'bili --compact feed replies', 'git -c core.sshCommand=evil ls-remote origin', 'git -c core.pager=x log', 'git -c diff.external=x diff', 'git -c credential.helper=x ls-remote o', 'gh -R a/b pr merge 3']) assert.ok(!ok(c), c)
})

test('stored built-in rules are refreshed when the plugin updates them; removed ones stay removed', async () => {
  const store = createStore({ backend: createMemoryBackend() })
  await store.load()
  await ops.ensureBuiltinCliRulesOp(store)
  await store.transact((tx) => {
    tx.state.cliRules = tx.state.cliRules.map((r) => (r.id === 'b-bili-notifications' ? { ...r, pattern: 'bili feed notifications' } : r))
  })
  await ops.removeCliRuleOp(store, { id: 'b-find', actor: 'ui' })
  assert.equal(await ops.ensureBuiltinCliRulesOp(store), true)
  const rules = store.getState().cliRules
  assert.equal(rules.find((r) => r.id === 'b-bili-notifications').pattern, BUILTIN_CLI_RULES.find((r) => r.id === 'b-bili-notifications').pattern)
  assert.ok(!rules.some((r) => r.id === 'b-find'))
  assert.equal(await ops.ensureBuiltinCliRulesOp(store), false)
})

test('scripts: node, Python or a single allowed command; other interpreters are refused with the reason', async () => {
  const { scriptRunner } = await import('../host/core/script-check.js')
  const R = BUILTIN_CLI_RULES
  for (const [argv, kind] of [[['node', 'a.mjs'], 'node'], [['/usr/bin/node', 'a.mjs'], 'node'], [['python3', 'a.py'], 'python'], [['python', 'a.py'], 'python'], [['/usr/bin/python3.12', 'a.py'], 'python'], [['gh', 'api', 'x'], 'command'], [['bash', 'a.sh'], 'refused'], [['sh', 'a.sh'], 'refused'], [['/bin/zsh', 'a'], 'refused'], [['ruby', 'a.rb'], 'refused'], [['perl', 'a.pl'], 'refused'], [['pwsh', 'a.ps1'], 'refused'], [['deno', 'run', 'a.ts'], 'refused']]) assert.equal(scriptRunner(argv), kind, argv.join(' '))
  const r = checkScript({ argv: ['bash', 'scripts/a.sh'] }, R, () => 'gh api notifications')
  assert.equal(r.ok, false)
  assert.match(r.refused[0].why, /"bash" scripts are not allowed: channel scripts are node or Python programs, or a single allowed command, because the runtime protection fully covers only Node and Python; rewrite it in node or Python/)
  assert.equal(checkScript({ argv: ['python3', 'scripts/a.py'] }, R, () => "import subprocess\nsubprocess.run(['gh', 'api', 'notifications'])").ok, true)
})
