# Tickets para Discord

Bot para un servidor. Cada categoría tiene su propio formulario de entrada, y un jugador puede mantener un ticket abierto por categoría. El canal lo pueden ver el jugador, el staff, el bot y quienes tengan el permiso Administrador de Discord.

## Instalación

1. Crea una aplicación con bot en el [portal de Discord](https://discord.com/developers/applications). En **Bot**, activa **Message Content Intent**. Instala la aplicación en tu servidor con los ámbitos **bot** y **applications.commands**.
2. Da al bot permisos para gestionar canales y editar sus permisos (**Gestionar canales** y **Gestionar roles**), además de ver canales, enviar mensajes, adjuntar archivos y leer el historial. Dale acceso al foro de archivo. No necesita Administrador.
3. Crea el rol de staff, una categoría de tickets y un foro de archivo privado. Quita a @everyone el permiso de ver el foro de archivo y revisa qué otros roles pueden verlo.
4. Con Node.js 24.17 o superior, ejecuta estos comandos desde el proyecto. Rellena el token y los IDs en tu copia local de .env antes de iniciar. Discord permite copiar IDs con el modo desarrollador.

```powershell
npm ci
Copy-Item .env.example .env
notepad .env
npm start
```

5. Ejecuta /panel-tickets en el canal de soporte con una cuenta que tenga **Gestionar servidor**. El bot publica el menú para los jugadores.

## Flujo e historial

El staff puede asignarse un ticket y cerrarlo indicando el motivo. Tras publicar el resumen de cierre en el foro de archivo, el bot elimina el canal del ticket. El bot envía por privado al jugador el número y la resolución. Con /historial-ticket numero:1, el staff puede descargar el historial JSON en una respuesta privada, incluso si el canal original fue borrado.

SQLite guarda la apertura, la asignación, el cierre, el borrado del canal y los mensajes, ediciones y borrados que recibe el bot, con hora UTC. Las versiones se agrupan por ID de mensaje. En un borrado puede faltar el autor en el evento de Discord. El evento tampoco identifica a la persona que ejecutó el borrado. De los adjuntos se guardan metadatos y enlaces, que pueden caducar. Los cambios producidos mientras el bot está desconectado pueden faltar.

Conserva la carpeta data en almacenamiento persistente. Para copiarla manualmente como respaldo, detén el bot antes de copiarla. Para un piloto, prueba con una cuenta sin permisos de staff que no vea tickets ajenos, edita y borra un mensaje de prueba, cierra el ticket, reinicia el bot y vuelve a exportar el historial.

## Expediente interactivo

Reinicia el bot después de actualizar. Los tickets nuevos tendrán una ficha que cambia al asignarlos y cerrar el caso. En un ticket anterior, el staff puede ejecutar /ficha-ticket para publicar la ficha con su historial existente.

**Reconstruir la escena** abre la cronología paginada en una respuesta visible solo para quien la solicita y requiere el rol de staff o Administrador. El JSON de /historial-ticket sigue disponible para ver el texto completo y los metadatos de adjuntos.

Para probarlo, abre un reporte como jugador y asígnalo como staff. Comprueba que desaparece el botón de asignación. Al cerrar, el foro de archivo recibe el resumen y el botón Descargar HTML. El botón entrega el HTML en privado al staff.

## Foro de archivo

Crea los seis foros privados indicados en Permisos por rango, copia sus IDs a .env y reinicia. Puedes seleccionar Galería. Las etiquetas de archivo son opcionales si el foro permite publicar sin etiqueta. El bot necesita ver el foro, crear publicaciones, enviar mensajes en hilos, adjuntar archivos y gestionar hilos.

Prueba el cierre con un ticket de prueba. Verifica la etiqueta y los adjuntos en el foro, el mensaje directo y el borrado del canal original.

## Categorías de tickets abiertos

Usa TICKET_CATEGORY_ID para Tickets · Sin asignar. Crea otra categoría para Tickets · En revisión y copia su ID a TICKET_REVIEW_CATEGORY_ID. Al arrancar, el bot coloca los tickets abiertos que ya existían en su categoría. Al asignar un ticket, mueve su canal conservando los permisos individuales. El bot necesita Gestionar canales y acceso a ambas categorías.

## Revisión de fallos y sugerencias

Crea un foro privado de revisión, separado del archivo, con las etiquetas Fallo y Sugerencia. Da acceso al equipo de revisión y permite que el bot cree publicaciones. Añade su ID a TICKET_FEEDBACK_FORUM_ID y reinicia. Dentro de un ticket abierto, el staff puede ejecutar /enviar-a-revision y elegir el tipo y redactar el resumen. La publicación incluye el formulario inicial y copia los mensajes visibles, con enlaces y archivos adjuntos, tal como estaban al ejecutar el comando.

## Panel general y cambio de servidor

Ejecuta /panel-tickets en un único canal de ayuda. El menú reúne todas las categorías y abre el formulario correspondiente.

Para cambiar de servidor, instala la misma app de Discord allí y configura GUILD_ID, STAFF_ROLE_ID, TICKET_CATEGORY_ID, TICKET_REVIEW_CATEGORY_ID y los seis IDs de archivo con los valores nuevos. Configura TICKET_FEEDBACK_FORUM_ID si usas el foro de revisión. Usa TICKET_DB_NAME=tickets-produccion.sqlite para separar los datos de producción de la base de pruebas y guarda ambas en el volumen persistente.

## Permisos por rango

Usa STAFF_ROLE_ID para el rol común del staff y configura STAFF_SUPPORT_ROLE_ID y STAFF_TRAINEE_ROLE_ID si esos rangos tienen roles separados. STAFF_MODERATOR_ROLE_ID y STAFF_ADMIN_ROLE_ID son obligatorios. Configura STAFF_LEAD_ROLE_ID y STAFF_FOUNDER_ROLE_ID con los roles de Encargado de Staff y Fundador si los usáis. Las cuentas con el permiso Administrador de Discord pueden acceder a todos los casos.

Configura seis foros privados y permite al bot publicar y gestionar hilos. Mantén denegado Ver canal para @everyone y concede acceso por roles, sin permisos individuales salvo los del bot.

| Variable | Foro | Acceso |
|---|---|---|
| TICKET_SUPPORT_FORUM_ID | archivo-soporte | Todo el staff |
| TICKET_QUESTIONS_FORUM_ID | archivo-dudas | Todo el staff |
| TICKET_REPORT_FORUM_ID | archivo-reportes | Todo el staff |
| TICKET_APPEAL_FORUM_ID | archivo-apelaciones | Moderador en adelante |
| TICKET_CK_FORUM_ID | archivo-ck | Administrador en adelante |
| TICKET_DONATION_FORUM_ID | archivo-donaciones | Encargado de Staff y Fundador |

Al arrancar, el bot vuelve a aplicar los permisos a los tickets abiertos de su base de datos. Los mensajes y publicaciones que ya existan en el foro anterior conservan los permisos de ese foro. Si hay expedientes sensibles antiguos, mantén ese foro privado para Administración y usa un foro general nuevo.

Dentro de una apelación vinculada, /invitar-sancionador permite que Moderación dé acceso al miembro de Soporte que registró la sanción. El invitado participa en el chat y los comandos de gestión se rigen por el rango. /enviar-a-revision sigue disponible en cualquier categoría para el staff que la gestiona y copia la conversación al foro de revisión.

## Entradas y salidas

El bot publica entradas y salidas de miembros humanos en MEMBER_LOG_CHANNEL_ID. Activa Server Members Intent en el portal de Discord y concede al bot Ver canal, Enviar mensajes e Insertar enlaces en el canal de registro.

Para identificar invitaciones, habilita **Server Members Intent** en Developer Portal. El bot ya solicita Guild Invites Intent al conectarse. El bot necesita gestionar invitaciones para leer sus usos y Ver registro de auditoría para distinguir salidas voluntarias de expulsiones o baneos. Las invitaciones de un solo uso, ya eliminadas, o usos simultáneos pueden quedar sin atribución.
