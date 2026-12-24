// es demo copy for the README media (merged by scripts/media/content.js). Fictional.
export default {
  WORKSPACES: { work: 'Trabajo', thesis: 'Tesis', trip: 'Viaje', home: 'Casa' },
  NEW_PAGE: [
    {
      id: 'demo:review', scope: 'workspace', icon: '📅', channelName: 'Correo · Documentos · Calendario',
      title: 'Tu balance anual vence el jueves y tu jefe pide una diapositiva de presupuesto, aún vacía en el [documento compartido](https://example.com/deck)',
      prompt: 'El correo de mi jefe pide una diapositiva de presupuesto para mi balance anual, que vence el jueves y sigue vacía en el documento compartido. Dime qué debe incluir según el correo y redáctala.',
    },
    {
      id: 'demo:pr128', scope: 'global', icon: 'brand:github', channelName: 'GitHub · Conversaciones',
      title: 'Un revisor lleva 2 días esperando en la [PR #128](https://github.com/acme/web/pull/128); la duda de caché ya la resolviste en [la conversación de la semana pasada](dsh://session/demo-cache)',
      prompt: 'Abre los comentarios de la PR #128 y redacta una respuesta a cada uno con las conclusiones sobre caché de la semana pasada.',
    },
    {
      id: 'demo:login', scope: 'global', icon: '🐛', channelName: 'Conversaciones · Correo · GitHub',
      title: 'La [conversación del bug de login](dsh://session/demo) se quedó a medias, y un cliente acaba de escribir a soporte por el mismo error ([incidencia #57](https://github.com/acme/web/issues/57))',
      prompt: 'Continúa la conversación del bug de login: repróduce el error con los pasos del correo del cliente y de la incidencia #57, confirma la corrección y luego redacta la respuesta al cliente.',
    },
  ],
  ROW_PAGE: [
    {
      id: 'demo:refs', scope: 'workspace', icon: '📧', channelName: 'Correo · Conversaciones',
      title: 'Tu tutor escribe que el capítulo 3 necesita dos fuentes más; la [lista de lecturas](https://example.com/refs) que armaste en esta conversación tiene candidatas',
      prompt: 'Mi tutor me escribe que el capítulo 3 necesita dos fuentes más. Elige las dos mejores de la lista de lecturas creada en esta conversación, explica por qué y redacta el párrafo que hay que añadir.',
    },
    {
      id: 'demo:draft', scope: 'workspace', icon: '⏰', channelName: 'Campus virtual · Documentos',
      title: 'El campus virtual indica que el borrador vence el próximo lunes, y el capítulo 4 de tu [tesis](https://example.com/thesis) sigue en borrador',
      prompt: 'El campus virtual dice que mi borrador de tesis vence el próximo lunes y el capítulo 4 sigue en borrador. Enumera lo que le falta al capítulo 4 y planifica cómo terminarlo antes del lunes.',
    },
    {
      id: 'demo:group', scope: 'global', icon: 'brand:whatsapp', channelName: 'WhatsApp · Calendario',
      title: 'Tu grupo de estudio votó por el miércoles a las 15:00 en el grupo de WhatsApp, pero a esa hora tienes seminario',
      prompt: 'Mi grupo de estudio votó quedar el miércoles a las 15:00, pero yo tengo seminario a esa hora. Busca en mi calendario dos horas libres y redacta una respuesta para el grupo.',
    },
  ],
  TYPING: { sendInConversation: 'Hazme el apartado 3.2 más conciso', newPageDraft: 'Ju' },
  CURRENT_CONVERSATION: 'Revisión cap. 3',
  SIDEBAR: [
    { key: 'work', badge: 1, conversations: ['Esquema del balance', 'Arreglo del login', 'Investigación de caché'] },
    { key: 'thesis', badge: 2, conversations: ['Revisión cap. 3', 'Lista de lecturas', 'Guion de la defensa'] },
    { key: 'trip', badge: 1, conversations: ['Finde en Lisboa'] },
    { key: 'home', badge: 0, conversations: ['Garantías del hogar'] },
  ],
  CONVERSATION_MESSAGES: [
    { role: 'user', text: 'El método del apartado 3.1 está muy disperso. ¿Puedes ordenar la estructura?' },
    { role: 'assistant', text: 'Prueba con cuatro partes: pregunta de investigación → fuentes de datos → análisis → limitaciones. Reordené el texto existente así, quité dos descripciones de muestra repetidas y añadí al final una línea sobre limitaciones.' },
    { role: 'user', text: 'Genial, sigamos con esa estructura.' },
  ],
  MEDIA_LABELS: { mouse: 'Ratón', touch: 'Táctil' },
  CHANNELS: (ago, { MIN, HOUR, DAY }) => [
    {
      id: 'mail', name: 'Correo', icon: 'mail',
      instructions: 'Vigila la bandeja de entrada: correos de profesores, de mi jefe, envíos y facturas; dime cuáles necesitan respuesta.',
      scripts: [['check-mail.sh', 'Revisa cada 15 minutos si hay correos nuevos', { lastRunAt: ago(4 * MIN) }]],
      lastWakeAt: ago(35 * MIN), pendingCount: 2,
    },
    {
      id: 'calendar', name: 'Calendario', icon: 'calendar',
      instructions: 'Lee los eventos de esta semana y avisa de solapamientos y citas próximas.',
      scripts: [['read-week.sh', 'Lee los eventos de esta semana', { lastRunAt: ago(12 * MIN) }]],
      lastWakeAt: ago(2 * HOUR), minWakeIntervalMin: 60,
    },
    {
      id: 'docs', name: 'Documentos', icon: 'file-text',
      instructions: 'Sigue los comentarios nuevos y las menciones en los documentos compartidos conmigo.',
      scripts: [['doc-comments.sh', 'Revisa comentarios nuevos y menciones en docs compartidos', { lastRunAt: ago(3 * DAY + 2 * HOUR), mode: 'snapshot' }]],
      enabled: false, enabledBy: 'user', lastWakeAt: ago(3 * DAY + 2 * HOUR),
    },
    {
      id: 'github', name: 'GitHub', icon: 'brand:github',
      instructions: 'Avísame cuando alguien revise mis pull requests, me mencione o falle un build de mi proyecto.',
      scripts: [['github-updates.sh', 'Revisa cada 10 min revisiones, menciones y builds fallidos', { lastRunAt: ago(6 * MIN) }]],
      lastWakeAt: ago(40 * MIN), pendingCount: 1,
    },
    {
      id: 'groupchat', name: 'WhatsApp', icon: 'brand:whatsapp',
      instructions: 'Vigila los grupos de clase y de familia: avisos, cosas que entregar y mensajes en los que me mencionen.',
      scripts: [
        ['chat-mentions.sh', 'Revisa cada 10 min los mensajes donde te mencionan', { lastRunAt: ago(3 * MIN) }],
        ['chat-notices.sh', 'Recoge avisos del grupo y archivos nuevos compartidos', { lastRunAt: ago(9 * MIN), mode: 'snapshot' }],
      ],
      lastWakeAt: ago(18 * MIN),
    },
    {
      id: 'portal', name: 'Campus virtual', icon: 'book-open',
      instructions: 'Vigila los plazos de entrega, las notas y los avisos del profesor Bob.',
      scripts: [['portal-notices.sh', 'Revisa avisos y fechas de entrega cada hora', { lastRunAt: ago(25 * MIN), lastError: 'La sesión ha caducado; vuelve a iniciar sesión' }]],
      failStreak: 1, lastWakeAt: ago(1 * DAY + 3 * HOUR), minWakeIntervalMin: 120,
    },
    {
      id: 'conversation', name: 'Conversations', icon: 'messages-square', builtin: 'conversation',
      lastWakeAt: ago(50 * MIN),
    },
  ],
}
