// Inject the plugin stylesheet while the plugin is active and remove it on unload / HMR.
// The CSS files are bundled as strings by esbuild's text loader.

import { PACKAGE_NAME } from '../constants.js'
import dockCss from './dock.css'
import adminCss from './admin.css'
import sidebarCss from './sidebar.css'

const STYLESHEETS = [dockCss, adminCss, sidebarCss]

export function injectStyles(ctx) {
  ctx.effect(() => {
    const el = document.createElement('style')
    el.setAttribute('data-plugin-css', PACKAGE_NAME)
    el.textContent = STYLESHEETS.join('\n')
    document.head.appendChild(el)
    return () => el.remove()
  }, `${PACKAGE_NAME}: styles`)
}
