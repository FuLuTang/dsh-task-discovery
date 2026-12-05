// Plural forms for every interface language. DSH's t() has no plural support, so the dictionary
// keeps one key per CLDR category the language needs: `<key>.one`, `.few`, `.many` … next to the
// base (`<key>` or `<key>.other`). The category comes from Intl.PluralRules for the active
// language (DSH keeps <html lang> on it). Pure: covered by test/client-plural.test.js.

/** CLDR plural category of a count in a language ('one', 'few', 'many', 'other', …). */
export function pluralCategory(count, lang = globalThis.document?.documentElement?.lang || 'en') {
  try { return new Intl.PluralRules(lang).select(count) } catch { return count === 1 ? 'one' : 'other' }
}

/**
 * The dictionary key for a count: `<base>.<category>` when the dictionary has it, else `other`.
 * @param {(key:string)=>string} t - returns the key itself when missing (DSH behaviour).
 * @param {string} base
 * @param {number} count
 * @param {string} other - key used for 'other' and for any category the dictionary lacks.
 * @param {string} [lang]
 */
export function pluralPick(t, base, count, other, lang) {
  const category = pluralCategory(count, lang)
  const key = `${base}.${category}`
  return category !== 'other' && t(key) !== key ? key : other
}
