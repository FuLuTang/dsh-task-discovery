// Demo entry for the channel-panel PNG: the real <Channels> section of the management page with
// a fake AdminContext (same fields AdminPage.jsx provides) and a fake GET /channels.
// Language comes from ?lang=zh|en. Bundled by render.mjs; not part of the plugin.

import { createRoot } from 'react-dom/client'
import { AdminContext } from '../../../client/src/admin/context.js'
import { Channels } from '../../../client/src/admin/sections/Channels.jsx'
import { DICTIONARIES } from '../../../client/src/i18n/index.js'
import { NOW, channelsFor } from './data.js'
import { hostIconResponse } from '../host-icons.js'

const lang = new URLSearchParams(location.search).get('lang') === 'en' ? 'en' : 'zh'

// Freeze the clock so "4 minutes ago" etc. never drift.
Date.now = () => NOW

// The admin API goes through fetch(document.baseURI + 'task-discovery/api/…'); answer it here.
const data = channelsFor(lang)
window.fetch = async (input) => {
  const url = new URL(input instanceof Request ? input.url : String(input), document.baseURI)
  const icon = hostIconResponse(url) // colour icons (CONTRACT §12) from assets/*.json
  if (icon) return icon
  if (url.pathname.endsWith('/task-discovery/api/channels')) {
    return new Response(JSON.stringify(data), { status: 200, headers: { 'content-type': 'application/json' } })
  }
  return new Response(JSON.stringify({ error: { code: 'demo', message: 'not in demo' } }), { status: 404 })
}

// Same lookup + {param} interpolation as the DSH locale service (dsh-client-locale translate()).
const dict = DICTIONARIES[lang]
const t = (key, params) => {
  const template = dict[key] ?? key
  if (!params) return template
  return template.replace(/\{(\w+)\}/g, (match, name) => (name in params ? String(params[name]) : match))
}

const env = {
  t,
  localeId: lang,
  rev: 0,
  Portal: null,
  confirm: async () => false,
  err: error => String(error?.message ?? error ?? ''),
  actions: { openSession: async () => false, refreshDock: () => {}, setPreview: () => {} },
  preview: false,
  badges: true,
  problems: [],
  frozen: false,
}

document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en'
createRoot(document.getElementById('root')).render(
  <AdminContext.Provider value={env}>
    <div className="tda-page">
      <Channels defaultOpen reveal={0} />
    </div>
  </AdminContext.Provider>,
)

// Signal readiness once the cards are in.
const ready = () => document.querySelectorAll('.tda-ch-card').length === data.channels.length
const poll = () => (ready() ? (window.__READY__ = true) : requestAnimationFrame(poll))
poll()
