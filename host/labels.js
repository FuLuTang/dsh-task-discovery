// Short user-facing texts the Host writes itself (conversation titles, notice
// summaries, the disabled-channel notice), in the eight output languages.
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
 * @property {string} channelDisabled notice summary: a disabled channel
 * @property {(name:string)=>string} channelDisabledText the notice text in a disabled channel's conversation
 */

/** @type {Readonly<Record<Lang, Labels>>} */
export const LABELS = Object.freeze({
  zh: {
    workspace: '任务发现&推荐',
    mainTitle: '主对话',
    channelPrefix: '渠道',
    reportOne: (name) => `渠道「${name}」汇报`,
    reportMany: (n) => `${n} 个渠道汇报`,
    channelDisabled: '渠道已停用',
    channelDisabledText: (name) => `[task-discovery] 渠道「${name}」已停用，不会运行。请在插件管理页重新启用后再发消息。`,
  },
  en: {
    workspace: 'Task Discovery & Suggestions',
    mainTitle: 'Main conversation',
    channelPrefix: 'Channel',
    reportOne: (name) => `Channel "${name}" report`,
    reportMany: (n) => `Reports from ${n} channels`,
    channelDisabled: 'Channel disabled',
    channelDisabledText: (name) => `[task-discovery] The channel "${name}" is disabled and does not run. Switch it on in the plugin's admin page first.`,
  },
  de: {
    workspace: 'Aufgabensuche & Vorschläge',
    mainTitle: 'Hauptgespräch',
    channelPrefix: 'Kanal',
    reportOne: (name) => `Bericht von Kanal „${name}“`,
    reportMany: (n) => `Berichte von ${n} Kanälen`,
    channelDisabled: 'Kanal deaktiviert',
    channelDisabledText: (name) => `[task-discovery] Der Kanal „${name}“ ist deaktiviert und läuft nicht. Aktivieren Sie ihn zuerst auf der Verwaltungsseite des Plugins.`,
  },
  es: {
    workspace: 'Búsqueda de tareas y sugerencias',
    mainTitle: 'Conversación principal',
    channelPrefix: 'Canal',
    reportOne: (name) => `Informe del canal «${name}»`,
    reportMany: (n) => `Informes de ${n} canales`,
    channelDisabled: 'Canal desactivado',
    channelDisabledText: (name) => `[task-discovery] El canal «${name}» está desactivado y no se ejecuta. Actívalo primero en la página de administración del complemento.`,
  },
  fr: {
    workspace: 'Découverte de tâches & suggestions',
    mainTitle: 'Conversation principale',
    channelPrefix: 'Canal',
    reportOne: (name) => `Rapport du canal « ${name} »`,
    reportMany: (n) => `Rapports de ${n} canaux`,
    channelDisabled: 'Canal désactivé',
    channelDisabledText: (name) => `[task-discovery] Le canal « ${name} » est désactivé et ne s'exécute pas. Réactivez-le d'abord dans la page d'administration du plugin.`,
  },
  ja: {
    workspace: 'タスクの発見と提案',
    mainTitle: 'メインの会話',
    channelPrefix: 'チャンネル',
    reportOne: (name) => `チャンネル「${name}」の報告`,
    reportMany: (n) => `${n} 件のチャンネルの報告`,
    channelDisabled: 'チャンネル無効',
    channelDisabledText: (name) => `[task-discovery] チャンネル「${name}」は無効なため実行されません。先にプラグインの管理ページで有効にしてください。`,
  },
  pt: {
    workspace: 'Descoberta de tarefas e sugestões',
    mainTitle: 'Conversa principal',
    channelPrefix: 'Canal',
    reportOne: (name) => `Relatório do canal "${name}"`,
    reportMany: (n) => `Relatórios de ${n} canais`,
    channelDisabled: 'Canal desativado',
    channelDisabledText: (name) => `[task-discovery] O canal "${name}" está desativado e não é executado. Ative-o primeiro na página de administração do plug-in.`,
  },
  ru: {
    workspace: 'Поиск задач и подсказки',
    mainTitle: 'Основной разговор',
    channelPrefix: 'Канал',
    reportOne: (name) => `Отчёт канала «${name}»`,
    reportMany: (n) => `Отчёты ${n} каналов`,
    channelDisabled: 'Канал отключён',
    channelDisabledText: (name) => `[task-discovery] Канал «${name}» отключён и не запускается. Сначала включите его на странице управления плагином.`,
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
