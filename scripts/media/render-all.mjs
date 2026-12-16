#!/usr/bin/env node
// Every README GIF (and the channel panel) in one go, several renders in parallel, on any OS
// (used on the Windows desktop when the Mac is out of reach; render-remote.sh does the same on
// macOS). Each (GIF, language) job is its own process with its own temp dir; key frames are then
// gathered into $TD_MEDIA_TMP/keyframes/<name>/ (default /tmp/td-media).
//
//   node scripts/media/render-all.mjs [gif1,gif2,quiet,channels] [zh,en,…|all]
//   MEDIA_PAR=6 (jobs at a time, default: CPUs / 3, at least 1)
//
// Env for the jobs is passed through (CHROMIUM, DSH_ROOT, MEDIA_FONT_DIR, MEDIA_GIFSICLE, …).

import { spawn } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import { join } from 'node:path'
import { MEDIA_DIR, TMP_ROOT } from './lib/paths.mjs'

const ALL_LANGS = ['zh', 'en', 'de', 'es', 'fr', 'ja', 'pt', 'ru']
const ALL_KINDS = ['gif1', 'gif2', 'quiet', 'channels']
const kinds = (process.argv[2] && process.argv[2] !== 'all' ? process.argv[2].split(',') : ALL_KINDS)
const langs = (process.argv[3] && process.argv[3] !== 'all' ? process.argv[3].split(',') : ALL_LANGS)
for (const k of kinds) if (!ALL_KINDS.includes(k)) throw new Error(`unknown kind ${k}`)
for (const l of langs) if (!ALL_LANGS.includes(l)) throw new Error(`unknown language ${l}`)
const PAR = Number(process.env.MEDIA_PAR || Math.max(1, Math.floor(availableParallelism() / 3)))

const jobsDir = join(TMP_ROOT, 'jobs')
rmSync(jobsDir, { recursive: true, force: true })
mkdirSync(jobsDir, { recursive: true })

const jobs = []
for (const lang of langs) {
  for (const kind of kinds.filter(k => k !== 'channels')) {
    const script = kind === 'quiet' ? [join(MEDIA_DIR, 'quiet', 'render.mjs'), lang] : [join(MEDIA_DIR, 'render.mjs'), kind, lang]
    jobs.push({ id: `${kind}-${lang}`, args: script })
  }
}
// The channel panel is one quick process for all languages.
if (kinds.includes('channels')) jobs.push({ id: 'channels', args: [join(MEDIA_DIR, 'channels', 'render.mjs'), langs.join(',')] })

const results = []
let next = 0
async function worker() {
  while (next < jobs.length) {
    const job = jobs[next++]
    const tmp = join(jobsDir, job.id)
    mkdirSync(tmp, { recursive: true })
    const started = Date.now()
    const log = []
    const code = await new Promise((resolve) => {
      const child = spawn(process.execPath, job.args, { env: { ...process.env, TD_MEDIA_TMP: tmp }, stdio: ['ignore', 'pipe', 'pipe'] })
      child.stdout.on('data', d => log.push(String(d)))
      child.stderr.on('data', d => log.push(String(d)))
      child.on('close', resolve)
    })
    writeFileSync(`${tmp}.log`, log.join(''))
    const line = `${code === 0 ? 'ok  ' : 'FAIL'} ${job.id} (${((Date.now() - started) / 1000).toFixed(0)} s)`
    console.log(`${line}\n${log.join('').split('\n').filter(l => l && !l.startsWith('  /')).map(l => `     ${l}`).join('\n')}`)
    results.push({ job, code })
  }
}
await Promise.all(Array.from({ length: Math.min(PAR, jobs.length) }, worker))

const keyframes = join(TMP_ROOT, 'keyframes')
mkdirSync(keyframes, { recursive: true })
for (const { job } of results) {
  const dir = join(jobsDir, job.id, 'keyframes')
  if (existsSync(dir)) cpSync(dir, keyframes, { recursive: true })
}
const failed = results.filter(r => r.code !== 0)
console.log(failed.length ? `${failed.length} job(s) failed: ${failed.map(r => r.job.id).join(', ')}` : `all ${results.length} jobs done; key frames in ${keyframes}`)
process.exit(failed.length ? 1 : 0)
