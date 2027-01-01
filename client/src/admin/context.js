// Values every management section needs, passed once through context.

import { createContext, useContext } from 'react'

/**
 * @typedef {object} AdminEnv
 * @property {(key:string, params?:object) => string} t
 * @property {string} localeId
 * @property {boolean} compatible - Host supports this Client's config fields.
 * @property {number} rev - newest Host rev; sections refetch when it changes.
 * @property {any} Portal - document portal component, or null.
 * @property {(options:object) => Promise<boolean>} confirm
 * @property {(error:any) => string} err - error → readable text.
 * @property {{openSession:(target:string|object)=>Promise<boolean>, refreshDock:()=>void, setPreview:(on:boolean)=>void}} actions
 * @property {boolean} preview - "Preview layout" switch (browser-local).
 */

export const AdminContext = createContext(/** @type {AdminEnv|null} */ (null))

/** @returns {AdminEnv} */
export function useAdmin() {
  const env = useContext(AdminContext)
  if (!env) throw new Error('dsh-task-discovery: admin section rendered outside AdminPage')
  return env
}
