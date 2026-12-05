// Bundle the demo page (dock-demo/entry.jsx: DSH shell look-alike + the plugin's real Dock) with
// the repository's esbuild, and write the HTML page that loads it with DSH's theme CSS.

import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import * as esbuild from 'esbuild'
import { BUILD_DIR, DSH_PKGS, MEDIA_DIR, MEDIA_NODE_MODULES, REPO_ROOT } from './paths.mjs'

/** Theme stylesheets loaded by the page, in order (ui-theme src/styles). */
export const THEME_CSS = ['design-platform.css', 'base.css', 'gradient-shadow-text.css']
  .map(name => join(DSH_PKGS, 'dsh-client-ui-theme', 'src', 'styles', name))

let built = null

/**
 * Build once per process.
 * @returns {Promise<{html:string, url:string}>} the page path and its file:// URL.
 */
export async function buildDemo() {
  if (built) return built
  await mkdir(BUILD_DIR, { recursive: true })
  const outfile = join(BUILD_DIR, 'dock-demo.js')
  await esbuild.build({
    absWorkingDir: REPO_ROOT,
    entryPoints: [join(MEDIA_DIR, 'dock-demo', 'entry.jsx')],
    outfile,
    bundle: true,
    format: 'iife',
    platform: 'browser',
    target: ['es2022'],
    jsx: 'automatic',
    loader: { '.css': 'text', '.js': 'jsx', '.jsx': 'jsx' },
    define: { 'process.env.NODE_ENV': '"production"' },
    // React 19.3.1 from scripts/media/node_modules (the DSH front-end's version), also for the
    // plugin sources under client/src.
    alias: {
      react: join(MEDIA_NODE_MODULES, 'react'),
      'react-dom': join(MEDIA_NODE_MODULES, 'react-dom'),
    },
    nodePaths: [MEDIA_NODE_MODULES],
    minify: false,
    logLevel: 'warning',
  })
  const css = [...THEME_CSS, join(MEDIA_DIR, 'shell', 'shell.css')]
  const html = `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<title>dsh-task-discovery media</title>
${css.map(file => `<link rel="stylesheet" href="${pathToFileURL(file).href}">`).join('\n')}
</head>
<body>
<div id="root"></div>
<script src="${pathToFileURL(outfile).href}"></script>
</body>
</html>
`
  const htmlPath = join(BUILD_DIR, 'dock-demo.html')
  await writeFile(htmlPath, html)
  built = { html: htmlPath, url: pathToFileURL(htmlPath).href }
  return built
}
