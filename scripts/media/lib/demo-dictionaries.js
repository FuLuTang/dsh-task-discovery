// The plugin's interface dictionaries for the demo pages, in all eight DSH languages: zh / en are
// built into the client (client/src/i18n), de es fr ja pt ru are the Host-served files
// (assets/i18n/<lang>.json). Same preparation as the real client (i18n/index.js registerLocale):
// {app} filled with the language's own product name. Missing keys fall back to English in t().

import { DICTIONARIES, withAppName } from '../../../client/src/i18n/index.js'
import de from '../../../assets/i18n/de.json'
import es from '../../../assets/i18n/es.json'
import fr from '../../../assets/i18n/fr.json'
import ja from '../../../assets/i18n/ja.json'
import pt from '../../../assets/i18n/pt.json'
import ru from '../../../assets/i18n/ru.json'

const prepare = dict => withAppName({ 'app.name': DICTIONARIES.en['app.name'], ...dict })

export const DEMO_DICTIONARIES = Object.freeze({
  ...DICTIONARIES,
  de: prepare(de), es: prepare(es), fr: prepare(fr), ja: prepare(ja), pt: prepare(pt), ru: prepare(ru),
})

export const DEMO_LANGS = Object.freeze(['zh', 'en', 'de', 'es', 'fr', 'ja', 'pt', 'ru'])

/** DSH-style t(): active dictionary, then English, then the key; {name} interpolation. */
export function demoT(lang) {
  const dict = DEMO_DICTIONARIES[lang] ?? DEMO_DICTIONARIES.en
  return (key, params) => {
    const template = dict[key] ?? DEMO_DICTIONARIES.en[key] ?? key
    if (!params) return template
    return template.replace(/\{(\w+)\}/g, (match, name) => (name in params ? String(params[name]) : match))
  }
}
