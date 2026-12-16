// es demo copy for the README media (merged by scripts/media/content.js). Fictional.
export default {
  WORKSPACES: { work: 'Trabajo', thesis: 'Tesis', trip: 'Viaje', home: 'Casa' },
  NEW_PAGE: [
    {
      id: 'demo:review', scope: 'workspace', icon: '📅', channelName: 'Correo · Documentos · Calendario',
      title: 'Tu balance anual vence el jueves y tu jefe pide una diapositiva de presupuesto, aún vacía en el [documento compartido](https://example.com/deck)',
      prompt: 'El correo de mi jefe pide una diapositiva de presupuesto para mi balance anual, que vence el jueves y sigue vacía en el documento compartido. Dime qué debe incluir según el correo y redáctala.',
      shortTitle: "Falta el presupuesto", actionLabel: "Redactar la diapositiva",
      detail: "Esta mañana tu jefe añadió por correo: el resumen anual necesita una diapositiva con el presupuesto del año que viene, sobre todo personal y cómputo, cerrada el jueves antes de salir.\n\nEn el documento compartido sigue vacía; con esos puntos ya se puede sacar un esquema.",
    },
    {
      id: 'demo:pr128', scope: 'global', icon: 'brand:github', channelName: 'GitHub · Conversaciones',
      title: 'Un revisor lleva 2 días esperando en la [PR #128](https://github.com/acme/web/pull/128); la duda de caché ya la resolviste en [la conversación de la semana pasada](dsh://session/demo-cache)',
      prompt: 'Abre los comentarios de la PR #128 y redacta una respuesta a cada uno con las conclusiones sobre caché de la semana pasada.',
      shortTitle: "PR #128 espera respuesta", actionLabel: "Redactar respuestas",
      detail: "Una revisora preguntó en el PR #128 cómo se invalida la caché y lleva 2 días esperando.\n\nYa lo resolviste en la conversación de la semana pasada; esas conclusiones responden la pregunta.",
    },
  ],
  DISCOVERY: {
    title: "La API de login pasó a v2 la semana pasada, pero el ejemplo del README sigue con la llamada antigua y devuelve 401",
    shortTitle: "README con ejemplo antiguo",
    actionLabel: "Actualizar el ejemplo",
    detail: "Al arreglar el bug de login la semana pasada, pasaste la API de login a v2: el token ahora va en una cabecera.\n\nEl ejemplo de instalación del README todavía pone el token en la URL, así que copiarlo y ejecutarlo devuelve un 401.",
    prompt: "Actualiza el ejemplo de login del README a v2: el token va en una cabecera, como en los cambios de la conversación del bug de login. Enséñame el diff antes de hacer commit.",
  },
  ROW_PAGE: [
    {
      id: 'demo:refs', scope: 'workspace', icon: '📧', channelName: 'Correo · Conversaciones',
      title: 'Tu tutor escribe que el capítulo 3 necesita dos fuentes más; la [lista de lecturas](https://example.com/refs) que armaste en esta conversación tiene candidatas',
      prompt: 'Mi tutor me escribe que el capítulo 3 necesita dos fuentes más. Elige las dos mejores de la lista de lecturas creada en esta conversación, explica por qué y redacta el párrafo que hay que añadir.',
      shortTitle: "Faltan dos fuentes (cap. 3)", actionLabel: "Elegir dos fuentes",
      detail: "Tu director comenta en el correo: la sección 3.2 compara poco los métodos similares de los últimos tres años; propone añadir dos estudios empíricos.\n\nAntes en esta conversación reuniste 6 fuentes candidatas; las dos de 2024 encajan y pueden ir directamente al texto.",
    },
    {
      id: 'demo:draft', scope: 'workspace', icon: '⏰', channelName: 'Campus virtual · Documentos',
      title: 'El campus virtual indica que el borrador vence el próximo lunes, y el capítulo 4 de tu [tesis](https://example.com/thesis) sigue en borrador',
      prompt: 'El campus virtual dice que mi borrador de tesis vence el próximo lunes y el capítulo 4 sigue en borrador. Enumera lo que le falta al capítulo 4 y planifica cómo terminarlo antes del lunes.',
      shortTitle: "Borrador el próximo lunes", actionLabel: "Planificar el capítulo 4",
      detail: "El campus virtual dice que el borrador se entrega el próximo lunes.\n\nEl capítulo 4 sigue en bruto; organiza los días que quedan en torno a él.",
    },
  ],
  TYPING: { sendInConversation: 'Hazme el apartado 3.2 más conciso', newPageDraft: 'Ju' },
  CURRENT_CONVERSATION: 'Revisión cap. 3',
  SIDEBAR: [
    { key: 'work', badge: 2, conversations: ['Esquema del balance', 'Arreglo del login', 'Investigación de caché'] },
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
      scripts: [['doc-comments.sh', 'Revisa comentarios nuevos y menciones en docs compartidos', { lastRunAt: ago(22 * MIN), mode: 'snapshot' }]],
      lastWakeAt: ago(1 * HOUR),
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
        ['chat-mentions.sh', 'Revisa cada 10 min los mensajes donde te mencionan', { lastRunAt: ago(3 * DAY + 2 * HOUR) }],
        ['chat-notices.sh', 'Recoge avisos del grupo y archivos nuevos compartidos', { lastRunAt: ago(3 * DAY + 2 * HOUR), mode: 'snapshot' }],
      ],
      enabled: false, enabledBy: 'user', lastWakeAt: ago(3 * DAY + 2 * HOUR),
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
