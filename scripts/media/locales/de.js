// de demo copy for the README media (merged by scripts/media/content.js). Fictional.
export default {
  WORKSPACES: { work: 'Arbeit', thesis: 'Bachelor', trip: 'Reise', home: 'Zuhause' },
  NEW_PAGE: [
    {
      id: 'demo:review', scope: 'workspace', icon: '📅', channelName: 'E-Mail · Cloud-Dokumente · Kalender',
      title: 'Der Jahresrückblick ist am Donnerstag fällig; der Chef mailt, dass die Budget-Folie im [Teamdokument](https://example.com/deck) noch leer ist',
      prompt: 'Die Mail vom Chef verlangt eine Budget-Folie im Jahresrückblick, der am Donnerstag fällig ist, und im Teamdokument ist sie noch leer. Liste auf, was die Folie laut Mail enthalten muss, und entwirf sie.',
    },
    {
      id: 'demo:pr128', scope: 'global', icon: 'brand:github', channelName: 'GitHub · Gespräche',
      title: 'Eine Reviewerin wartet seit 2 Tagen auf [PR #128](https://github.com/acme/web/pull/128); die Caching-Frage ist im [Gespräch von letzter Woche](dsh://session/demo-cache) geklärt',
      prompt: 'Öffne die Review-Kommentare zu PR #128 und entwirf Antworten mit den Caching-Ergebnissen aus meinem Gespräch von letzter Woche.',
    },
    {
      id: 'demo:login', scope: 'global', icon: '🐛', channelName: 'Gespräche · Jira',
      title: 'Das [Login-Bug-Gespräch](dsh://session/demo) ist mittendrin stehen geblieben, und eine Kundin meldet denselben Fehler ([Issue #57](https://github.com/acme/web/issues/57))',
      prompt: 'Mach mit dem Login-Bug-Gespräch weiter: Reproduziere den Fehler mit den Schritten aus der Kundenmail und Issue #57, bestätige den Fix und entwirf eine Antwort an die Kundin.',
    },
  ],
  ROW_PAGE: [
    {
      id: 'demo:refs', scope: 'workspace', icon: '📧', channelName: 'E-Mail · Gespräche',
      title: 'Dein Betreuer will zwei weitere Quellen für Kapitel 3; in der [Literaturliste](https://example.com/refs) aus diesem Gespräch stehen passende Kandidaten',
      prompt: 'Mein Betreuer will für Kapitel 3 zwei weitere Quellen. Wähle die besten zwei aus der Literaturliste aus diesem Gespräch, begründe sie und schreibe den Absatz für Kapitel 3.',
    },
    {
      id: 'demo:draft', scope: 'workspace', icon: '⏰', channelName: 'Kursportal · Cloud-Dokumente',
      title: 'Kursportal: Entwurf nächsten Montag fällig, Kapitel 4 deiner [Bachelorarbeit](https://example.com/thesis) ist noch grob',
      prompt: 'Das Kursportal sagt, mein Entwurf ist nächsten Montag fällig und Kapitel 4 ist noch grob. Liste auf, was fehlt, und plane, wie ich es bis Montag schaffe.',
    },
    {
      id: 'demo:group', scope: 'global', icon: '💬', channelName: 'Slack · Kalender',
      title: 'Deine Lerngruppe hat im Slack für Mittwoch 15 Uhr gestimmt, aber da hast du ein Seminar',
      prompt: 'Meine Lerngruppe hat im Slack Mittwoch 15 Uhr gewählt, aber da habe ich ein Seminar. Finde zwei freie Zeiten im Kalender und entwirf eine Antwort.',
    },
  ],
  TYPING: { sendInConversation: 'Kapitel 3.2 knapper formulieren', newPageDraft: 'Do' },
  CURRENT_CONVERSATION: 'Kapitel 3 Änderungen',
  SIDEBAR: [
    { key: 'work', badge: 1, conversations: ['Jahresrückblick-Notizen', 'Login-Bug beheben', 'Caching-Analyse'] },
    { key: 'thesis', badge: 2, conversations: ['Kapitel 3 Änderungen', 'Literaturliste', 'Gliederung Verteidigung'] },
    { key: 'trip', badge: 1, conversations: ['Wochenende in Wien'] },
    { key: 'home', badge: 0, conversations: ['Geräte-Garantien'] },
  ],
  CONVERSATION_MESSAGES: [
    { role: 'user', text: 'Der Methodenteil von Abschnitt 3.1 wirkt zerstreut. Kannst du die Struktur aufräumen?' },
    { role: 'assistant', text: 'Versuch vier Teile: Forschungsfrage → Datenquellen → Analyse → Grenzen. Ich habe den bestehenden Text so umgestellt, zwei doppelte Stichprobenbeschreibungen entfernt und am Ende einen Satz zu den Grenzen der Methode ergänzt.' },
    { role: 'user', text: 'Super, dann nehmen wir genau diese Struktur.' },
  ],
  MEDIA_LABELS: { mouse: 'Maus', touch: 'Touch' },
  CHANNELS: (ago, { MIN, HOUR, DAY }) => [
    {
      id: 'mail', name: 'E-Mail', icon: 'mail',
      instructions: 'Beobachte den Posteingang: Mails von Betreuern, Chef, Paketdiensten und Rechnungen; sag mir, was eine Antwort braucht.',
      scripts: [['check-mail.sh', 'Prüft alle 15 Minuten auf neue Mails', { lastRunAt: ago(4 * MIN) }]],
      lastWakeAt: ago(35 * MIN), pendingCount: 2,
    },
    {
      id: 'calendar', name: 'Kalender', icon: 'calendar',
      instructions: 'Lies die Termine dieser Woche und weise auf Überschneidungen und Bevorstehendes hin.',
      scripts: [['read-week.sh', 'Liest die Termine dieser Woche', { lastRunAt: ago(12 * MIN) }]],
      lastWakeAt: ago(2 * HOUR), minWakeIntervalMin: 60,
    },
    {
      id: 'docs', name: 'Cloud-Dokumente', icon: 'file-text',
      instructions: 'Verfolge neue Kommentare und @-Erwähnungen in Dokumenten, die mit mir geteilt wurden.',
      scripts: [['doc-comments.sh', 'Sucht neue Kommentare und @-Erwähnungen in geteilten Dokumenten', { lastRunAt: ago(3 * DAY + 2 * HOUR), mode: 'snapshot' }]],
      enabled: false, enabledBy: 'user', lastWakeAt: ago(3 * DAY + 2 * HOUR),
    },
    {
      id: 'github', name: 'GitHub', icon: 'brand:github',
      instructions: 'Sag mir, wenn jemand meine Pull Requests prüft, mich erwähnt oder ein Build meines Projekts fehlschlägt.',
      scripts: [['github-updates.sh', 'Prüft alle 10 Min. Reviews, @-Erwähnungen und fehlgeschlagene Builds', { lastRunAt: ago(6 * MIN) }]],
      lastWakeAt: ago(40 * MIN), pendingCount: 1,
    },
    {
      id: 'groupchat', name: 'Slack', icon: 'message-circle',
      instructions: 'Beobachte die Slack-Kanäle von Kurs und Lerngruppe: Ankündigungen, Abgaben und Nachrichten, die mich erwähnen.',
      scripts: [
        ['chat-mentions.sh', 'Prüft alle 10 Min. auf Nachrichten mit @-Erwähnung', { lastRunAt: ago(3 * MIN) }],
        ['chat-notices.sh', 'Sammelt Ankündigungen und neu geteilte Dateien', { lastRunAt: ago(9 * MIN), mode: 'snapshot' }],
      ],
      lastWakeAt: ago(18 * MIN),
    },
    {
      id: 'portal', name: 'Kursportal', icon: 'book-open',
      instructions: 'Beobachte Abgabefristen, Noten und Kursmitteilungen von Prof. Weber.',
      scripts: [['portal-notices.sh', 'Prüft Kursmitteilungen und Fristen stündlich', { lastRunAt: ago(25 * MIN), lastError: 'Anmeldung abgelaufen, bitte erneut einloggen' }]],
      failStreak: 1, lastWakeAt: ago(1 * DAY + 3 * HOUR), minWakeIntervalMin: 120,
    },
    {
      id: 'conversation', name: 'Conversations', icon: 'messages-square', builtin: 'conversation',
      lastWakeAt: ago(50 * MIN),
    },
  ],
}
