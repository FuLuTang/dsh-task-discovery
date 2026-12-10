// Short user-facing texts the Host writes itself (conversation titles, notice
// summaries), in the eight output languages.
// Looked up by the resolved output language; unknown languages use English.
// Same words as the interface dictionaries (client/src/i18n, assets/i18n): the workspace is
// called by the product name (app.name), the main conversation by main.title; formal address
// where DSH uses it (de Sie, fr vous); es "complemento", pt "plug-in" as in DSH.

/** @typedef {'zh'|'en'|'de'|'es'|'fr'|'ja'|'pt'|'ru'} Lang */

/**
 * @typedef {object} Labels
 * @property {string} workspace name of the plugin's own workspace
 * @property {string} mainTitle title of the main conversation
 * @property {string} channelPrefix title prefix of a channel conversation ("<prefix> · <name>")
 * @property {(name:string)=>string} reportOne notice summary: one channel's report
 * @property {(n:number)=>string} reportMany notice summary: reports from n channels
 */

/** @type {Readonly<Record<Lang, Labels>>} */
export const LABELS = Object.freeze({
  zh: {
    workspace: '任务发现&推荐',
    mainTitle: '主对话',
    channelPrefix: '渠道',
    reportOne: (name) => `渠道「${name}」汇报`,
    reportMany: (n) => `${n} 个渠道汇报`,
  },
  en: {
    workspace: 'Task Discovery & Suggestions',
    mainTitle: 'Main conversation',
    channelPrefix: 'Channel',
    reportOne: (name) => `Channel "${name}" report`,
    reportMany: (n) => `Reports from ${n} channels`,
  },
  de: {
    workspace: 'Aufgabensuche & Vorschläge',
    mainTitle: 'Hauptgespräch',
    channelPrefix: 'Kanal',
    reportOne: (name) => `Bericht von Kanal „${name}“`,
    reportMany: (n) => `Berichte von ${n} Kanälen`,
  },
  es: {
    workspace: 'Búsqueda de tareas y sugerencias',
    mainTitle: 'Conversación principal',
    channelPrefix: 'Canal',
    reportOne: (name) => `Informe del canal «${name}»`,
    reportMany: (n) => `Informes de ${n} canales`,
  },
  fr: {
    workspace: 'Découverte de tâches & suggestions',
    mainTitle: 'Conversation principale',
    channelPrefix: 'Canal',
    reportOne: (name) => `Rapport du canal « ${name} »`,
    reportMany: (n) => `Rapports de ${n} canaux`,
  },
  ja: {
    workspace: 'タスクの発見と提案',
    mainTitle: 'メインの会話',
    channelPrefix: 'チャンネル',
    reportOne: (name) => `チャンネル「${name}」の報告`,
    reportMany: (n) => `${n} 件のチャンネルの報告`,
  },
  pt: {
    workspace: 'Descoberta de tarefas e sugestões',
    mainTitle: 'Conversa principal',
    channelPrefix: 'Canal',
    reportOne: (name) => `Relatório do canal "${name}"`,
    reportMany: (n) => `Relatórios de ${n} canais`,
  },
  ru: {
    workspace: 'Поиск задач и подсказки',
    mainTitle: 'Основной разговор',
    channelPrefix: 'Канал',
    reportOne: (name) => `Отчёт канала «${name}»`,
    reportMany: (n) => `Отчёты ${n} каналов`,
  },
})

/**
 * Labels for an output language (English for anything else).
 * @param {string} lang
 * @returns {Labels}
 */
export function labels(lang) {
  return /** @type {any} */ (LABELS)[lang] ?? LABELS.en
}
