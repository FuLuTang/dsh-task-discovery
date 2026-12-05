// Register the management page into plugins.bundle.config, keyed by the package name.
// The Plugins page declares that keyed slot as a child of its own entry
// (dsh-client-ui-plugin-manager src/client/index.ts), so ctx.slots.inject waits for it.

import { LOCALE_NS, PACKAGE_NAME } from '../constants.js'
import { SafeAdminPage as AdminPage } from './AdminPage.jsx'

export const ADMIN_SLOT = 'plugins.bundle.config'

/**
 * @param {object} ctx - Client plugin context.
 * @param {object} shared - see index.jsx.
 */
export function registerAdmin(ctx, shared) {
  const { store, localeIdSource, previewSource, badgesSource, openSession } = shared
  const actions = Object.freeze({
    openSession,
    refreshDock: () => store.refreshAll(),
    setPreview: value => previewSource.set(value),
    setBadges: value => badgesSource.set(value),
  })
  ctx.slots.inject(ADMIN_SLOT, () => ctx.slots.register({
    name: ADMIN_SLOT,
    key: PACKAGE_NAME,
    locale: LOCALE_NS,
    inject: () => ({
      hooks: { rev: store.revSource, localeId: localeIdSource, preview: previewSource, badges: badgesSource },
      actions,
    }),
  }, AdminPage))
}
