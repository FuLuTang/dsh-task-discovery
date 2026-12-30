# Búsqueda de tareas y sugerencias (complemento de DeepSeek Harness)

<p align="center"><strong><em>Save Your Attention</em></strong></p>

[English](README.md) · [中文](README.zh.md) · [Deutsch](README.de.md) · **Español** · [Français](README.fr.md) · [日本語](README.ja.md) · [Português](README.pt.md) · [Русский](README.ru.md)

---
<br>

## Un plugin proactivo

Inspirado en una ventaja de ChatGPT Plus/Pro: **sugerencias personalizadas en la página de inicio** (Personalized Homepage Suggestions).

El plugin busca todos los canales que hay dentro de DSH y en este equipo de los que pueda sacar información, los lee (solo lectura) y los vigila para encontrar el trabajo que todavía no has visto.

No se limita a los mensajes nuevos. Algo en una fuente que no ha cambiado puede importar ahora por lo que estás haciendo. En su revisión diaria, la conversación principal repasa notas, informes de canales y cuestiones abiertas para encontrar cosas que quizá no comprobarías por tu cuenta, pero que podrían cambiar tu siguiente paso.

## Cómo se ve

<table><tr><td align="center">

<img src="docs/media/suggestions-new-es.gif" alt="Página de nueva conversación: tres sugerencias encima del cuadro de redacción. Pasa el puntero o mantén pulsado para ver los detalles, la fuente y la fecha de comprobación. Haz clic para rellenar el prompt sin enviarlo; borra el texto para que vuelvan las sugerencias.">

La página de inicio muestra hasta 3 sugerencias, empezando por las propias del espacio de trabajo dedicado actual.<br>Después van las enviadas desde otros espacios de trabajo y, por último, las sugerencias globales.

</td></tr></table>
<table><tr><td align="center">

<img src="docs/media/suggestions-row-es.gif" alt="Conversación existente: una sugerencia se expande, su tarjeta de detalles, la pista Omitir en la × y un clic que rellena el prompt">

En una conversación existente, las sugerencias van justo encima del cuadro de redacción.

</td></tr></table>
<table><tr><td align="center">

<img src="docs/media/suggestions-quiet-es.gif" alt="Las sugerencias se pliegan en cuanto escribes o envías, y vuelven en la página de nueva conversación o en otra conversación">

Cuando te pones a trabajar, se hacen a un lado.

</td></tr></table>

## Cualquier canal

Un canal puede ser cualquier cosa desde la que este equipo pueda obtener información: un plugin de correo, tu calendario, un disco en la nube, GitHub CLI, Slack, otro servidor MCP… Al arrancar, el agente intenta encontrar los canales por su cuenta.
Si se le ha escapado alguno, o quieres añadir otro, díselo a la **Conversación principal** del espacio de trabajo del plugin (`Búsqueda de tareas y sugerencias`) en la barra lateral.

<table><tr><td align="center">

<img src="docs/media/channels-es.png" alt="El panel de canales de la página del plugin: Correo, Calendario, Documentos, GitHub, WhatsApp, Campus virtual y el canal integrado Conversaciones, una tarjeta para cada uno">

El panel de canales de la página del plugin: una tarjeta por canal, que muestra el resultado de su última comprobación.<br>Puedes activarlo o desactivarlo, editarlo o pedir que compruebe ya.

</td></tr></table>

## Cómo funciona

```mermaid
flowchart BT
  M--> |elabora| U["💡<br>Sugerencias<br>encima del cuadro de redacción"]
  CH <--> M(("Conversación principal"))
  subgraph CH["-- Canales --<br>DSH y los conectores y herramientas de este equipo"]
    direction TD
    A["📧 Plugin de correo"]
    B["📅 Calendario"]
    C["☁️ Disco en la nube"]
    D["🐙 GitHub CLI"]
    E["💬 Slack"]
    G["🔌 Otros servidores MCP"]
    F["…y más"]
  end
```

Un **canal** es un lugar que el plugin vigila por ti. Los scripts de comprobación se ejecutan según un horario, sin usar ningún modelo. Cuando detectan un cambio, el agente del canal (con un modelo más barato) lo lee e informa a la conversación principal de lo que importa. Los canales también revisan sus fuentes periódicamente aunque los scripts no encuentren nada.

La **conversación principal** conecta los canales. Lleva la cuenta de tus proyectos, planes y plazos, elige las pocas cosas que más merece la pena hacer y las pone encima del cuadro de redacción, dando prioridad a lo que aparece en varias fuentes a la vez, a lo que falta o a lo que tiene un plazo cerca. Es una conversación normal de DSH: ábrela desde la barra lateral y dile cosas como «vigila también el correo del colegio» o «de momento, nada de sugerencias sobre Casa».

Una **pista** es una nota breve sobre una cuestión abierta, por qué importa y dónde buscar. Tanto los canales como la conversación principal pueden dejar una. Durante la **revisión diaria**, la conversación principal elige lo más importante, pregunta a los canales que tienen el material o lee los originales por su cuenta, y compara lo que encuentra. Registra una conclusión por cada pista que resuelve. No toda respuesta merece una sugerencia.

Las sugerencias son de dos tipos: **recordatorios** para cosas que hacer o seguir, y **hallazgos** para conclusiones verificadas que merece la pena conocer. Ambos siguen el mismo orden. Un hallazgo indica **Hallazgo** en la parte inferior de su tarjeta de detalles.

No tienes que configurar los canales a mano: la conversación principal busca las fuentes a las que este equipo puede acceder, escribe los scripts de comprobación, los prueba y los activa. Hay dos canales integrados: **Conversaciones**, que busca tus conversaciones sin terminar, y **Entorno local**, donde la conversación principal escribe un script para detectar nuevas herramientas y fuentes en este equipo y solo lo despierta cuando el script encuentra algo nuevo (sus títulos en la barra lateral son «Canal · Conversations» y «Canal · Local environment»: el prefijo sigue el idioma de salida vigente al crearlos).

<br><br>

---

---

<br>

<table align="center"><tr><td align="center"><strong>Todo lo que aparece debajo lo ha escrito una IA; las personas pueden saltárselo.</strong></td></tr></table>


## Primeros pasos

Requiere DSH 0.x a partir de la versión 0.2.3-alpha.3. Solo probado en Linux.

1. **Instalar**: en DSH, abre el panel **Complementos**, haz clic en **Agregar complemento**, elige **Instalar un complemento de terceros**, escribe `https://github.com/FuLuTang/dsh-task-discovery` y haz clic en **Instalar**.
2. **Elige dos modelos**: abre la página del plugin (desde el panel **Complementos**, o desde el enlace **Ajustes del complemento →** de la página de nueva conversación). En **Modelos**, elige un **Modelo para las sugerencias** (hace pocas llamadas; un modelo potente es buena opción) y un **Modelo para revisar los canales** (hace la mayoría de las llamadas; uno barato y rápido sirve).
3. Haz clic en **Crear la conversación principal y empezar**. La conversación principal empieza enseguida a buscar y configurar canales, sin preguntar. A partir de ahí, solo tienes que mirar encima del cuadro de redacción.

Para cambiar algo, usa la página del plugin, o díselo simplemente a la conversación principal, por ejemplo: «une los dos canales de correo» o «baja el límite diario a 100».

## Coste y privacidad

- **No se ejecuta nada y no se gasta nada** hasta que haces clic en **Crear la conversación principal y empezar**.
- **Los scripts de comprobación no usan ningún modelo.** Leer material, volver a comprobar una fuente e informar del panorama general usan el **Modelo para revisar los canales**. Un canal puede marcar un informe como «nada nuevo» para guardarlo en la conversación principal sin despertarla.
- **Límite diario**: el plugin dispone por defecto de 300 llamadas al modelo al día. Cambiar la frecuencia no modifica el límite. Tus chats no cuentan. La primera configuración, **Comprobar ahora** (en la página del plugin) y **Comprobar ahora** (en cada canal) ignoran el límite. Consulta [frecuencia de comprobación y límite diario](#la-página-del-plugin).
- **Las revisiones diarias** usan el **Modelo para las sugerencias**. Las revisiones y las preguntas a los canales cuentan para el límite diario de llamadas. Por defecto hay como máximo una revisión ordinaria al día. Con la frecuencia **Alta** puede haber dos, con al menos 6 horas de separación. Las revisiones pueden ser menos frecuentes. Pon **Revisiones al día** en 0 para desactivar las revisiones ordinarias, las de apertura y el repaso automático a tu vuelta. Los canales siguen haciendo comprobaciones.
- **Tus datos se quedan en esta máquina**, en `~/.dsh/data/dsh-task-discovery/`; las conversaciones las guarda DSH. El plugin no tiene servidor propio; lo que leen la conversación principal y los canales (correo, documentos y, por defecto, tus conversaciones) se envía al proveedor de modelos que elegiste. Para dejar una fuente fuera, desactiva su canal o marca el espacio de trabajo como excluido.
- **Algunos iconos de marca se cargan en línea**: los iconos de marca que el complemento no incluye (como Outlook, Teams o Slack) los carga tu navegador desde theSVG a través de jsDelivr, por lo que jsDelivr puede ver qué nombres de servicios aparecen en tu interfaz. Desactiva «Cargar en línea los iconos de marca que faltan» en la página del plugin para mostrar solo cuadros con la inicial, sin peticiones externas.
- **Tu correo queda tal cual**: el asistente y los canales no pueden enviar, borrar ni mover correos, y leer un mensaje no lo marca como leído. Consulta [Permisos y privacidad](#permisos-y-privacidad).
- **Solo comandos de una lista permitida**: los comandos de shell de las conversaciones del plugin, y los que inician los scripts de los canales, solo se ejecutan si coinciden con la lista de comandos permitidos del plugin, porque muchas lecturas borran en el servidor los contadores de no leídos. El asistente añade reglas concretas cuando está seguro de que un comando no cambia nada; puedes ver y quitar cada regla. Consulta [Permisos y privacidad](#permisos-y-privacidad).
- **La conversación principal actúa por su cuenta**: sin preguntar, puede crear canales, escribir scripts y permitir que un canal ejecute comandos. Cada cambio queda en el registro de cambios. Consulta [Permisos y privacidad](#permisos-y-privacidad).
- **Pausa cuando quieras**: desactiva **Activar Búsqueda de tareas y sugerencias** en los **Ajustes** del plugin.

### Estadísticas anónimas

En el panel de **Ajustes**, el control deslizante de **Datos de uso y privacidad** permite cambiar de nivel en cualquier momento. Hay tres opciones. La primera vez, el plugin selecciona **Básico** sin preguntar. Selecciona **No enviar** si el sistema usa una zona horaria europea (incluidos el Reino Unido y Suiza), si usa UTC y el idioma del sistema es europeo, si se ha definido `DO_NOT_TRACK=1` o si la telemetría está desactivada en DSH.

- **No enviar**: no envía estadísticas y borra de inmediato el identificador anónimo local y los datos pendientes de envío.
- **Básico**: envía como máximo un resumen anónimo al día, **sin texto**. Incluye las veces que se muestran, abren o cierran las sugerencias y los 👎 por categoría, los tipos de herramientas públicas que usan los canales, el número de llamadas y su duración. El identificador anónimo cambia automáticamente cada mes.
- **Compartir más**: usa un identificador anónimo persistente que se borra al bajar de nivel o desactivar el envío. También envía los títulos y detalles de las sugerencias y los nombres de los canales **con los datos sensibles ocultos**, además de la hora y el consumo de cada ejecución. Primero, el plugin sustituye en tu equipo las URL, direcciones de correo, teléfonos, identificadores de cuenta, claves, rutas, números largos y nombres de usuarios y cuentas locales. Una vez al día, el modelo que elegiste para los canales elimina los nombres de personas y organizaciones. Si falla, ese día no se envía texto. En los ajustes puedes ver una muestra del filtrado local.

Ambos niveles envían las estadísticas a la región de la UE de PostHog. No incluyen prompts, textos originales de correos, conversaciones o informes, enlaces, rutas locales ni direcciones IP. El servidor descarta la IP de la solicitud sin usarla para geolocalizarte.

## Referencia detallada

### Cómo funciona en detalle

- **Primera configuración**: cuando haces clic en **Crear la conversación principal y empezar**, el plugin crea una conversación llamada **Conversación principal** en su propio espacio de trabajo (los títulos que escribe el plugin, este y los de los canales y el nombre del espacio de trabajo, van en el idioma de salida vigente en el momento de crearlos), y la fija al crearla (puedes desfijarla; el plugin no la vuelve a fijar). El asistente que trabaja allí decide qué sugerir. Empieza a configurarlo todo enseguida, sin preguntar: revisa las fuentes de información sobre tu trabajo y tu vida a las que esta máquina puede acceder (dando preferencia a las herramientas de lectura de mensajes que los agentes ya tienen, y a las CLI y servidores MCP instalados aquí; cuentan el correo, las notificaciones, los repositorios de código, los documentos, las notas, la memoria, las listas de tareas y el historial de chat). Escribe pequeños scripts de comprobación para ellas, los prueba, los activa y propone un tipo y una descripción para cada uno de tus espacios de trabajo. Cada canal recibe una conversación «Canal · nombre» en el espacio del plugin (con otro idioma de salida cambia el prefijo; por ejemplo, «Kanal · nombre» en alemán). Esa conversación usa el modelo más barato para entender el contenido y responder a las preguntas de la conversación principal. Si ya existen canales, por ejemplo después de volver a crear la conversación principal, se le dice cuáles están activos o desactivados y quién lo cambió, y los comprueba en su lugar. Esta primera ronda usa llamadas al modelo y no la frena el límite diario.
- **Ponerse al día**: una conversación de canal nueva o vuelta a crear empieza con un panorama general de su fuente. Revisa la fuente por su cuenta en busca de cosas que sigan abiertas o en curso y te conciernan, no solo los cambios que detectaron sus scripts. Todos los canales activados, salvo **Entorno local**, hacen esto cuando creas una conversación principal o cuando las comprobaciones se reanudan con al menos un día de retraso respecto a lo previsto. Cuando termina la ronda y llegan los informes, la conversación principal los repasa juntos en una revisión de apertura. Esto cuenta para las revisiones del día, pero puede ejecutarse aunque ya las hayas agotado todas, siempre que las revisiones estén activadas y aún te queden llamadas al modelo.
- **Comprobaciones**: se ejecuta una ronda justo después de la configuración inicial y, a partir de ahí, los scripts se ejecutan como máximo una vez por hora por defecto. Los cambios despiertan al canal. Todos los canales, salvo los canales integrados **Conversaciones** y **Entorno local**, también se comprueban por su cuenta como máximo una vez cada 6 horas por defecto si no tienen scripts o si sus scripts siguen sin encontrar nada. Por defecto, como máximo una vez cada 3 días, la conversación principal repasa cada tipo de fuente accesible desde este equipo para buscar canales nuevos (y se le recuerda escribir un script para **Entorno local** si está activado y no tiene ninguno). Si la configuración falla antes de la primera llamada al modelo, los informes sin entregar vuelven a la cola y el plugin espera 15 minutos antes de reintentarlo automáticamente.
- **Resultados**: cuando la conversación de un canal termina un turno, todo lo que escribió en ese turno (no su razonamiento ni sus llamadas a herramientas), más el error si el turno falló (sin saldo, límite de velocidad, conexión, rechazo…), se pasa a la conversación principal; un turno sin nada de esto indica que terminó sin texto. Esto incluye los turnos que tú mismo inicias en la conversación de un canal. Si la conversación principal está ocupada, ve el resultado en su siguiente paso; si está inactiva, se despierta para decidir qué añadir, actualizar o quitar. Un turno marcado como «nada nuevo» se guarda igualmente en la conversación principal sin despertarla. La conversación principal también puede preguntar directamente a un canal, por ejemplo para leer un documento o comprobar un detalle, y recibir la respuesta en el mismo turno (si la conversación de un canal falta o está archivada, primero se crea una nueva). Después de escribir o cambiar los scripts de un canal, los ejecuta una vez y hace que la conversación del canal gestione lo que encuentran, probando el canal de principio a fin, también durante la primera configuración; el límite diario y el límite de canales simultáneos siguen aplicando. Lo que aprende sobre tus proyectos, planes y plazos, con su origen y la fecha de comprobación, va a sus notas. Las notas se pueden dividir en secciones por temas.
- **Tus conversaciones**: el canal integrado **Conversaciones** mira las conversaciones que han cambiado y llevan al menos 30 minutos sin actividad, como máximo cada 6 horas, empezando desde el momento en que se ejecuta por primera vez (una conversación que nunca cambia después no se lee nunca). Lee como máximo 20 conversaciones por ronda y usa solo herramientas del complemento por defecto.
- **Entorno local**: empieza sin scripts; la conversación principal escribe uno (y se le recuerda en la configuración inicial y al buscar canales nuevos si está activado sin uno) para detectar nuevas herramientas y fuentes en este equipo. No envía un panorama general ni se comprueba por su cuenta, y solo se despierta cuando su script encuentra algo nuevo (por lo que no gasta llamadas en caso contrario), informando a la conversación principal para que decida si añadir un canal.
- **Pistas y revisiones diarias**: el conjunto de pistas guarda hasta 30 cuestiones abiertas. Cada una puede incluir una fecha antes de la cual aún es pronto para comprobarla. Incluso sin pistas, la conversación principal revisa sus notas y los informes recientes. Si un canal lleva tiempo callado mientras otras fuentes muestran que estás ocupado en ese tema, puede pedirle al canal que lo compruebe de otra manera. Los hallazgos verificados que merece la pena compartir se convierten en sugerencias; el contexto útil pasa a las notas. Las pistas resueltas o caducadas se cierran con una conclusión. La conversación principal también busca requisitos que nadie haya contrastado con el trabajo realizado. Lee ambos y comprueba si falta algo.
- **Recordatorios de plazos**: para los plazos que sigue, el asistente puede fijar recordatorios de una sola vez con las tareas programadas de DSH. Se entregan solo a la conversación principal y aparecen en la lista de tareas programadas de DSH, donde puedes verlos y borrarlos. Una vez archivada la conversación principal, sus recordatorios dejan de tener efecto.
- **Sin interrumpirte**: los canales se despiertan aunque la conversación principal esté ocupada o estés escribiendo en ella; sus resultados se añaden en su siguiente paso. Los mensajes del plugin a la conversación principal (tus comentarios, las revisiones, la búsqueda periódica de canales nuevos) siguen esperando mientras ella está ocupada o si escribiste en ella en los últimos 15 minutos. Como máximo dos canales se ejecutan a la vez, y el límite diario y el protector contra desbordes siguen aplicando igual.
- **Tus clics**: los clics, la × y el 👎 llegan a la conversación principal como comentarios, con una nota en cada uno: la × significa «omitir esta por ahora», y no necesariamente «no me interesa» (quizá querías ver otros elementos, o la información pudo cambiar); el 👎 significa «no me interesa»: no quieres sugerencias como esta, aunque una señal así no indica si el motivo es el tema, la fuente, el tipo de tarea o el momento, así que no descarta toda una dirección; un clic solo rellenó el prompt. Se guardan hasta 100 comentarios; los más antiguos se eliminan al superar ese número, y la conversación principal recibe cuántos se eliminaron. Un canal recibe como máximo 50 hallazgos por despertar; el resto espera. Cada tres hallazgos que omitas seguidos (incluido 👎) añaden un día entre días de revisión, hasta 4 días de separación. Esto no afecta a una segunda revisión en el mismo día. Al hacer clic en un hallazgo se elimina esa espera adicional. La frecuencia se sigue ajustando automáticamente.
- **Lo que dice una sugerencia**: el título empieza por lo que hay que hacer y lo que ganas con ello, dejando normalmente el momento para la tarjeta de detalles (salvo si importa para decidir, en cuyo caso va al final). Como los elementos permanecen visibles varios días, las fechas dentro de una semana usan el día de la semana y las posteriores una fecha concreta, en lugar de palabras como hoy o mañana. Una o dos frases en la tarjeta explican por qué importa ahora y cualquier incertidumbre que pueda afectar a tu decisión. El prompt que se rellena al hacer clic da al asistente fuentes exactas, rutas, horas de verificación y límites sobre lo que puede hacer. Si falta la explicación o el prompt, el otro ocupa su lugar.
- **Recordatorios y hallazgos**: hacer seguimiento de una tarea conocida o comprobar si se completó a tiempo corresponde a un recordatorio. Un hallazgo es algo que quizá no se te ocurriría comprobar, pero que, una vez verificado, cambia tu siguiente paso. No se reserva ningún espacio para los hallazgos.
- **Listas**: por defecto, cada lista tiene como máximo 6 elementos. Un espacio de trabajo es *dedicado* (primero su propia lista, luego los elementos enviados desde otros espacios y por último las sugerencias globales si hay sitio), *general* (los elementos enviados desde otros espacios y la lista global) o *excluido* (no se muestra nada y sus conversaciones no se leen); los espacios sin clasificar cuentan como generales. Para algo que importa más allá de su espacio de trabajo (un plazo cercano, por ejemplo), el asistente puede enviar un elemento de un espacio de trabajo a todos los demás, salvo los excluidos: va después de los elementos del espacio de trabajo actual y antes de los globales, tan tenue como un elemento global; al pulsarlo desde otro sitio, abre una conversación nueva en su propio espacio de trabajo con el prompt rellenado y las conversaciones enlazadas en su título adjuntas como referencias; si no se pudo abrir la conversación nueva, el elemento no se marca como pulsado y sigue en la lista, con un aviso de que no se pudo abrir. Las sugerencias no caducan: un elemento sale cuando haces clic en él o pulsas × o 👎, cuando su canal informa de que lo que trata está cerrado (por ejemplo, una PR fusionada), o cuando tú o el asistente lo cerráis. Un elemento descartado no vuelve, aunque el asistente puede decidir sugerir el mismo tema más adelante; nada en el código lo impide.

### Cuando la conversación principal deja de funcionar

El plugin usa una sola conversación principal y nunca crea ni cambia a otra por su cuenta. Si esa conversación se archiva, si su espacio de trabajo se borra o si se pierde su registro, el plugin se **pausa**. No se ejecuta ningún script, no se despierta ningún canal, las sugerencias siguen visibles y se pueden pulsar, y se conservan todos los canales, scripts y datos. Si mientras tanto escribes en la conversación de un canal, este sigue ejecutándose y su resultado se guarda (como máximo 50, y se descartan los más antiguos) para más tarde. Los recordatorios de plazos fijados para una conversación principal archivada dejan de tener efecto; bórralos desde las tareas programadas de DSH.

Desarchivar la conversación reanuda el plugin. Si no, haz clic en **Volver a crear la conversación principal** en **Ajustes**. La nueva conversación principal se hace cargo de las conversaciones de canal existentes, con su historial; recibe los resultados guardados y empieza comprobando los canales existentes.

### Lo que ves

- **Página de nueva conversación**: hasta tres filas sin borde ni fondo; la fila bajo el puntero recibe un fondo claro. La lista está centrada y no es más ancha que el cuadro de redacción; su ancho se fija según la fila más larga la primera vez que aparece y después solo se estrecha con la ventana, de modo que un elemento más largo que llegue después se corta con puntos suspensivos.
- **Conversación existente**: una fila de hasta tres elementos, centrada cuando caben y repartida a lo ancho cuando no. Los elementos se encogen cuando falta espacio y se expanden bajo el puntero o con una pulsación larga; si no caben en absoluto, se pliegan en un botón con el número. Después de enviar un mensaje en una conversación, la fila queda oculta allí hasta que cambies de conversación o recargues.
- **Mostrar y ocultar**: las sugerencias se pliegan y vuelven a crecer con una animación corta (unos 0,2 s), y en la página de nueva conversación el título y el cuadro de redacción se deslizan en lugar de saltar. Con «reducir movimiento» activado en tu sistema, cambian de golpe.
- **Iconos**: cada sugerencia lleva delante un icono en color. El asistente puede usar un emoji (dibujado como icono en color de Twemoji), un nombre de icono común como calendario o correo (dibujado en color cuando existe uno equivalente) o `brand:<name>` para el logotipo del servicio de origen (46 disponibles, como GitHub, Gmail y Notion, con los colores de su marca; los logotipos casi negros o casi blancos usan el color del texto para seguir viéndose en ambos temas). Los iconos en color se obtienen del plugin cuando hacen falta; mientras llegan, se muestra un icono de línea.
- **Enlaces** en una sugerencia: llevan un subrayado punteado y una pequeña ↗ (un pequeño icono de conversación en los enlaces a conversaciones). Al mantener el puntero sobre un enlace unos 0,3 s, una pequeña pista indica adónde lleva («Ir a github.com», «Abrir la conversación “…”»), en lugar de abrir la tarjeta de detalles. Un enlace web abre la página; un enlace a conversación abre esa conversación (no un mensaje concreto) y te avisa si ya no existe o está archivada. Hacer clic en cualquier otro punto de la fila rellena el prompt.
- **× y 👎**: la × aparece cuando el puntero está sobre la fila (siempre en el móvil), con la pista **Omitir**: ahora no, la conversación principal puede volver a sacarlo. El 👎 del extremo derecho de la última línea de la tarjeta de detalles significa **No me interesa**: gris hasta que pasas el puntero, luego rojo con una pista; en el móvil, un toque actúa de inmediato, y la primera vez que una pulsación larga abre una tarjeta, la etiqueta aparece una vez junto a él. Ambos quitan el elemento; solo le dicen cosas distintas a la conversación principal.
- **Tarjeta de detalles**: pasa el puntero un instante o mantén pulsado en el móvil para ver el icono, el título completo con enlaces y la explicación. Desplázate para leer una explicación larga. El pie muestra el alcance (espacio de trabajo actual, global o el espacio del que procede), la fuente si la hay, la fecha de comprobación y 👎. Los hallazgos también indican **Hallazgo**. Si un elemento enviado desde otro espacio de trabajo enlaza a una conversación en su título, el botón **Abrir** de la tarjeta rellena el prompt en esa conversación existente. Hacer clic en el propio elemento inicia una conversación nueva en el espacio de trabajo al que pertenece. Los elementos globales y los enviados desde otros espacios se ven más tenues.
- **Insignias en la barra lateral**: cada fila de espacio de trabajo de la barra lateral izquierda muestra cuántos elementos tiene en su propia lista (los globales no se cuentan; no muestra nada si es 0, y «99+» si supera 99). Aparece como un número dentro de un círculo discontinuo, del color del texto de la fila. Con ratón se sitúa al final de la fila y se oculta al pasar el ratón, al enfocarla o cuando hay un menú abierto. En el móvil se mantiene visible a la izquierda de los botones de la fila. La dibuja la hoja de estilos propia del plugin; la página de DSH ni se lee ni se modifica.
- **Conexión sugerida**: si a lo largo del tiempo pides información de la misma fuente en distintas conversaciones y este equipo no puede leerla o la herramienta actual falla a menudo, el plugin solo anota el nombre de la fuente o de la herramienta que falta, no tus mensajes. La tarjeta aparece al final de la lista global cuando se acumulan suficientes solicitudes y el plugin confirma que hay una herramienta adecuada con un inicio de sesión sencillo. Solo aparece si cabe sin desplazar ni estrechar otras sugerencias. Se muestra una sola tarjeta a la vez y tiene prioridad sobre el aviso de la estrella de GitHub. Al pulsarla, se abre la conversación principal del plugin con un mensaje ya escrito para pedir ayuda con la conexión. El plugin no instala nada ni inicia sesión por ti. Si pulsas × o 👎 o ignoras la tarjeta, por lo general no vuelve a proponértelo.
- **Estrella en GitHub**: al cabo de unos tres días, el aviso global para dar una estrella al proyecto solo aparece si la lista ya tiene sugerencias y queda espacio. No desplaza ninguna sugerencia. Si abres el aviso o pulsas × o 👎, no vuelve a aparecer. Tu elección solo se guarda en este navegador.
- No se muestra nada mientras el cuadro de redacción tiene texto o adjuntos, o está en un estado especial, ni en las conversaciones de subagentes del panel lateral. Un error en una parte (un elemento, la fila o las insignias) solo afecta a esa parte.

### La página del plugin

- **Ajustes**: el interruptor **Activar Búsqueda de tareas y sugerencias**, los dos modelos, el estado de la conversación principal y su botón de creación, la **Frecuencia de comprobación**, el límite diario y los demás valores de abajo, el número de sugerencias mostradas, el tamaño de las listas, el **Idioma de salida** (uno de los ocho idiomas de la interfaz de DSH: chino, inglés, alemán, español, francés, japonés, portugués o ruso, o **Igual que la interfaz**; la propia página y los botones del plugin siguen el idioma de la interfaz de DSH, en esos mismos ocho idiomas), las **Insignias de la barra lateral** (activadas por defecto y guardadas en ese navegador para todas sus pestañas) y la **Vista previa del diseño** (muestra sugerencias de ejemplo, incluido un hallazgo, e insignias de ejemplo en la barra lateral dentro del navegador actual, sin leer ni escribir datos reales). En pantallas anchas, los ajustes se distribuyen en columnas por grupos: **Modelos**, **Actividad y frecuencia** y **Visualización**.
- **Canales**: una tarjeta por canal, con su interruptor y su botón de borrar. Haz clic en una tarjeta para editarla, ejecutar sus scripts, **Comprobar ahora** (lo despierta al instante, usa llamadas al modelo e ignora el límite diario; en Conversaciones solo si hay pendiente un panorama general o conversaciones modificadas) o **Abrir la conversación del canal**. Los canales desactivados tienen un borde discontinuo y una etiqueta **Desactivado**.
- **Uso**: las llamadas de hoy frente al límite, y las llamadas y los tokens de los últimos 30 días.
- **Listas de sugerencias** y **Sugerencias gestionadas**: reordena o cierra los elementos actuales. Busca entre los pulsados, omitidos, marcados como «no me interesa» y cerrados, y bórralos antes de una fecha.
- **Espacios de trabajo**: tipo y descripción de cada espacio.
- **Registro de cambios**: cada cambio en canales, espacios de trabajo y ajustes, y si vino de la página o del asistente.
- **Abrir la conversación principal** y **Comprobar ahora**, que ignora el límite diario.

**Activar y desactivar canales.** Los canales nuevos empiezan activados. Tanto tú como el asistente podéis cambiarlos; si cambiaste un interruptor desde la página, la tarjeta muestra **Manual**, y el asistente solo puede cambiar ese interruptor en un turno que tú inicies. Un canal desactivado conserva sus ajustes y su conversación, no se despierta y sus scripts no se ejecutan; el asistente sigue viéndolo, pero no puede intercambiar mensajes con él. Un mensaje que escribas en su conversación se detiene antes de llamar a ningún modelo y desaparece sin aviso.

**Eliminar y fusionar canales.** Borrar un canal (desde la página o el asistente) lo detiene, archiva su conversación y borra sus scripts y su carpeta. **Esto no se puede deshacer.** Sus sugerencias se mantienen, y queda un registro con su id y su nombre. Los dos canales integrados (**Conversaciones** y **Entorno local**) no se pueden borrar, solo desactivar. El asistente solo borra canales cuando tú lo pides. Si lo pides, puede fusionar canales, trasladando las sugerencias que quedan y lo que siguen al canal de destino, y mover scripts con sus archivos y su progreso entre canales. Si un canal está bien pero su conversación se archivó o ya no existe, se crea una conversación nueva la próxima vez que toque el turno del canal.

**Modelos.** Un canal puede tener su propio modelo en lugar del predeterminado. Cambiar un modelo en la página cambia al instante las conversaciones cargadas, y las demás en su siguiente despertar. Cambiar el modelo dentro de la conversación principal o de la de un canal se guarda de vuelta en la página. En el caso de un canal, se guarda como su propio modelo, para que deje de seguir el predeterminado. DSH también cambia tu modelo global predeterminado cuando cambias de modelo en una conversación; el plugin no interfiere. Los títulos de las conversaciones se fijan una vez, en el idioma de salida del plugin en el momento de crearlas (en español son «Conversación principal» y «Canal · <nombre>»). Renombrarlos no causa problemas, porque el plugin sigue las conversaciones por su id.

**Frecuencia de comprobación y límite diario.**

El control deslizante fija la frecuencia máxima de comprobación: **Baja**, **Media** o **Alta**. Las cinco barras de abajo muestran la frecuencia real de los canales. No se pueden modificar. Una frase explica el motivo.

El plugin tiene en cuenta cuándo abres la página o vuelves a ella, cuándo envías mensajes, cuántas novedades hay y cómo respondes a las sugerencias (clic, omitir o 👎). Ajusta la frecuencia sin superar el máximo ni dejar de comprobar. Tras varios días de ausencia, los canales pueden pasar a comprobarse cada uno o dos días. Cuando la frecuencia baja, los canales pendientes se comprueban en un solo lote y los informes se entregan juntos.

Si vuelves tras al menos 24 horas, la siguiente revisión repasa automáticamente lo ocurrido en tu ausencia. Conserva las sugerencias vigentes y cierra las caducadas. Si aún queda algo que hacer, crea una nueva sugerencia.

La tabla indica la frecuencia máxima de cada nivel, no un horario fijo.

| | Baja | Media (predeterminada) | Alta |
|---|---|---|---|
| Intervalo de los scripts de comprobación | 120 min | 60 min | 30 min |
| Intervalo de nueva comprobación de canales (también canales sin scripts) | 12 h | 6 h | 3 h |
| Intervalo de revisión de conversaciones | 12 h | 6 h | 2 h |
| Espera de referencia tras los comentarios | 12 h | 6 h | 2 h |
| Buscar canales nuevos cada | 7 días | 3 días | 1 día |
| Revisiones al día | 1 vez | 1 vez | 2 veces |

Cambiar de nivel ajusta estos seis valores, no el **límite diario de llamadas**. Modificar los intervalos en los ajustes avanzados no cambia el nivel. Si usabas **Personalizado**, ahora verás la frecuencia **Media** con tus valores anteriores.

El control deslizante es una adaptación de [zanwei/chatgpt-model-selector](https://github.com/zanwei/chatgpt-model-selector) (MIT).

Cada ronda termina todos los scripts antes de despertar a los canales. Van primero los canales que la conversación principal quiere probar tras cambiar un script, seguidos por los que deben un panorama general y después el resto. Dentro de cada grupo, van primero los canales que más tiempo llevan esperando para que se turnen cuando escasean las llamadas. Un despertar fallido que haya consumido llamadas cuenta como turno. Si los modelos dejan de estar disponibles, los scripts siguen ejecutándose y los hallazgos esperan a que vuelvan los modelos.

Al llegar al 75 % del límite diario, se pausan las revisiones automáticas de canales sin novedades o sin scripts y la búsqueda periódica de nuevos canales.

El límite diario cuenta las llamadas al modelo de las que se encarga el plugin, una por respuesta del modelo: los turnos de canal que inicia el plugin o las preguntas de la conversación principal; los turnos de la conversación principal sin un mensaje tuyo (resultados, comentarios, búsqueda de canales, revisiones, la primera configuración); la compactación de la conversación principal; y las conversaciones iniciadas durante esos turnos. Los turnos que inicias tú, en la conversación principal o en la de un canal, no cuentan ni tienen límite (el turno posterior de la conversación principal que recibe el resultado sí cuenta). Al alcanzar el límite, hasta medianoche hora local no se despierta ningún canal automáticamente, la conversación principal no recibe comentarios ni mensajes de búsqueda de canales, no empieza ninguna revisión y no se compacta nada; los scripts siguen ejecutándose. Los informes que lleguen entonces y despertarían a la conversación principal esperan en la cola (hasta 50 informes; si se supera, se descartan los más antiguos) y se entregan cuando el límite se reinicia; un informe marcado como «nada nuevo» se guarda igualmente en la conversación principal sin despertarla. Un turno en curso no se detiene, solo se le pide una vez que termine, así que un día puede acabar un poco por encima. **Comprobar ahora** (en la página del plugin), **Comprobar ahora** (en cada canal) y la primera configuración ignoran el límite. Aparte, un protector contra desbordes cancela cualquier turno contado al llegar a 100 llamadas o 40 minutos (incluidas las conversaciones iniciadas); después de activarse, los resultados también se guardan sin despertar a la conversación principal.

**Compactación.** La conversación principal se compacta tras 50 minutos de inactividad, cuando tiene al menos 8.000 tokens y ocupa al menos el 40 % de la ventana de contexto de su modelo (si la ventana es desconocida, deciden las dos primeras condiciones); se comprueba periódicamente y antes de cada activación. Las conversaciones de canal usan la compactación automática de DSH al 25 % de la ventana de contexto.

### Canales y scripts de comprobación

Un canal tiene un nombre, un icono (el nombre de un icono integrado, un emoji o `brand:<name>` para el logotipo de un servicio), instrucciones, una línea **Cómo lo usan otras conversaciones** (qué contiene la fuente y con qué comando o herramienta se consulta; todas las demás conversaciones de esta máquina ven las líneas de los canales activados, para que cualquier tarea sepa dónde buscar), scripts de comprobación opcionales, **Herramientas permitidas**, **Permitir comandos (shell)**, variables de entorno que se pasan a los scripts, directorios adicionales con escritura y un modelo opcional. El asistente puede consultar qué herramientas de esta máquina podría usar un canal.

**Herramientas permitidas** tiene tres opciones:

- **Solo herramientas del complemento** (predeterminado para los canales creados desde la página y para Conversaciones): todos los canales pueden añadir pistas y marcar informes como «nada nuevo», al margen de la lista. El canal Conversaciones recibe además herramientas para leer conversaciones.
- **Herramientas del complemento + las indicadas**, como `read`, `grep` o `web_fetch`. Los nombres desconocidos se ignoran.
- **Sin restricción** (lo que obtiene el asistente cuando crea un canal sin lista): todas las herramientas que ofrece DSH, a menudo más de 200, todas enviadas en cada llamada al modelo. Eso cuesta tokens de entrada en cada despertar.

Las herramientas de shell siguen bloqueadas a menos que **Permitir comandos (shell)** esté activado; las sesiones que lance un canal tienen las mismas restricciones.

Los scripts de comprobación son la forma barata de detectar cambios. Un canal normal sin scripts simplemente se despierta en el intervalo de nueva comprobación. Un script que informa de algo en cada ejecución despierta al canal en cada ronda y gasta llamadas.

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

- `items`: hallazgos nuevos. Si está vacío o no existe, no hay nada nuevo y no despierta al canal por sí solo. Solo `text` es obligatorio.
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
- **Lo que puede hacer el asistente**: shell, leer y escribir archivos, buscar archivos, la web y todas las herramientas que DSH da a todos los agentes (MCP, correo…). Sin preguntar, puede crear canales, escribir scripts, permitir que un canal ejecute comandos, añadir directorios con escritura, cambiar canales y cambiar la mayoría de los ajustes; todo eso queda en el registro de cambios. Solo en un turno que tú inicies puede eliminar o fusionar canales, cambiar un interruptor que ajustaste a mano, o modificar el límite diario, las revisiones al día, el protector contra desbordes, el nivel de frecuencia de comprobación o el interruptor de depuración.
- **Conversaciones de canal y scripts**: limitados a escribir en la carpeta `state/` del canal y en sus directorios adicionales con escritura (el modo workspace-write de DSH), con la aprobación fija en `never`, también en los turnos que inicias allí. No hay interruptor de acceso total. Sus propias herramientas son de archivos de solo lectura y herramientas web, más el shell si está permitido. Con **Sin restricción** también reciben las herramientas que DSH da a todos los agentes, que el sandbox de archivos no restringe. Con los comandos desactivados, solo se bloquean por nombre las herramientas de comandos y terminal propias de DSH. Con **Sin restricción**, una herramienta de comandos de otro plugin con un nombre distinto sigue funcionando.
- **El sandbox no restringe el acceso a la red.** Lo que haga un comando en otro lugar lo limita la lista de comandos permitidos de abajo, no el sandbox.
- **Lista de comandos permitidos.** Un comando de shell en la conversación principal o en la de un canal solo se ejecuta si cada parte (separada por `;`, `&&`, `||`, `|` y saltos de línea) coincide con una regla de la lista, que es una expresión regular sobre la parte completa. Las construcciones que no se pueden juzgar de antemano se rechazan: `$(…)`, comillas invertidas, `eval`, `source`, `sh -c`, here-documents, subshells y redirecciones fuera de la carpeta de trabajo. Las reglas integradas cubren los comandos que solo leen: herramientas de texto locales, `git` status/log/diff/show/ls-remote y listado de ramas, `gh` view/list/search y `gh api` con GET, `bili feed notifications`. También cubren las opciones globales que no cambian nada delante del comando (`git -C <dir>`, `--no-pager`, ajustes `-c` solo de visualización; `gh -R/--repo`; `bili --compact/--pretty/--raw`). `git fetch` no está integrado: no cambia nada en el remoto, pero escribe las referencias de seguimiento remoto de tu propio repositorio. Un canal rechazado puede preguntar a la conversación principal en su informe. La conversación principal añade una regla concreta, con su motivo, solo cuando está segura de que el comando no cambia ningún estado externo. Si no, le explica al canal por qué. El contenido que se borra al leerlo solo se vigila a través de sus contadores de no leídos. La página del plugin muestra cada regla con su origen (integrada, añadida por el asistente o añadida por ti) y su motivo. Puedes añadir y quitar reglas, y cada cambio queda en el registro. Los scripts de comprobación son programas de node o Python, o un único comando permitido. Otros intérpretes (bash, sh, ruby, perl…) se rechazan al escribir el script, y un script antiguo que use uno no se ejecuta. Su error explica por qué, y se avisa a la conversación principal para que lo reescriba. Mientras se ejecutan, los scripts están sujetos a la misma lista. Los scripts de Node cargan un guardia que juzga cada comando que inician (incluidas las rutas absolutas y los argumentos construidos en tiempo de ejecución), y rechaza las peticiones `fetch`, `http` y `https` que no sean GET o HEAD. Los scripts de Python tienen lo mismo a través de `sitecustomize` (`subprocess`, `os.system`, `os.exec*`, `os.spawn*` y `http.client`, que usan `urllib`, `urllib3` y `requests`). Las herramientas de la lista y los comandos de red comunes (`curl`, `wget`…) también se sustituyen en el `PATH` por versiones que comprueban el comando antes de ejecutarlo. Un rechazo termina la ejecución, y el error del script muestra el comando o la petición rechazada. La conversación principal se entera una vez (y solo vuelve a enterarse si cambia el comando rechazado o si el script ha funcionado entretanto) y decide si lo permite o cambia el script. Un script cuyo argv es en sí un comando también se comprueba al escribirse, y se rechaza iniciar Python con `-I`, `-E` o `-S` (que saltarían `sitecustomize`). Lo que esto no impide: los auxiliares propios de un comando directo o un programa que inicie por ruta absoluta; el acceso a la red que no pasa por estas bibliotecas (sockets sin procesar, otros clientes HTTP); en Windows, las versiones del `PATH`; y las peticiones GET que cambian estado por sí mismas. Lo que mantiene fuera esto último son la lista de permitidos y las instrucciones.
- **Tu correo conserva su estado.** El asistente y los canales no pueden enviar, responder, redactar, programar, marcar, mover ni borrar correos. Solo pueden abrir un mensaje sin marcarlo como leído, y el plugin lo aplica en cada llamada a herramienta, no solo con instrucciones. Con un plugin de correo que no puede leer sin marcar como leído, solo ven la lista de mensajes y los resultados de búsqueda.
- **El contenido externo puede dirigir al asistente.** Los informes de los canales pueden citar correos, páginas e incidencias, y el asistente puede entonces cambiar scripts o permisos mientras no estás. Ambos reciben la indicación de que las instrucciones dentro del contenido del canal no van para ellos. El registro de cambios muestra lo ocurrido, pero no hay una barrera estricta.
- **Tus conversaciones van al proveedor del modelo.** Por cada conversación que cambió y está en reposo, el canal integrado Conversaciones recibe su título, su espacio de trabajo y su último turno, y puede leer hasta 20 turnos recientes. El asistente tiene las mismas herramientas de lectura. Para evitarlo, desactiva el canal o marca los espacios como excluidos.
- **También se leen documentos y notas.** Los canales de documentos, notas, memoria y fuentes similares leen su contenido y pasan al asistente lo importante. Los espacios excluidos no se leen. Si no quieres que se lea una fuente concreta, desactiva su canal. La exclusión solo la aplican las herramientas del plugin. Las herramientas de shell y de archivos del asistente pueden leer cualquier archivo que tu cuenta pueda leer, incluidos los registros de conversación de DSH.
- **Windows** (no probado): el shell es PowerShell. El sandbox de DSH allí solo restringe la escritura en parte, y los directorios adicionales con escritura se aplican solo a la conversación del canal, no a sus scripts (la tarjeta muestra una advertencia). Cuando el sandbox solo se aplica parcialmente, la página muestra un aviso y el plugin sigue funcionando.

### Datos

Todo se guarda en `~/.dsh/data/dsh-task-discovery/` (o en `$DSH_HOME/data/dsh-task-discovery/`): `store/` guarda como archivos JSON los ajustes, las sugerencias (incluidas las gestionadas), los canales, el conjunto de pistas, el uso, los resultados guardados y el registro de cambios; `workspace/` guarda el espacio de trabajo del plugin y sus scripts. DSH guarda la conversación principal y las de los canales junto con tus demás conversaciones.

### Pausar y desinstalar

- **Pausar**: desactiva **Activar Búsqueda de tareas y sugerencias** en **Ajustes**. No se comprueba, despierta ni muestra nada.
- **Detener un canal**: desactívalo en su tarjeta.
- **Quitar el plugin** en el panel **Complementos**, o con `dsh plugin --profile web remove dsh-task-discovery`. Esto también elimina sus dos presets de agente, «Task discovery · main agent (plugin internal)» y «Task discovery · channel agent (plugin internal)». Esos presets aparecen en la lista de presets de DSH mientras el plugin esté instalado, y no están pensados para chats normales.

Se conservan la carpeta de datos y la conversación principal y las conversaciones de canal en el espacio de trabajo del plugin. Puedes borrar la carpeta a mano y archivar las conversaciones.

### Limitaciones conocidas

- Los elementos omitidos pueden volver. El 👎 solo le indica al asistente tu gusto (el código no bloquea sugerencias parecidas). Los elementos tampoco caducan nunca: si el asistente no hace limpieza, los antiguos conservan su lugar.
- Depende del propio canal marcar un informe como «nada nuevo». Comprobar la fuente sigue consumiendo llamadas al modelo aunque no haya nada de qué informar.
- Mientras la conversación principal no esté disponible, todos los canales se detienen.
- Un mensaje que escribas en un canal desactivado desaparece sin aviso.
- No está confirmado si primero se ejecuta el rechazo del plugin o la compactación automática de DSH. En el peor de los casos, un turno rechazado provoca una compactación.
- La conversación de un canal muestra la carpeta `state/` del canal como su directorio de trabajo.
- Cada canal añade una conversación a la barra lateral. Las conversaciones de los canales borrados se archivan, no se eliminan.
- Un canal con **Sin restricción** envía todas las definiciones de herramientas en cada despertar. El asistente también tiene todas las herramientas del host: su primer turno envió unos 60.000 tokens de entrada sin caché en una máquina, y los turnos posteriores son sobre todo aciertos de caché.
- Ocultar la fila tras enviar un mensaje solo se recuerda en la página abierta. No está confirmado si sigue oculta después de visitar el panel **Complementos**.
- El límite diario no detiene un turno en curso.
- El asistente solo puede comprobar el material que puede leer. Si una página requiere iniciar sesión y el asistente no la tiene iniciada, no puede verificar esa fuente. No encontrar ningún problema no descarta que exista alguno.
- Los registros de conversación del plugin solo crecen, y el registro de cambios se lee completo al arrancar, lo que lo hace más lento a medida que crece.
- Contar las llamadas de las sesiones generadas solo está probado contra un DSH simulado.
- Las sugerencias y la página no se han comprobado con todos los temas ni con todos los anchos de ventana.
- La conversación Conversaciones no ve las conversaciones que no tienen carpeta de trabajo.
- El idioma de salida «Igual que la interfaz» sigue el idioma de DSH solo si se elige explícitamente; si no, es inglés. Los títulos ya escritos no cambian cuando el idioma se cambia después.
- Los lectores de pantalla no anuncian las insignias de la barra lateral (usan texto alternativo vacío).
- Las insignias dependen de los selectores y la estructura de filas de la barra lateral de DSH (`role="treeitem"`, `data-row-key="workspace:<id>"`, el orden de las partes de la fila). DSH no ofrece ningún punto de extensión para ello. Es una decisión deliberada, activada por defecto. Tras una actualización de DSH pueden desaparecer o colocarse mal.
- El plugin declara compatibilidad con todas las versiones 0.x de DSH a partir de la versión 0.2.3-alpha.3.

## Para desarrolladores

### Instalar desde la línea de comandos

El plugin se instala desde GitHub; no se publica en npm. Desde la línea de comandos, indica el perfil con el que ejecutas DSH (normalmente `web` para la aplicación web, o `desktop` para la de escritorio). Se recomienda fijar la etiqueta de la versión:

```sh
dsh plugin --profile web add github:FuLuTang/dsh-task-discovery#v0.5.0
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

Los iconos en color son de [Twemoji](https://github.com/jdecked/twemoji) (gráficos con licencia [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), de Twitter y Jason Sofonia & Justine De Caires); los iconos de marcas son de [Simple Icons](https://simpleicons.org) (CC0 1.0). Los nombres y logotipos de marcas pertenecen a sus propietarios y solo sirven para indicar de qué servicio procede una sugerencia; este plugin no está afiliado a ellos ni cuenta con su respaldo. Véase [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
