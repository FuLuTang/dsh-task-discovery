// pt demo copy for the README media (merged by scripts/media/content.js). Fictional.
// Brazilian Portuguese: você, TCC, orientador; "plug-in" for plugin; WhatsApp as the local chat tool.
export default {
  WORKSPACES: { work: 'Trabalho', thesis: 'TCC', trip: 'Viagem', home: 'Casa' },
  NEW_PAGE: [
    {
      id: 'demo:review', scope: 'workspace', icon: '📅', channelName: 'E-mail · Docs · Agenda',
      title: 'O relatório anual vence quinta; o chefe pediu um slide de orçamento, que ainda está vazio na [apresentação compartilhada](https://example.com/deck)',
      prompt: 'O chefe pediu por e-mail um slide de orçamento para o relatório anual, que vence quinta e ainda está vazio na apresentação compartilhada. Liste o que esse slide precisa ter, com base no e-mail, e rascunhe.',
      shortTitle: "Slide de orçamento vazio", actionLabel: "Rascunhar o slide",
      detail: "Hoje de manhã seu gestor complementou por e-mail: a revisão anual precisa de um slide com o orçamento do ano que vem, principalmente pessoal e computação, fechado até o fim do expediente de quinta.\n\nNo documento compartilhado o slide ainda está vazio; com esses itens já dá para montar o esboço.",
    },
    {
      id: 'demo:pr128', scope: 'global', icon: 'brand:github', channelName: 'GitHub · Conversas',
      title: 'O revisor espera há 2 dias pelo [PR #128](https://github.com/acme/web/pull/128); você já resolveu a dúvida de cache na [conversa da semana passada](dsh://session/demo-cache)',
      prompt: 'Abra os comentários de revisão do PR #128 e rascunhe uma resposta para cada um, usando o que apurei sobre cache na conversa passada.',
      shortTitle: "PR #128 aguarda resposta", actionLabel: "Rascunhar respostas",
      detail: "Uma revisora perguntou no PR #128 como o cache é invalidado e espera há 2 dias.\n\nVocê já resolveu isso na conversa da semana passada; essas conclusões respondem.",
    },
  ],
  DISCOVERY: {
    title: "A API de login passou para v2 na semana passada, mas o exemplo do README ainda usa a chamada antiga e dá 401",
    shortTitle: "README com exemplo antigo",
    actionLabel: "Atualizar o exemplo",
    detail: "Ao corrigir o bug de login na semana passada, você passou a API de login para v2: o token agora vai num cabeçalho.\n\nO exemplo de instalação do README ainda coloca o token na URL, e copiar e rodar devolve 401.",
    prompt: "Atualize o exemplo de login do README para v2: o token vai num cabeçalho, como nas mudanças da conversa do bug de login. Mostre o diff antes de qualquer commit.",
  },
  ROW_PAGE: [
    {
      id: 'demo:refs', scope: 'workspace', icon: '📧', channelName: 'E-mail · Conversas',
      title: 'Seu orientador pediu por e-mail mais duas fontes no capítulo 3; a [lista de leituras](https://example.com/refs) desta conversa tem candidatas',
      prompt: 'Meu orientador pediu por e-mail mais duas fontes no capítulo 3. Escolha as duas melhores da lista de leituras montada nesta conversa, explique o motivo e escreva o parágrafo a acrescentar.',
      shortTitle: "Cap. 3: faltam duas fontes", actionLabel: "Escolher duas fontes",
      detail: "Seu orientador comentou no e-mail: a seção 3.2 compara pouco os métodos semelhantes dos últimos três anos; sugere acrescentar dois estudos empíricos.\n\nAntes nesta conversa você reuniu 6 fontes candidatas; as duas de 2024 servem e podem entrar direto no texto.",
    },
    {
      id: 'demo:draft', scope: 'workspace', icon: '⏰', channelName: 'Portal do curso · Docs',
      title: 'O portal diz que o TCC vence na próxima segunda, e o [capítulo 4](https://example.com/thesis) ainda é rascunho',
      prompt: 'O portal diz que a versão do meu TCC vence na próxima segunda, e o capítulo 4 ainda é rascunho. Liste o que falta nele e planeje como terminar até lá.',
      shortTitle: "Rascunho na próxima segunda", actionLabel: "Planejar o capítulo 4",
      detail: "O portal do curso diz que o rascunho vence na próxima segunda.\n\nO capítulo 4 ainda está cru; planeje os dias que restam em torno dele.",
    },
  ],
  TYPING: { sendInConversation: 'Deixe a seção 3.2 mais concisa', newPageDraft: 'Qu' },
  CURRENT_CONVERSATION: 'Capítulo 3 revisado',
  SIDEBAR: [
    { key: 'work', badge: 2, conversations: ['Rascunho do relatório', 'Corrigir bug de login', 'Investigação do cache'] },
    { key: 'thesis', badge: 2, conversations: ['Capítulo 3 revisado', 'Leituras e fontes', 'Roteiro da defesa'] },
    { key: 'trip', badge: 1, conversations: ['Fim de semana no Rio'] },
    { key: 'home', badge: 0, conversations: ['Garantias de aparelhos'] },
  ],
  CONVERSATION_MESSAGES: [
    { role: 'user', text: 'A parte de métodos da seção 3.1 ficou dispersa. Pode organizar a estrutura?' },
    { role: 'assistant', text: 'Experimente quatro partes: pergunta de pesquisa → fontes de dados → análise → limitações. Reordenei o texto existente dessa forma, removi duas descrições repetidas da amostra e acrescentei uma linha sobre limitações no final.' },
    { role: 'user', text: 'Ótimo, vamos com essa estrutura.' },
  ],
  MEDIA_LABELS: { mouse: 'Mouse', touch: 'Toque' },
  // 渠道面板：函数，参数 ago(ms) 和 { MIN, HOUR, DAY }
  CHANNELS: (ago, { MIN, HOUR, DAY }) => [
    {
      id: 'mail', name: 'E-mail', icon: 'mail',
      instructions: 'Fique de olho na caixa de entrada do Gmail: e-mails do orientador, do chefe, entregas e contas; diga o que precisa de resposta.',
      scripts: [['check-mail.sh', 'Verifica e-mails novos a cada 15 min', { lastRunAt: ago(4 * MIN) }]],
      lastWakeAt: ago(35 * MIN), pendingCount: 2,
    },
    {
      id: 'calendar', name: 'Agenda', icon: 'calendar',
      instructions: 'Leia a agenda desta semana e avise sobre conflitos e compromissos próximos.',
      scripts: [['read-week.sh', 'Lê a agenda desta semana', { lastRunAt: ago(12 * MIN) }]],
      lastWakeAt: ago(2 * HOUR), minWakeIntervalMin: 60,
    },
    {
      id: 'docs', name: 'Docs na nuvem', icon: 'file-text',
      instructions: 'Acompanhe comentários novos e @menções nos documentos compartilhados comigo.',
      scripts: [['doc-comments.sh', 'Busca comentários e @menções em docs compartilhados', { lastRunAt: ago(22 * MIN), mode: 'snapshot' }]],
      lastWakeAt: ago(1 * HOUR),
    },
    {
      id: 'github', name: 'GitHub', icon: 'brand:github',
      instructions: 'Avise quando alguém revisar meus pull requests, me mencionar ou quando um build do meu projeto falhar.',
      scripts: [['github-updates.sh', 'Verifica revisões, menções e builds com falha a cada 10 min', { lastRunAt: ago(6 * MIN) }]],
      lastWakeAt: ago(40 * MIN), pendingCount: 1,
    },
    {
      id: 'groupchat', name: 'WhatsApp', icon: 'brand:whatsapp',
      instructions: 'Acompanhe os grupos da turma e da família: avisos, o que entregar e mensagens que me citam.',
      scripts: [
        ['chat-mentions.sh', 'Verifica mensagens que me citam a cada 10 min', { lastRunAt: ago(3 * DAY + 2 * HOUR) }],
        ['chat-notices.sh', 'Reúne avisos e arquivos novos compartilhados', { lastRunAt: ago(3 * DAY + 2 * HOUR), mode: 'snapshot' }],
      ],
      enabled: false, enabledBy: 'user', lastWakeAt: ago(3 * DAY + 2 * HOUR),
    },
    {
      id: 'portal', name: 'Portal do curso', icon: 'book-open',
      instructions: 'Acompanhe prazos de entrega, notas e avisos da disciplina do professor.',
      scripts: [['portal-notices.sh', 'Verifica avisos e prazos a cada hora', { lastRunAt: ago(25 * MIN), lastError: 'Sessão expirada, faça login novamente' }]],
      failStreak: 1, lastWakeAt: ago(1 * DAY + 3 * HOUR), minWakeIntervalMin: 120,
    },
    {
      id: 'conversation', name: 'Conversations', icon: 'messages-square', builtin: 'conversation',
      lastWakeAt: ago(50 * MIN),
    },
  ],
}
