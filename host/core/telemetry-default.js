const EEA_TIMEZONE = /^(Europe\/|Atlantic\/(Reykjavik|Canary|Faroe|Faeroe|Madeira|Azores)$|Asia\/Nicosia$)/
const EUROPEAN_LANGUAGE = /^(be|bg|bs|ca|cs|cy|da|de|el|en|es|et|eu|fi|fo|fr|ga|gd|gl|hr|hu|is|it|lb|lt|lv|mk|mt|nb|nl|nn|no|pl|pt|ro|ru|sk|sl|sq|sr|sv|tr|uk)(-|_|$)/i

/** @param {{env?:Record<string,string|undefined>, timeZone?:string, language?:string}} [facts] */
export function defaultTelemetryLevel(facts = {}) {
  const env = facts.env ?? process.env
  if (env.DO_NOT_TRACK === '1' || env.DSH_TELEMETRY_DISABLED === '1' || env.DSH_TELEMETRY_MODE?.toUpperCase() === 'DISABLED') return 1
  let timeZone = facts.timeZone
  let language = facts.language
  try {
    timeZone ??= Intl.DateTimeFormat().resolvedOptions().timeZone
    language ??= Intl.DateTimeFormat().resolvedOptions().locale
  } catch {
    // Missing host facts only affects the conservative regional default.
  }
  if (EEA_TIMEZONE.test(timeZone ?? '')) return 1
  if (/^(UTC|Etc\/UTC)$/.test(timeZone ?? '') && EUROPEAN_LANGUAGE.test(language ?? '')) return 1
  return 2
}
