// fr demo copy for the README media (merged by scripts/media/content.js). Fictional.
export default {
  WORKSPACES: { work: 'Travail', thesis: 'Mémoire', trip: 'Voyage', home: 'Maison' },
  NEW_PAGE: [
    {
      id: 'demo:review', scope: 'workspace', icon: '📅', channelName: 'Mail · Docs cloud · Agenda',
      title: 'Bilan annuel à rendre jeudi : la diapo budget demandée par ta responsable est encore vide dans le [dossier partagé](https://example.com/deck)',
      prompt: 'Ma responsable demande une diapo budget pour mon bilan annuel, à rendre jeudi, encore vide dans le dossier partagé. Liste ce qu\'elle doit contenir d\'après son mail, puis rédige un premier jet.',
    },
    {
      id: 'demo:pr128', scope: 'global', icon: 'brand:github', channelName: 'GitHub · Conversations',
      title: 'Relecture de la [PR #128](https://github.com/acme/web/pull/128) bloquée depuis 2 jours ; tu as réglé le cache dans la [conversation de la semaine dernière](dsh://session/demo-cache)',
      prompt: 'Ouvre les commentaires de la PR #128 et rédige une réponse pour chacun, avec les conclusions sur le cache de la semaine dernière.',
    },
    {
      id: 'demo:login', scope: 'global', icon: '🐛', channelName: 'Conversations · Mail · WhatsApp',
      title: 'La [conversation sur le bug de connexion](dsh://session/demo) s\'est arrêtée, et le même bug est signalé sur WhatsApp ([ticket #57](https://github.com/acme/web/issues/57))',
      prompt: 'Reprends le bug de connexion : reproduis-le avec les étapes du mail du client et du ticket #57, vérifie le correctif, puis rédige une réponse.',
    },
  ],
  ROW_PAGE: [
    {
      id: 'demo:refs', scope: 'workspace', icon: '📧', channelName: 'Mail · Conversations',
      title: 'Ton directeur de mémoire veut deux sources de plus au chapitre 3 ; ta [liste de lectures](https://example.com/refs) en propose',
      prompt: 'Mon directeur de mémoire veut deux sources de plus au chapitre 3. Choisis les deux meilleures dans la liste de lectures, explique pourquoi, et rédige le paragraphe à ajouter.',
    },
    {
      id: 'demo:draft', scope: 'workspace', icon: '⏰', channelName: 'Moodle · Docs cloud',
      title: 'Moodle : brouillon à rendre lundi, le chapitre 4 de ton [mémoire](https://example.com/thesis) est encore brouillon',
      prompt: 'Moodle indique que mon brouillon est à rendre lundi et que le chapitre 4 est encore brouillon. Liste ce qui manque au chapitre 4 et fais un planning jusqu\'à lundi.',
    },
    {
      id: 'demo:group', scope: 'global', icon: '💬', channelName: 'WhatsApp · Agenda',
      title: 'Ton groupe propose mercredi à 15 h sur WhatsApp, mais tu as un séminaire à ce moment-là',
      prompt: 'Mon groupe veut se voir mercredi à 15 h, mais j\'ai un séminaire. Trouve deux créneaux libres dans mon agenda et rédige une réponse pour le groupe.',
    },
  ],
  TYPING: { sendInConversation: 'Raccourcis la section 3.2', newPageDraft: 'Je' },
  CURRENT_CONVERSATION: 'Révisions chapitre 3',
  SIDEBAR: [
    { key: 'work', badge: 1, conversations: ['Plan du bilan annuel', 'Correction bug login', 'Enquête sur le cache'] },
    { key: 'thesis', badge: 2, conversations: ['Révisions chapitre 3', 'Liste de lectures', 'Plan de soutenance'] },
    { key: 'trip', badge: 1, conversations: ['Week-end à Bordeaux'] },
    { key: 'home', badge: 0, conversations: ['Garanties appareils'] },
  ],
  CONVERSATION_MESSAGES: [
    { role: 'user', text: 'La partie méthodes de la section 3.1 est un peu éparpillée. Tu peux réorganiser la structure ?' },
    { role: 'assistant', text: 'Essaie quatre parties : question de recherche → sources des données → analyse → limites. J\'ai réordonné le texte existant dans cet ordre, supprimé deux descriptions d\'échantillon répétées et ajouté une phrase sur les limites à la fin.' },
    { role: 'user', text: 'Super, on garde cette structure.' },
  ],
  MEDIA_LABELS: { mouse: 'Souris', touch: 'Tactile' },
  CHANNELS: (ago, { MIN, HOUR, DAY }) => [
    {
      id: 'mail', name: 'Mail', icon: 'mail',
      instructions: 'Surveille la boîte mail : profs, responsable, livraisons et factures ; dis-moi ce qui demande une réponse.',
      scripts: [['check-mail.sh', 'Vérifie les nouveaux mails toutes les 15 minutes', { lastRunAt: ago(4 * MIN) }]],
      lastWakeAt: ago(35 * MIN), pendingCount: 2,
    },
    {
      id: 'calendar', name: 'Agenda', icon: 'calendar',
      instructions: 'Lis le programme de la semaine et signale les conflits et les rendez-vous proches.',
      scripts: [['read-week.sh', 'Lit les événements de la semaine', { lastRunAt: ago(12 * MIN) }]],
      lastWakeAt: ago(2 * HOUR), minWakeIntervalMin: 60,
    },
    {
      id: 'docs', name: 'Docs cloud', icon: 'file-text',
      instructions: 'Suis les nouveaux commentaires et les @mentions dans les documents partagés avec toi.',
      scripts: [['doc-comments.sh', 'Cherche les nouveaux commentaires dans les docs partagés', { lastRunAt: ago(3 * DAY + 2 * HOUR), mode: 'snapshot' }]],
      enabled: false, enabledBy: 'user', lastWakeAt: ago(3 * DAY + 2 * HOUR),
    },
    {
      id: 'github', name: 'GitHub', icon: 'brand:github',
      instructions: 'Dis-moi quand quelqu\'un relit mes pull requests, me mentionne, ou quand un build échoue.',
      scripts: [['github-updates.sh', 'Relectures, mentions et builds en échec, vérifiés toutes les 10 min', { lastRunAt: ago(6 * MIN) }]],
      lastWakeAt: ago(40 * MIN), pendingCount: 1,
    },
    {
      id: 'groupchat', name: 'WhatsApp', icon: 'brand:whatsapp',
      instructions: 'Surveille les groupes WhatsApp de la promo et des parents : annonces, choses à rendre, messages qui te mentionnent.',
      scripts: [
        ['chat-mentions.sh', 'Vérifie toutes les 10 minutes les messages qui te mentionnent', { lastRunAt: ago(3 * MIN) }],
        ['chat-notices.sh', 'Collecte les annonces et les fichiers partagés', { lastRunAt: ago(9 * MIN), mode: 'snapshot' }],
      ],
      lastWakeAt: ago(18 * MIN),
    },
    {
      id: 'portal', name: 'Moodle', icon: 'book-open',
      instructions: 'Surveille les échéances, les notes et les annonces du prof sur Moodle.',
      scripts: [['portal-notices.sh', 'Vérifie les annonces et échéances du cours toutes les heures', { lastRunAt: ago(25 * MIN), lastError: 'Connexion expirée, veuillez vous reconnecter' }]],
      failStreak: 1, lastWakeAt: ago(1 * DAY + 3 * HOUR), minWakeIntervalMin: 120,
    },
    {
      id: 'conversation', name: 'Conversations', icon: 'messages-square', builtin: 'conversation',
      lastWakeAt: ago(50 * MIN),
    },
  ],
}
