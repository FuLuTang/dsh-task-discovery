// Extra interface languages (de, es, fr, ja, pt, ru; CONTRACT §15). zh and en ship in client.js;
// the others are fetched from the Host when the interface is in that language (at start or on a
// switch), cached in memory and localStorage under the file's version, and registered with the
// DSH locale service. Until then, or if the fetch fails, DSH falls back key by key to English.

import { REMOTE_I18N } from './remote-versions.generated.js'

/**
 * @param {{locale:{register:Function, getSnapshot:Function, subscribe:Function}, ns:string,
 *   load:(lang:string, version:string)=>Promise<object|null>, storage?:Storage|null,
 *   versions?:Record<string,string>, prepare?:(dict:object)=>object}} deps
 * @returns {{ensure:(lang:string)=>Promise<boolean>, dispose:()=>void}}
 */
export function createRemoteLocales({ locale, ns, load, storage = null, versions = REMOTE_I18N, prepare = d => d }) {
  const done = new Map() // lang → Promise<boolean>
  const disposers = []
  let disposed = false
  const register = (lang, dict) => {
    if (disposed) return false
    disposers.push(locale.register(ns, lang, prepare(dict)))
    return true
  }
  const ensure = (lang) => {
    const version = versions[lang]
    if (!version) return Promise.resolve(false)
    if (done.has(lang)) return done.get(lang)
    const slot = `td-i18n:${lang}:${version}`
    let cached = null
    try { cached = JSON.parse(storage?.getItem(slot) ?? 'null') } catch {}
    const job = cached && typeof cached === 'object'
      ? Promise.resolve(register(lang, cached))
      : load(lang, version).then((dict) => {
        if (!dict || typeof dict !== 'object') return false
        try { storage?.setItem(slot, JSON.stringify(dict)) } catch {}
        return register(lang, dict)
      }, () => false)
    // A failure may be retried on the next switch to this language.
    done.set(lang, job.then((ok) => { if (!ok) done.delete(lang); return ok }))
    return done.get(lang)
  }
  const unsubscribe = locale.subscribe(() => { void ensure(locale.getSnapshot().active) })
  void ensure(locale.getSnapshot().active)
  return {
    ensure,
    dispose() {
      disposed = true
      unsubscribe?.()
      for (const d of disposers.splice(0)) d()
    },
  }
}
