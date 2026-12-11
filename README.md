# Signal Interpreter

> **0.10.65 (candidato mínimo):** recuperación segura ante timeout de VALIDATE mediante una nueva autorización solo después de confirmar la cancelación exacta. Conserva límites, guardias y funcionalidades de .64. No garantiza recuperar toda llamada ni acredita causa histórica. Aceptación operativa separada.
>
> 0.10.64: corrección integral de overlays de inicio, menú y llamada; prioridad de los controles nativos y del dial pad, compactación y ocultamiento adaptativos. Aceptación operativa separada.

> **Frente de trabajo — núcleo operativo único:** [Objeto canónico de Signal Interpreter](docs/frentes/signal-interpreter/OBJETO-CANONICO.md). Gobierno, estado, pendientes y prompts vigentes en esa carpeta; [historia íntegra del sprint](docs/frentes/signal-interpreter/antecedentes/TRANSCRIPTION-SPRINT-CANONICAL.pre-1.9.md). La ruta documental anterior es solo una remisión compatible, no otro estado.


Asistente independiente para interpretación médica en tiempo real sobre Cloud Interpreter.

> **Candidato acumulativo 0.10.65 (pendiente de certificación):** la sección Transcripción informa que la captura está desactivada temporalmente. Se retiraron Live Caption, su host Native Messaging, el puente Windows UI Automation, el laboratorio y el overlay de subtítulos. El visor Historial de transcripción conserva sesiones ya almacenadas y notas manuales, pero no captura audio.
>
> El overlay Auto-Answer se muestra en My Profile, Appointments y Statistics únicamente cuando no hay una llamada activa. Tiene un switch dentro del propio panel. El menú Overlays controla el panel Auto-Answer y el overlay de ingresos; Mostrar ambos overlays restaura ambos. El overlay de ingresos sigue limitado a llamadas.
>
> Las notas de versiones anteriores que aparecen más abajo son archivo histórico; no describen el candidato actual 0.10.65.

## Uso portable — Windows + Chrome · versión 0.10.65

El ZIP certificado para el SHA exacto contiene la extensión cargable: `manifest.json` está en la **raíz** de la carpeta extraída, no dentro de `extension/`.

1. Descarga el ZIP de la versión certificada, comprueba su SHA-256 y extráelo en una carpeta estable y escribible. No lo extraigas encima de una versión anterior ni mezcles carpetas; conserva .64 para reversión.
2. Fuera de una llamada activa y con la misma cuenta de Windows que ejecuta Chrome, ejecuta **`INSTALAR.ps1`** para validar versión, identidad e inventario SHA-256. No instala un puente nativo de captions ni reinicia Chrome. `PREPARAR-Y-CARGAR.cmd` añade la apertura de la página de extensiones; no equivale a carga efectiva.
3. En `chrome://extensions`, activa el modo desarrollador y elige **Cargar descomprimida**. Selecciona la **raíz extraída** que contiene `manifest.json`; no selecciones `extension/` ni muevas la carpeta después de cargarla. Desactiva una copia anterior de Signal Interpreter para evitar duplicados.
4. Comprueba que Chrome muestra la versión `0.10.65`. El atajo global del micrófono es `Ctrl+Shift+.` (`Ctrl+Shift+Period`); el control del popup funciona también desde la pantalla de espera.
5. Ejecuta `PROBAR.ps1` para comprobar inventario y perfil Chrome. La confirmación de carga y la aceptación operativa son independientes; no se provoca una llamada ni se activa el micrófono durante la instalación. Transcripción permanece desactivada.

### Prueba local del micrófono · 0.10.65

La captura local mediante `getUserMedia()` permanece habilitada para comprobar el dispositivo y su nivel de señal. El mute fail-closed se aplica cuando una pista entra en un emisor WebRTC; la prueba local no se añade a la llamada ni envía audio.

### Protección de micrófono y recuperación de emergencia · 0.10.65

- El guardián comparte el estado de mute entre reinyecciones y enruta las órdenes a todos los frames de la pestaña.
- Al entrar en llamada, la activación exige encontrar y verificar una pista WebRTC saliente real; un frame sin pista no invalida otro frame que sí la tenga.
- **Desbloqueo de emergencia:** `Ctrl+Alt+Shift+M` libera las pistas de audio que el guardián conoce y detiene su watchdog. En páginas que ya tenían el guardián 0.10.52, conserva una capa pasiva de compatibilidad: la versión anterior no guardó referencias a los métodos WebRTC originales, por lo que no es posible restaurarlos literalmente sin recargar la página. Esa capa evita que el wrapper antiguo vuelva a silenciar pistas nuevas.
- La emergencia queda enclavada hasta recargar la página; recargar o abandonar la pestaña también destruye el contexto JavaScript de una versión anterior.
- El desbloqueo evita dejar el micrófono silenciado por la extensión; no puede revivir una pista terminada ni sustituir la prueba acústica del operador.

### Diagnóstico de salida de audio de pestaña · 0.10.51

En My Profile o en la pantalla de espera, abre el popup y pulsa **Probar salida**. La extensión captura el audio de esa pestaña, emite un tono sintético, devuelve el flujo capturado a los auriculares y mide la señal. Confirma **Sí, lo escuché** o **No lo escuché**. Sin confirmación auditiva no se informa PASS. No se solicita micrófono ni se conserva o transmite audio. La prueba se bloquea durante llamadas y fuera de la ruta de perfil.

### Switch global del micrófono · 0.10.51

- El switch está disponible desde el popup aunque Cloud Interpreter esté en la pantalla de espera/perfil.
- En espera, el clic puede dejar el switch verde como **MIC ON · preparado**. Ese estado guarda la intención del operador; la pista saliente y cualquier captura de llamada permanecen en mute porque todavía no hay llamada activa.
- Cada llamada nueva fuerza **MIC OFF**. El operador debe encenderlo manualmente cuando la llamada esté activa. El clic dentro de llamada solo se considera aplicado cuando el guard verifica `MediaStreamTrack.enabled` y la pista/sender saliente.
- Al terminar, desconectarse o perderse la sesión, el sistema vuelve a silenciar.
- **Probar micrófono** sigue siendo una comprobación local independiente del dispositivo físico; no activa la pista saliente ni sustituye la prueba durante una llamada.

### Transcripción

La captura automática de transcripción permanece desactivada temporalmente en 0.10.65. No se carga Live Caption ni un host Native Messaging de captions y no se adquiere audio para transcribir. El historial almacenado de sesiones y las notas manuales continúan accesibles mediante Historial de transcripción y notas.

El relay de observabilidad utiliza su endpoint HTTPS de Vercel y no depende de un host Native Messaging de captions. Las pruebas locales de micrófono, mute y salida acústica son herramientas distintas y permanecen separadas de la transcripción.

### Carga local

Ejecuta PREPARAR-Y-CARGAR.cmd para validar identidad e inventario SHA-256 del paquete. Después, en chrome://extensions, activa Modo de desarrollador y selecciona Cargar descomprimida sobre la carpeta raíz que contiene manifest.json. No se instala ni registra un host de captions, no se reinicia Chrome y no se abre una llamada real.

## Funciones Cloud

Auto-Answer, OPI/VRI, Online/Offline, llamadas perdidas, cronómetros, ingresos, USD/MXN, overlay, espejo de pantallas, telemetría persistente/exportable y sonido continúan siendo específicos de app.cloudinterpreter.com.

## Carga local

En 0.10.51, usa **Cargar descomprimida** sobre la carpeta raíz que contiene `manifest.json`. Ejecuta primero `PREPARAR-Y-CARGAR.cmd` (o `INSTALAR.cmd`) para que `INSTALAR.ps1` prepare y registre automáticamente el puente incluido. No ejecutes manualmente `extension/native/register-caption-host.ps1` en este flujo.

No se instala un servicio de Windows, Scheduled Task, watchdog ni servidor localhost.

## Pruebas

La prueba de transcripción está en tools/groq-transcriber-tests.mjs y valida endpoint, modelo, parámetros de Groq, segmentos y redacción de credenciales.
## Persistencia automática de observabilidad

La observabilidad de Signal Interpreter cubre dos planos: telemetría de la propia extensión y observación superficial de Cloud Interpreter.

- La extensión observa reactivamente el uso real de `app.cloudinterpreter.com` y conserva los eventos en IndexedDB.
- El envío se dispara por eventos críticos, umbral, ventana temporal y una alarma periódica de aproximadamente 1 minuto.
- Los batches saneados salen de Chrome hacia el **relay HTTPS de Vercel**, que los valida y publica en GitHub (`observations/inbox/`) usando `GITHUB_TOKEN` solo en el entorno de servidor. No existe servidor local intermedio ni se entrega ese token a la extensión.
- GitHub Actions transforma el inbox en batches históricos, snapshots, deltas, índices, manifest y health remoto.
- La observación de plataforma conserva evidencia estructurada sobre URL, DOM/HTML renderizado, CSS, JavaScript entregado al navegador, recursos, controles y cambios observables, sin almacenar secretos, cuerpos de red ni código server-side privado.
- La observación distingue evidencia observada, inferencia, hipótesis y desconocido.
- El paquete derivado alimenta obligatoriamente el siguiente ciclo de desarrollo mediante un delta semántico.
- No se requieren Node.js residente, Native Messaging, Scheduled Tasks, watchdogs, supervisores, hosts nativos ni servidores `localhost` en Windows.

### Diagnóstico de llamadas entrantes y autocontestador · 0.10.39

La captura del diálogo y del botón `Connect` funciona aunque la acción automática esté bloqueada. Cada intento registra un `attemptId`, modalidad, estado del botón, readiness desglosado, motivo de bloqueo, autorización, clic, ruta de llamada y desenlace. El guard de presencia continúa siendo fail-closed: tras reinicio del worker, pérdida de continuidad, inactividad/bloqueo o cambio de configuración, hay que re-confirmar disponibilidad desde el popup. No se desactiva ni se rearma automáticamente.

El informe móvil de los últimos diez minutos se publica en:

- `observations/latest/incoming-calls-10m.md`: resumen humano por intento.
- `observations/latest/incoming-calls-10m.json`: timeline, latencias, estado de botón/readiness y señales ausentes.

Solo cuenta una llamada como perdida con `MISSED_CALL_CLASSIFIED`. Timbrado sin diálogo se etiqueta `ring_unmatched`; clic sin ruta es `connect_failed_no_route`; los intentos sin evidencia terminal permanecen inconclusos. No se confunde la señal de timbrado con una llamada perdida.

Cada batch incluye `relayReceivedAt` estampado por el servidor para medir la recepción y corregir el desfase del reloj del equipo. Health usa límites de 2 minutos (fresh), 5 minutos (stale), señala lotes pendientes y divergencia de versión. El workflow `observability-freshness` comprueba la frescura cada dos minutos.

La aceptación de producción exige además la prueba del operador en Chrome con la versión 0.10.39, presencia rearmada, estado online, candado de laboratorio apagado y una llamada OPI controlada. CI con DOM sintético no prueba una llamada real ni reemplaza esa aceptación.

La arquitectura canónica está documentada en `docs/OBSERVABILITY-ARCHITECTURE-BROWSER-GITHUB-v2.md`.



## Auto-recuperación y diagnóstico del overlay (0.10.29)

La activación de los dos paneles tiene etapas observables: detección de ruta, reconciliación de contexto, montaje del DOM/Shadow DOM, confirmación de visibilidad y recuperación. El overlay de subtítulos trata una ruta real `/call/<ID>` como evidencia local válida mientras el estado del service worker se sincroniza, y reintenta el saludo cuando el runtime falla. Un watchdog de ruta SPA verifica el montaje durante una llamada. El panel de ingresos cuenta con un watchdog independiente del observador de Auto-Answer/telemetría, por lo que esos ajustes no pueden impedir que detecte la llamada.

Los eventos de diagnóstico incluyen razón de bloqueo, estado del contexto, pestaña de origen conocida, conexión del host, Shadow DOM, visibilidad, tamaño del panel, fallos/reintentos y antigüedad del último caption. El paquete por llamada conserva estos eventos en el grupo `overlayActivation`. Se omiten el texto transcrito, audio, credenciales y rutas con el ID bruto de llamada.

## Informe automático después de la llamada

Cuando Signal Interpreter detecta la pantalla de estrellas de calificación, registra el evento explícito `CALL_RATING_STARS_CONFIRMED`. Al cerrar la llamada, incluye un checkpoint final con el registro de duración e ingresos y drena el transporte de observabilidad hasta el número de secuencia de cierre, o conserva ese objetivo para reintentar.

GitHub Actions genera o actualiza:

- `observations/latest/latest-call-report.md`: resumen de lectura rápida para la siguiente sesión de trabajo.
- `observations/latest/latest-call-report.json`: informe estructurado completo.
- `observations/call-reports/index.json`: índice de informes por referencia opaca.
- `observations/call-reports/YYYY-MM-DD/`: historial por llamada.

Los informes incluyen duración observada/plataforma/facturable asumida, modalidad, estado y fuente de cierre, ingreso estimado, errores y warnings, cobertura de audio/micrófono/transcripción, métricas de rendimiento/red, señales de plataforma y runtime, evidencia de estrellas visibles y datos que faltan. La categoría `complete` requiere el checkpoint final; de lo contrario, el reporte queda `partial` y enumera las lagunas.

La presencia de estrellas no prueba qué puntuación se seleccionó ni que se envió. El reporte omite audio y transcripciones crudas, secretos, credenciales y el ID bruto de la llamada. No requiere un servicio local ni un endpoint Vercel nuevo.

## Overlay de subtítulos (0.10.28 — registro histórico, micrófono fuera del alcance vigente)

La versión 0.10.28 corrige la atribución de hablantes: Cloud Interpreter usa el canal de audio comprobado (pestaña = cliente; micrófono = LEP) y no infiere la identidad del hablante solo por el idioma detectado. Mantiene captions bilingües desde micrófono verificado, fragmentos de 1.8 s y no fuerza la activación del micrófono. Para el video de prueba autorizado, el popup permite iniciar y detener una captura de audio de pestaña independiente; no utiliza el micrófono ni incorpora segmentos a la transcripción oficial. Teléfonos y direcciones detectados se pueden copiar con un clic; Ctrl+clic abre Google Maps para direcciones y una búsqueda en Google para teléfonos; Ctrl+Mayús+clic consulta términos en Linguee; Ctrl+clic sobre texto común no abre búsquedas. El manifiesto declara `clipboardWrite` para reforzar la copia literal cuando se usa el fallback `execCommand('copy')`, que Chrome recomienda para extensiones. Las búsquedas se abren mediante el service worker y destinos permitidos.

El overlay conserva su historial desplazable, controles para mover/redimensionar, posición automática y alcance source-only/all-tabs. El historial hablado se retiene en chrome.storage.session, no en almacenamiento local duradero. Consulta docs/versions/0.10.28.md para el alcance, los controles y los límites de validación.

## Histórico superado: corrección de transcripción 0.10.32 — exclusivamente audio entrante

El relato único del esfuerzo y sus límites está en [el documento canónico](docs/frentes/signal-interpreter/antecedentes/TRANSCRIPTION-SPRINT-CANONICAL.pre-1.9.md#13-alcance-vigente--calidad-de-vida-para-interpretación-telefónica). El preview de llamada puede funcionar sin consola ni sesión durable; no solicita ni captura el micrófono. Prepare el host y la clave local con `extension/PREPARE-CAPTIONS.cmd` bajo su cuenta Windows normal, fuera de una llamada, y recargue la extensión. Si Chrome exige invocación, abrir el popup existente en la pestaña de Cloud Interpreter reintenta la captura.

Los informes de cierre exponen `captionDiagnosis` y `exportEvidence`; la publicación del checkpoint no espera a consultas de ingresos. La evidencia de audio sintético/fixtures no sustituye una llamada real en Cloud Interpreter.

## Histórico: hotloading del overlay 0.10.33

La recuperación reinyecta núcleo y overlay en pestañas Cloud existentes y verifica versión/host montado mediante un probe. Reemplazar el runtime desmonta listeners, timers y observadores anteriores; el historial se rehidrata sin duplicar el panel. La recarga coordinada conserva el contexto de llamada y se bloquea si no verifica la pestaña o una vía de recuperación configurada. No recarga la página de llamada ni captura el micrófono.

La carpeta nueva puede prepararse en el escritorio con Chrome abierto, separada de la extensión cargada. Prepararla no significa activarla: el aplicador clásico requiere Chrome cerrado. Los permisos de Chrome y una llamada real siguen siendo compuertas de aceptación, no garantías inferidas de pruebas. El relato y la instrucción literal están en el documento canónico §14.

Para preparar solo el host de una carpeta staged, `tools/prepare-caption-device.ps1` requiere StageRoot y una cuenta normal **no administrativa** idéntica al dueño de Chrome. Conserva todas las compuertas, verifica payload/registro y genera DEVICE-PREPARATION-RESULT.json con metadatos, nunca voz/texto. No cambia la carpeta activa ni recarga Chrome; Prepared=true tampoco prueba activación de la extensión o reconocimiento en vivo.

## Muestra incluida en el laboratorio · 0.10.36

`INSTALAR.cmd` prepara y verifica automáticamente el audio incluido; ya no genera voz sintética ni depende de voces SAPI. `Probar` reproduce por defecto el segmento continuo **16:02–20:43.6 (281.6 s)** de la práctica de hernia aportada por el operador: médico/cliente, paciente LEP e interpretaciones inglés/español. No hace falta descargar YouTube, elegir un archivo ni instalar codecs o runtimes. La atribución y huella están en `extension/ui/sample.json`; el audio portátil está en `sample.ogg.b64` y se materializa como `sample.ogg` con PowerShell/.NET. El informe identifica `bundled-sample`, separado de `local-file`. La recepción nativa real sigue pendiente: reproducción de audio no equivale a subtítulos visibles.

## Organización de frentes y recursos

El OCP observado para este repositorio está en [`docs/frentes/signal-interpreter/`](docs/frentes/signal-interpreter/README.md). Se conserva esta ruta histórica, declarada por el propio frente; no se mueve a `frentes/` solo para uniformidad. El código, las capturas, los datos y las herramientas de producto siguen en sus áreas existentes y no se interpretan como frentes independientes solo por ser directorios o archivos numerosos.


La candidata conserva el runtime OBS/Auto-Answer y prepara el vínculo de documento OPI; el servicio de Whisper sigue sin configurar. La captura continúa desactivada y no se reinstala Live Caption.
