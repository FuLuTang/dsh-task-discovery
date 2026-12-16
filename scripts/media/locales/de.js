// de demo copy for the README media (merged by scripts/media/content.js). Fictional.
export default {
  WORKSPACES: { work: 'Arbeit', thesis: 'Bachelor', trip: 'Reise', home: 'Zuhause' },
  NEW_PAGE: [
    {
      id: 'demo:review', scope: 'workspace', icon: '📅', channelName: 'E-Mail · Cloud-Dokumente · Kalender',
      title: 'Der Jahresrückblick ist am Donnerstag fällig; der Chef mailt, dass die Budget-Folie im [Teamdokument](https://example.com/deck) noch leer ist',
      prompt: 'Die Mail vom Chef verlangt eine Budget-Folie im Jahresrückblick, der am Donnerstag fällig ist, und im Teamdokument ist sie noch leer. Liste auf, was die Folie laut Mail enthalten muss, und entwirf sie.',
      shortTitle: "Budget-Folie noch leer", actionLabel: "Budget-Folie entwerfen",
      detail: "Der Chef hat heute Morgen per Mail nachgelegt: Der Jahresrückblick braucht eine Folie zum Budget fürs nächste Jahr, vor allem Personal- und Rechenkosten, fertig bis Donnerstag Feierabend.\n\nIm Teamdokument ist die Folie noch leer; mit diesen Punkten lässt sich gleich eine Gliederung anlegen.",
    },
    {
      id: 'demo:pr128', scope: 'global', icon: 'brand:github', channelName: 'GitHub · Gespräche',
      title: 'Eine Reviewerin wartet seit 2 Tagen auf [PR #128](https://github.com/acme/web/pull/128); die Caching-Frage ist im [Gespräch von letzter Woche](dsh://session/demo-cache) geklärt',
      prompt: 'Öffne die Review-Kommentare zu PR #128 und entwirf Antworten mit den Caching-Ergebnissen aus meinem Gespräch von letzter Woche.',
      shortTitle: "PR #128 wartet auf dich", actionLabel: "Antworten entwerfen",
      detail: "Eine Reviewerin fragt in PR #128, wie der Cache invalidiert wird, und wartet seit 2 Tagen.\n\nIm Gespräch von letzter Woche hast du das schon geklärt; die Ergebnisse beantworten die Frage.",
    },
  ],
  DISCOVERY: {
    title: "Die Login-API ist letzte Woche auf v2 umgestiegen, das README-Beispiel nutzt noch den alten Aufruf und liefert 401",
    shortTitle: "README-Beispiel noch alt",
    actionLabel: "Beispiel aktualisieren",
    detail: "Beim Beheben des Login-Bugs letzte Woche hast du die Login-API auf v2 umgestellt: Das Token steht jetzt im Request-Header.\n\nDas Einrichtungsbeispiel im README hängt das Token noch an die URL; wer es kopiert und ausführt, bekommt 401.",
    prompt: "Stelle das Login-Beispiel im README auf v2 um: Token im Request-Header, wie im Login-Bug-Gespräch geändert. Zeig mir den Diff, bevor du etwas committest.",
  },
  ROW_PAGE: [
    {
      id: 'demo:refs', scope: 'workspace', icon: '📧', channelName: 'E-Mail · Gespräche',
      title: 'Dein Betreuer will zwei weitere Quellen für Kapitel 3; in der [Literaturliste](https://example.com/refs) aus diesem Gespräch stehen passende Kandidaten',
      prompt: 'Mein Betreuer will für Kapitel 3 zwei weitere Quellen. Wähle die besten zwei aus der Literaturliste aus diesem Gespräch, begründe sie und schreibe den Absatz für Kapitel 3.',
      shortTitle: "Kapitel 3: zwei Quellen fehlen", actionLabel: "Zwei Quellen wählen",
      detail: "Dein Betreuer merkt in der Mail an: Abschnitt 3.2 vergleicht ähnliche Methoden der letzten drei Jahre zu knapp; zwei empirische Studien sollen dazu.\n\nWeiter oben in diesem Gespräch hast du 6 Kandidaten gesammelt; die beiden von 2024 passen und können direkt in den Text.",
    },
    {
      id: 'demo:draft', scope: 'workspace', icon: '⏰', channelName: 'Kursportal · Cloud-Dokumente',
      title: 'Kursportal: Entwurf nächsten Montag fällig, Kapitel 4 deiner [Bachelorarbeit](https://example.com/thesis) ist noch grob',
      prompt: 'Das Kursportal sagt, mein Entwurf ist nächsten Montag fällig und Kapitel 4 ist noch grob. Liste auf, was fehlt, und plane, wie ich es bis Montag schaffe.',
      shortTitle: "Entwurf am Montag fällig", actionLabel: "Kapitel 4 planen",
      detail: "Laut Kursportal ist dein Entwurf nächsten Montag fällig.\n\nKapitel 4 ist noch grob; plane die verbleibenden Tage darum herum.",
    },
  ],
  TYPING: { sendInConversation: 'Kapitel 3.2 knapper formulieren', newPageDraft: 'Do' },
  CURRENT_CONVERSATION: 'Kapitel 3 Änderungen',
  SIDEBAR: [
    { key: 'work', badge: 2, conversations: ['Jahresrückblick-Notizen', 'Login-Bug beheben', 'Caching-Analyse'] },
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
      scripts: [['doc-comments.sh', 'Sucht neue Kommentare und @-Erwähnungen in geteilten Dokumenten', { lastRunAt: ago(22 * MIN), mode: 'snapshot' }]],
      lastWakeAt: ago(1 * HOUR),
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
        ['chat-mentions.sh', 'Prüft alle 10 Min. auf Nachrichten mit @-Erwähnung', { lastRunAt: ago(3 * DAY + 2 * HOUR) }],
        ['chat-notices.sh', 'Sammelt Ankündigungen und neu geteilte Dateien', { lastRunAt: ago(3 * DAY + 2 * HOUR), mode: 'snapshot' }],
      ],
      enabled: false, enabledBy: 'user', lastWakeAt: ago(3 * DAY + 2 * HOUR),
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
