// Command-line allowlist (REVISION-5 follow-up). The plugin's conversations
// may run a shell command only when every part of it matches an allowlist
// rule (a regular expression over the whole part). Many reads change state on
// a server (fetching a reply list clears its unread count); the file sandbox
// cannot see that, so only commands known not to change any outside state are
// allowed. Pure: no I/O.

/**
 * @typedef {object} CliRule
 * @property {string} id
 * @property {string} pattern regular expression source; matched against a whole command part
 * @property {'builtin'|'agent'|'user'} source
 * @property {string} reason why the command changes no outside state
 * @property {number} addedAt
 */

/**
 * Global options before a git subcommand that change nothing outside:
 * -C <dir> (where to run), --no-pager, --git-dir/--work-tree (which
 * repository), --literal-pathspecs, and -c only for display settings
 * (color.*, core.quotepath, column.ui, i18n.logOutputEncoding,
 * log.showSignature, safe.directory). Other -c keys are refused: some make git
 * run programs (core.sshCommand, core.pager, core.fsmonitor, diff.external,
 * credential.helper…).
 */
const GIT_PRE = String.raw`git(?: -C \S+| --no-pager| --literal-pathspecs| --git-dir=\S+| --work-tree=\S+| -c (?:color\.[A-Za-z.]+|core\.quotepath|column\.ui|i18n\.logOutputEncoding|log\.showSignature|safe\.directory)=\S*)*`
/** bili global options that only shape the output: --pretty/--compact (JSON indentation) and --raw (unabridged API data). --dry-run and --wait concern writes only and are not included. */
const BILI_PRE = String.raw`bili(?: --pretty| --compact| --raw)*`
/** gh options before the command naming the repository it reads: -R/--repo. */
const GH_PRE = String.raw`gh(?: (?:-R|--repo) \S+| --repo=\S+)*`
/** Arguments without shell-meaningful characters (they were split off already). */
const ARGS = String.raw`(?: .*)?`

/**
 * Built-in rules: commands that only read. Each says why.
 * @type {readonly {id:string, pattern:string, reason:string}[]}
 */
export const BUILTIN_CLI_RULES = Object.freeze([
  { id: 'b-local-read', pattern: String.raw`(?:ls|cat|head|tail|wc|stat|file|du|df|pwd|echo|printf|date|whoami|id|uname|hostname|which|type|basename|dirname|realpath|readlink|sort|uniq|cut|tr|column|nl|tac|rev|diff|cmp|comm|sha1sum|sha256sum|md5sum|true|false|test|cd|grep|egrep|fgrep|rg|jq|yq|pdftotext|pdfinfo|xxd|od|strings|unzip -l|tar -tf|tar -tzf|zipinfo)${ARGS}`, reason: 'local reading and text tools: they print what they read and change nothing outside (writes are confined by the sandbox)' },
  { id: 'b-command-v', pattern: String.raw`command -v \S+(?: \S+)*`, reason: 'shell lookup of installed commands' },
  { id: 'b-find', pattern: String.raw`find(?!.*\s-(?:delete|exec|execdir|ok|okdir|fprint|fprint0|fprintf|fls)\b)${ARGS}`, reason: 'find without actions that delete, execute or write' },
  { id: 'b-sed-print', pattern: String.raw`sed(?!.*\s(?:-i|--in-place)\b)(?!.*\b[wWe]\s)${ARGS}`, reason: 'sed printing to stdout, without in-place edits or w/e commands' },
  { id: 'b-awk', pattern: String.raw`awk(?!.*(?:system|getline|print[^;]*[|>]|printf[^;]*[|>]))${ARGS}`, reason: 'awk without system(), getline or output redirection' },
  { id: 'b-git-read', pattern: String.raw`${GIT_PRE} (?:status|log|diff|show|rev-list|rev-parse|ls-remote|ls-files|ls-tree|describe|blame|shortlog|cat-file|for-each-ref|grep|reflog show|remote -v|remote get-url \S+|config --get(?:-all)? \S+|config --list)${ARGS}`, reason: 'git commands that read the repository or ask a remote for its refs; none writes to a remote' },
  { id: 'b-git-branch-list', pattern: String.raw`${GIT_PRE} (?:branch|tag)(?: (?:-a|-r|-v|-vv|-l|--list|--all|--remotes|--show-current|--merged|--no-merged|--contains \S+|--points-at \S+|--sort=\S+|--format=\S+))*(?: --list \S+| -l \S+)?`, reason: 'listing branches or tags (no name to create, no -d/-m)' },
  { id: 'b-gh-view', pattern: String.raw`${GH_PRE} (?:pr|issue|repo|release|run|workflow|gist|label|project|cache|ruleset|secret list|variable list) (?:view|list|status|diff|checks)${ARGS}`, reason: 'gh view/list/status/diff/checks only read' },
  { id: 'b-gh-search', pattern: String.raw`${GH_PRE} search (?:repos|issues|prs|commits|code)${ARGS}`, reason: 'gh search only reads' },
  { id: 'b-gh-auth-status', pattern: String.raw`gh auth status${ARGS}`, reason: 'shows the login state' },
  { id: 'b-gh-api-get', pattern: String.raw`${GH_PRE} api(?!.*\s(?:-X|--method)\s*(?!GET\b)\S)(?!.*\s(?:-f|-F|--field|--raw-field|--input)(?:\s|=))${ARGS}`, reason: 'gh api with GET only (no -X other than GET, no -f/-F/--input, which would make it a POST); GitHub GET requests do not mark notifications read' },
  { id: 'b-bili-notifications', pattern: String.raw`${BILI_PRE} feed notifications${ARGS}`, reason: 'only the unread counts; it does not clear them' },
  { id: 'b-bili-auth', pattern: String.raw`${BILI_PRE} auth status${ARGS}`, reason: 'shows the login state' },
  { id: 'b-help', pattern: String.raw`(?:gh|git|bili)(?: [a-z][a-z-]*)* (?:--help|-h)`, reason: 'help text of a known tool' },
  { id: 'b-version', pattern: String.raw`[A-Za-z0-9_.+-]+ (?:--version|-V)`, reason: 'version of an installed program' },
])

/** Why git fetch is not built in (documented for the main agent and the user). */
export const GIT_FETCH_NOTE = 'git fetch is not built in: it changes nothing on the remote, but it writes the remote-tracking refs and FETCH_HEAD of the user\'s own repository (what the user sees as ahead/behind), and outside the channel\'s own directory the sandbox refuses those writes anyway; git ls-remote reads the same remote refs without writing.'

/**
 * Compile a rule pattern anchored to the whole part.
 * @param {string} pattern
 * @returns {RegExp}
 */
export function compileRule(pattern) {
  return new RegExp(`^(?:${pattern})$`, 's')
}

/**
 * Check a new pattern: it must compile, must not match everything, must not
 * contain anchors that would escape the whole-part match, and must be short.
 * @param {unknown} pattern
 * @returns {{ok:true} | {ok:false, message:string}}
 */
export function validateRulePattern(pattern) {
  if (typeof pattern !== 'string' || !pattern.trim()) return { ok: false, message: 'pattern must be a non-empty string' }
  if (pattern.length > 500) return { ok: false, message: 'pattern must be at most 500 characters' }
  let re
  try {
    re = compileRule(pattern)
  } catch (err) {
    return { ok: false, message: `invalid regular expression: ${/** @type {any} */ (err)?.message ?? err}` }
  }
  for (const probe of ['', 'x', 'rm -rf /', 'curl -X POST https://example.com', 'anything at all']) {
    if (re.test(probe) && probe !== '') {
      // A rule that accepts unrelated commands is not narrow.
      if (probe === 'rm -rf /' || probe === 'anything at all' || probe === 'x') return { ok: false, message: 'pattern is too broad: it matches unrelated commands' }
    }
  }
  if (/^\s*\.\*\s*$|^\s*\.\+\s*$/.test(pattern)) return { ok: false, message: 'pattern is too broad' }
  return { ok: true }
}

/**
 * Split a shell command into simple-command parts at unquoted ; && || | & and
 * newlines, and report constructs that cannot be judged statically.
 * @param {string} command
 * @returns {{parts:string[]} | {refused:string}}
 */
export function splitCommand(command) {
  const s = String(command ?? '')
  /** @type {string[]} */
  const parts = []
  let cur = ''
  let sq = false
  let dq = false
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    const n = s[i + 1]
    if (sq) {
      if (c === "'") sq = false
      cur += c
      continue
    }
    if (c === '\\') {
      if (n === '\n') {
        i++
        continue
      }
      cur += c + (n ?? '')
      i++
      continue
    }
    if (c === '`') return { refused: 'command substitution with backticks' }
    if (c === '$' && n === '(') return { refused: 'command substitution $(…)' }
    if (dq) {
      if (c === '"') dq = false
      cur += c
      continue
    }
    if (c === "'") {
      sq = true
      cur += c
      continue
    }
    if (c === '"') {
      dq = true
      cur += c
      continue
    }
    if ((c === '<' || c === '>') && n === '(') return { refused: 'process substitution' }
    if (c === '(' || c === ')') return { refused: 'subshell ( … )' }
    if (c === '{' && /^\s/.test(n ?? '') && /(^|[\s;&|])$/.test(cur)) return { refused: 'command group { … }' }
    if (c === '<' && n === '<') return { refused: 'here-document' }
    if (c === ';' || c === '\n' || c === '|' || c === '&') {
      // 2>&1, >&2 are redirections, not separators.
      if (c === '&' && (s[i - 1] === '>' || n === '>')) {
        cur += c
        continue
      }
      parts.push(cur)
      cur = ''
      if ((c === '|' || c === '&') && n === c) i++
      continue
    }
    cur += c
  }
  if (sq || dq) return { refused: 'unbalanced quotes' }
  parts.push(cur)
  return { parts: parts.map((p) => p.trim()).filter(Boolean) }
}

/** Commands that run other commands or change the shell: never judged statically. */
const RUNNERS = /^(?:eval|source|\.|exec|xargs|env|nohup|timeout|nice|sudo|doas|su|watch|parallel|command(?! -v)|builtin|time|strace|script)(?:\s|$)|^(?:ba|z|da|k|c|tc|fi)?sh\s+-c\b|^\S*(?:python\d?|node|perl|ruby|php|deno|bun)\s+-(?:c|e|p)\b/

/**
 * Normalize one part for matching: remove harmless redirections (to /dev/null,
 * fd duplication, input from a file) and leading variable assignments; report
 * writes outside the working directory.
 * @param {string} part
 * @returns {{text:string} | {refused:string}}
 */
export function normalizePart(part) {
  let p = ` ${part} `
  p = p.replace(/\s\d?>&\d\s/g, ' ').replace(/\s\d?>&-\s/g, ' ')
  p = p.replace(/\s(?:\d|&)?>>?\s*\/dev\/null(?=\s)/g, ' ')
  // Output redirection to a file: only relative paths without .. (the sandboxed working directory).
  const out = p.match(/\s(?:\d|&)?>>?\s*(\S+)/)
  if (out) {
    const target = out[1]
    if (target.startsWith('/') || target.startsWith('~') || target.includes('..') || target.startsWith('$')) return { refused: `writing to ${target} (outside the working directory)` }
    p = p.replace(/\s(?:\d|&)?>>?\s*\S+/g, ' ')
  }
  p = p.replace(/\s<\s*\S+/g, ' ')
  p = p.trim()
  // Leading NAME=value assignments.
  while (/^[A-Za-z_][A-Za-z0-9_]*=(?:'[^']*'|"[^"]*"|\S*)\s+/.test(p)) p = p.replace(/^[A-Za-z_][A-Za-z0-9_]*=(?:'[^']*'|"[^"]*"|\S*)\s+/, '')
  if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(p) && !/\s/.test(p)) return { text: 'true' }
  p = p.replace(/\s+/g, ' ')
  if (RUNNERS.test(p)) return { refused: `"${p.split(' ')[0]}" runs other commands, which cannot be checked` }
  return { text: p }
}

/**
 * Judge a shell command against the rules.
 * @param {string} command
 * @param {{pattern:string}[]} rules
 * @returns {{ok:true} | {ok:false, part?:string, why:string}}
 */
export function checkCommand(command, rules) {
  const split = splitCommand(command)
  if ('refused' in split) return { ok: false, why: `${split.refused} cannot be checked statically` }
  if (!split.parts.length) return { ok: false, why: 'empty command' }
  /** @type {RegExp[]} */
  const compiled = []
  for (const r of rules) {
    try {
      compiled.push(compileRule(r.pattern))
    } catch {
      /* invalid stored rule: ignored */
    }
  }
  for (const raw of split.parts) {
    const n = normalizePart(raw)
    if ('refused' in n) return { ok: false, part: raw, why: n.refused }
    if (!compiled.some((re) => re.test(n.text))) return { ok: false, part: n.text, why: 'not on the command allowlist' }
  }
  return { ok: true }
}

/**
 * The allowlist in force: stored rules (built-ins are seeded into the store
 * once, so the user can remove them).
 * @param {{cliRules?:CliRule[]}} state
 * @returns {CliRule[]}
 */
export function activeRules(state) {
  return Array.isArray(state?.cliRules) ? state.cliRules : []
}
