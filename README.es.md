# Búsqueda de tareas y sugerencias (complemento de DeepSeek Harness)

[English](README.md) · [中文](README.zh.md) · [Deutsch](README.de.md) · **Español** · [Français](README.fr.md) · [日本語](README.ja.md) · [Português](README.pt.md) · [Русский](README.ru.md)

---
<br>

## Un plugin proactivo

Inspirado en una ventaja de ChatGPT Plus/Pro: **sugerencias personalizadas en la página de inicio** (Personalized Homepage Suggestions).

El plugin busca todos los canales que hay dentro de DSH y en este equipo de los que pueda sacar información, los lee (solo lectura) y los vigila para encontrar el trabajo que todavía no has visto.

## Cómo se ve

<div style="border: 1px solid #777777; border-radius: 20px; padding: 10px;margin:20px 0; text-align: center;">
  
  <img src="docs/media/suggestions-new-es.gif" alt="Página de nueva conversación: al pasar el ratón sobre una sugerencia aparece su tarjeta de detalles (prompt completo, origen, fecha de comprobación y un 👎 para «no me interesa»); un clic rellena el prompt sin enviarlo, y al borrar el texto vuelven las sugerencias. Los enlaces muestran adónde llevan, y el icono de color o el logotipo del servicio indica qué tipo de cosa es." style="display: block; margin: 0 auto; max-width: 100%;border-radius: 10px;">
  
  <div style="margin-top: 10px;">En la página de inicio: las 3 cosas más importantes para el espacio de trabajo actual.<br>Si ese espacio tiene pocas propias, se completan con sugerencias globales.</div>
</div>
<div style="border: 1px solid #777777; border-radius: 20px; padding: 10px;margin:20px 0; text-align: center;">
  
  <img src="docs/media/suggestions-row-es.gif" alt="Conversación existente: una sugerencia se expande, con su tarjeta de detalles, la pista «Omitir» sobre la × y un clic que rellena el prompt" style="display: block; margin: 0 auto; max-width: 100%;border-radius: 10px;">
  
  <div style="margin-top: 10px;">En una conversación existente, las sugerencias van justo encima del cuadro de redacción.</div>
</div>
<div style="border: 1px solid #777777; border-radius: 20px; padding: 10px;margin:20px 0; text-align: center;">
  
  <img src="docs/media/suggestions-quiet-es.gif" alt="Las sugerencias se pliegan en cuanto escribes o envías, y vuelven en la página de nueva conversación o al cambiar de conversación" style="display: block; margin: 0 auto; max-width: 100%;border-radius: 10px;">
  
  <div style="margin-top: 10px;">Cuando te pones a trabajar, se hacen a un lado.</div>
</div>

## Cualquier canal

Un canal puede ser cualquier cosa desde la que este equipo pueda obtener información: un plugin de correo, tu calendario, un disco en la nube, GitHub CLI, WhatsApp, Jira, otro servidor MCP… Al arrancar, el agente intenta encontrar los canales por su cuenta.
Si se le ha escapado alguno, o quieres añadir otro, díselo a la **Conversación principal** del espacio de trabajo del plugin (`Búsqueda de tareas y sugerencias`) en la barra lateral.

<div style="border: 1px solid #777777; border-radius: 20px; padding: 10px;margin:20px 0; text-align: center;">
  
  <img src="docs/media/channels-es.png" alt="El panel de canales de la página del plugin: Correo, Calendario, Documentos, GitHub, WhatsApp, Campus virtual y el canal integrado Conversaciones, una tarjeta para cada uno" style="display: block; margin: 0 auto; max-width: 100%;border-radius: 10px;">
  
  <div style="margin-top: 10px;">El panel de canales de la página del plugin: una tarjeta por canal, que muestra el resultado de su última comprobación.<br>Puedes activarlo o desactivarlo, editarlo o pedir que compruebe ya.</div>
</div>

## Cómo funciona

```mermaid
flowchart BT
  M--> |elabora| U["💡<br>Sugerencias<br>encima del cuadro de redacción"]
  CH <--> M(("Conversación principal"))
  subgraph CH["<center>-- Canales --<br>DSH y los conectores y herramientas de este equipo</center>"]
    direction TD
    A["📧 Plugin de correo"]
    B["📅 Calendario"]
    C["☁️ Disco en la nube"]
    D[":octocat: GitHub CLI"]
    E["💬 WhatsApp"]
    G["🔌 Otros servidores MCP"]
    F["…y más"]
  end
```

Un **canal** es un lugar que el plugin vigila por ti. Cada canal tiene un script de comprobación que se ejecuta según un horario, sin usar ningún modelo; solo cuando detecta un cambio despierta al agente del canal (que usa un modelo barato) para que lo lea e informe a la conversación principal de lo que importa.

La **conversación principal** conecta los canales. Lleva la cuenta de tus proyectos, planes y plazos, elige las pocas cosas que más merece la pena hacer y las pone encima del cuadro de redacción, dando prioridad a lo que aparece en varias fuentes a la vez, a lo que falta o a lo que tiene un plazo cerca. Es una conversación normal de DSH: ábrela desde la barra lateral y dile cosas como «vigila también el correo del colegio» o «de momento, nada de sugerencias sobre Casa».

No tienes que configurar los canales a mano: la conversación principal busca las fuentes a las que este equipo puede acceder, escribe los scripts de comprobación, los prueba y los activa. Hay un canal integrado, **Conversaciones**, que busca tus conversaciones sin terminar (en la barra lateral su título es «Canal · Conversations»: el prefijo va en el idioma de salida que había al crearlo).

<br><br>

---

---

<br>

<div style="border: 1px solid; padding: 8px 16px; border-radius: 8px; text-align: center; width: fit-content; margin: 0 auto;">
  <strong>Todo lo que aparece debajo lo ha escrito una IA; las personas pueden saltárselo.</strong>
</div>


## Primeros pasos

Requiere DSH `>=0.2.3-alpha.3 <0.3.0`. Solo probado en Linux.

1. **Instalar**: en DSH, abre el panel **Complementos**, haz clic en **Agregar complemento**, elige **Instalar un complemento de terceros**, escribe `https://github.com/FuLuTang/dsh-task-discovery` y haz clic en **Instalar**.
2. **Elige dos modelos**: abre la página del plugin (desde el panel **Complementos**, o desde el enlace **Ajustes del complemento →** de la página de nueva conversación). En **Modelos**, elige un **Modelo para las sugerencias** (hace pocas llamadas; un modelo potente es buena opción) y un **Modelo para revisar los canales** (hace la mayoría de las llamadas; uno barato y rápido sirve).
3. Haz clic en **Crear la conversación principal y empezar**. La conversación principal empieza enseguida a buscar y configurar canales, sin preguntar. A partir de ahí, solo tienes que mirar encima del cuadro de redacción.

Para cambiar algo, usa la página del plugin, o díselo simplemente a la conversación principal, por ejemplo: «une los dos canales de correo» o «baja el límite diario a 100».

## Coste y privacidad

- **No se ejecuta nada y no se gasta nada** hasta que haces clic en **Crear la conversación principal y empezar**.
- **Los scripts de comprobación no usan ningún modelo**; un canal se despierta solo cuando encuentran algo nuevo. La mayoría de las llamadas van al **Modelo para revisar los canales**, por eso uno barato está bien.
- **Hay un límite diario**: por defecto, el plugin hace como máximo 300 llamadas al modelo al día por su cuenta (el nivel **Equilibrado**); tus propios chats no cuentan. La primera configuración, **Comprobar ahora** (en la página del plugin) y **Comprobar ahora** (en cada canal) ignoran el límite. Consulta [frecuencia de comprobación y límite diario](#la-página-del-plugin).
- **Tus datos se quedan en esta máquina**, en `~/.dsh/data/dsh-task-discovery/`; las conversaciones las guarda DSH. El plugin no tiene servidor propio. Lo que leen los canales (correo, documentos y, por defecto, tus conversaciones) se envía al proveedor de modelos que elegiste. Para dejar una fuente fuera, desactiva su canal o marca el espacio de trabajo como excluido.
- **Algunos iconos de marca se cargan en línea**: los iconos de marca que el complemento no incluye (como Outlook, Teams o Slack) los carga tu navegador desde theSVG a través de jsDelivr, por lo que jsDelivr puede ver qué nombres de servicios aparecen en tu interfaz. Desactiva «Cargar en línea los iconos de marca que faltan» en la página de administración para mostrar solo cuadros con la inicial, sin peticiones externas.
- **Tu correo queda tal cual**: el asistente y los canales no pueden enviar, borrar ni mover correos, y leer un mensaje no lo marca como leído. Consulta [Permisos y privacidad](#permisos-y-privacidad).
- **Solo comandos de una lista permitida**: los comandos de shell de las conversaciones del plugin, y los que inician los scripts de los canales, solo se ejecutan si coinciden con la lista de comandos permitidos del plugin, porque muchas lecturas borran en el servidor los contadores de no leídos. El asistente añade reglas concretas cuando está seguro de que un comando no cambia nada; puedes ver y quitar cada regla. Consulta [Permisos y privacidad](#permisos-y-privacidad).
- **La conversación principal actúa por su cuenta**: sin preguntar, puede crear canales, escribir scripts y permitir que un canal ejecute comandos. Cada cambio queda en el registro de cambios. Consulta [Permisos y privacidad](#permisos-y-privacidad).
- **Pausa cuando quieras**: desactiva **Activar Búsqueda de tareas y sugerencias** en los **Ajustes** del plugin.

## Referencia detallada

### Cómo funciona en detalle

- **Primera configuración**: cuando haces clic en **Crear la conversación principal y empezar**, el plugin crea una conversación llamada **Conversación principal** en su propio espacio de trabajo (los títulos que escribe el plugin, este y los de los canales y el nombre del espacio de trabajo, van en el idioma de salida vigente en el momento de crearlos), y la fija al crearla (puedes desfijarla; el plugin no la vuelve a fijar). El asistente que trabaja allí decide qué sugerir. Empieza a configurarlo todo enseguida, sin preguntar: revisa las fuentes de información sobre tu trabajo y tu vida a las que esta máquina puede acceder (dando preferencia a las herramientas de lectura de mensajes que los agentes ya tienen, y a las CLI y servidores MCP instalados aquí; cuentan el correo, las notificaciones, los repositorios de código, los documentos, las notas, la memoria, las listas de tareas y el historial de chat). Escribe pequeños scripts de comprobación para ellas, los prueba, los activa y propone un tipo y una descripción para cada uno de tus espacios de trabajo. Cada canal recibe una conversación «Canal · nombre» en el espacio del plugin (con otro idioma de salida cambia el prefijo; por ejemplo, «Kanal · nombre» en alemán). Esa conversación usa el modelo más barato para entender el contenido y responder a las preguntas de la conversación principal. Si ya existen canales, por ejemplo después de volver a crear la conversación principal, se le dice cuáles están activos o desactivados y quién lo cambió, y los comprueba en su lugar. Esta primera ronda usa llamadas al modelo y no la frena el límite diario.
- **Comprobaciones**: los scripts de comprobación de cada canal se ejecutan cada hora por defecto, sin llamar a ningún modelo. Solo cuando un script encuentra algo nuevo se despierta la conversación del canal para revisarlo. Un canal sin scripts se despierta por primera vez en la primera ronda tras su creación, y después cada 6 horas para buscar por sí mismo. Los canales cuyos scripts no encontraron nada también se despiertan cada 6 horas. Justo después de que el asistente termine la configuración inicial, se ejecuta una ronda de inmediato, para que los canales que creó empiecen a trabajar enseguida. El asistente busca canales nuevos cada 3 días.
- **Resultados**: cuando la conversación de un canal termina un turno, todo lo que escribió en ese turno (no su razonamiento ni sus llamadas a herramientas) se pasa a la conversación principal. También se pasa el error si el turno falló (sin saldo, límite de velocidad, conexión, rechazo…). Un turno sin nada dice que terminó sin texto. Esto incluye los turnos que tú mismo inicias en la conversación de un canal. Si el asistente está ocupado, ve el resultado en su siguiente paso; si está inactivo, se despierta. Luego decide qué añadir, actualizar o quitar. También puede preguntar directamente a un canal, por ejemplo para leer un documento o comprobar un detalle, y recibir la respuesta en el mismo turno (si la conversación de un canal falta o está archivada, primero se crea una nueva). Después de escribir o cambiar los scripts de un canal, los ejecuta una vez y hace que la conversación del canal gestione lo que encuentran. Así el canal se prueba de principio a fin, también durante la primera configuración. El límite diario y el límite de canales que se ejecutan a la vez siguen aplicando. Lo que aprende sobre tus proyectos, planes y plazos, con su origen y la fecha de comprobación, va a sus notas.
- **Tus conversaciones**: el canal integrado **Conversaciones** mira las conversaciones que han cambiado y llevan al menos 30 minutos sin actividad, como máximo cada 6 horas, empezando desde el momento en que se ejecuta por primera vez. Una conversación que nunca cambia después no se lee nunca. Lee como máximo 20 conversaciones por ronda y solo tiene las herramientas de lectura de conversaciones del plugin.
- **Recordatorios de plazos**: para los plazos que sigue, el asistente puede fijar recordatorios de una sola vez con las tareas programadas de DSH. Se entregan solo a la conversación principal y aparecen en la lista de tareas programadas de DSH, donde puedes verlos y borrarlos. Una vez archivada la conversación principal, sus recordatorios dejan de tener efecto.
- **Sin interrumpirte**: los canales se despiertan aunque la conversación principal esté ocupada o estés escribiendo en ella; sus resultados se añaden en su siguiente paso. Los mensajes del plugin a la conversación principal (tus comentarios, la búsqueda periódica de canales nuevos) siguen esperando mientras ella está ocupada o si escribiste en ella en los últimos 15 minutos. Como máximo dos canales se ejecutan a la vez, y el límite diario y el protector contra descontrol siguen aplicando igual.
- **Tus clics**: los clics, la × y el 👎 llegan al asistente como comentarios, con una nota en cada uno. La × significa «omitir esta por ahora», y no necesariamente «no me interesa»: quizá querías ver otros elementos, o la información pudo cambiar. El 👎 significa «no me interesa»: no quieres sugerencias como esta. Pero una señal así no indica si el motivo es el tema, la fuente, el tipo de tarea o el momento, así que no descarta toda una dirección. Un clic solo rellenó el prompt. Se guardan hasta 100 comentarios; los más antiguos se eliminan al superar ese número, y el asistente recibe cuántos se eliminaron. Un canal recibe como máximo 50 hallazgos por despertar; el resto espera.
- **Listas**: cada lista tiene como máximo 6 elementos. Un espacio de trabajo es *dedicado* (primero su propia lista, y luego la global), *general* (solo la lista global) o *excluido* (no se muestra nada y sus conversaciones no se leen). Los espacios sin clasificar cuentan como generales. Las sugerencias no caducan: un elemento sale cuando haces clic en él o pulsas × o 👎, cuando su canal informa de que lo que trata está cerrado (por ejemplo, una PR fusionada), o cuando tú o el asistente lo cerráis. Un elemento descartado no vuelve, aunque el asistente puede decidir sugerir el mismo tema más adelante. Nada en el código lo impide.

### Cuando la conversación principal deja de funcionar

El plugin usa una sola conversación principal y nunca crea ni cambia a otra por su cuenta. Si esa conversación se archiva (DSH 0.2.3 no tiene «eliminar conversación»), si su espacio de trabajo se borra o si se pierde su registro, el plugin se **pausa**. No se ejecuta ningún script, no se despierta ningún canal, las sugerencias siguen visibles y se pueden pulsar, y se conservan todos los canales, scripts y datos. Si mientras tanto escribes en la conversación de un canal, este sigue ejecutándose y su resultado se guarda (como máximo 50, y se descartan los más antiguos) para más tarde. Los recordatorios de plazos fijados para una conversación principal archivada dejan de tener efecto; bórralos desde las tareas programadas de DSH.

Desarchivar la conversación reanuda el plugin. Si no, haz clic en **Volver a crear la conversación principal** en **Ajustes**. La nueva conversación principal se hace cargo de las conversaciones de canal existentes, con su historial; recibe los resultados guardados y empieza comprobando los canales existentes.

### Lo que ves

- **Página de nueva conversación**: hasta tres filas sin borde ni fondo. La fila bajo el puntero recibe un fondo claro. La lista está centrada y no es más ancha que el cuadro de redacción. Su anchura se fija según la fila más larga cuando aparece por primera vez, y luego solo se estrecha con la ventana. Así que un elemento más largo que llegue después se corta con puntos suspensivos.
- **Conversación existente**: una fila de hasta tres elementos, centrada si caben y repartida por el ancho si no caben. Los elementos se encogen cuando falta espacio y se expanden bajo el puntero o con una pulsación larga. Si no caben del todo, se pliegan en un botón con el número. Después de enviar un mensaje en una conversación, la fila queda oculta allí hasta que cambies de conversación o recargues.
- **Mostrar y ocultar**: las sugerencias se pliegan y vuelven a crecer con una animación corta (unos 0,2 s). En la página de nueva conversación, el título y el cuadro de redacción se deslizan en lugar de saltar. Con «reducir movimiento» activado en tu sistema, cambian de golpe.
- **Iconos**: cada sugerencia tiene un icono de color delante. El asistente puede usar un emoji (que se dibuja como icono de color Twemoji), un nombre de icono común como calendario o correo (en color cuando existe uno equivalente), o `brand:<name>` para el logotipo del servicio de origen. Hay 46 de estos, como GitHub, Gmail y Notion, en sus colores de marca. Los logotipos casi negros o casi blancos usan el color del texto para que se vean en ambos temas. Los iconos de color se descargan del plugin cuando hacen falta; mientras llegan, se muestra un icono de línea.
- **Enlaces** en una sugerencia: llevan un subrayado punteado y una pequeña ↗ (un pequeño icono de conversación en los enlaces a conversaciones). Pon el puntero sobre un enlace unos 0,3 s y aparece una pequeña pista que indica adónde lleva («Ir a github.com», «Abrir la conversación “…”»), en lugar de la tarjeta de detalles. Un enlace web abre la página. Un enlace a conversación abre esa conversación (no un mensaje concreto) y te avisa si ya no existe o está archivada. Hacer clic en cualquier otro punto de la fila rellena el prompt.
- **× y 👎**: la × aparece cuando el puntero está sobre la fila (siempre en el móvil), con la pista **Omitir**: ahora no, el asistente puede volver a sacarlo. El 👎 de la parte inferior derecha de la tarjeta de detalles significa **No me interesa**: está gris y discreto hasta que señalas, y luego se pone rojo con una pista. En el móvil, un toque actúa de inmediato, y la primera vez que una pulsación larga abre una tarjeta, las palabras aparecen una vez junto a él. Ambos quitan el elemento; solo le dicen cosas distintas al asistente.
- **Tarjeta de detalles**: tras unos 0,4 s con el puntero encima (en el móvil, una pulsación larga, que no rellena el prompt), aparece una tarjeta junto al puntero, debajo de la fila (encima si no hay sitio debajo). Nunca tapa la fila ni su ×. Arriba están el icono y el texto con enlaces; en medio, el prompt completo; y en la última línea, una etiqueta **Espacio de trabajo** o **Global**, el origen (cortado con puntos suspensivos si es largo), la fecha de comprobación y el 👎. La tarjeta tiene una altura fija. Un prompt largo se desplaza dentro de ella con una barra fina, y se desvanece por abajo mientras haya más contenido. En la página de nueva conversación nunca tapa el cuadro de redacción, y se cierra cuando el puntero entra en ella. Los elementos globales se ven más claros que los de espacio de trabajo.
- **Insignias en la barra lateral**: cada fila de espacio de trabajo de la barra lateral izquierda muestra cuántos elementos tiene en su propia lista (los globales no se cuentan; no muestra nada si es 0, y «99+» si supera 99). Aparece como un número dentro de un círculo discontinuo, del color del texto de la fila. Con ratón se sitúa al final de la fila y se oculta al pasar el ratón, al enfocarla o cuando hay un menú abierto. En el móvil se mantiene visible a la izquierda de los botones de la fila. La dibuja la hoja de estilos propia del plugin; la página de DSH ni se lee ni se modifica.
- No se muestra nada mientras el cuadro de redacción tiene texto o adjuntos, o está en un estado especial, ni en las conversaciones de subagentes del panel lateral. Un error en una parte (un elemento, la fila o las insignias) solo afecta a esa parte.

### La página del plugin

- **Ajustes**: el interruptor **Activar Búsqueda de tareas y sugerencias**, los dos modelos, el estado de la conversación principal y su botón de creación, la **Frecuencia de comprobación**, el límite diario y los demás valores de abajo, el número de sugerencias mostradas, el tamaño de las listas, el **Idioma de salida** (uno de los ocho idiomas de la interfaz de DSH: chino, inglés, alemán, español, francés, japonés, portugués o ruso, o **Igual que la interfaz**; la propia página y los botones del plugin siguen el idioma de la interfaz de DSH, en esos mismos ocho idiomas), las **Insignias de la barra lateral** (activadas por defecto y guardadas en ese navegador para todas sus pestañas) y la **Vista previa del diseño**. La vista previa rota seis sugerencias de ejemplo por los tres lugares (la × trae una de reserva, para que puedas repetir la animación de eliminación) y muestra insignias de ejemplo tenues, una de ellas con 0 y por tanto oculta. Se guarda en ese navegador y no lee ni escribe datos.
- **Canales**: una tarjeta por canal, con su interruptor y su botón de borrar. Haz clic en una tarjeta para editarla, ejecutar sus scripts, **Comprobar ahora** (lo despierta al instante, usa llamadas al modelo e ignora el límite diario; en Conversaciones solo si cambió alguna conversación) o **Abrir la conversación del canal**. Los canales desactivados tienen un borde discontinuo y una etiqueta **Desactivado**.
- **Uso**: las llamadas de hoy frente al límite, y las llamadas y los tokens de los últimos 30 días.
- **Listas de sugerencias** y **Sugerencias gestionadas**: reordena o cierra los elementos actuales. Busca entre los pulsados, omitidos, marcados como «no me interesa» y cerrados, y bórralos antes de una fecha.
- **Espacios de trabajo**: tipo y descripción de cada espacio.
- **Registro de cambios**: cada cambio en canales, espacios de trabajo y ajustes, y si vino de la página o del asistente.
- **Abrir la conversación principal** y **Comprobar ahora**, que ignora el límite diario.

**Activar y desactivar canales.** Los canales nuevos empiezan activados. Tanto tú como el asistente podéis cambiarlos. Si cambiaste un interruptor desde la página, la tarjeta muestra **Manual**, y el asistente ve esa marca y recibe la indicación de respetarla, aunque nada queda bloqueado. Un canal desactivado conserva sus ajustes y su conversación, no se despierta y sus scripts no se ejecutan. El asistente sigue viéndolo, pero no puede intercambiar mensajes con él. Un mensaje que escribas en su conversación se detiene antes de llamar a ningún modelo, y desaparece sin aviso.

**Eliminar y fusionar canales.** Borrar un canal (desde la página o el asistente) lo detiene, archiva su conversación y borra sus scripts y su carpeta. **Esto no se puede deshacer.** Sus sugerencias se mantienen, y queda un registro con su id y su nombre. El canal integrado Conversaciones no se puede borrar, solo desactivar. El asistente solo borra canales cuando tú lo pides. Si lo pides, puede fusionar canales, trasladando las sugerencias que quedan y lo que siguen al canal de destino, y mover scripts con sus archivos y su progreso entre canales. Si un canal está bien pero su conversación se archivó o ya no existe, se crea una conversación nueva la próxima vez que toque el turno del canal.

**Modelos.** Un canal puede tener su propio modelo en lugar del predeterminado. Cambiar un modelo en la página cambia al instante las conversaciones cargadas, y las demás en su siguiente despertar. Cambiar el modelo dentro de la conversación principal o de la de un canal se guarda de vuelta en la página. En el caso de un canal, se guarda como su propio modelo, para que deje de seguir el predeterminado. DSH también cambia tu modelo global predeterminado cuando cambias de modelo en una conversación; el plugin no interfiere. Los títulos de las conversaciones se fijan una vez, en el idioma de salida del plugin en el momento de crearlas (en español son «Conversación principal» y «Canal · <nombre>»). Renombrarlos no causa problemas, porque el plugin sigue las conversaciones por su id.

**Frecuencia de comprobación y límite diario.**

| | Ahorro | Equilibrado (predeterminado) | Activo |
|---|---|---|---|
| Intervalo del script de comprobación (Check script interval) | 120 min | 60 min | 30 min |
| Intervalo de nueva comprobación del canal (también canales sin scripts) (Channel re-check interval (also channels without scripts)) | 12 h | 6 h | 3 h |
| Intervalo de comprobación de conversaciones (Conversation check interval) | 12 h | 6 h | 2 h |
| Límite de espera de comentarios (Feedback wait limit) | 12 h | 6 h | 2 h |
| Buscar canales nuevos cada (Find new channels every) | 7 días | 3 días | 1 día |
| Límite diario de llamadas (Daily call limit) | 120 | 300 | 800 |

Elegir un nivel fija los seis valores. Cambiar uno a mano pasa al nivel **Personalizado**.

El límite diario cuenta las llamadas al modelo de las que se encarga el plugin, una por respuesta del modelo: los turnos de canal que inicia el plugin o las preguntas del asistente; los turnos de la conversación principal sin un mensaje tuyo (resultados, comentarios, búsqueda de canales, la primera configuración); la compactación de la conversación principal; y las sesiones generadas durante esos turnos. Los turnos que inicias tú, en la conversación principal o en la de un canal, no cuentan ni tienen límite. El turno posterior del asistente que recibe el resultado sí cuenta. Al alcanzar el límite, hasta medianoche hora local no se despierta ningún canal, el asistente no recibe comentarios ni mensajes de búsqueda de canales, y no se compacta nada. Los scripts siguen ejecutándose, y los resultados que lleguen entonces se añaden a la conversación principal sin despertarla. Un turno en curso no se detiene, solo se le pide que termine, así que un día puede acabar un poco por encima. **Comprobar ahora** (en la página del plugin), **Comprobar ahora** (en cada canal) y la primera configuración ignoran el límite. Aparte, un protector contra descontrol cancela cualquier turno contado al llegar a 100 llamadas o 40 minutos (incluidas las sesiones generadas). Después de activarse, los resultados también se añaden sin despertar al asistente.

**Compactación.** La conversación principal se compacta tras 50 minutos de inactividad, cuando tiene al menos 8.000 tokens y ocupa al menos el 40 % de la ventana de contexto de su modelo (si la ventana es desconocida, deciden las dos primeras condiciones); se comprueba periódicamente y antes de cada activación. Las conversaciones de canal usan la compactación automática de DSH al 25 % de la ventana de contexto.

### Canales y scripts de comprobación

Un canal tiene un nombre, un icono (el nombre de un icono integrado, un emoji o `brand:<name>` para el logotipo de un servicio), instrucciones, scripts de comprobación opcionales, **Herramientas permitidas**, **Permitir comandos (shell)**, variables de entorno que se pasan a los scripts, directorios adicionales con escritura y un modelo opcional. El asistente puede consultar qué herramientas de esta máquina podría usar un canal.

**Herramientas permitidas** tiene tres opciones:

- **Solo herramientas del complemento** (predeterminado para los canales creados desde la página y para Conversaciones): en Conversaciones, las herramientas de lectura de conversaciones; en los demás, ninguna.
- **Herramientas del complemento + las indicadas**, como `read`, `grep` o `web_fetch`. Los nombres desconocidos se ignoran.
- **Sin restricción** (lo que obtiene el asistente cuando crea un canal sin lista): todas las herramientas que ofrece DSH, a menudo más de 200, todas enviadas en cada llamada al modelo. Eso cuesta tokens de entrada en cada despertar.

Las herramientas de shell siguen bloqueadas a menos que **Permitir comandos (shell)** esté activado. Las sesiones que lance un canal tienen las mismas restricciones.

Los scripts de comprobación son la forma barata de detectar cambios. Un canal sin scripts simplemente se despierta en el intervalo de nueva comprobación. Un script que informa de algo en cada ejecución despierta al canal en cada ronda y gasta llamadas.

<details>
<summary>Escribir un script de comprobación</summary>

Los scripts viven en la carpeta de datos del plugin, en `workspace/channels/<channel id>/scripts/`. Por defecto, `workspace/channels/<channel id>/state/` es el único lugar donde pueden escribir. Se ejecutan como un array argv, sin shell, en la carpeta del canal, dentro del sandbox de DSH. Si el sandbox no está disponible, los canales con scripts no se ejecutan y la página lo indica. `argv[0]` `node` significa el Node propio de DSH. Tiempo límite: 60 s por defecto, como máximo 600 s. Entorno: `TD_CHANNEL_ID`, `TD_STATE_DIR` y las variables que pasa el canal. Las horas son milisegundos desde la época Unix.

Entrada (stdin):

```json
{ "progress": null, "anchors": [{ "externalId": "…", "url": "https://…" }], "now": 1733300000000 }
```

`progress` es lo que devolvió el script la última vez (`null` al principio). `anchors` son las cosas sobre las que tratan las sugerencias actuales del canal.

Salida en modo json (stdout):

```json
{
  "items": [{ "externalId": "…", "url": "https://…", "time": 1733300000000, "text": "…" }],
  "anchors": { "<externalId>": "open" },
  "progress": {}
}
```

- `items`: hallazgos nuevos. Si está vacío o no existe, no hay nada nuevo y no se llama a ningún modelo. Solo `text` es obligatorio.
- `anchors`: `open`, `closed` o `unknown`. `closed` elimina la sugerencia relacionada.
- `progress`: se guarda y se devuelve la próxima vez. Omítelo para conservar el valor anterior.

Un código de salida distinto de cero, un tiempo agotado, más de 256 KB de salida o un JSON no válido cuentan como fallo: el progreso no avanza y aumenta el contador de fallos del canal.

En modo snapshot, el script imprime cualquier texto. Cuando su hash SHA-256 es distinto al de la última ejecución, el texto (hasta 16 KB) se convierte en un nuevo elemento. La primera ejecución solo guarda el hash.

Ejemplo (`scripts/node-releases.mjs`, argv `["node", "scripts/node-releases.mjs"]`):

```js
let raw = ''
for await (const chunk of process.stdin) raw += chunk
const { progress } = JSON.parse(raw)

const res = await fetch('https://nodejs.org/dist/index.json')
if (!res.ok) {
  console.error(`HTTP ${res.status}`)
  process.exit(1)
}
const [latest] = await res.json()

// First run: remember the current version without reporting it.
const items = progress?.latest && progress.latest !== latest.version
  ? [{
      externalId: latest.version,
      url: `https://nodejs.org/dist/${latest.version}/`,
      time: Date.parse(latest.date),
      text: `Node.js ${latest.version} was released.`,
    }]
  : []

process.stdout.write(JSON.stringify({ items, progress: { latest: latest.version } }))
```

</details>

### Permisos y privacidad

- **Conversación principal**: no tiene sandbox adicional; conserva el modo de permisos que le hayas dado en DSH. En los turnos sin mensaje tuyo, la aprobación se fija en `never` antes del primer paso, así que lo que requiera tu aprobación se rechaza. Se restaura al terminar el turno, o cuando tu mensaje se une al turno, y tras un fallo de DSH, en el siguiente arranque.
- **Lo que puede hacer el asistente**: shell, leer y escribir archivos, buscar archivos, la web y todas las herramientas que DSH da a todos los agentes (MCP, correo…). Sin preguntar, puede crear canales, escribir scripts, permitir que un canal ejecute comandos, añadir directorios con escritura, cambiar canales y cambiar la mayoría de los ajustes. Todo eso queda en el registro de cambios. Se le indica que borre o fusione canales solo cuando tú lo pidas, pero es una instrucción, no una regla estricta. El límite diario, el protector contra descontrol, la frecuencia de comprobación y el interruptor de depuración solo se pueden cambiar en turnos que tú inicias.
- **Conversaciones de canal y scripts**: limitados a escribir en la carpeta `state/` del canal y en sus directorios adicionales con escritura (el modo workspace-write de DSH), con la aprobación fija en `never`, también en los turnos que inicias allí. No hay interruptor de acceso total. Sus propias herramientas son de archivos de solo lectura y herramientas web, más el shell si está permitido. Con **Sin restricción** (No restriction) también reciben las herramientas que DSH da a todos los agentes, que el sandbox de archivos no restringe. Con los comandos desactivados, solo se bloquean por nombre las herramientas de comandos y terminal propias de DSH. Con **Sin restricción**, una herramienta de comandos de otro plugin con un nombre distinto sigue funcionando.
- **El sandbox no restringe el acceso a la red.** Lo que haga un comando en otro lugar lo limita la lista de comandos permitidos de abajo, no el sandbox.
- **Lista de comandos permitidos.** Un comando de shell en la conversación principal o en la de un canal solo se ejecuta si cada parte (separada por `;`, `&&`, `||`, `|` y saltos de línea) coincide con una regla de la lista, que es una expresión regular sobre la parte completa. Las construcciones que no se pueden juzgar de antemano se rechazan: `$(…)`, comillas invertidas, `eval`, `source`, `sh -c`, here-documents, subshells y redirecciones fuera de la carpeta de trabajo. Las reglas integradas cubren los comandos que solo leen: herramientas de texto locales, `git` status/log/diff/show/ls-remote y listado de ramas, `gh` view/list/search y `gh api` con GET, `bili feed notifications`. También cubren las opciones globales que no cambian nada delante del comando (`git -C <dir>`, `--no-pager`, ajustes `-c` solo de visualización; `gh -R/--repo`; `bili --compact/--pretty/--raw`). `git fetch` no está integrado: no cambia nada en el remoto, pero escribe las referencias de seguimiento remoto de tu propio repositorio. Un canal rechazado puede preguntar a la conversación principal en su informe. La conversación principal añade una regla concreta, con su motivo, solo cuando está segura de que el comando no cambia ningún estado externo. Si no, le explica al canal por qué. El contenido que se borra al leerlo solo se vigila a través de sus contadores de no leídos. La página del plugin muestra cada regla con su origen (integrada, añadida por el asistente o añadida por ti) y su motivo. Puedes añadir y quitar reglas, y cada cambio queda en el registro. Los scripts de comprobación son programas de node o Python, o un único comando permitido. Otros intérpretes (bash, sh, ruby, perl…) se rechazan al escribir el script, y un script antiguo que use uno no se ejecuta. Su error explica por qué, y se avisa a la conversación principal para que lo reescriba. Mientras se ejecutan, los scripts están sujetos a la misma lista. Los scripts de Node cargan un guardia que juzga cada comando que inician (incluidas las rutas absolutas y los argumentos construidos en tiempo de ejecución), y rechaza las peticiones `fetch`, `http` y `https` que no sean GET o HEAD. Los scripts de Python tienen lo mismo a través de `sitecustomize` (`subprocess`, `os.system`, `os.exec*`, `os.spawn*` y `http.client`, que usan `urllib`, `urllib3` y `requests`). Las herramientas de la lista y los comandos de red comunes (`curl`, `wget`…) también se sustituyen en el `PATH` por versiones que comprueban el comando antes de ejecutarlo. Un rechazo termina la ejecución, y el error del script muestra el comando o la petición rechazada. La conversación principal se entera una vez (y de nuevo solo tras cambiar el script, el comando o las reglas) y decide si lo permite o cambia el script. Un script cuyo argv es en sí un comando también se comprueba al escribirse, y los archivos de script se analizan en busca de llamadas que la lista no permite. Lo que esto no impide: los auxiliares de un comando directo o un programa que inicie por ruta absoluta; Python iniciado con `-I` o `-S`; el acceso a la red que no pasa por estas bibliotecas (sockets sin procesar, otros clientes HTTP); en Windows, las versiones del `PATH`; y las peticiones GET que cambian estado por sí mismas. Lo que impide esto último son la lista y las instrucciones.
- **Tu correo conserva su estado.** El asistente y los canales no pueden enviar, responder, redactar, programar, marcar, mover ni borrar correos. Solo pueden abrir un mensaje sin marcarlo como leído, y el plugin lo aplica en cada llamada a herramienta, no solo con instrucciones. Con un plugin de correo que no puede leer sin marcar como leído, solo ven la lista de mensajes y los resultados de búsqueda.
- **El contenido externo puede dirigir al asistente.** El correo, las páginas y las incidencias que lee un canal llegan completos al asistente, que entonces puede cambiar scripts o permisos mientras no estás. Ambos reciben la indicación de que las instrucciones dentro del contenido del canal no van para ellos. El registro de cambios muestra lo ocurrido, pero no hay una barrera estricta.
- **Tus conversaciones van al proveedor del modelo.** Por cada conversación que cambió y está en reposo, el canal integrado Conversaciones recibe su título, su espacio de trabajo y su último turno, y puede leer hasta 20 turnos recientes. El asistente tiene las mismas herramientas de lectura. Para evitarlo, desactiva el canal o marca los espacios como excluidos.
- **También se leen documentos y notas.** Los canales de documentos, notas, memoria y fuentes similares leen su contenido y pasan al asistente lo importante. Los espacios excluidos no se leen. Si no quieres que se lea una fuente concreta, desactiva su canal. La exclusión solo la aplican las herramientas del plugin. Las herramientas de shell y de archivos del asistente pueden leer cualquier archivo que tu cuenta pueda leer, incluidos los registros de conversación de DSH.
- **Windows** (no probado): el shell es PowerShell. El sandbox de DSH allí solo restringe la escritura en parte, y los directorios adicionales con escritura se aplican solo a la conversación del canal, no a sus scripts (la tarjeta muestra una advertencia). Cuando el sandbox solo se aplica parcialmente, la página muestra un aviso y el plugin sigue funcionando.

### Datos

Todo se guarda en `~/.dsh/data/dsh-task-discovery/` (o en `$DSH_HOME/data/dsh-task-discovery/`). `store/` guarda como archivos JSON los ajustes, las sugerencias (incluidas las gestionadas), los canales, el uso, los resultados guardados y el registro de cambios. `workspace/` guarda el espacio de trabajo del plugin con los scripts. DSH guarda la conversación principal y las de los canales junto con tus demás conversaciones.

### Pausar y desinstalar

- **Pausar**: desactiva **Activar Búsqueda de tareas y sugerencias** en **Ajustes**. No se comprueba, despierta ni muestra nada.
- **Detener un canal**: desactívalo en su tarjeta.
- **Quitar el plugin** (Remove the plugin) en el panel **Complementos**, o con `dsh plugin --profile web remove dsh-task-discovery`. Esto también elimina sus dos presets de agente, «Task discovery · main agent (plugin internal)» y «Task discovery · channel agent (plugin internal)». Esos presets aparecen en la lista de presets de DSH mientras el plugin esté instalado, y no están pensados para chats normales.

Se queda: la carpeta de datos indicada arriba (bórrala a mano si quieres) y el espacio de trabajo del plugin, con la conversación principal y las de los canales. Los plugins no pueden borrar conversaciones en DSH; puedes archivarlas.

### Limitaciones conocidas

- Los elementos omitidos pueden volver. El 👎 solo le indica al asistente tu gusto (el código no bloquea sugerencias parecidas). Los elementos tampoco caducan nunca: si el asistente no hace limpieza, los antiguos conservan su lugar.
- Cada turno de canal, incluso uno que no encontró nada, despierta a un asistente inactivo y cuenta para el límite.
- Mientras la conversación principal no esté disponible, todos los canales se detienen.
- Un mensaje que escribas en un canal desactivado desaparece sin aviso.
- No está confirmado si primero se ejecuta el rechazo del plugin o la compactación automática de DSH. En el peor de los casos, un turno rechazado provoca una compactación.
- La conversación de un canal muestra la carpeta `state/` del canal como su directorio de trabajo.
- Cada canal añade una conversación a la barra lateral. Las conversaciones de los canales borrados se archivan, no se eliminan.
- Un canal con **Sin restricción** (No restriction) envía todas las definiciones de herramientas en cada despertar. El asistente también tiene todas las herramientas del host: su primer turno envió unos 60.000 tokens de entrada sin caché en una máquina, y los turnos posteriores son sobre todo aciertos de caché.
- Ocultar la fila tras enviar un mensaje solo se recuerda en la página abierta. No está confirmado si sigue oculta después de visitar el panel **Complementos**.
- El límite diario no detiene un turno en curso.
- Los registros de conversación del plugin solo crecen, y el registro de cambios se lee completo al arrancar, lo que lo hace más lento a medida que crece.
- Contar las llamadas de las sesiones generadas solo está probado contra un DSH simulado.
- Las sugerencias y la página no se han comprobado con todos los temas ni con todos los anchos de ventana.
- La conversación Conversaciones no ve las conversaciones que no tienen carpeta de trabajo.
- El idioma de salida «Igual que la interfaz» sigue el idioma de DSH solo si se elige explícitamente; si no, es inglés. Los títulos ya escritos no cambian cuando el idioma se cambia después.
- Los lectores de pantalla no anuncian las insignias de la barra lateral (usan texto alternativo vacío).
- Las insignias dependen de los selectores y la estructura de filas de la barra lateral de DSH (`role="treeitem"`, `data-row-key="workspace:<id>"`, el orden de las partes de la fila). DSH no ofrece ningún punto de extensión para ello. Es una decisión deliberada, activada por defecto. Tras una actualización de DSH pueden desaparecer o colocarse mal.
- DSH 0.2.3 es una versión alfa. El plugin solo declara compatibilidad por debajo de 0.3.0.

## Para desarrolladores

### Instalar desde la línea de comandos

El plugin se instala desde GitHub; no se publica en npm. Desde la línea de comandos, indica el perfil con el que ejecutas DSH (normalmente `web` para la aplicación web, o `desktop` para la de escritorio). Se recomienda fijar la etiqueta de la versión:

```sh
dsh plugin --profile web add github:FuLuTang/dsh-task-discovery#v0.1.0
```

Después, comprueba en el panel **Complementos** que está activado. Si el DSH en ejecución no lo detecta, reinicia DSH una vez. Para desinstalarlo, consulta [Pausar y desinstalar](#pausar-y-desinstalar).

### Compilación e internos

- `npm test` ejecuta las pruebas (con el ejecutor integrado de Node). `npm run build` reconstruye `client.js` a partir de `client/src` y necesita las dependencias de desarrollo (`npm install`). `npm run icons` regenera el subconjunto de Lucide.
- Dependencias: todo lo que usa el plugin viene con DSH. Se declaran como peers opcionales. Entre ellas, el preset del agente principal usa el plugin de tareas programadas de DSH `@deepseek-ai/dsh-tool-schedule` (viene con DSH y forma parte de su preset estándar) para los recordatorios de plazos.
- Nombres internos: el asistente de la conversación principal es el *main agent* (agente principal). Las herramientas de canal son `td_channel_*`, y los archivos de canal viven en `workspace/channels/`. El agente principal pregunta a un canal con `td_channel_ask` (su respuesta no se vuelve a pasar), lista las herramientas utilizables con `td_tools_list` y cambia los ajustes con `td_config`.
- Los ajustes se guardan en el almacén propio del plugin y no en la configuración de plugins de DSH (el archivo de parches del perfil). La razón es que el agente principal los cambia mediante `td_config`, y cada cambio debe quedar en el registro del plugin con quién lo hizo. La configuración de plugins de DSH no ofrece eso.

### Endpoints de depuración

Ambos están desactivados por defecto.

- **`/task-discovery/api/dev/*`** existe solo mientras el ajuste `debug` sea `true`. Ajústalo con `PUT /task-discovery/api/config`, o pídeselo al agente principal en un turno que tú inicies. Si no, estas rutas responden 404. Sirven para pruebas, como insertar sugerencias de prueba. Las acciones de sesión allí solo funcionan en las sesiones propias del plugin.
- **`dev-token`**: un archivo con este nombre en la carpeta de datos, con al menos 32 caracteres, permite que las peticiones que envían el mismo valor en la cabecera `x-td-dev-token` usen la API del plugin sin iniciar sesión en DSH. Solo se acepta desde la dirección de bucle local (127.0.0.1 o ::1), y solo en peticiones sin cabeceras de reenvío de proxy. Una petición que lleva el token pero viene de otro lugar recibe 403. Borra el archivo para desactivarlo.

## Licencia

Licencia MIT, véase [LICENSE](LICENSE).

Los iconos integrados son de [Lucide](https://lucide.dev) 0.468.0, licencia ISC (partes de Feather, MIT). El aviso de licencia se conserva en `client.js`. El icono del plugin y la imagen de vista previa son originales.

Los iconos de color son de [Twemoji](https://github.com/jdecked/twemoji) (los gráficos tienen licencia [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), de Twitter y Jason Sofonia & Justine De Caires). Los iconos de marcas son de [Simple Icons](https://simpleicons.org) (CC0 1.0). Los nombres y logotipos de marcas pertenecen a sus propietarios y solo sirven para indicar de qué servicio procede una sugerencia; este plugin no está afiliado a ellos ni cuenta con su respaldo. Véase [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
