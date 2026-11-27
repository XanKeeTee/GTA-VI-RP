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

Crea un foro privado para el staff y el bot, selecciona Galería y añade las etiquetas exactas Soporte técnico, Dudas, Reporte, Donaciones y Apelación. Copia su ID a TICKET_FORUM_ID en .env y reinicia. El bot necesita ver el foro, crear publicaciones, enviar mensajes en hilos, adjuntar archivos y gestionar hilos.

Prueba el cierre con un ticket de prueba. Verifica la etiqueta y los adjuntos en el foro, el mensaje directo y el borrado del canal original.

## Categorías de tickets abiertos

Usa TICKET_CATEGORY_ID para Tickets · Sin asignar. Crea otra categoría para Tickets · En revisión y copia su ID a TICKET_REVIEW_CATEGORY_ID. Al arrancar, el bot coloca los tickets abiertos que ya existían en su categoría. Al asignar un ticket, mueve su canal conservando los permisos individuales. El bot necesita Gestionar canales y acceso a ambas categorías.

## Revisión de fallos y sugerencias

Crea un foro privado de revisión, separado del archivo, con las etiquetas Fallo y Sugerencia. Da acceso al equipo de revisión y permite que el bot cree publicaciones. Añade su ID a TICKET_FEEDBACK_FORUM_ID y reinicia. Dentro de un ticket abierto, el staff puede ejecutar /enviar-a-revision y elegir el tipo y redactar el resumen. La publicación incluye el formulario inicial y copia los mensajes visibles, con enlaces y archivos adjuntos, tal como estaban al ejecutar el comando.
