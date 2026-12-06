// ru demo copy for the README media (merged by scripts/media/content.js). Fictional.
export default {
  WORKSPACES: { work: 'Работа', thesis: 'Диплом', trip: 'Поездка', home: 'Дом' },
  NEW_PAGE: [
    {
      id: 'demo:review', scope: 'workspace', icon: '📅', channelName: 'Почта · Яндекс Диск · Календарь',
      title: 'Годовой отчёт сдаём в четверг, руководитель в письме просит слайд с бюджетом, а [общий документ](https://example.com/deck) этот слайд ещё пустой',
      prompt: 'Руководитель в письме просит добавить в годовой отчёт слайд с бюджетом на следующий год. Сдавать в четверг, а в общем документе слайд пустой. Посмотри по письму, что должно быть на слайде, и набросай его.',
    },
    {
      id: 'demo:pr128', scope: 'global', icon: 'brand:github', channelName: 'GitHub · Разговоры',
      title: 'Ревьюер уже 2 дня ждёт ответа по [PR #128](https://github.com/acme/web/pull/128), а вопрос про кэш ты разобрал в [разговоре на прошлой неделе](dsh://session/demo-cache)',
      prompt: 'Открой комментарии ревью к PR #128 и набросай ответ на каждый, используя выводы про кэш из нашего разговора на прошлой неделе.',
    },
    {
      id: 'demo:login', scope: 'global', icon: '🐛', channelName: 'Разговоры · Почта · GitHub',
      title: '[Разговор про баг входа](dsh://session/demo) остановился на полпути, а в поддержку только что написали о том же баге ([issue #57](https://github.com/acme/web/issues/57))',
      prompt: 'Продолжи разговор про баг входа: воспроизведи его по шагам из письма клиента и issue #57, проверь, что исправление работает, и набросай клиенту ответ.',
    },
  ],
  ROW_PAGE: [
    {
      id: 'demo:refs', scope: 'workspace', icon: '📧', channelName: 'Почта · Разговоры',
      title: 'Научрук в письме просит ещё два источника для третьей главы, а в [списке литературы](https://example.com/refs) из этого разговора уже есть кандидаты',
      prompt: 'Научный руководитель в письме просит добавить в третью главу ещё два источника. Выбери два лучших из списка литературы, собранного в этом разговоре, объясни почему и напиши абзац для главы.',
    },
    {
      id: 'demo:draft', scope: 'workspace', icon: '⏰', channelName: 'Личный кабинет · Облако',
      title: 'В личном кабинете сказано, что черновик [диплома](https://example.com/thesis) сдать в понедельник, а четвёртая глава ещё черновая',
      prompt: 'В личном кабинете курса сказано, что черновик дипломной работы сдать в понедельник, а четвёртая глава ещё черновая. Перечисли, чего не хватает, и распланируй, как успеть до понедельника.',
    },
    {
      id: 'demo:group', scope: 'global', icon: 'brand:telegram', channelName: 'Telegram-группа · Календарь',
      title: 'Однокурсники в Telegram-группе решили собраться в среду в 15:00, а у тебя в это время семинар',
      prompt: 'Однокурсники в Telegram-группе решили собраться в среду в 15:00, а у меня в это время семинар. Найди в календаре два свободных времени и набросай ответ для группы.',
    },
  ],
  TYPING: { sendInConversation: 'Сделай раздел 3.2 короче и яснее', newPageDraft: 'Че' },
  CURRENT_CONVERSATION: 'Правки третьей главы',
  SIDEBAR: [
    { key: 'work', badge: 1, conversations: ['Черновик отчёта', 'Баг входа', 'Кэш: разбор'] },
    { key: 'thesis', badge: 2, conversations: ['Правки третьей главы', 'Список литературы', 'План защиты'] },
    { key: 'trip', badge: 1, conversations: ['Выходные в Казани'] },
    { key: 'home', badge: 0, conversations: ['Гарантия на технику'] },
  ],
  CONVERSATION_MESSAGES: [
    { role: 'user', text: 'Методы в разделе 3.1 изложены сумбурно. Помоги навести порядок в структуре?' },
    { role: 'assistant', text: 'Попробуй четыре части: вопрос исследования → источники данных → анализ → ограничения. Я переставил текст в таком порядке, убрал два повторных описания выборки и добавил в конце строчку об ограничениях.' },
    { role: 'user', text: 'Отлично, делаем по этой структуре.' },
  ],
  MEDIA_LABELS: { mouse: 'Мышь', touch: 'Касание' },
  CHANNELS: (ago, { MIN, HOUR, DAY }) => [
    {
      id: 'mail', name: 'Почта', icon: 'mail',
      instructions: 'Следи за входящими: письма от преподавателей, руководителя, доставки и счета. Скажи, на что нужен ответ.',
      scripts: [['check-mail.sh', 'Проверяет новые письма каждые 15 минут', { lastRunAt: ago(4 * MIN) }]],
      lastWakeAt: ago(35 * MIN), pendingCount: 2,
    },
    {
      id: 'calendar', name: 'Календарь', icon: 'calendar',
      instructions: 'Читай события на этой неделе и отмечай накладки и ближайшие дела.',
      scripts: [['read-week.sh', 'Читает события на эту неделю', { lastRunAt: ago(12 * MIN) }]],
      lastWakeAt: ago(2 * HOUR), minWakeIntervalMin: 60,
    },
    {
      id: 'docs', name: 'Яндекс Диск', icon: 'file-text',
      instructions: 'Следи за новыми комментариями и упоминаниями меня в документах, к которым у меня есть доступ.',
      scripts: [['doc-comments.sh', 'Ищет новые комментарии и упоминания в общих документах', { lastRunAt: ago(3 * DAY + 2 * HOUR), mode: 'snapshot' }]],
      enabled: false, enabledBy: 'user', lastWakeAt: ago(3 * DAY + 2 * HOUR),
    },
    {
      id: 'github', name: 'GitHub', icon: 'brand:github',
      instructions: 'Сообщай, когда кто-то проверит мои pull request, упомянет меня или сборка проекта упадёт.',
      scripts: [['github-updates.sh', 'Проверяет ревью, упоминания и упавшие сборки каждые 10 минут', { lastRunAt: ago(6 * MIN) }]],
      lastWakeAt: ago(40 * MIN), pendingCount: 1,
    },
    {
      id: 'groupchat', name: 'Telegram-группа', icon: 'brand:telegram',
      instructions: 'Следи за группой однокурсников в Telegram: объявления, что нужно сдать, и сообщения с моим упоминанием.',
      scripts: [
        ['chat-mentions.sh', 'Проверяет сообщения с моим упоминанием каждые 10 минут', { lastRunAt: ago(3 * MIN) }],
        ['chat-notices.sh', 'Собирает объявления и новые файлы', { lastRunAt: ago(9 * MIN), mode: 'snapshot' }],
      ],
      lastWakeAt: ago(18 * MIN),
    },
    {
      id: 'portal', name: 'Личный кабинет', icon: 'book-open',
      instructions: 'Следи за сроками сдачи, оценками и объявлениями курса от научного руководителя.',
      scripts: [['portal-notices.sh', 'Проверяет объявления курса и сроки раз в час', { lastRunAt: ago(25 * MIN), lastError: 'Срок входа истёк, войдите снова' }]],
      failStreak: 1, lastWakeAt: ago(1 * DAY + 3 * HOUR), minWakeIntervalMin: 120,
    },
    {
      id: 'conversation', name: 'Conversations', icon: 'messages-square', builtin: 'conversation',
      lastWakeAt: ago(50 * MIN),
    },
  ],
}
