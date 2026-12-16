// Shared paths for the README media scripts (see ../CONVENTIONS.md).

import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const MEDIA_DIR = join(dirname(fileURLToPath(import.meta.url)), '..')
export const REPO_ROOT = join(MEDIA_DIR, '..', '..')
export const MEDIA_NODE_MODULES = join(MEDIA_DIR, 'node_modules')
export const DOCS_MEDIA = join(REPO_ROOT, 'docs', 'media')
export const TMP_ROOT = process.env.TD_MEDIA_TMP || '/tmp/td-media'
export const BUILD_DIR = join(TMP_ROOT, 'build')
export const KEYFRAME_DIR = join(TMP_ROOT, 'keyframes')
export const FRAMES_DIR = join(TMP_ROOT, 'frames')

/** DSH install root (the package directory of @deepseek-ai/dsh). Override with DSH_ROOT; else
 * the first install found: the 0.3 prefix install, then the older nvm one. */
export const DSH_ROOT = process.env.DSH_ROOT
  || [
    join(homedir(), '.local/dsh-0.3.0-rc.2/lib/node_modules/@deepseek-ai/dsh'),
    join(homedir(), '.nvm/versions/node/v24.22.1/lib/node_modules/@deepseek-ai/dsh'),
  ].find(p => existsSync(join(p, 'package.json')))
  || join(homedir(), '.nvm/versions/node/v24.22.1/lib/node_modules/@deepseek-ai/dsh')
/** Scoped packages inside the DSH install (dsh-client-ui-theme, …). */
export const DSH_PKGS = join(DSH_ROOT, 'node_modules', '@deepseek-ai')

/** Playwright-cached Chromium for this architecture. Override with CHROMIUM. */
export function chromiumPath() {
  if (process.env.CHROMIUM) return process.env.CHROMIUM
  const arch = process.arch === 'arm64' ? 'arm64' : '64'
  const base = join(homedir(), '.cache/ms-playwright')
  const candidates = [
    join(base, 'chromium_headless_shell-1248', `chrome-headless-shell-linux-${arch}`, 'chrome-headless-shell'),
    join(base, 'chromium-1248', `chrome-linux${arch === 'arm64' ? '-arm64' : ''}`, 'chrome'),
    join(base, 'chromium-1248', 'chrome-linux', 'chrome'),
  ]
  const found = candidates.find(p => existsSync(p))
  if (!found) throw new Error(`Chromium not found; set CHROMIUM. Tried:\n  ${candidates.join('\n  ')}`)
  return found
}
