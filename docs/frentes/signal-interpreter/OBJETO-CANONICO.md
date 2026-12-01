# Signal Interpreter — núcleo operativo único

<!-- BEGIN_CANONICAL_CORE -->

<!-- BEGIN_CORTE_VIGENTE_20261201_GROQ_WHISPER -->
## Corte vigente de continuidad · 2026-12-01 · Groq Whisper y aislamiento acústico

La retoma más reciente está en [Crónica Groq Whisper y aislamiento acústico](cronica/C-SIGNAL-RETOMA-GROQ-WHISPER-20261201-1615.md). Se leyó completo el export local `ChatGPT-SI-20261201-1615.md` (674 líneas); el transcript original permanece local y no se publica.

- **Línea estable:** `main/manifest.json` declara **0.10.53**; todavía carga `live-caption-core.js` y `live-caption-overlay.js`, y mantiene `nativeMessaging`/ `tabCapture`. No declarar retirada completa de Live Caption en `main`.
- **Candidata:** PR [#110](https://github.com/SeryMente/signal-interpreter/pull/110), 0.10.55, HEAD `771cee989af8d26f434196c2c3e5834c924f9fa9`, abierta/no fusionada/mergeable al momento de consulta. Su manifiesto no carga Live Caption ni conserva `nativeMessaging`, pero mantiene `tabCapture`; se debe auditar ese permiso y la purga del resto de archivos/inventarios.
- **Overlays:** Earnings y Transcripción tienen controles separados dentro de la llamada. Transcripción alterna de forma excluyente entre panel flotante redimensionable y TAB dedicado. La superficie `/call/` queda protegida frente a refresh/navegación/reemplazo/cierre; hotload se difiere ante llamada activa, pendiente, finalización, ruta abierta o estado incierto.
- **Groq Whisper:** existe cliente y prueba unitaria simulada, pero no hay fuente de audio autorizada conectada, captura conversacional, envío continuo ni transcripción en vivo. La interfaz de 0.10.55 sigue siendo presentación de sesiones históricas/notas, no ASR en tiempo real.
- **Invariante crítico:** la transcripción es secundaria. Si falla, se congestiona o agota recursos, se descarta transcripción; jamás se bloquea, altera, retrasa ni reencamina el audio original que recibe el intérprete o el cliente.
- **Prioridad técnica:** diseñar una fuente independiente para cada dirección de audio. WASAPI Process Loopback es solo una hipótesis para el audio renderizado; no prueba captura de la voz saliente del intérprete ni está aprobado/implementado. Después diseñar cola acotada, procesamiento asíncrono, reconstrucción temporal y atribución por canal, y medir aislamiento antes de activar.
- **PRs observadas:** #105 abierta/no mergeable; #106 abierta/mergeable pero basada en feature 0.10.56; #107 documental abierta/no mergeable; #108 y #109 cerradas sin merge; #110 abierta/mergeable. No se modificó el estado de ninguna PR.



La auditoría de la antigua PR #84 está en [C-SIGNAL-GROQ-CAPTURA-AISLAMIENTO-AUDITORIA-20261201.md](cronica/C-SIGNAL-GROQ-CAPTURA-AISLAMIENTO-AUDITORIA-20261201.md). La captura histórica `getDisplayMedia + getUserMedia + AudioWorklet` añade trabajo en Chrome y no demuestra aislamiento; no debe reactivarse. El antecedente local de aislamiento del 13-11 protege tonos de control, no valida Whisper. Se investigarán por separado Windows Process Loopback para el render de Chrome y una copia pasiva de la pista WebRTC saliente; ambos son candidatos, no soluciones aceptadas. En PR #110 la retirada de archivos/manifest ya ocurrió, pero queda código heredado de Live Caption en `background.js` y el permiso `tabCapture`; la purga del runtime fuente sigue incompleta.

Este corte registra tareas técnicas, no autoriza captura, llamada real, prueba acústica, Chrome, API Groq con audio, merge, deploy o release. Tampoco actualiza `CONTROL-RESPONSABILIDAD.json` ni otros registros de gobernanza.

<!-- END_CORTE_VIGENTE_20261201_GROQ_WHISPER -->

<!-- BEGIN_CORTE_VIGENTE_20261129 -->
## Corte vigente de continuidad · Sprint 2A · 2026-11-29

La entrega funcional P0 se prepara en [Crónica Sprint 2A](cronica/C-SIGNAL-SPRINT-2A-20261129.md), mediante [PR #99](https://github.com/SeryMente/signal-interpreter/pull/99) y rama `fix/sprint-2a-entrega-0-10-53`.

- Base fresca de `main` leída inmediatamente antes de ramificar: `2f8cc81e902be1244ecfcece2fc6be143ff29c9b`; producción declaraba 0.10.52.
- Producto candidato: 0.10.53; guard MAIN-world con estado compartido, enrutamiento de comandos all-frames, migración de wrappers legacy y emergencia Ctrl+Alt+Shift+M.
- Invariante de salida: el unmute solo se acepta en llamada activa con al menos una pista WebRTC saliente viva y verificada. Fallo o falta de evidencia = permanecer silenciado.
- Auto-Answer OPI/guard de presencia y `native-text-only` se mantienen sin modificación funcional. No se agregó Groq, captura de audio ni código C#.
- Sprint 1 documental integrado en la rama: Registro de Incidencias, Mapa Vivo, análisis de portabilidad y este OCP.
- `PROBAR.ps1` alineado a 0.10.53; inventario actualizado a 64 entradas; workflow construye ZIP de raíz operativa con los archivos necesarios para `PREPARAR-Y-CARGAR.cmd`.
- INC-002, INC-006 e INC-007 quedan diferidas a Sprint 2B. INC-005 queda reconciliada a nivel de código fuente; despliegue activo Vercel no verificado.
- PR #99 permanece sin merge. Los checks obligatorios deben terminar en success sobre un único SHA final; carga/aceptación Chrome y llamada controlada son responsabilidad del operador.
- No se hizo merge, deploy, release, llamada real ni manipulación de Chrome.

La carpeta que se carga es la raíz extraída con `manifest.json`, no el subdirectorio `extension/`. La prueba real del operador sigue pendiente. El `main` de producción conserva 0.10.52 hasta la aprobación y eventual integración explícita.

<!-- END_CORTE_VIGENTE_20261129 -->


<!-- SPRINT 1 · MAPA VIVO Y SISTEMA ANTIRREGRESIÓN -->
## Instrumentos de orden y trazabilidad · Sprint 1

- [Registro de incidencias y candados antirregresión](REGISTRO-INCIDENCIAS.md) — filosofía: **Un error no debe tenerse dos veces**. Contiene causa raíz, invariante, cobertura automatizada y aceptación pendiente.
- [Mapa Vivo del Repositorio](MAPA-VIVO.md) — arquitectura comprobada contra un SHA fijo de main, runtime activo, funciones apagadas y documentación histórica.
- [Análisis de portabilidad de PR #97 para Sprint 2](ANALISIS-PORTABILIDAD-PR97.md) — inventario exacto de archivos, cotejo de blobs/observations y secuencia mínima segura; no autoriza portar ni fusionar.

Estos documentos son instrumentos subordinados de consulta y trazabilidad. No sustituyen este núcleo canónico ni convierten una candidata de PR, una observación o un test sintético en aceptación de producto.



<!-- BEGIN_CORTE_VIGENTE_20261115 -->

## Corte vigente de continuidad · 2026-11-15

- Exportación `ChatGPT-SI-20261115-1413.md` recuperada completa por RDC desde PC14 (1,919 líneas). El original permanece privado en Downloads; no se publica el transcript íntegro.
- `main/manifest.json` confirma **0.10.52**. La corrección `fe6589303982c752db85e4c6d82e41416003cf04` es ancestro de la punta observada de `main`, `c35ed9fdd38fccd4a522ab4a329f938a081e8639` (108 commits adelante, cero atrás).
- Según el export, PC14 recibió 0.10.52 y el paquete pasó 61/61 SHA-256, con respaldo verificado. Esto no prueba el runtime activo: la recarga de Chrome quedó **NO EJECUTADA / NO VERIFICADA**.
- La causa identificada fue el silenciamiento temprano de pistas `getUserMedia()` que interfería con la prueba local. La corrección separa diagnóstico local y pista saliente; aceptación acústica y llamada real siguen sin demostrarse.
- **No utilizar la GUI/navegador Chrome mediante RDC**: la última salida histórica reconoció esa interacción y confirmó que no se verificó recarga. No abrir/cerrar pestañas ni recargar. En esta retoma solo se leyó el archivo de Downloads en PC14.
- Control consultado: G14 ACTIVO, agente único; FOL1 PREPARADA / NO ACTIVA; folio PENDIENTE / NO ASIGNADO. DUG canónico: Samantha v399 · NX-399m.
- Crónica y última salida visible reproducida literalmente: [C-SIGNAL-RETOMA-20261115-G14-0.10.52.md](cronica/C-SIGNAL-RETOMA-20261115-G14-0.10.52.md).

Este corte prevalece sobre los snapshots históricos de versión/estado que aparecen más abajo; no reescribe esos antecedentes ni amplía autorizaciones.

<!-- END_CORTE_VIGENTE_20261115 -->

## Control e identidad

- Frente: **Signal Interpreter**; propietario: `SeryMente/signal-interpreter`.
- Revisión documental: retoma G14 y recuperación verificable de la exportación del 2026-11-11 · corte 2026-11-11, America/Mexico_City; evidencia: [crónica actualizada](cronica/C-SIGNAL-RETOMA-20261111-G14-CURRENT.md), [tareas provisionales](TAREAS-PROVISIONALES-GROQ-DUAL-G14.md) y [recibo de exportación](evidencias/RECIBO-EXPORT-CHATGPT-SI-20261111-0913.json). El TXT completo está preservado localmente en Fila 4, excluido de Git y no publicado; la última salida visible se conserva literal en la crónica §11. Naturaleza: actualización del OCP heredado; no proyecto nuevo.
- Directorio canónico: `docs/frentes/signal-interpreter/`. Este archivo es la única materialización del estado vigente y de la Versión de Contexto Universal del frente; README y prompts son navegación, no estados paralelos.
- Base preservada: main `5751281d3fca0a1fc7cb37a69c8cd4bba3632075`, objeto anterior blob `799ed39a297a911aceab46a91f206a14a8361f7c`, sello `SI-OBJ-v1.5-evidencia-04`.
- Estado de producto · último corte documentado G14: `main/manifest.json` permanece en **0.10.47**; PR #79 y #78 están integradas. PR #84 es la candidata selectiva Groq dual, OPEN/DRAFT/NOT MERGED, rama `feat/groq-dual-main-20261111`, HEAD validado `1c7aca92cc89337aeb4c9907426847f941fa35bd`; CI 3/3 SUCCESS en ese SHA. Pruebas independientes: 43/43 suites, 56/56 sintaxis y paquete 66/66 hashes PASS. Esto no prueba carga Chrome ni audio real. La discrepancia anterior de unmute previo a llamada sigue en el historial SI-REG-05. No hubo llamada/audio real, uso API Groq, aceptación ni release; véase la [crónica de retoma G14 vigente](cronica/C-SIGNAL-RETOMA-20261111-G14-CURRENT.md).
- Persistencia verificable: identificar la revisión Git que contiene este archivo y el [recibo de migración](evidencias/C-SIGNAL-METACANON-20261020-01.json); el recibo identifica la base y los contenidos, no autocertifica publicación o conformidad semántica.

## LEER PRIMERO

Modo: continuar el mismo frente como **una sola instancia responsable G14** (folio pendiente por FOL1 no activa). No crear, asignar, invocar ni coordinar un segundo agente; no dividir trabajo por papeles; no generar prompts dobles ni transferencias internas.

Leer este núcleo y adquirir gobierno vigente antes de actuar. Consultar después solo fuentes/evidencias necesarias para el objetivo actual; no recorrer toda la historia por rutina.

Precedencia: plataforma y autorización vigente → Metaprompt Canónico y Metacanon pertinentes → gobierno particular de este frente. [Entrada del gobierno distribuido](https://github.com/SeryMente/metodologia/blob/main/INICIO.md). El repositorio metodológico requiere acceso autorizado; no copiar su contenido privado a este repositorio público ni pedir credenciales en el chat. Revalidar fuente y revisiones desde `main`; una referencia histórica no prueba frescura, autorización o ejecución. Fuente indispensable ausente bloquea solo la acción dependiente.

**Modo operativo vigente:** G14 figura ACTIVO como agente único en `CONTROL-RESPONSABILIDAD.json`; G13 quedó SUSTITUIDO mediante transferencia condicionada por SHA/generación. El operador conserva decisiones humanas, uso real, llamadas reales, aceptación funcional y liberación. FOL1 está PREPARADA, NO ACTIVA; el folio permanece PENDIENTE/NO ASIGNADO. No se heredan autorizaciones de equipos previos.

## Referencia metodológica

- **Metacanon adquirido: 1.29**; DUG **v388 · NX-388m**; GOW **2.18**.
- Fuente canónica releída desde `SeryMente/metodologia/main:gobernanza/METAPROMPT-CANONICO-SAMANTHA.html`, blob `4db0ebadfd1e48b2bdec9236ba7f344921e4a865`; DUG v388 · NX-388m, Metacanon 1.29 y GOW 2.18. §ARR consultado; se consideró el CNP (P001, P004, P005, P038, P043). `INICIO.md` no se usó para sustituir la fuente canónica.
- Control vigente: `CONTROL-RESPONSABILIDAD.json`, blob `2f02cab6b3697f31b2af3d141204c4431fbc05cb`; G14 ACTIVO, agente único; identidad local `01a1bd8b-8291-7906-b862-6088593acfe5` según control. G13 queda SUSTITUIDO. FOL1 PREPARADA, NO ACTIVA; folio PENDIENTE/NO ASIGNADO.
- Se consultaron §ARR, P001/P004/P005/P007/P008/P011/P019/P033/P038/P043 y Metacanon §§4/24/42/47 pertinentes. **MCP-NORMATIVO: DESACTIVADO**. No se presume sincronización con Notion u otras superficies.

### Constancia de adquisición y aplicación

| Fuente/regla | Requisito de esta acción | Evidencia | Resultado |
|---|---|---|---|
| DUG v373 / Metacanon 1.26 · antecedente histórico | Un frente, una instancia, un OCP y un control | M34/M35 en §24; control G6 actualizado y releído | Modo agente único registrado en aquel ciclo; sustituido después |
| P036/M35 · antecedente de instalación puntual | Resolver identidad y autorizar una excepción concreta | Revalidación CLI + confirmación expresa del operador en 2026-10-31 | Excepción histórica consumida y cerrada; no concede permiso para otro destino |
| M34/M35 / §24 · antecedente | Procedimiento RDC mínimo y temporal para una instalación puntual | Staging e instalador ejecutados; recibo y registro releídos | Ejecución histórica cerrada/verificada; no concede acceso futuro |
| §§22–23 | Una única instrucción operativa | `PROMPT-SIGNAL-INTERPRETER.md`, README actualizado, prompts paralelos retirados del árbol activo | Una sola vía de reinstanciación |
| Persistencia de observabilidad | Confirmar batch durable y proceso | Snapshot histórico de GitHub del ciclo previo: 10,384 batches, 19 informes de llamada, 1,878 snapshots, 1,858 deltas; health `ok`, inbox 0 | Medio provisional observado en ese corte; no es evidencia de audio Groq ni del runtime actual |
| §28 | Originales, secuencia, crónica, read-back | Crónica de este ciclo y revisión Git | Historia preservada, sin fingir acciones no ejecutadas |

## Propósito y alcance

**De dónde viene:** mejorar calidad de vida en interpretación telefónica, apoyada en texto de Live Caption nativo; dictados y ratificaciones originales conservados en el [antecedente íntegro](antecedentes/TRANSCRIPTION-SPRINT-CANONICAL.pre-1.9.md), §§13–17 y SI-D001–008.

**Dónde está:** `main/manifest.json` declara 0.10.47. Los cambios históricos de missed calls/Auto-Answer de PR #74 y cortes 0.10.40/0.10.41 no son la versión actual. La integración dual de Groq está en PR #84, draft/no merge, HEAD 1c7aca92cc89337aeb4c9907426847f941fa35bd; CI 3/3 SUCCESS y pruebas locales independientes PASS. La carga Chrome, la API Groq con audio, ZDR, evaluación acústica y aceptación funcional siguen pendientes.

Incluido: Windows + Chrome; Live Caption → Windows UI Automation → Native Messaging → overlay; carriles por idioma, historial, copiar/buscar, hotloading, controles existentes; instalación portable desde raíz y laboratorio aislado con muestra incluida. MacOS/Linux son entornos de desarrollo, no plataformas de producto acreditadas.

Alcance vigente: la instrucción directa del operador de 2026-11-10 autoriza construir y probar un diálogo único alimentado por dos fuentes independientes y concurrentes: audio remoto de pestaña y micrófono propio del intérprete, con transcripción separada y fusión cronológica posterior. La salida propia se etiqueta INTÉRPRETE; el canal remoto conserva identidad no verificada salvo metadata demostrable. No mezclar pistas antes de transcribir, no inferir LEP/proveedor, no aplicar fallback silencioso a Turbo. La autorización posterior permite trabajo técnico y manejo de datos bajo responsabilidad del operador; no convierte en verificados ZDR, credenciales, Chrome ni aceptación. No persistir audio crudo ni texto clínico en telemetría, exportes, logs, repositorio o bases generales. Mantener fail-closed fuera de llamada activa y en revocación/fin. No agregar replay, escucha oculta ni atribución biométrica. No reducir el objetivo a «audio reproduce» o «panel conecta» para declarar éxito.

## Agente único responsable

Una sola instancia G14 mantiene la responsabilidad completa del frente: análisis, diseño dentro de decisiones autorizadas, código, pruebas automatizadas, CI, ramas/PR, revisión, observabilidad, persistencia, documentación, control, crónicas y continuidad. No existe una segunda instancia responsable ni una división de titularidad. Las pruebas pueden ejecutarse en checkouts aislados, pero eso no crea corresponsables ni agentes adicionales.

**Responsabilidad humana reservada:** el operador decide lo que requiere consentimiento, realiza el uso real que no pueda ejecutarse por CLI, controla las llamadas reales y emite la aceptación funcional y la autorización de liberación. La instancia no simula uso, no interviene una llamada real y no declara aceptación sin evidencia revisable.

**RDC vigente G14:** Fila 4 es el alias funcional designado por el operador para trabajo y artefactos. MantenimientoRCI opera únicamente como identidad elevada; no se conserva la identidad técnica del endpoint ni rutas de perfil. Las sesiones declaradas efímeras no se reutilizan como destinos persistentes. No usar GUI ni recargar/reiniciar Chrome por RDC, ni intervenir llamadas reales.

**Criterio de ejecución:** realizar directamente todo diagnóstico, edición, automatización, pruebas aisladas, análisis y persistencia que esté autorizado y no requiera interacción real del operador. Cuando exista una dependencia humana, emitir una instrucción breve con precondiciones, resultado esperado, PASS/FAIL y evidencia mínima saneada. La salida debe reflejar qué fue observado, reportado, histórico, sintético, inferido o desconocido. Un único prompt activo: [PROMPT-SIGNAL-INTERPRETER.md](PROMPT-SIGNAL-INTERPRETER.md).

## Autoridad

El encargo original [SI-D009](originales/C-SIGNAL-METACANON-20261020-01.md) y las órdenes posteriores se conservan como procedencia del mismo frente. La instrucción directa del 2026-10-30 estableció una sola instancia responsable; la transferencia G13→G14 está registrada y leída de vuelta en el control. **Antecedente histórico:** DUG v373 · NX-373m, Metacanon 1.26 §24 M34/M35 autorizó una instalación CLI puntual en un destino entonces designado; esa autorización está consumida y cerrada. **Estado actual:** Fila 4 es el alias funcional designado para desarrollo, CI y persistencia. Los identificadores de endpoints, sesiones y perfiles no se conservan. No usar GUI ni una identidad elevada como destino de artefactos. La aceptación real, el uso de audio y la liberación se mantienen como compuertas separadas.

Decisiones posteriores aprobadas: automatismo telefónico solo tras «Estoy disponible»; vídeo manual; idle/bloqueo/fin de disponibilidad revocan sin colgar llamada actual; retorno no rearma; incierto = bloquear. El plazo de 150s fue retirado; NO hay límite numérico nuevo ratificado. La candidata requiere selección expresa (opciones 1/3/5/10 minutos, sin default). No confundir temporizadores técnicos de autorización con presencia.

Participantes declarados por el operador: intérprete por micrófono, cliente habitualmente inglés, LEP español. Idioma NO demuestra identidad; la fuente nativa actual no trae identificación fiable de hablante. Fuente `yo` verificada corresponde al INTÉRPRETE, jamás al LEP; en 0.10.39 no se activó captura de micrófono. «INTERVENCIÓN · LIVE» es incertidumbre de clasificación, no prueba de una tercera voz.

### Addendum 2026-10-30 — retroalimentación directa de llamada

El operador solicita: (1) micrófono siempre silenciado en espera y durante timbrado; (2) permitir apertura únicamente después de una llamada aceptada/activa; (3) transcribir el canal propio del intérprete en español e inglés; (4) mejorar continuidad, precisión, segmentación y atribución de la transcripción; (5) compactar el overlay para priorizar el texto; y (6) abrir el historial en una pestaña independiente de Chrome.

La política objetivo provisional de mute registra la intención inicial expresada por el operador: micrófono disponible/sin mute al establecerse la llamada contestada. La corrección posterior describe el comportamiento observado en 0.10.39: la llamada inicia con mute y exige desbloqueo manual. Esa observación se conserva como comportamiento actual, no como aceptación del objetivo. Espera, timbrado, estado incierto, desconexión y fin de llamada deben permanecer silenciados; solo una transición verificable a llamada aceptada/activa puede habilitar el micrófono.

Esta instrucción supersede para el trabajo futuro la exclusión anterior de captura del micrófono, únicamente para el canal propio del intérprete y dentro de una llamada activa. No autoriza captura de audio de pestaña, escucha en espera, grabación duradera, telemetría de audio/texto clínico ni proveedor ASR específico. El diseño debe resolver permisos, indicador visible, fuente independiente, retención y cierre seguro antes de construir la captura.

Los hallazgos de transcripción se limitan a la muestra privada aportada en la conversación: fragmentos incompletos, posibles duplicaciones de hipótesis parciales, errores en entidades críticas, habla solapada y mezcla entre fuente/idioma/rol. El idioma no puede usarse para inferir identidad; `source`, `speaker` y `language` son dimensiones distintas. La captura y la muestra no se copian al repositorio público.

El detalle ejecutable está en [Backlog provisional de retroalimentación de llamada](BACKLOG-RETROALIMENTACION-LLAMADA-20261030.md), estado PERSISTIDO/PROVISIONAL/NO IMPLEMENTADO, tareas SI-FB-01 a SI-FB-06. Esta actualización documental no altera el paquete instalado, no realiza captura ni concede permisos de RDC/GUI/Chrome o llamadas reales. La aceptación de la prueba de usuario y la liberación permanecen reservadas al operador.

Decisiones vigentes: texto nativo de Chrome para el canal entrante; nueva solicitud de transcripción del micrófono propio, acotada a llamada activa, según addendum de 2026-10-30; raíz portable y laboratorio aislado (§16); muestra integrada y no carga manual (§17 y SI-D002–004); una sola instancia responsable; evidencia causal previa al cambio. Aprobación documental no equivale a aceptación Windows. Los demás vetos siguen vigentes; la captura del micrófono solo se permite dentro del alcance descrito en el addendum.

Antes de cambiar código, instalar o pedir otra prueba: hecho observado + fuente/entorno + alcance de la evidencia + hipótesis separada + prueba causal pertinente. No solicitar otra vez el JSON ya recibido. No modificar lector C# por semejanza de título/clase. Ante timeout, verificar efectos antes de repetir; no presumir ausencia de ejecución.

Privacidad actual comprobada del repositorio: **público**. No incorporar secretos, cuentas/dispositivos, capturas, texto/audio clínico, normas privadas íntegras ni originales restringidos. La historia ya pública se preserva byte por byte; su existencia no autoriza nuevas exposiciones. Pendientes privados se declaran como faltantes, no «verbatim» reconstruido.

## Perfil de entorno

Producto objetivo Windows/Chrome. En equipo autorizado se comprobó usuario normal, Escritorio, preparación de 0.10.36, integridad, muestra incluida, identidad de extensión, protocolo y registro HKCU a la misma raíz. Chrome posteriormente registra esa raíz y existe proceso de CaptionHost; estos hechos solos no certifican texto visible. Rutas privadas, cuentas e identificadores no se publican aquí.

El operador después confirma texto visible en una llamada y aporta contenido privado con errores de idiomas. Observabilidad 0.10.36 recibió eventos `SIGNAL_CAPTION_NATIVE_TEXT_FORWARDED` de un único contexto nativo entre `2026-10-21T01:18:29.735Z` y `2026-10-21T01:29:03.376Z` en la revisión examinada: son metadatos de caracteres, NO texto de la conversación. La coincidencia temporal es consistente con su salida, pero no se recibió identificador privado suyo para probar igualdad exacta. Véase recibo saneado. Lectura posterior fijada a `c21c2e861ac6b52acefd12fc876d19c810855127`: informe consolidado reciente `status=complete`, generado `2026-10-21T01:32:46.481Z`, 354 eventos nativos reenviados y texto fresco observado; build de observabilidad `ok` a `2026-10-21T01:34:38.244Z`. Esto actualiza el corte inicial, cuyo índice aún era histórico. El campo de filas del informe antiguo no prueba por sí solo DOM visible ni atribución correcta; no se recibió el contenido de la llamada en telemetría.

Sandbox Linux: lógica real y DOM Chromium con eventos sintéticos para candidata; NO Windows UI Automation ni aceptación del host del operador. Históricamente se observó un intento de preparación remota con efecto incierto; queda como antecedente y no debe repetirse a ciegas. **Actualización de evidencia r3 leída el 2026-10-29:** el registro local identifica paquete 0.10.38, inventario 59/59, 34/34 pruebas, Native Messaging registrado/protocolo PASS y smoke Chromium 149 headless con extensión/service worker/popup y cero errores; informa que el perfil principal de Chrome permaneció intacto. Es evidencia reportada por registros locales, no una prueba nueva ejecutada por este ciclo. No se verificó Cloud Interpreter autenticado, llamada real, Live Caption nativo, idle/bloqueo/desbloqueo/suspensión Windows ni upgrade en perfil activo. No hubo escrituras ni acciones GUI en el equipo durante esta retoma.

**Registro histórico de instalación puntual (2026-10-30/31; no repetir):** el destino autorizado entonces se verificó por CLI. Se preparó el paquete de la versión 0.10.39; el ZIP y el ejecutable nativo tuvieron hashes cotejados; inventario de 59 payloads verificado. `INSTALAR.ps1` terminó exit code 0. `INSTALACION-RESULTADO.json` leído de vuelta: Hashes PASS, NativeProtocol PASS, NativeHostRegistry PASS, muestra BUNDLED_VERIFIED, ChromeLoaded NO_VERIFICADO, RealCall NO_VERIFICADA. La excepción M34/M35 quedó cerrada tras ese read-back. No se conservan nombres de host, sesiones ni rutas de perfil.

## Reglas operativas del frente

### SI-OP-01 — El puente Chrome Native Messaging forma parte de la materialización Windows

**Estado:** PROVISIONAL · Regla de operación del frente · 2026-11-08

Cuando el operador solicite materializar Signal Interpreter en el Escritorio del usuario operativo de Windows, el procedimiento estándar debe instalar y verificar el puente Chrome Native Messaging como parte de la misma materialización. No debe dejarse como paso opcional ni como tarea posterior.

Alcance mínimo de la rutina:

1. Materializar el ejecutable host, el manifiesto Native Messaging y los scripts de preparación/registro que correspondan al paquete canónico.
2. Registrar el host en el ámbito del usuario operativo mediante la clave HKCU y comprobar que su ruta absoluta apunta al ejecutable de la materialización final. No usar elevación administrativa para una instalación por usuario salvo que una dependencia concreta la exija y exista autorización.
3. Validar que el manifiesto declare el nombre de host correcto, el origen permitido de la extensión y una ruta ejecutable existente.
4. Cotejar SHA-256 del ejecutable materializado contra el hash autorizado del paquete.
5. Ejecutar la prueba de protocolo Native Messaging y hacer read-back del manifiesto, registro y resultado de la prueba bajo el mismo perfil Windows.
6. Conservar el resultado y distinguir materializado, registrado, protocolo probado y verificado. Si cualquiera de las comprobaciones falla, informar la materialización como INCOMPLETA; no afirmar que el puente está operativo.

La regla se aplica a instalaciones nuevas o a materializaciones que cambien la ubicación final del host. En actualizaciones de una extensión ya instalada se puede reutilizar el puente existente solo después de comprobar que el ejecutable, manifiesto, registro HKCU y ruta corresponden al paquete y destino actuales; no reinstalarlo a ciegas. La recarga de la extensión en Chrome sigue siendo una acción separada y no queda implícita por instalar el host.

Esta regla no declara que el puente haya sido instalado en una máquina por el mero hecho de estar escrita aquí. Cada ejecución necesita evidencia propia y read-back.

## Estado vivo

### 🔄 Estado vivo

```text
Corte 2026-11-07 · generación 11 · única instancia ACTIVA. Control G11: SES-20261107-6495BAA5; alias chatgpt-signal-interpreter-SES-20261107-6495BAA5; UUIDv7 local 01a1b703-181f-7838-a492-0d21cf717013; rol agente_unico. Control SHA 3461d073fe8c76d9aa0a7d472d8f0a7b1e54846b; read-back PASS. G10 (SES-20261106-95D9F8B5) SUSTITUIDO; historial conservado.
Transferencia G10→G11: SIGNAL-INTERPRETER-TRANSFER-20261107-G11-6495BAA5; confirmación «Bien sigue»; SHA previo bb0cb36c3add81987caa99c4d63e4722ddb4487b; generación 10; commit de escritura 086600fdefa78695b9ff9d150f434735ff72ddff; verificación 2cc5ee82bc3bda5c65fa6d551bdf8156a8cbd373; autorización superior alineada en 169600c99c58489c71a5b4c4bb4c4b3b073a1671. UUIDv7 local, no ID nativo; unicidad global NO VERIFICADA.
Gobierno: DUG v377 · NX-377m; Metacanon 1.28; GOW 2.17; blob 54064c8fe00f872023a455f06596061ed69062ae (mismo blob en la última lectura). Último commit en Metodología main: `b66789064c7e6efed4b712f3b2e7bfab9744f4d9`; su diff afecta solo `frentes/ep/README.md` y no altera el HTML canónico del DUG ni la gobernanza de Signal Interpreter. §ARR; P001/P004/P005/P037–P043; Metacanon §§4/28/42/47 y ART-007/012/014 revisados. MCP normativo DESACTIVADO. FOL1 PREPARADO, NO ACTIVO; folios CONV/CICLO/A/B no asignados.
Producto en main: manifest.json 0.10.40 (blob aa3ccf76d28397086045c61b399e5fdae3c7cd41). PR #71 cerrada y fusionada el 2026-11-07 17:41:52Z; merge commit 2546d967f15759c2eabac7b4026cc5b4f1cbd081; head integrado ac50779a6e93288b58d7631c74dacca8ae72300e. La comparación de rutas desde el ancestro común no encontró solapamientos; GitHub confirmó mergeable=true/clean antes de fusionar. La configuración del repo tenía allow_update_branch=false, por lo que no se ejecutó una actualización separada de rama; la fusión limpia se realizó directamente y quedó verificada en main.
Corrección adicional: agotamiento terminal de siete reintentos por intento; una mutación DOM no reinicia la cadena y una llamada nueva recibe presupuesto independiente. Inventario SHA-256 59/59 cotejado.
CI del head de la PR ac50779a6e93288b58d7631c74dacca8ae72300e: audit 11096/42396386100 PASS; package 129/42396386110 PASS (59 hashes); host nativo 8749/42396386126 PASS. CI post-merge en 2546d967f15759c2eabac7b4026cc5b4f1cbd081: audit run 11114/42397580798 PASS; host nativo run 8767/42397580803 PASS. Cobertura sintética: presence-guard 42, presence-connect 33, runtime-guard 15. No equivale a aceptación en Chrome del operador ni a llamada real.
Instalación local del operador: la carpeta registrada por Chrome fue actualizada a **0.10.40**. El manifiesto anidado conserva el ID de extensión y define `background.js` como service worker. Read-back exacto: 48/48 archivos de la candidata; inventario canónico 55/59 más cuatro adaptaciones de layout; 0 faltantes. El Native Messaging existente no se reinstaló ni modificó; su ejecutable estable conserva SHA-256 `313CCD3312A8C75131EC7C4ADFEBF883B028BCE8AEE8B1EA43BD4DDDBB202EFE`. El respaldo previo 0.10.39 conserva 50/50 archivos sin discrepancias; el sample local se restauró y cotejó con `sample.json`. La recarga de Chrome no se ha realizado: Secure Preferences aún registra la versión de service worker anterior hasta que el operador pulse Recargar. No se usaron llamadas reales ni se declaró aceptación. No hay release.
Export ChatGPT-SI-20261107-1105.txt: 55,257 bytes, 1,270 líneas; SHA-256 B23EB3895BEFDC7AC546DACFD90FB81BF1CD25B5E36B01DCDE3933EE4E5A6182; lectura RDC completa y SHA cotejado con el adjunto. Recibo saneado persistido; original no copiado al OCP ni publicado por privacidad/repositorio público y restricción P036 de identidad RDC.
Persistencia observacional: GitHub provisional; telemetría nueva NO LEÍDA; E2E 0.10.40 NO VERIFICADO. Último runtime heredado 0.10.37, no actual.
Pendientes: instalación controlada de 0.10.40 en perfil/identidad autorizados; aceptación funcional restringida a OPI realmente contestable y validación negativa de VRI/desconocida/perfil/presencia; E2E observabilidad; SI-P04 liberación; SI-FB-01–SI-FB-06; custodia privada de exports 2026-10-31/11-01/11-07; recuperar/revalidar ART-028. PR #71 integrada. No llamadas reales, despliegue ni release.
```

### Captura documental pendiente — exportación 2026-10-31

Se identificó `ChatGPT-SI-20261031-0916.txt` (133.492 bytes; 2.794 líneas; SHA-256 `D906E3399F6F6763546351D0EFB09CB1FCBC1C28E4802BADCE1DA8E67C9B5195`). La carga del original al OCP está pendiente: el repositorio es público y la exportación contiene datos de contacto. No se ha escrito el original, no se ha creado el manifiesto y no se presenta ningún derivado como original. Estado: **NO DISPONIBLE / BLOQUEADO** hasta resolver autorización de exposición o destino privado autorizado.

Un extracto sustantivo de la última salida visible del modelo anterior fue recuperado del tramo final del export local y conservado en la sección correspondiente de [la crónica G9](cronica/C-SIGNAL-RETOMA-20261101-G9-01F5BFEA.md). No se presenta como reproducción íntegra/verbatim del mensaje completo; el export íntegro sigue local, no publicado ni custodiado en el OCP.


### Captura documental pendiente — exportación 2026-11-01

Se localizó y leyó `ChatGPT-SI-20261101-1724.md` en almacenamiento de descargas de una sesión declarada efímera: 81.920 bytes, 1.488 líneas, exportado/guardado el 2026-11-01 a las 17:24:23 (America/Mexico_City), SHA-256 `7C92BC2DE3301EEFC12F531ECE33C6C1E9B79329AF4355441395B0190A264A0B`. El archivo se leyó y su huella se verificó durante esa sesión; no se hizo escritura remota.

El recibo [de adquisición y custodia](evidencias/RECIBO-EXPORT-CHATGPT-SI-20261101-1724.json) está persistido y releído, pero el original **NO está adjunto ni persistido en el OCP**. El repositorio es público; no se ha completado revisión de privacidad, credenciales o datos relacionados con llamadas. La sesión efímera concluyó antes de completar esa revisión. Mantener el original local hasta recuperar la fuente por un canal autorizado, inspeccionar el contenido completo y decidir un derivado saneado o un destino privado autorizado. No publicar el original sin revisión.
### Captura documental pendiente — exportación 2026-11-07

Se leyó por RDC `ChatGPT-SI-20261107-1105.txt`: 55,257 bytes, 1,270 líneas, exportado 2026-11-07 11:05:45 (America/Mexico_City), SHA-256 `B23EB3895BEFDC7AC546DACFD90FB81BF1CD25B5E36B01DCDE3933EE4E5A6182`. La misma huella se obtuvo del adjunto de esta conversación. Lectura completa en dos rangos; coincidencia exacta de hash verificada.

El recibo [de adquisición y custodia](evidencias/RECIBO-EXPORT-CHATGPT-SI-20261101-1724.json) está persistido y releído, pero el original **NO está adjunto ni persistido en el OCP**. El repositorio es público; no se ha completado revisión de privacidad, credenciales o datos relacionados con llamadas. La sesión efímera concluyó antes de completar esa revisión. Mantener el original local hasta recuperar la fuente por un canal autorizado, inspeccionar el contenido completo y decidir un derivado saneado o un destino privado autorizado. No publicar el original sin revisión.

### ⚗️ Estado de instalación local · lista para recarga manual

```text
PR #71 quedó fusionada por 2546d967f15759c2eabac7b4026cc5b4f1cbd081. main de producto en la carpeta local: 679578fb3580b1518a9adafa5e0f398e1ee6d097; el único commit adicional sobre ese punto antes del read-back añadió una captura diagnóstica, sin cambios de código ni payload.
La carpeta que Secure Preferences registra para la extensión ID ldpbjhobnfgmhdoehehdmnbhhjckebmj ahora contiene manifest anidado 0.10.40, service worker background.js y permiso idle. Chrome mantiene esa ruta registrada; el dato de service_worker_registration_info todavía es 0.10.39 porque la recarga manual no se ha efectuado.
Inventario canónico main: 59 entradas; 55 hashes exactos. Cuatro overlays locales, necesarios para los recursos de UI del layout anidado, están identificados y hasheados: caption-lab.js, live-caption-overlay.js, presence-guard.js y ui/popup.js. Todos los 48 archivos del árbol candidato coinciden por SHA con el destino; no hay faltantes ni discrepancias.
Se respaldó la extensión previa 0.10.39: 50/50 archivos verificados, 0 discrepancias. El ejecutable Native Messaging existente y su registro permanecen sin modificación; SHA-256 del ejecutable estable 313CCD3312A8C75131EC7C4ADFEBF883B028BCE8AEE8B1EA43BD4DDDBB202EFE. sample.ogg fue restaurado desde el respaldo y coincide con sample.json.
Pruebas sobre el paquete/copia: portable-root-layout y 59 hashes PASS en el paquete canónico antes de crear el manifiesto anidado; sintaxis JS 25/25; presence-guard 42 PASS; presence-connect 33 PASS; autoanswer-runtime-guard 15 PASS; git diff --check PASS. Los tres regresores son sintéticos y no constituyen aceptación Windows ni llamada real.
Recibo local: Desktop/SI-backups/SI-0.10.39-before-0.10.40-20261107/UPDATE-0.10.40-RESULTADO.json; read-back exacto PASS. Overlay y manifiesto anidado respaldados por separado.
Resultado: ACTUALIZACIÓN LOCAL 0.10.40 COMPLETADA/VERIFICADA; LISTA PARA QUE EL OPERADOR PULSE RECARGAR. Chrome no se recargó ni reinició; no hubo llamada real, aceptación funcional, E2E 0.10.40 ni release.
```

### Pendientes en secuencia

1. **SI-P01 — Staging e instalación del puente 0.10.39: COMPLETADO/VERIFICADO en sesión histórica.** Paquete, 59 hashes, muestra, protocolo y registro Native Messaging PASS; recibo releído. M34/M35 consumidas; la excepción histórica no habilita acceso futuro.
2. **SI-AUTO-01 — Revisión e integración PR #71: COMPLETADA/VERIFICADA.** Agotamiento terminal por intento, regresión de siete backoffs, inventario actualizado; tres suites PR CI PASS. PR #71 fusionada en main mediante 2546d967f15759c2eabac7b4026cc5b4f1cbd081; auditoría y host nativo post-merge PASS.
3. **SI-AUTO-02 — Empaquetado y actualización controlada 0.10.40: COMPLETADA/VERIFICADA; RECARGA MANUAL PENDIENTE.** El manifiesto anidado de la carpeta registrada por Chrome declara 0.10.40 y conserva el ID. Se respaldaron 50 archivos previos y todos verificaron SHA; 48 archivos del árbol candidato se cotejaron exactos contra destino. El inventario canónico registra 59 rutas: 55 hashes exactos y cuatro overlays de layout identificados y hasheados; 0 faltantes. El Native Messaging estable ya registrado se mantuvo sin cambios y su SHA quedó verificado. Las regresiones `presence-guard` 42, `presence-connect` 33 y `autoanswer-runtime-guard` 15 PASS (sintéticas); 25 archivos JavaScript pasan sintaxis y `git diff --check` PASS. El operador debe pulsar Recargar en Chrome; la instancia no lo hizo ni reinició Chrome.
4. **SI-AUTO-03 — Aceptación funcional: PENDIENTE.** OPI realmente contestable debe contestarse automáticamente; VRI, modalidad desconocida, presencia inactiva, perfil no autorizado y demás condiciones no elegibles deben permanecer sin clic. CI sintético no equivale a llamada real ni aceptación del operador.
5. **SI-P03 — Persistencia observacional E2E: PENDIENTE.** Verificar versión, relayReceivedAt, ACK, drenaje, workflow, freshness e informe latest, sin audio ni texto de llamadas. Último runtime heredado 0.10.37; no hay lectura nueva.
6. **SI-P04 — Liberación: PENDIENTE.** Requiere pruebas Windows/Chrome, integridad, rollback, evidencia real y aceptación expresa. No liberar por merge o CI.
7. **SI-FB-01–SI-FB-06 — Retroalimentación 2026-10-30: PENDIENTE.** Backlog [BACKLOG-RETROALIMENTACION-LLAMADA-20261030.md](BACKLOG-RETROALIMENTACION-LLAMADA-20261030.md): mute, transcripción bilingüe, calidad, overlay, lector y matriz de aceptación.
8. **Custodia de exports: PENDIENTE.** Originales 2026-10-31, 2026-11-01 y 2026-11-07 fuera del OCP; recibos derivados saneados. Resolver destino privado autorizado.
9. **Patch ART-028 local/no aplicado: NO RECUPERADO NI REVALIDADO.** No asumir vigencia ni integrarlo por semejanza.

### 🔔 Recordatorios latentes

- PR #59 está cerrada sin merge; el laboratorio no es requisito de esta entrega y no debe reabrirse por defecto. #60/#63 y sus antecedentes permanecen históricos.
- #67 ya está fusionada; no crear una nueva PR para repetir su contenido.
- En 0.10.39, el puente Native Messaging se instala automáticamente mediante `PREPARAR-Y-CARGAR.cmd` / `INSTALAR.ps1`; no ejecutar manualmente `extension/native/register-caption-host.ps1`. Cargar la raíz de la extensión en Chrome sí es manual.
- 150 segundos revocados; no reactivar plazos antiguos. Vídeo manual. Idle/ausencia revoca autorización pero no debe colgar la llamada actual; retorno no rearma.
- Teclado/ratón no prueban presencia física; ausencia de señal = bloquear, no inventar garantía.
- Cliente/LEP son convenciones lingüísticas, no diarización. Fragmentos ambiguos se conservan sin atribución forzada.
- Preservar texto nativo para el canal entrante y privacidad. La nueva captura de micrófono propio solo se permite después de llamada aceptada/activa y mediante el alcance explícito SI-FB-02; no habilitar audio de pestaña, grabación duradera, envío de audio/texto a observabilidad, Groq no aprobado ni replay.
- No publicar texto hablado, audio, nombres, teléfonos, cuentas, identificadores de equipo ni secretos.
- Copia puntual no es sincronización automática; no portar permisos, identidades ni decisiones de otro frente.

## Aceptación y viabilidad

Estado vigente: **`main` 0.10.40; candidata 0.10.41 en PR #74 no fusionada; carpeta local preparada y verificada 59/59. Chrome no se recargó. Aceptación real, E2E y liberación pendientes. Backlog SI-FB-01–SI-FB-06 permanece intacto y se abordará en el siguiente ciclo.**

| Requisito | Estado implementado / evidencia | Aceptación y pendiente |
|---|---|---|
| Integración de desarrollo | PR #68 integrada; `main` 0.10.39; CI post-merge de auditoría y host nativo 2/2 SUCCESS en SHA `8955c1cae996d150052483cdf0d5da37c4da41eb` | No hay release; aceptación real pendiente |
| Modo de trabajo del frente | Control G11 ACTIVO como agente_unico; un prompt activo; README actualizado; prompts anteriores retirados del árbol activo | Transferencia G10 a G11 COMMITTED_AND_READBACK_VERIFIED |
| Persistencia provisional | 10,384 batches; 19 informes de llamada; 1,878 snapshots; 1,858 deltas; último health `ok`; inbox 0 | Operación histórica confirmada; el runtime heredado más reciente sigue siendo 0.10.37; falta E2E 0.10.40 |
| Relay Vercel | Código server-side usa `GITHUB_TOKEN` y escribe `observations/inbox`; GitHub muestra procesamiento automático reciente | Recepción efectiva observada; Vercel management/logs API 403; no se inspeccionó secret ni deployment |
| Informe incoming 10m | Código de pipeline genera JSON/Markdown y aplica corrección por `relayReceivedAt` | Los artefactos no aparecieron en última lectura; falta batch 0.10.39 con receipt timestamp |
| Identidad/entorno de instalación histórica | Destino temporal y excepción M35 autorizados para una operación puntual | Revalidación CLI PASS; permiso consumido; no se hereda a otras sesiones o destinos |
| Puente Native Messaging | Registro Native Messaging ya existente en el perfil Chrome, manifest y ejecutable leídos; SHA estable coincidente y sin cambios durante la actualización | Verificación PASS; no se reinstaló el host |
| Aceptación funcional | Carpeta 0.10.40 preparada; recarga manual pendiente; guards y regresiones sintéticas PASS | Después de recargar: confirmar versión, ejecutar aceptación OPI controlada y aceptación expresa del operador |

Cono terminal de liberación: integridad + checks del SHA candidato + actualización segura en el perfil correcto + recarga manual y lectura de versión 0.10.41 en Chrome + fuente nativa real + segmentación visible + guards de presencia + telemetría 0.10.41 fresca + informe incoming 10m + upgrade/rollback + aceptación expresa. La carpeta está preparada; la recarga sigue pendiente. Fixtures, CI y Chromium headless no sustituyen aceptación integral Windows.

## Formato de ciclo

Conservar agrupados, sin omitir: (1) frente/instancia única/sello y Metacanon versión/sello/revisión/frescura; (2) panorama; (3) delta de método y proyecto; (4) avance/evidencia/entorno y no tocado; (5) pendientes/bloqueos; (6) intención→viabilidad→aceptación y límites; (7) siguiente hito/cierre con pronóstico fundado o dependencia no estimable; (8) siguiente acción y mínima intervención material; (9) prompt operativo único pertinente; (10) persistencia, ID de crónica, revisión y checkpoint.

Cada ciclo sustantivo conserva originales realmente disponibles y salida visible efectiva, con procedencia/corte, antes del cierre; no solo al handoff. Distinguir observado, reportado, histórico, sintético, inferido y desconocido; propuesto, autorizado, intentado, ejecutado, verificado y aceptado. Resultado incierto no equivale a fallo y no se repite a ciegas. No prometer trabajo o captura automática en segundo plano.

## Crónica y fuentes

- [Retoma G7 — 2026-10-31](cronica/C-SIGNAL-RETOMA-20261031-G7-86FFBCFE.md): transferencia autorizada y verificada, estado técnico contrastado y custodia documental pendiente.

- [Crónica de este ciclo · agente único, M34/M35, persistencia e instalación puntual](cronica/C-SIGNAL-AGENTE-UNICO-PERSISTENCIA-20261030-G6.md); instrucciones directas, DUG v373, control G6, evidencia repo-backed, staging y recibo de instalación.
- [PR #68 · Signal Interpreter 0.10.39](https://github.com/SeryMente/signal-interpreter/pull/68), fusionada en `f9ddfade6fbdf1b04448906301c3d98de00930e5`. CI 3/3 success en el SHA probado `55416e125922c9e0d3ecad93bffe9edc74a27f85`; workflows push de main aún en curso en la última lectura. Sin release ni aceptación Windows/Chrome.
- [Housekeeping 0.10.38, cierre de PRs y handoff de prueba del 2026-10-30 · generación 5](cronica/C-SIGNAL-HOUSEKEEPING-20261030-G5.md); merge #67, cierre sin merge de #59, consulta sin PR abiertas, read-back de manifest, conclusión del puente automático y bloqueo metodológico histórico de staging RDC.

- [Informe consolidado recibido](https://github.com/SeryMente/signal-interpreter/blob/c21c2e861ac6b52acefd12fc876d19c810855127/observations/latest/latest-call-report.json); no texto clínico. [Windows CI](https://github.com/SeryMente/signal-interpreter/actions/runs/39528993131/job/118990266837) y [auditoría CI](https://github.com/SeryMente/signal-interpreter/actions/runs/39528993110/job/118990266881).

- [Crónica de retoma y evidencia del 2026-10-29 · generación 4](cronica/C-SIGNAL-RETOMA-20261029-G4.md); entrada literal del operador, procedencia del adjunto, transferencia/read-back, fuentes vigentes, evidencia r3 y límites.
- [Crónica de retoma y transferencia del 2026-10-30 · generación 5](cronica/C-SIGNAL-RETOMA-20261030-G5.md); autorización literal, control G5/read-back, delta de ramas, batch observacional del baseline 0.10.37, límites y siguiente secuencia.
- [Cronica de retoma G9 a G10 - 2026-11-06](cronica/C-SIGNAL-RETOMA-20261106-G10-95D9F8B5.md) y [recibo del export](evidencias/RECIBO-EXPORT-CHATGPT-SI-20261106-1517.json). El original se conserva byte-exacto solo en la copia local originales/ChatGPT-SI-20261106-1517.txt, excluida de Git; no se publica por contener detalles privados y telemetria relacionada con llamadas.
- Cronica historica G8 a G9, 2026-11-01: cronica/C-SIGNAL-RETOMA-20261101-G9-01F5BFEA.md; autorizacion, CAS/read-back G9 y custodia del export anterior. Recibo anterior: evidencias/RECIBO-EXPORT-CHATGPT-SI-20261101-1724.json.
- [Crónica de reconciliación de candidata y CI del 2026-10-30 · generación 5](cronica/C-SIGNAL-RECONCILIACION-CI-20261030-G5.md); merge con ambos padres, preservación del árbol, PR base actualizada, CI 3/3 en bd21f384 y CI 3/3 en la actualización documental 23762a15.
- [Crónica de sincronización final y CI del 2026-10-30 · generación 5](cronica/C-SIGNAL-FINAL-SYNC-20261030-G5.md); merge documental 0601cf0c, compare 70/0 y CI 3/3 en la cabeza exacta.
- [Estado final de PR #67 y CI del 2026-10-30 · generación 5](cronica/C-SIGNAL-PR-FINAL-STATE-20261030-G5.md); base main leída de vuelta, diff 40 archivos, compare 71/0, mergeable_state clean y CI 3/3 sobre 5f57a47c; aceptación local del operador pendiente.
- [Crónica del ciclo de nueva sesión RDC y regresores aislados](cronica/C-SIGNAL-RDC-TESTS-20261029-G4.md): instrucción, compuerta de rol, runs CI, cuatro resultados de Node y límites explícitos; no contiene identificadores de dispositivo ni tokens.
- [Crónica del cierre técnico 0.10.38 y reconciliación de ramas](cronica/C-SIGNAL-CIERRE-TECNICO-20261029-G4.md): análisis de árboles, merge con ambos padres, regresores aislados, tres workflows verdes y validación local reservada al operador.
- [Crónica del corte actual](cronica/C-SIGNAL-SEGURIDAD-IDIOMAS-20261020-01.md); [corte anterior preservado](cronica/C-SIGNAL-METACANON-20261020-01.md).
- [Originales disponibles saneados](originales/C-SIGNAL-SEGURIDAD-IDIOMAS-20261020-01.md): órdenes/ratificaciones y extractos no sensibles; contenido clínico excluido expresamente, no custodia íntegra fingida. [Originales del corte anterior](originales/C-SIGNAL-METACANON-20261020-01.md) preservados.
- [Antecedente íntegro pre-1.9](antecedentes/TRANSCRIPTION-SPRINT-CANONICAL.pre-1.9.md): 1152 líneas originales, conservadas sin renumerar. Sus estados/prompts/instrucciones de ruta son históricos, no otro núcleo activo. Fuente exacta y hash en recibo.
- [PR #59 · diagnóstico del laboratorio](https://github.com/SeryMente/signal-interpreter/pull/59): cerrada sin fusionar el 2026-10-30 por decisión del operador; trabajo de laboratorio no prioritario, rama e historial preservados.
- [Runtime y especificación fuente](../../USER-REQUIREMENT-LIVE-CAPTIONS-OVERLAY-VERBATIM-20261008.md), [arquitectura de observabilidad](../../OBSERVABILITY-ARCHITECTURE-BROWSER-GITHUB-v2.md), [versiones](../../versions/): fuentes técnicas de alcance, no núcleos paralelos. No releídas íntegramente aquí ni presentadas como prueba Windows actual.
- Originales restringidos SI-D005/SI-D007, `session-instructions.json`, capturas, JSON y sondas privadas: referenciados en antecedente, **no recuperados completos en este ciclo**. Sus hashes no garantizan disponibilidad ni custodia entre plataformas.

## Reinstanciación

[Prompt operativo único](PROMPT-SIGNAL-INTERPRETER.md), subordinado al objeto canónico y al gobierno vigente. El checkpoint de esta revisión es G13 (UUIDv7 local `01a1bca3-e123-74f7-b884-5792d8fb3e62`; folio no asignado); cada retoma debe releer el control, verificar generación/SHA y adquirir el gobierno actual. No instancies identidades adicionales ni emitas prompts paralelos. Un prompt no crea permiso, conectividad, persistencia ni aceptación.

## Persistencia y revisión

Releer base y método antes de escribir; ante delta/concurrencia conciliar, no sobrescribir. Control G13 ACTIVO; blob `3c3b0e6999ede64593a013d78fd66c4ce28e9cd4`; read-back remoto PASS. G12 queda SUSTITUIDO con histórico preservado.

Gobernanza actual releída: DUG v383 · NX-383m, Metodología `main` HTML canónico blob `cad464717c43733aa84b49f8c9c3af0875597fbd`; Metacanon 1.29; GOW 2.18. §ARR consultado; MCP normativo DESACTIVADO.

Prompt operativo único G11 blob `ca9e4f1e25aca92717778772418181477a5c025a`; crónica de retoma G11 blob `02b81140201a7235474dda787477a8a74d101cc2`; recibo del export G11 blob `9f08e7eb9de4650427741e886e5099b3f477b404`. Persistencia y read-back verificados.

Versión de producto: `main/manifest.json` **0.10.40**. La candidata **0.10.41** está en PR #74, no fusionada. La carpeta local autorizada fue preparada y verificada con inventario SHA-256 59/59; recarga manual de Chrome, E2E y aceptación siguen pendientes. No hay release.

Persistencia provisional: `observations/manifest.json` y el corte heredado siguen registrando 10,384 batches, 19 informes de llamada, 1,878 snapshots y 1,858 deltas; health `status=ok`, inbox 0. El último batch visible en ese corte es de runtime 0.10.37 y no contiene `relayReceivedAt` superior. El pipeline de main contiene el informe incoming de diez minutos y freshness; los artefactos no aparecieron en esa lectura. Vercel management/logs API devolvió 403; no se inspeccionó el secret. Recepción histórica no prueba runtime 0.10.39, timestamp fiable ni frescura actual.

**Export documental 2026-11-01:** el archivo `ChatGPT-SI-20261101-1724.md` fue localizado, leído y hasheado durante una sesión efímera; 81.920 bytes, 1.488 líneas, SHA-256 `7C92BC2DE3301EEFC12F531ECE33C6C1E9B79329AF4355441395B0190A264A0B`. Solo el recibo de custodia está publicado y verificado. El original no está en el repositorio público: falta revisión completa de privacidad/credenciales/datos de llamada. La sesión de adquisición quedó fuera de línea; la excepción de instalación anterior está excluida.

La excepción histórica M34/M35 está cerrada y no habilita acceso futuro. Una sesión efímera separada fue autorizada para la solicitud anterior, usada solo para lectura/hash y quedó fuera de línea. No se ejecutó RDC en aquella consulta, no se intervinieron llamadas reales ni se modificó el producto.

Copia puntual a GitHub no equivale a sincronización global perpetua. Mantener los lotes históricos append-only; ninguna limpieza, compactación destructiva ni migración sin decisión expresa, prueba de integridad y read-back.

Dos pasadas: fidelidad a originales/decisiones y resultado guardado/read-back. Cada ciclo sustantivo conserva salida visible y crónica, distingue estados propuesto/autorizado/intentado/ejecutado/verificado/aceptado y declara los límites.


## Actualización viva G12 · retoma 2026-11-07

Esta adenda es el checkpoint vigente y supersede cualquier mención anterior de G11 como titular activo, sin reescribir el historial.

- **Responsabilidad:** G12 ACTIVO, alias operativo `chatgpt-signal-interpreter-01a1b793-ab9f-70bc-bd23-03e83dc1e417`, UUIDv7 local `01a1b793-ab9f-70bc-bd23-03e83dc1e417`, generación 12. G11 quedó SUSTITUIDO por `SIGNAL-INTERPRETER-TRANSFER-20261107-G12-3DC1E417`. Control blob `309b3ae07d1fb6b2398787d1c9f3c25d858899f4`; read-back PASS.
- **Foliación:** FOL1 PREPARADA, NO ACTIVA. Folios CV/CY/A/B permanecen PENDIENTES/NO ASIGNADOS.
- **Gobierno:** DUG v378 · NX-378m; Metacanon 1.28; GOW 2.17. §ARR adquirido; MCP normativo DESACTIVADO.
- **Producto:** `main/manifest.json` 0.10.40. El export reporta una candidata local 0.10.42, no reconciliada con main en esta retoma. No declarar integración ni aceptación.
- **Incidente:** la última llamada perdida fue detectada; se encontró el botón Connect. La revalidación posterior a la autorización se bloqueó con `post-authorization-revalidation-failed`; no consta `CONNECT_CLICKED`. El predicado individual fallido sigue DESCONOCIDO.
- **Trabajo siguiente:** instrumentar por separado los predicados de revalidación en `content.js` y añadir pruebas sin audio, transcripción ni texto de llamada; mantener fail-closed. No recargar Chrome ni actuar sobre llamadas reales durante una ventana activa.
- **Custodia:** el original 1350 está copiado localmente con SHA exacto y excluido de Git; recibo y crónica saneados están en main. Original no publicado ni almacenado remotamente por esta operación.
- **Estado local:** clon observado 29 commits detrás y con cuatro archivos modificados y dos no seguidos. Preservar; usar base aislada para el desarrollo siguiente.

## Actualización viva G13 · corrección urgente Auto-Answer · 2026-11-08

Esta actualización supersede los checkpoints anteriores como estado actual, preservando las adendas G11/G12 como historia.

- **Responsabilidad:** G13 ACTIVO, agente único; UUIDv7 local `01a1bca3-e123-74f7-b884-5792d8fb3e62`. Control blob/read-back `3c3b0e6999ede64593a013d78fd66c4ce28e9cd4`. FOL1 PREPARADA, NO ACTIVA; folios de sesión y CV/CY/A/B PENDIENTES/NO ASIGNADOS.
- **Gobierno:** DUG v383 · NX-383m; Metacanon 1.29; GOW 2.18; §ARR consultado; MCP normativo DESACTIVADO.
- **Diagnóstico:** el intento OPI `471263e4-f995-429c-9358-eed8ed6b94b6` encontró Connect habilitado y readiness=true, pero recibió dos rechazos `sender-not-authorized` antes del clic. En v0.10.40, content script y guardián aplicaban reglas de URL inconsistentes: el primero reconocía el perfil, el segundo exigía igualdad literal. Ese defecto puede ocasionar el falso rechazo. Los campos históricos del remitente no quedaron registrados; el predicado individual responsable de aquella llamada es NO DETERMINADO.
- **Corrección:** PR [#74](https://github.com/SeryMente/signal-interpreter/pull/74), rama `fix/autoanswer-missed-call-guard-20261108`, head `c938decb70888c1ecc7a6b8eb096fc1a0d139975`, abierta/no fusionada; último read-back indica mergeable=true. `main` sigue en 0.10.40. No se reportaron workflow runs ni status checks para el head.
- **Paquete local histórico:** carpeta de extensión preparada con manifiesto 0.10.41, inventario SHA-256 59/59 PASS y respaldo de 9 archivos en `.rollback-0.10.40-20261108`. Native Messaging sin cambios; destino e identidad efímeros omitidos.
- **Pruebas:** autoanswer-runtime-guard 15, presence-guard 59, presence-connect 33, platform-availability-overlay 20: 127 checks PASS. Verificador del paquete 59/59, contrato de inventario de instalador y sintaxis JavaScript PASS. Todas son pruebas sintéticas; no sustituyen aceptación en Chrome ni una llamada real.
- **Límites:** Chrome no recargado; E2E real y aceptación funcional PENDIENTES. PR no fusionada; no hay release ni deploy.
- **Siguiente ciclo:** SI-FB-01–SI-FB-06 permanecen pendientes, por instrucción del operador para el siguiente ciclo; no se abordaron aquí.
- **Evidencia:** [crónica G13](cronica/C-SIGNAL-MISSED-CALL-AUTOANSWER-20261108-G13-D8FB3E62.md) y [PR #74](https://github.com/SeryMente/signal-interpreter/pull/74).


## Actualización viva G13 · 0.10.43 · rendimiento y overlays · 2026-11-08

Esta adenda mantiene a G13 como agente responsable único; no crea una generación nueva ni altera las adendas G11/G12 anteriores.

- **Responsabilidad y folios:** G13 ACTIVO, UUIDv7 local `01a1bca3-e123-74f7-b884-5792d8fb3e62`. Control G13 previamente verificado; FOL1 PREPARADA, NO ACTIVA. CONV/CICLO/A/B permanecen PENDIENTES/NO ASIGNADOS.
- **Gobierno:** DUG v383 · NX-383m; Metacanon 1.29; GOW 2.18; §ARR consultado; MCP normativo DESACTIVADO.
- **Diagnóstico de rendimiento:** la muestra posterior a la llamada registrada en el perfil (no en ruta de llamada; `callId=null`) tuvo navegación de 5.67 s, 8 tareas largas, 4.6 s acumulados y una tarea de 4.128 s. La medición local posterior mostró Chrome entre 16 % y 33 % de CPU agregada, con renderers de hasta ~1.3 GB; no fue posible asociar PID a pestaña ni atribuir causalmente la tarea a la plataforma o al content script. No declarar causalidad ni latencia de la llamada que acaba de terminar: no se encontró un ciclo correlacionado `CALL_ROUTE_ENTERED/CALL_TIMER_STOPPED` en el lote disponible.
- **Correcciones candidatas 0.10.43:** guard de micrófono sin sondeo continuo en espera (mute fail-closed fuera de ruta de llamada, enforcement 250 ms solo con pistas vivas y transiciones serializadas en inicio/fin); trabajo DOM y repintado de overlays limitado; captions nativos no deducen identidad por idioma; el overlay de prellamada solo se muestra en el perfil sin llamada activa.
- **Control de overlays:** se añadió un control flotante persistente en la pantalla de llamada con acciones OCULTAR/MOSTRAR OVERLAYS. Mantiene su propia visibilidad, salvo la preferencia explícita `callOverlayControlVisible` del popup, para permitir recuperar todos los overlays después de ocultarlos globalmente. El popup expone dicha preferencia; el control aparece visible por defecto.
- **Verificación local histórica:** rama inicial candidata probada en una sesión de trabajo temporal: 12/12 suites Node PASS, 7/7 `node --check` PASS y verificador de paquete con 59/59 SHA-256 PASS, identidad de extensión sin cambio y hash del host nativo embebido correcto. Es evidencia sintética/estática, no aceptación E2E de Chrome.
- **Materialización local histórica:** 59 archivos copiados y 59/59 SHA cotejados tras respaldo íntegro en `.rollback-0.10.41-pre-01043-20261108`; la identidad de extensión no cambió. Se omiten cuenta, equipo y ruta de perfil por ART-013.
- **PR y CI:** [PR #75](https://github.com/SeryMente/signal-interpreter/pull/75), rama `fix/performance-overlays-autoanswer-01043-20261108`, borrador abierto/no fusionado. La integridad de paquete y compile/protocol smoke test pasaron en el último ciclo; la auditoría está siendo reejecutada tras corregir contratos obsoletos de versión, atribución de hablante e intervalo del guard de micrófono. No declarar CI verde hasta leer checks de la cabeza final.
- **Native Messaging:** SI-OP-01 queda como regla provisional para futuras materializaciones Windows; esta regla documental no demuestra que el host se haya instalado ahora. No se instaló/modificó el puente en esta operación.
- **Límites:** no hubo recarga de Chrome, intervención de llamada en curso, prueba E2E real, release ni aceptación del operador. El respaldo local se conserva; los directorios temporales de prueba están separados de la carpeta instalada.


### Verificación final de candidata y carpeta local · 2026-11-08

- **PR #75:** [revisión en borrador](https://github.com/SeryMente/signal-interpreter/pull/75), rama `fix/performance-overlays-autoanswer-01043-20261108`, head `1a4695a9922c26a92b94c60693de1cef606ca6e5`. Checks del head consultado: `audit`, `package-integrity` y `compile-and-protocol-smoke-test` = **3/3 SUCCESS**. PR abierto, draft, NO fusionado; no hay release. `main/manifest.json` permanece en 0.10.40.
- **Carpeta local final histórica:** manifiesto 0.10.43. Inventario SHA-256 read-back `B31ED5C80F7545850AE633BD251617D61E1DD5A9867EA5B18B20AEDD50F158B3`; 59 entradas, 59/59 cotejadas, cero discrepancias; identidad de extensión coincide con respaldo. El destino físico no se conserva.
- **Respaldo:** se conserva `.rollback-0.10.41-pre-01043-20261108`. Antes de sincronizar al head final se creó además `.rollback-0.10.43-pre-sync-20261108-1535`, con copia byte-exacta del estado 0.10.43 previo y copia explícita del inventario anterior `payload-sha256.json.pre-sync`.
- **Auditoría local de la cabeza:** los 12 tests de regresión de la candidata y 7/7 comprobaciones `node --check` pasaron; los audits estáticos Live Caption y Observability y el verificador de paquete también pasaron después de incorporar al árbol temporal de prueba los tres workflows ocultos `.github/workflows` que el ZIP no había extraído. Verificador de paquete: 59/59 SHA.
- **Aceptación:** Chrome NO se recargó. No hubo aceptación E2E/Windows ni intervención de llamada real. La carpeta en disco está actualizada y verificada; el runtime cargado en Chrome puede seguir siendo la versión anterior. La prueba en llamada y la aceptación explícita del operador siguen pendientes.


## Actualización viva G14 · reconciliación de backlog y regresiones · 2026-11-10

Esta adenda supersede las referencias operativas anteriores de G13 y producto 0.10.40 como estado vigente. Las adendas previas se conservan como historia, sin reescritura retroactiva.

- **Responsabilidad:** G14 ACTIVO / agente único según `CONTROL-RESPONSABILIDAD.json`; UUIDv7 local que figura en el control `01a1bd8b-8291-7906-b862-6088593acfe5`. FOL1 PREPARADA, NO ACTIVA; folio de sesión y folios CV/CY/A/B permanecen PENDIENTES/NO ASIGNADOS.
- **Gobierno:** DUG v386 · NX-386m; Metacanon 1.29; GOW 2.18; §ARR y CNP considerados. DUG blob `22dca684830a36dff019b47811d9b800cc9bea0a`. MCP normativo DESACTIVADO.
- **Producto:** main declara 0.10.47; PR #79 fusionada en `10a7f1b1f8c48d290ce8f4df5639109efe571c22`. PR #78 también fusionada.
- **Backlog:** la revisión de `BACKLOG-RETROALIMENTACION-LLAMADA-20261030.md` actualizó SI-FB-01–SI-FB-06 a estados parciales/pendientes reales y añadió SI-REG-01–SI-REG-04 para el switch Auto-Answer, el micrófono con pista tardía, la prueba permanente de paralelismo y la aceptación integrada. Véase [backlog](BACKLOG-RETROALIMENTACION-LLAMADA-20261030.md) y [crónica G14](cronica/C-SIGNAL-BACKLOG-REGRESIONES-20261110-G14.md).
- **Regresión comunicada:** el operador reportó “micrófono no enciende” y “switch de contestador no funciona”. Un mensaje anterior informó un hotfix local; en este corte no se leyeron de nuevo sus archivos/recibo, así que se conserva como REPORTADO, NO RE-VERIFICADO. No se atribuye a main ni se declara integrado.
- **PR abiertas:** #70, #72, #73, #74, #75 y #76 siguen abiertas según la consulta de estado; no se fusionan ramas completas. #72/#73/#76 contienen deltas cuya funcionalidad fue integrada selectivamente en #79; #74 no debe portar rearme automático al pulsar Online; #75 sigue draft y amplio; #70 conserva estado documental antiguo. Comparar deltas antes de cierre o descarte.
- **Verificación:** main 0.10.47, estado de PR y blobs de documentación fueron leídos. Los resultados locales previos (27/27 suites, 59/59 hashes y 4/4 cotejos) se atribuyen al reporte anterior, no a ejecución de este ciclo. No hubo pruebas de código en este ciclo.
- **Aceptación:** Chrome no fue recargado; no hubo llamada real, captura de audio, aceptación funcional ni release. No se heredaron autorizaciones de sesiones efímeras; cualquier acción futura requiere preflight y alcance vigentes.



### Actualización viva G14 · candidata PR #80 materializada · 2026-11-10

- **Código:** rama `fix/backlog-p0-switch-mic-late-track-20261110`; paquete de código local desde `6cb479481c51e618d085ae09991cad258d6bdc00`; último commit documental de la rama `52ac306296365a70154e6ca1c670bdedf059373f`; PR #80 abierta en borrador, no fusionada. `main` permanece en 0.10.47.
- **Correcciones candidatas:** default de presencia Auto-Answer 180 s; reintento de unmute solo con llamada activa, intención explícita conservada y pista viva verificada; prueba permanente de concurrencia; manifiesto normalizado y carpeta de carga única `extension/`.
- **Workspace histórico:** el paquete de trabajo fue preparado en el entorno funcional Fila 4; las rutas locales y datos del perfil se omiten conforme a ART-013.
- **Verificación local:** inventario 60/60 SHA-256; `verify-release-package` PASS; layout 18 referencias PASS; presence-connect 35 checks PASS; presence-guard 83 checks PASS; microphone-guard PASS; overlay regression PASS; JS syntax 5/5; PowerShell 5.1 parser 7/7 scripts relevantes PASS.
- **Estado:** paquete materializado y verificado; Chrome no se cargó/recargó; Native Messaging host constaba presente y registrado, verificado en solo lectura; el ejecutable conserva SHA-256 `313CCD3312A8C75131EC7C4ADFEBF883B028BCE8AEE8B1EA43BD4DDDBB202EFE`. No se modificó. Llamada real/audio y aceptación del operador pendientes. No declarar resuelta la aceptación funcional.
- **RDC:** el preflight del endpoint temporal se realizó en vivo para esta operación; sus identificadores técnicos no se trasladan a los documentos de continuidad según ART-013.


### Actualización viva G14 · repetición del ciclo y retoma literal · 2026-11-10

- Gobierno releído: DUG v388 · NX-388m; Metacanon 1.29; GOW 2.18; blob DUG `4db0ebadfd1e48b2bdec9236ba7f344921e4a865`; §ARR consultado. Control G14 releído, activo y agente único; FOL1 PREPARADA/NO ACTIVA.
- Main: 0.10.47; commit de observabilidad `e2fccfce855e20df9aa1fd0ff34c1eecaa087275`. La actualización observacional posterior no cambia el código de extensión. PR #80 draft, no mergeable; sus tres workflows consultados constan SUCCESS (Package integrity, observability audit, native-caption-host-build), sin aceptación de micrófono/llamada.
- Retoma local: presencia 85/85, conexión 35/35, runtime Auto-Answer 15/15, test MIC PASS, sintaxis 2/2 y package 60/60 hashes. Sintético/offline; no Chrome/E2E. Los hashes y la salida literal constan en la [crónica de retoma](cronica/C-SIGNAL-RETOMA-20261110-G14-CURRENT.md); se omite la ubicación del checkout.
- Política Auto-Answer: interruptor de configuración y `SIGNAL_PRESENCE_ARM` son estados separados. El default del código popup es `autoAnswerEnabled=false`; el estado persistido en Chrome no se consultó. En este ciclo no se habilitó ni armó la contestación.
- Hallazgo MIC: `setExtensionMicrophoneMutedInternal(false, ...)` no exige `callActive` para enviar unmute a una pestaña Cloud Interpreter; el retry de pista tardía sí exige llamada activa. La prueba `microphone-guard-test.mjs` protege el comportamiento pre-call actual. Esto contradice la política anterior de mute en espera/timbrado/incierto. SI-REG-05 queda P0 abierta; no es una prueba de que una llamada real haya transmitido audio.
- Observabilidad: ventana 10m `2026-11-10T19:25:00.897Z`: intentos 0, clicks 0, diálogos 0, readiness samples 10; `freshness=receipt-unavailable`, receiptVerified=false, 0 batches verificados y 12.907 no verificados. No permite adjudicar causalmente las dos llamadas perdidas previas.
- No hubo cambio de código, modificación de preferencias, reload Chrome, activación/armado, llamada/audio real, aceptación, merge, deploy o release.

---

## 10. Recuperación del hilo constructor y reconciliación del frente Groq · G14 · 2026-11-10

### Fuente y preservación

- El operador recuperó y pegó la conversación anterior completa. Su texto se conserva literalmente en [originales/CHATGPT-SI-RECUPERADO-GROQ-20261110.txt](originales/CHATGPT-SI-RECUPERADO-GROQ-20261110.txt). Lectura de vuelta byte por byte: coincide con el mensaje recibido. Es texto recuperado y aportado en esta conversación, no una exportación nativa de ChatGPT.
- El plan con A-01/A-02/A-03/A-04 verbatim, interpretación, modelo, restricciones y P-01–P-13 se recuperó de la rama candidata y se publicó en [INSTRUCCIONES-Y-PLAN-PROVISIONAL-GROQ-DIALOGO-20261110.md](INSTRUCCIONES-Y-PLAN-PROVISIONAL-GROQ-DIALOGO-20261110.md). Su sección 8 concilia sus estados históricos con el HEAD y la CI observados.
- La crónica del ciclo, evidencia, límites y commits/read-back está en [C-SIGNAL-RECUPERACION-GROQ-20261110-G14.md](cronica/C-SIGNAL-RECUPERACION-GROQ-20261110-G14.md).
- SI-OP-03, que existía en la rama candidata pero no en main, fue incorporada en [REGLAS-OPERATIVAS.md](REGLAS-OPERATIVAS.md). La regla exige un único diálogo cronológico y dos fuentes separadas/procesadas concurrentemente. Read-back exacto efectuado.

### Instrucción funcional vigente

El objetivo actual es **un solo diálogo cronológico, de alta fidelidad y baja latencia**, alimentado en paralelo por:
1. audio remoto de la llamada, capturado de la pestaña elegida explícitamente; y
2. micrófono propio del intérprete, etiquetado INTÉRPRETE por procedencia.

Ambos canales van separados a Groq Whisper; no mezclar pistas antes de transcribir, no serializar un canal detrás del otro, y fusionar sus segmentos después usando el tiempo de captura común, IDs estables y reconciliación de solapamientos. El audio remoto permanece como AUDIO REMOTO · HABLANTE NO VERIFICADO mientras no existan pistas/metadatos de identidad verificables. No inferir LEP/proveedor por idioma, voz aparente o contenido.

Las exclusiones históricas de audio de pestaña/Groq quedan supersedidas **solo para diseñar y construir esta función** por las órdenes A-01/A-02 y SI-OP-03. No quedan supersedidos los controles de llamada activa, acción visible, permisos, privacidad, parada, no retención, no telemetría clínica ni aceptación del operador. No autoriza capturas reales, uso de credenciales, llamadas reales, reload de Chrome, merge, deploy o release.

### Estado técnico observado de la candidata

- PR #83 sigue OPEN/DRAFT/no merged: https://github.com/SeryMente/signal-interpreter/pull/83.
- Rama: candidate/whisper-interpreter-live-20261110. HEAD observado: 4737823873f826f80346cd817b877c6664769f20, último commit de contenido a las 17:58:56 locales. La rama estaba 115 commits ahead y 783 behind de main, en estado diverged.
- main/manifest.json sigue en 0.10.47. Ningún código de la candidata Groq se ha integrado a main.
- Por inspección estática de esa cabeza, sí existen y están conectados en código: botón de captura visible; getDisplayMedia para audio de pestaña y getUserMedia para micrófono; dos lanes AudioWorklet; WAV mono PCM16 16 kHz; mensajes SIGNAL_GROQ_DIALOGUE_* y handlers en background.js; preflight de llamada activa, perfil/tab, interruptor y ZDR; colas Groq independientes; transcriptor whisper-large-v3; fusión/IDs; receptor de segmentos en overlay. roleForSource asigna INTÉRPRETE a groq-interpreter y AUDIO REMOTO · NO VERIFICADO a groq-remote.
- Existen pruebas sintéticas para dual capture, policy revocation, WAV/flush/overlap, fusión, colas y transcriptor. La inspección de archivos no demuestra que esas pruebas se hayan ejecutado en este ciclo ni que funcionen con permisos/audio reales.
- El flujo legacy startGroqCapture/handleGroqAudioChunk continúa respondiendo native-text-only; revisar que no se invoque accidentalmente junto con el nuevo flujo SIGNAL_GROQ_DIALOGUE_*.
- Los valores groqDialogueEnabled y groqZeroDataRetentionConfirmed permanecen false por defecto en la candidata. La casilla ZDR es una declaración operativa local, no prueba independiente de la configuración del proveedor. No se leyó ni usó una clave Groq.

### Estado de CI de la cabeza exacta

Los tres workflows asociados a HEAD 4737823873f826f80346cd817b877c6664769f20 terminaron en FAILURE:
- Package integrity · run 42927711704: discrepancias SHA-256 entre inventario e insumos; las pruebas específicas posteriores quedan omitidas.
- signal-observability-audit · run 42927711800: falla Global overlay toggle and hotload lifecycle regression; varias suites posteriores quedan omitidas.
- native-caption-host-build · run 42927712133: instalador falla por Payload SHA-256 mismatch en extension/background.js; compilación/protocolo posteriores quedan omitidos.

Los tres SUCCESS citados en salidas antiguas corresponden a una cabeza anterior y se conservan como reportes históricos, no como validación del HEAD actual.

### Pendientes ejecutivos priorizados

1. Corregir los SHA divergentes del inventario, las invariantes y las referencias a manifests; regenerar/verificar cada SHA y leer de vuelta antes de reintentar.
2. Diagnosticar y corregir Global overlay toggle and hotload lifecycle regression sin debilitar guards de presencia, MIC, Connect, llamada activa ni privacidad.
3. Corregir la validación del archivo/instalador que falla con SHA mismatch de extension/background.js.
4. Ejecutar directamente las suites nuevas (captura dual, WAV, transcriptor, motor, overlap/concurrencia y privacidad); no dar por ejecutadas las que CI omitió.
5. Revalidar el límite entre el flujo nuevo SIGNAL_GROQ_DIALOGUE_* y el flujo legacy native-text-only.
6. Probar el overlay en entorno sintético/headless para confirmar etiqueta INTÉRPRETE, fuente remota neutral, orden temporal y actualización de parciales.
7. Confirmar por inspección de proveedor/cuota el régimen efectivo de Groq y medir ventanas/cadencia/coste. La ventana de 6–6.5 s es una candidata, no un valor óptimo aprobado.
8. Preparar un corpus bilingüe autorizado y medir WER/CER, latencia p50/p95, deriva temporal, pérdida, duplicación y calidad por fuente.
9. Mantener controles de producción desactivados. No capturar audio real ni usar credenciales hasta que el operador lo autorice y se cumplan las compuertas de privacidad.
10. Tras CI verde y revisión selectiva del diff, solicitar aceptación del operador en Windows/Chrome. La aceptación funcional, merge, despliegue y release siguen reservados al operador.

### Evidencia y límites del ciclo de recuperación

- Persistido y verificado en main: conversación recuperada, plan con reconciliación, y regla SI-OP-03.
- Inspección del código: candidata PR #83, solo lectura. No se modificaron fuentes de producto ni paquetes.
- No ejecutado: nuevas pruebas locales, CI de reintento, instalación, carga/reload de Chrome, permisos de audio, micrófono físico, captura de pestaña real, endpoint Groq real, credenciales, verificación de ZDR, llamada real, merge, deploy, release o aceptación.
- G14 continúa como agente único del frente según CONTROL-RESPONSABILIDAD.json. FOL1 sigue PREPARADA/NO ACTIVA; no se asigna folio nuevo ni se simula transferencia de titularidad.



## 11. Integración selectiva Groq dual y aceptación pendiente · G14 · 2026-11-11

La crónica [C-SIGNAL-GROQ-DUAL-PORT-20261111-G14.md](cronica/C-SIGNAL-GROQ-DUAL-PORT-20261111-G14.md) conserva las reparaciones, commits, pruebas, CI, límites de entorno y decisiones de aceptación.

- A-01 quedó corregida para coincidir literalmente con la conversación recuperada: `Calidad maxima. Reportame en 10 minutos.`; lectura de vuelta exacta en main y candidata.
- PR #83 fue cerrada sin merge y supersedida por [PR #84](https://github.com/SeryMente/signal-interpreter/pull/84), port selectivo desde main; no se fusionó la historia divergente.
- PR #84 / rama `feat/groq-dual-main-20261111` permanece draft, abierta y sin merge. HEAD de la crónica: `03fc895dbe682be3bd9f944ee68951a4e815bc16`.
- CI 3/3 SUCCESS en ese HEAD: Package integrity `42939190917`, signal-observability-audit `42939190945`, native-caption-host-build `42939191050`.
- Reparados nueve hashes de inventario, dos fixtures escapados y validación de superficie de captura; ahora exige `displaySurface === "browser"` y falla cerrado antes de pedir el micrófono.
- Pruebas locales: inventario 66/66, verificador y ocho suites, 43 pruebas de observabilidad/regresión/layout, cuatro suites Groq dual, parser Windows PowerShell 5.1, identidad de extensión y archivo de distribución: PASS.
- La carga Chrome en perfil temporal no se completó porque la política organizacional bloquea Developer Mode / Load unpacked. El perfil temporal fue eliminado; el perfil habitual no se tocó.
- No había clave Groq local en el entorno de prueba; no hubo llamadas reales, captura de audio ni verificación ZDR. Los controles siguen false por defecto.
- Las cuotas públicas de Groq presentan discrepancias entre Rate Limits y Supported Models. La cuota exacta de la organización debe comprobarse antes de activar el flujo. La ventana de 6.5 s / 500 ms sigue siendo candidata; el coste mínimo por petición y el uso de ASH deben medirse.
- No hay WER/CER acústico, latencia p50/p95 ni aceptación en Chrome. No hacer merge, activación, deploy o release hasta completar esas compuertas.

G14 sigue ACTIVO como agente único. FOL1 continúa PREPARADA / NO ACTIVA; no se asigna folio. MCP normativo sigue DESACTIVADO.


## 12. Retoma integral y aceleración segura · G14 · corte 2026-11-10 local / 2026-11-11 UTC

### 12.1 Autoridad, procedencia y recuperación literal

- La autorización técnica amplia y las instrucciones de aceleración/continuidad de esta retoma están preservadas literalmente en [CHATGPT-SI-AUTORIZACIONES-RETOMA-20261110-G14.txt](originales/CHATGPT-SI-AUTORIZACIONES-RETOMA-20261110-G14.txt), blob de lectura de vuelta `a55caa4f2659fdee3fafb198b3b1317e1774f859`, 1,133 caracteres, read-back exacto.
- La versión actual cotejada de esta crónica de retoma está en commit `7987e9f58087da1aee62ea9426228bcff2370776`, blob `0b5d45cf9b936e4c825d692739c2e4f1f1d3bb59`; incluye tabla de commits/blobs, fast-forward del checkout principal, read-back local pendiente después del pin final y los límites asociados.
- La conversación constructora anterior, suministrada por el operador y no considerada export nativa, continúa preservada en [CHATGPT-SI-RECUPERADO-GROQ-20261110.txt](originales/CHATGPT-SI-RECUPERADO-GROQ-20261110.txt), blob `a24d696207dfb357f12e90151d64ce1a35fc084c`.
- El plan literal A-01–A-04 permanece en [INSTRUCCIONES-Y-PLAN-PROVISIONAL-GROQ-DIALOGO-20261110.md](INSTRUCCIONES-Y-PLAN-PROVISIONAL-GROQ-DIALOGO-20261110.md). A-01 fue cotejada con el original y su frase final es exactamente `Calidad maxima. Reportame en 10 minutos.`; no reintroducir la frase que apareció en un borrador anterior.
- La última salida visible exacta de una conversación previa no se ha localizado como copia literal persistida y cotejada. Se declara **NO DISPONIBLE / NO VERIFICADA**; no reconstruirla desde memoria, resumen ni crónica histórica.

### 12.2 Gobierno y titularidad vigentes

- Fuente metodológica releída: `SeryMente/metodologia/main:gobernanza/METAPROMPT-CANONICO-SAMANTHA.html`, DUG v388 · NX-388m, Metacanon 1.29, GOW 2.18, blob `4db0ebadfd1e48b2bdec9236ba7f344921e4a865`; §ARR consultado.
- CNP aplicado por pertinencia: P001, P004, P005, P038 y P043. Metacanon §§4, 28, 42 y 47–48 aplicados a salida, persistencia, titularidad y reanudación.
- Control leído: `CONTROL-RESPONSABILIDAD.json`, blob `2f02cab6b3697f31b2af3d141204c4431fbc05cb`; G14 ACTIVO, agente único; alias UUIDv7 local `01a1bd8b-8291-7906-b862-6088593acfe5` (no es ID nativo); G13 sustituido; FOL1 PREPARADA/NO ACTIVA; folio PENDIENTE/NO ASIGNADO.
- No se transfirió titularidad, no se creó corresponsable y no se asignó nuevo folio. MCP normativo continúa DESACTIVADO.

### 12.3 Código, PR y CI vigentes

- PR #83 cerrada sin merge. PR #84 [dual-source Groq Whisper](https://github.com/SeryMente/signal-interpreter/pull/84) permanece OPEN/DRAFT/NOT MERGED, rama `feat/groq-dual-main-20261111`, HEAD validado `1c7aca92cc89337aeb4c9907426847f941fa35bd`.
- Diff del PR: 33 archivos de código, pruebas, manifiestos, empaquetado y workflows; `observations/` no está en el diff. Versión declarada de extensión: 0.10.47.
- CI SUCCESS para ese HEAD: Package integrity run `42941191180`; signal-observability-audit run `42941191052`; native-caption-host-build run `42941191195`.
- La auditoría de observabilidad se ejecutó con cuatro jobs paralelos (syntax 56 comandos, guards 16 suites, observability 14 suites, captions 13 suites) y un job aggregate obligatorio. 99 comandos originales preservados. Los tres workflows aplican concurrency/cancel-in-progress por workflow y rama; dos ejecuciones anteriores obsoletas fueron canceladas y las tres ejecuciones vigentes SUCCESS.
- En dos checkouts de Fila 4 se obtuvo validación independiente: 43/43 suites PASS; 56/56 syntax PASS; verificador 66/66 hashes PASS; 8 critical audio/Connect/presence suites PASS; YAML parse/estructura/conteos PASS; parser PowerShell 5.1, identidad de extensión y archivo de distribución PASS. Los checkouts se mantuvieron separados; el checkout temporal bajo MantenimientoRCI se eliminó tras la prueba.

### 12.4 Estado de runtime, privacidad y aceptación

- La captura exige `displaySurface === "browser"`; metadata ausente, ventana o monitor fallan cerrado antes de pedir el micrófono. El control remoto conserva etiqueta neutral si no hay metadata verificable; no inferir LEP/proveedor.
- Los flags Groq/ZDR permanecen false por defecto. No se encontró clave Groq local ni variable de entorno habilitada. No hubo llamadas al endpoint, audio real, llamada real ni comprobación ZDR en la consola de cuenta.
- Chrome administrado bloqueó Developer Mode / Load unpacked. El perfil temporal fue eliminado y el perfil habitual no fue modificado. No se declara extensión cargada/aceptada.
- No existen métricas WER/CER, latencia p50/p95, jitter, deriva, pérdidas/duplicados, calidad acústica por fuente ni coste/ASH real de la cuenta. Chunk 6.5 s / overlap 500 ms / hop 6 s siguen siendo candidatos, no parámetros óptimos.
- No hubo merge, deploy, release ni aceptación funcional. La CI verde acredita solo los workflows y SHA indicados.

### 12.5 Tareas provisionales activas

El backlog operativo de continuidad queda en [TAREAS-PROVISIONALES-GROQ-DUAL-G14.md](TAREAS-PROVISIONALES-GROQ-DUAL-G14.md), blob `e840f9d1b9315084fcb593430c14a35eef9c8783`. Define 12 tareas, prioridad, estado, dependencias, acciones y criterios de salida. Resumen: conservar PR/CI; resolver Chrome autorizado; verificar ZDR/cuotas; preparar secreto local; probar API con corpus sintético no clínico; validar ciclo de vida de captura; verificar fusión/overlay; optimizar chunking/coste con medición; fijar umbrales acústicos; reservar aceptación final al operador; mantener aceleración CI sin reducción de cobertura; y preservar continuidad interconversacional.

### 12.6 Ruta única de reanudación

**Espejo local:** el último fast-forward de escritorio cotejado fue `05a12cde497ecb1110211d225fa41d3fab2c9efb`, anterior al pin final del OCP. El hash `3e1697711cd3f578ead7601232d5c33ea9d3f6c8` quedó supersedido; es histórico y no debe tratarse como vigente. La lectura local posterior no se pudo verificar porque la sesión RDC de trabajo dejó de responder. No se cambiaron ACL ni propiedad ni se alteró la configuración global de Git. La fuente canónica continúa siendo GitHub main.

Una conversación nueva debe leer, en este orden: (1) §ARR y DUG vigentes desde Metodología main; (2) este OCP y CONTROL-RESPONSABILIDAD.json; (3) [esta crónica de retoma](cronica/C-SIGNAL-RETOMA-20261111-G14-CURRENT.md); (4) [TAREAS-PROVISIONALES-GROQ-DUAL-G14.md](TAREAS-PROVISIONALES-GROQ-DUAL-G14.md); (5) instrucciones literales y plan provisional enlazados en §12.1; (6) PR #84 y checks del HEAD actual. No asumir que el HEAD aquí citado sigue vigente; consultarlo otra vez. No reconstruir la última salida anterior no disponible. No iniciar audio real, credenciales, ZDR, Chrome ni aceptación sin las compuertas descritas.

G14 continúa como agente único. FOL1 sigue PREPARADA/NO ACTIVA; folios permanecen PENDIENTES/NO ASIGNADOS. MCP normativo DESACTIVADO.


### 12.7 Exportación recuperada y última salida visible del ciclo anterior

- Exportación TXT: `ChatGPT-SI-20261111-0913.txt`; 1,626 líneas, 75,289 bytes; SHA-256 `1564338E578D32EA685831521627FE58BC0DA8B3DC59920225939D02ED73E955`.
- Copia byte-exacta realizada mediante RDC en Fila 4 bajo `originales/ChatGPT-SI-20261111-0913.txt`; fuente, destino y read-back cotejados. El original completo es privado/local-only y está excluido mediante `.git/info/exclude`; no se publica en este repositorio público.
- Recibo público de custodia: [RECIBO-EXPORT-CHATGPT-SI-20261111-0913.json](evidencias/RECIBO-EXPORT-CHATGPT-SI-20261111-0913.json). No contiene el diálogo.
- La última salida visible exacta del modelo anterior (10/11/2026 19:42:55; `gpt-6-t-mini-mini`) está transcrita literalmente en la [crónica G14, §11.2](cronica/C-SIGNAL-RETOMA-20261111-G14-CURRENT.md). Deja de aplicar la instrucción histórica del prompt que la declaraba NO DISPONIBLE; no reconstruir otras salidas que no estén en el archivo.
- La exportación confirma el contexto y la secuencia de decisiones, pero no sustituye la verificación actual del PR/HEAD/CI. El último corte reconsultado fue PR #84 OPEN/DRAFT/NOT MERGED en HEAD `1c7aca92cc89337aeb4c9907426847f941fa35bd`, CI 3/3 SUCCESS; consultar nuevamente antes de continuar.
- El checkout Git local no se declaró sincronizado: la identidad operadora RDC encontró la protección `dubious ownership`; no se cambió safe.directory, ACL ni propiedad. GitHub `main` permanece como fuente canónica verificada.

### 12.8 Seguimiento G14 · cabeza 9301dade · 2026-11-11

**Gobierno releído:** DUG `v388 · NX-388m`, Metacanon `1.29`, GOW `2.18`, blob `4db0ebadfd1e48b2bdec9236ba7f344921e4a865`; §ARR/`gow-sec-14` consultado. CNP pertinente: P001, P004, P005, P038, P043. Control `2f02cab6b3697f31b2af3d141204c4431fbc05cb`: G14 ACTIVO, agente único; UUIDv7 local `01a1bd8b-8291-7906-b862-6088593acfe5`; FOL1 PREPARADA/NO ACTIVA; folio PENDIENTE/NO ASIGNADO. MCP normativo DESACTIVADO.

**Código/PR:** PR #84 OPEN / DRAFT / NOT MERGED; HEAD actual documentado en §12.12 `305d8d862be629af0fc96e35701adc29be15013c`; la rama de trabajo es `work/g14-groq-dual-clean-20261111`; `observations/` permanece fuera del diff. No se conserva la ubicación ni identidad del checkout.

**Mejoras:** deduplicación Unicode NFKC con regresiones CJK/símbolos; estado visible `Captura INCOMPLETA` cuando flush/colas no terminan; harness de evaluación bilingüe por segmento para WER/CER, términos críticos, atribución y latencia p50/p95, con salida solo de métricas. Pruebas específicas y CLI sintética PASS. Inventario de distribución 66/66 hashes; ocho suites críticas PASS; 58/58 sintaxis y 43/43 suites ejecutables localmente. El test de datos `observability-package-audit.mjs observations` no se ejecutó localmente por sparse-checkout; fixture sí ejecutado.

**CI:** para `9301dade6cde46a181a7260397223d2d45ea0478`, la consulta de workflow runs y estado combinado no devolvió ejecuciones/checks. Clasificar como **NO OBSERVADO / PENDIENTE**; no reutilizar 3/3 SUCCESS de otros SHA. Reconsultar hasta que los tres workflows estén asociados a este SHA exacto.

**Compuertas:** no llamada real, no audio real, no API Groq con audio, no clave local verificada, no ZDR/cuotas de cuenta, no Chrome autorizado cargado, no aceptación acústica, no merge/deploy/release. Flags Groq/ZDR permanecen false. El evaluador no implica que existan resultados acústicos; corpus y transcripciones quedan fuera de Git.

**Siguiente acción:** verificar 3/3 CI sobre `9301dade`; resolver fallos si aparecen. Después continuar las compuertas SI-GROQ-02/03/04, sin eludir política de Chrome ni transmitir audio antes de ZDR/credencial verificados.

### 12.9 Retoma conversacional y criterio de calidad en vivo · 2026-11-11

- **Referencia de calidad:** el operador mencionó Limitless.ai como ejemplo del nivel de calidad percibida que espera en un diálogo transcrito en vivo. Es una referencia comparativa del resultado, **no** una solicitud de integrar Limitless ni evidencia de que SI ya iguale ese resultado.
- **Antecedente de captura:** el operador había usado Voicemeeter y VB-CABLE para enrutar audio hacia una entrada. Se conserva como antecedente técnico de ruteo, no como obligación de reproducir esa solución. SI mantiene el diseño de dos fuentes independientes: audio remoto de pestaña/navegador y micrófono del intérprete.
- **Objetivo rector:** entregar un diálogo único, fiel, inteligible y cronológicamente correcto mientras ocurre la llamada; no una lista de fragmentos ASR, resumen ni paráfrasis. La calidad no se reduce a WER.
- **Requisitos de aceptación de calidad:** (1) preservar negaciones, cifras, nombres, términos críticos y cambios de idioma; (2) segmentar turnos naturales sin fusionar intervenciones ni cortar arbitrariamente; (3) conservar interrupciones y solapamientos reales; (4) mantener reloj común, secuencia y continuidad entre ventanas, sin pérdida ni duplicado; (5) puntuar y agrupar sin reescribir el contenido; (6) atribuir únicamente por procedencia/metadata verificable. El micrófono propio se etiqueta INTÉRPRETE; el canal remoto mantiene etiqueta neutral mientras no exista evidencia para distinguir participantes. No inferir identidades por voz, idioma, acento, género o contenido.
- **Benchmark requerido antes de aceptar:** corpus bilingüe y con cambios de idioma, nombres/cifras/términos críticos, ruido, variación de volumen, interrupciones y voces simultáneas; referencia humana por segmento y por fuente. Medir WER/CER por canal y global, recall de términos críticos, atribución solo donde exista ground truth, errores de turno, segmentos perdidos/duplicados, orden/desfase temporal y latencia p50/p95. Evaluar legibilidad del diálogo completo además de métricas ASR. Definir umbrales antes de ejecutar el benchmark. Fixtures sintéticos no equivalen a calidad acústica real.
- **Estado actual reconsultado:** PR #84 OPEN / DRAFT / NOT MERGED; HEAD 366fdd8514cd5e027b702864ab331e8ca27efcbc. Sus tres workflows exactos pasaron: Package integrity 43100336938, native-caption-host-build 43100336979, signal-observability-audit 43100337042; siete jobs/check-runs observados completados en SUCCESS. main estaba en 7fc3597ac734976b3b9fe0491841ccdf0561bc72; desde la base común 8bfc2eaf5feb277ca821f12958df5f96e5845e0f hay 19 commits exclusivos de main y el diff confirma que todos se limitan a observations/**. El comparador marca la rama divergente y GitHub informa mergeable=false; no se persigue cada snapshot de observabilidad ni se sincroniza a ciegas. Issue interna #85 abierta para la anomalía de ejecuciones antiguas en cola; aún no equivale a ticket de soporte de GitHub.
- **Compuertas sin cambio:** Chrome autorizado, ZDR/cuotas de cuenta, credencial local y prueba acústica real siguen pendientes. No se llamó a Groq con audio, no hubo captura real ni aceptación; los flags continúan false. No merge, deploy ni release.

### 12.10 Evaluador estructural del diálogo · HEAD 305d8d86 · 2026-11-11

- Cambio publicado en la rama de PR por fast-forward normal: commit `305d8d862be629af0fc96e35701adc29be15013c`, mensaje `feat(dialogue): evaluate turn chronology and overlap preservation`. Tres archivos: evaluador, regresiones y README.
- El evaluador conserva WER/CER, términos críticos, atribución léxica y latencia, y añade: precisión/recall/F1 de turnos; turnos omitidos/extra por fuente; inversiones cronológicas adyacentes del orden de entrada; y pares de solapamiento remoto/intérprete preservados/omitidos/extra, con delta de duración superpuesta. Umbrales de agrupación y solapamiento configurables; salida solo numérica.
- La agrupación de turnos es una heurística de continuidad por canal e identificador disponible, no diarización. El `speakerId` desconocido permanece desconocido. Los valores predeterminados (1,200 ms de pausa y 100 ms de intersección) no son umbrales de aceptación; deben revisarse con el corpus.
- Validación local Fila 4: captions 14/14 PASS; inventario de paquete 66/66 SHA-256 PASS; 8/8 regresiones críticas PASS; `node --check` del evaluador y pruebas PASS; regresiones estructurales PASS; `git diff --check` PASS. No se ejecutó el audit completo `observations/` desde el sparse checkout.
- PR #84 OPEN / DRAFT / NOT MERGED; HEAD `305d8d862be629af0fc96e35701adc29be15013c`; último read-back de metadata: `mergeable=true`. Comparación: 12 commits exclusivos de la rama y 47 de `main`; los cambios del lado `main` son snapshots `observations/**` y las dos actualizaciones de OCP/crónica de este frente. No se sincroniza a ciegas ni se usa esa divergencia para atribuir cambios de producto.
- CI del SHA nuevo en ejecución al último sondeo: Package integrity `43115403310`; native-caption-host-build `43115403381`; signal-observability-audit `43115404314`. No reportar PASS/FAIL hasta completar las tres.
- No cambia ninguna compuerta externa: no Groq API con audio, audio real, ZDR/cuotas verificados, clave local ni Chrome autorizado. Flags false; sin aceptación, merge, deploy o release.

### 12.11 CI remoto aprobado para el evaluador estructural · 2026-11-11

- HEAD exacto `305d8d862be629af0fc96e35701adc29be15013c`: Package integrity run `43115403310` SUCCESS; native-caption-host-build `43115403381` SUCCESS; signal-observability-audit `43115404314` SUCCESS.
- Auditoría: jobs `guards`, `syntax`, `observability`, `captions`, `audit` completados en SUCCESS. Package integrity y host nativo también completados en SUCCESS. Total: 7/7 jobs de los tres workflows en el mismo SHA.
- PR #84: OPEN / DRAFT / NOT MERGED; head `305d8d862be629af0fc96e35701adc29be15013c`; última doble lectura de metadata `mergeable=true`. Sin merge/deploy/release.
- Corte de divergencia leído justo antes de la actualización documental: merge-base `8bfc2eaf5feb277ca821f12958df5f96e5845e0f`; `main` `aad9da320e8e9df7015c3627a893b21f49329119`; 50 commits del lado main y 12 exclusivos de la rama. Los archivos distintos del lado main eran 60 rutas `observations/**` y las tres rutas documentales del frente. No sincronizar snapshots automáticamente.
- CI verde no acredita audio real ni calidad acústica. Chrome autorizado, Groq/ZDR/cuotas, credencial local, corpus humano y aceptación siguen pendientes; flags false.

### 12.12 Reconciliación metodológica v389 y procedimiento RDC · 2026-11-11

- Fuente normativa releída en `SeryMente/metodologia/main`: Samantha v389 · NX-389m · Metacanon 1.30 · GOW 2.19; DUG blob `bcd99e72113f444a045d7f1c91b4ad36865b8ea8`.
- §ARR (`gow-sec-14`) leído: vocabulario mínimo de entrada —Ser y Mente, GOW, DUG, principios/anexos, IPZ, frente/módulo, repositorio/main, OCP, control, ciclo/conversación, MCP-NORMATIVO, MCP-OCP, binomio A/B, CNP y PAI—. §ARR prepara comprensión; no crea reglas ni permisos.
- CNP completo considerado: P001 precedencia estricta; P004 no-simulación y certeza verificable; P005 autorización explícita para alterar normas del MP; P038 preponderancia de `metodologia/main`; P043 PAI contra trabajo de valor desproporcionado.
- ART-013 §§2–4 aplicado a esta retoma: Fila 4 se conserva solo como alias funcional designado por el operador. No persistir hostname, Device ID, nombre de sesión, SID, cuenta, ruta de perfil ni alias de endpoint efímero en OCP, crónica o backlog. El preflight de identidad/rutas se realiza en vivo y no se copia a registros ordinarios.
- GOW §37.3: no calcular edad `d.h.m.`, duración, latencia ni intervalos temporales. En esta revisión se informa versión/firma/hash; la edad no se calcula.
- Control releído: `CONTROL-RESPONSABILIDAD.json`, blob `2f02cab6b3697f31b2af3d141204c4431fbc05cb`: G14 ACTIVO, agente único, generación 14; FOL1 PREPARADA/NO ACTIVA; folio PENDIENTE/NO ASIGNADO. No usar UUID/folio como autorización o ID nativo. MCP normativo continúa DESACTIVADO.
### 12.13 Benchmark multi-grabación, latencia visible y CI final · 2026-11-11

- PR #84 HEAD 6b14c0fad64cbc8eef364c496a6a96043c9dbbf1, rama feat/groq-dual-main-20261111; OPEN / DRAFT / NOT MERGED; última metadata mergeable=true.
- Runner tools/evaluate-dialogue-benchmark.mjs: agregación por grabación de WER/CER ponderado y macro, IC bootstrap por clip, términos críticos, atribución, F1 de turnos, cronología, solapamiento intercanal, estratos de idioma/ruido/overlap/red/chunk y latencia visible. Salida sin transcripciones, rutas ni IDs de clips.
- Separación de propósito: purpose=tuning + split=validation devuelve TUNING_ONLY, solo métricas; purpose=acceptance + split=test requiere muestra suficiente y perfil RATIFIED. El perfil actual tools/dialogue-benchmark-acceptance-profile-high-quality.json sigue PROPOSED_NOT_RATIFIED; no se aprobó ni se abrió test acústico.
- tools/verify-dialogue-media.mjs verifica audio y manifiesto fuera del repo, SHA-256, RIFF/WAVE, PCM signed 16-bit, mono 16 kHz y duración. Sus pruebas usan WAV sintéticos sin voz.
- Latencia del producto: ventana ready → acuse del overlay tras dos frames; solo se acepta con documento visible y performance.timeOrigin compartido. El background mantiene p50/p95/max por fuente en memoria. HTTP de Groq queda separado. Los segmentos conservan offsets call-start-relative para benchmark.
- Perfil candidato, no ratificado: ≥60 grabaciones; ≥20 por estrato; ≥10.000 palabras por fuente; WER ≤10%; macro-WER bootstrap upper ≤12%; CER ≤5%; recall crítico 100%; turn F1 ≥95%; overlap recall ≥95%; inversiones cronológicas 0; peor p95 visible ≤2.500 ms; peor máximo ≤5.000 ms. No rebajar después de ver test.
- CI del HEAD exacto 6b14c0fad64cbc8eef364c496a6a96043c9dbbf1: Package integrity run 43119571803 SUCCESS; Observability audit 43119571875 SUCCESS (guards, captions, syntax, observability, audit); Native caption host build 43119571912 SUCCESS (compilación, empaquetado, framing y cierre limpio). Total 3/3 workflows y 7/7 jobs SUCCESS.
- No hubo audio real, llamada Groq con audio, credencial verificada, ZDR/cuotas confirmadas ni Chrome autorizado; flags false. No se ejecutó benchmark acústico. Aceptación real NO VERIFICADA; sin merge, deploy ni release.
- Gobierno: Samantha v389 · NX-389m · Metacanon 1.30 · GOW 2.19; G14 ACTIVO, agente único; FOL1 PREPARADA/NO ACTIVA; folios pendientes/no asignados; MCP normativo DESACTIVADO. GOW §37.3: no calcular d.h.m.

## 13. Retoma G14 · prueba previa del micrófono y entrega 0.10.48 · 2026-11-12

- La solicitud operativa exige probar el micrófono físico antes de iniciar llamadas, sin confundir esa prueba con la activación de la pista saliente.
- PR #90 [Release Signal Interpreter 0.10.48 — local microphone preflight](https://github.com/SeryMente/signal-interpreter/pull/90) está CLOSED/MERGED. HEAD de PR `a4ae9292a4a41daa56dcc7b68569b8fefaa2bd98`; merge commit `86c93a656c6abc09e11041d27d91c20e8208a31b`. `main/manifest.json` read-back: 0.10.48.
- CI sobre el HEAD exacto de PR #90: package-integrity run 43267521149 SUCCESS; extension-package run 43267521045 SUCCESS; native-caption-host-build run 43267520805 SUCCESS; signal-observability-audit run 43267520781 SUCCESS. Resultado: 4/4 checks SUCCESS.
- El artefacto del workflow es `SignalInterpreter-extension-package` (artifact 13966403258). Digest SHA-256 del contenedor: `b48f905aa666cda5cc79166fcc6474a8d5a6aff22d8749d4f43558a0b16a30ca`. ZIP interno `SignalInterpreter-0.10.48.zip`: 922,894 bytes; SHA-256 cotejado con sidecar `d34b2035c5dc9233a0ddf7f29894f9cd90394deac23df7d8a4552b5812a69be0`.
- La prueba local de micrófono se activa explícitamente desde el popup. `getUserMedia({ audio: true, video: false })` alimenta un analizador RMS local; no se transmite audio a Groq/Cloud Interpreter ni se modifica el mute de la llamada. Hay parada explícita, cierre del popup y watchdog de 15 s; la prueba unitaria contempla permisos tardíos y liberación de pistas/AudioContext.
- Validación local sobre el artefacto: `MICROPHONE_PREFLIGHT_TEST=PASS`; `node --check` 26/26; referencias de manifiesto 13/13; identidad Chrome conservada (`ldpbjhobnfgmhdoehehdmnbhhjckebmj`). Se materializó una carpeta limpia `SignalInterpreter-0.10.48/` con el manifiesto en raíz; la carpeta 0.10.47 anterior quedó preservada sin modificación.
- **No aceptación:** Chrome no se cargó ni recargó; no se concedió permiso real al micrófono; no se comprobó el dispositivo físico ni la pista saliente en llamada; no hubo aceptación del operador. El operador debe cargar la carpeta raíz que contiene `manifest.json`, pulsar **Probar micrófono** y hablar para confirmar la señal. Después, la pista saliente se valida separadamente dentro de una llamada controlada.
- La PR #90 no resuelve ni acepta Groq dual. PR #84 y el benchmark acústico conservan su estado separado; no inferir que una release de prueba previa satisface las compuertas de transcripción/calidad.
- Exportación conversacional del 2026-11-12: 1,778 líneas, 69,731 bytes, SHA-256 `1D3DCFE0BC98F310DAE873ACE5F9DB925959B26E46AC3B7D7F9E0D72E8896D77`. Original y copia Markdown normalizada preservados localmente y excluidos de Git. No publicar el diálogo privado. El recibo público [RECIBO-EXPORT-CHATGPT-SI-20261112-1125.json](evidencias/RECIBO-EXPORT-CHATGPT-SI-20261112-1125.json) registra metadatos y hash, no el contenido.
- Crónica de continuidad: [C-SIGNAL-RETOMA-20261112-G14-CURRENT.md](cronica/C-SIGNAL-RETOMA-20261112-G14-CURRENT.md).
- Gobierno sin cambios: DUG Samantha v389 · NX-389m · Metacanon 1.30 · GOW 2.19 (edad no calculada); G14 ACTIVO, agente único; FOL1 PREPARADA/NO ACTIVA; folios PENDIENTES/NO ASIGNADOS; MCP normativo DESACTIVADO. No se transfiere titularidad.

## 14. Control global del micrófono · intención preparada y salida fail-closed · 0.10.49

El control visible del micrófono y el estado efectivo del canal saliente son dimensiones distintas y no deben colapsarse:

- **Sin llamada activa:** el switch acepta la interacción desde cualquier pantalla. El estado de intención se guarda en `microphoneMuted`/`microphoneMuteRequested`; un clic puede mostrar ON/verde como `prepared`. El canal efectivo permanece bloqueado mediante `microphoneOutputMuted=true`, `microphoneOutputStatus=idle-safe` y `groqCapture.microphoneMuted=true`. La intención preparada no adquiere dispositivo, no crea pista saliente y no abre captura.
- **Llamada nueva:** la transición de inicio invalida cualquier intención prellamada y restablece switch y salida a mute. La aceptación de ruta no genera unmute automático.
- **Llamada activa:** un clic explícito solicita la operación al guard MAIN-world; la UI solo declara ON después de verificar `MediaStreamTrack.enabled`, los senders y estabilidad de la observación. El toggle inverso silencia la pista real.
- **Cierre/fallo:** la pista se silencia antes de borrar el contexto de llamada. Los errores e incertidumbres permanecen fail-closed. La prueba local del dispositivo físico (`Probar micrófono`) sigue separada del toggle saliente.

La implementación formal de 0.10.49 está fusionada en main mediante PR #92, merge commit 95f2fffedf4989eec451258f745178910089bcd1. La regresión tools/microphone-global-toggle-test.mjs cubre: clic ON preparado en espera, salida todavía silenciada, clic OFF, reset a mute al comenzar llamada, ausencia de auto-unmute y remute al finalizar. Se ejecuta como compuerta del workflow extension-package. CI del HEAD validado: Package integrity 8/8 SUCCESS; Signal Interpreter extension package 11/11 SUCCESS; signal-observability-audit 46/46 SUCCESS; native-caption-host-build 10/10 SUCCESS.

**Aceptación física pendiente:** Chrome debe recargarse para ejecutar el paquete 0.10.49 materializado en la carpeta de carga local. Después deben comprobarse el verde/preparado en espera, el segundo clic OFF, MIC OFF inicial en llamada, activación y silenciamiento manual sobre la pista/sender real, remute al finalizar, y el camino de emergencia al desactivar/desinstalar y recargar la pestaña para retirar los wrappers del documento. Las pruebas sintéticas, hashes y CI no equivalen a aceptación física del operador.

## 15. Retoma de continuidad y aislamiento de audio · 2026-11-13

Este apartado es el corte posterior más reciente de continuidad. Prevalece sobre los estados históricos de versión, PR y gobierno consignados en secciones anteriores, sin reescribir su procedencia.

### 15.1 Exportación conversacional recuperada por RDC

- Archivo local: `C:\Users\fila4\Downloads\ChatGPT-SI (1)-20261113-0956.md`.
- Tamaño: 70,098 bytes; 1,166 líneas.
- Última escritura observada: 2026-11-13 09:56:57, America/Mexico_City.
- SHA-256: `C65FEF93296745DCA3D148975B8376CE330DAF5ED10009148D5E698FB04989CE`.
- El archivo permanece privado en Downloads, bajo el perfil de fila4. No se publicó ni se incorporó su contenido completo al repositorio.
- La última salida visible del modelo anterior, leída literalmente del final de esa exportación y conservada como texto de continuidad, es:

Queda fijada la separación operativa: **MantenimientoRCI es la identidad que eleva y opera RDC; `CENTRAL\fila4` es el usuario de destino.** Todo archivo, configuración y artefacto del trabajo debe quedar bajo `C:\Users\fila4`; no escribiré ni instalaré nada en el perfil de MantenimientoRCI.

Voy a cerrar el diagnóstico contra los dos requisitos que venimos tratando literalmente: **conservar la calidad del audio de la llamada que escuchas por los auriculares y conservar la calidad del audio que recibe el cliente desde tu micrófono**. No consideraré suficiente que el código compile o que una prueba sintética pase.

### 15.2 Gobierno y control releídos

- Fuente: `SeryMente/metodologia/main:gobernanza/METAPROMPT-CANONICO-SAMANTHA.html`.
- DUG vigente al corte: **v393 · NX-393m**; Metacanon **1.31**; GOW **2.21**; blob DUG `844fc507a2a9a0bfc8f4e68884cca9f6d2912c96`. Último commit observado en la ruta del DUG: `6507334b6ef45fb5d4ba0615d788539a7d328642`, 2026-11-12T22:28:12Z.
- §ARR leído como vocabulario de entrada; no crea reglas ni autorizaciones. GOW §SUM consultado: glosario y convenciones semánticas; revisión obligatoria al inicio y cierre de ciclo.
- Aplicación: CNP P001, P004, P005, P038 y P043; continuidad del frente expreso bajo P037. No se modificó el DUG.
- `CONTROL-RESPONSABILIDAD.json` releído: blob `2f02cab6b3697f31b2af3d141204c4431fbc05cb`; G14 ACTIVO, agente único; G13 SUSTITUIDO; FOL1 PREPARADA/NO ACTIVA; folio PENDIENTE/NO ASIGNADO. Alias UUIDv7 local del control: `01a1bd8b-8291-7906-b862-6088593acfe5`; no es ID nativo.
- MCP normativo: DESACTIVADO.

### 15.3 Estado vigente de main y diagnóstico de las dos rutas de audio

- `main` observado en `2ad9886878278a800d351dfde76a707d1f46e2e2`, commit 2026-11-13T01:20:03Z; `manifest.json` declara versión **0.10.50**.
- PR #92 y PR #93 están fusionadas. PR #84 continúa OPEN / DRAFT / NOT MERGED; HEAD observado `6b14c0fad64cbc8eef364c496a6a96043c9dbbf1`.
- En PR #84, la pista de micrófono para transcripción se obtiene mediante una segunda llamada `getUserMedia` con `echoCancellation`, `noiseSuppression` y `autoGainControl` habilitados. Es una captura independiente; no es una copia demostrada de la pista RTP saliente de Cloud Interpreter. El AudioWorklet procesa ventanas para transcripción y pone a cero su salida; no reenvía ese audio capturado a `context.destination`.
- El guard MAIN-world vigente en `extension/mic-guard-main.js` administra mute/unmute de las pistas/senders originales. La revisión no encontró inserción de filtros, compresión, resampling ni procesadores en la ruta RTP original. Esta observación es estática; no constituye medición acústica.
- Se detectaron sonidos locales adicionales de la extensión en la salida de escucha: alerta al confirmar llamada, beep/TTS al confirmar la ruta y tonos MIC ON/OFF durante llamada. Estos sonidos podían enmascarar lo que oye el intérprete; el código no demostraba que alteraran los paquetes RTP que recibe el cliente.

### 15.4 Corrección propuesta en PR #95

- PR: https://github.com/SeryMente/signal-interpreter/pull/95
- Estado al corte: OPEN / DRAFT / NOT MERGED. Rama `fix/call-audio-isolation-20261113`.
- Base: `2ad9886878278a800d351dfde76a707d1f46e2e2`.
- HEAD vigente de la PR tras el ajuste de la regresión: `c6dc398cf66c2f081e3eea151e78241cf54cba44`.
- Cambios: se eliminó la alerta sonora de llamada confirmada, el beep y la voz «Llamada entrante» posteriores a la confirmación de ruta; se suprimen los tonos de feedback MIC mientras haya llamada activa; se bloquea «Probar sonido» durante llamada activa. Se mantiene intacto el estado funcional MIC y la ruta de tracks/senders RTP; no se modifica `mic-guard-main.js`.
- Se añadió `tools/call-audio-isolation-test.mjs` y se incorporó al workflow `observability-audit`. Se actualizó `payload-sha256.json` para las dos rutas modificadas.
- Validación local Fila 4: `CALL_AUDIO_ISOLATION=PASS`; `MICROPHONE_MAIN_GUARD_TEST=PASS`; `MICROPHONE_GLOBAL_TOGGLE_TEST=PASS`; `MICROPHONE_FEEDBACK_TEST=PASS`; `CALL_CAPTION_NATIVE_ONLY_RUNTIME_TEST=PASS`; autoanswer runtime, hotload, regresión longitudinal PASS; `verify-release-package` **60/60 SHA-256 PASS**; `git diff --check` PASS.
- Primer HEAD de PR (`664d64d94f1fbb322cc63c6a0429406f729f5a26`): 3/4 workflows SUCCESS; `signal-observability-audit` falló porque `tools/call-earnings-baseline-tests.mjs` usaba `var callAlertInFlight` como delimitador de `startCall`, referencia que dejó de existir al eliminar el helper. Se sustituyó por el límite estable `function alertOnConnect(event)`; la prueba local `CALL_EARNINGS_BASELINE_TEST=PASS`; corrección publicada en el segundo commit.
- El HEAD actual `c6dc398cf66c2f081e3eea151e78241cf54cba44` requiere CI nueva sobre ese SHA exacto. No reutilizar checks del commit anterior ni proclamar CI verde hasta leer la conclusión actual.

### 15.5 Límites y aceptación

- No se realizó llamada real, captura de audio real ni prueba acústica A/B. La corrección elimina sonidos auxiliares de la extensión durante la llamada; no mide ni demuestra por sí sola la calidad del audio remoto en auriculares ni la señal que recibe el cliente por el micrófono.
- No se llamó a Groq con audio; no hay credencial local ni verificación de ZDR/cuotas en la consola. Flags de Groq/ZDR permanecen desactivados por defecto.
- No se cargó ni recargó Chrome, no hubo aceptación del operador, merge, deploy ni release.
- El checkout previo divergente y sucio en `C:\Users\fila4\Desktop\SeryMente\signal-interpreter` no se alteró. El trabajo se hizo en un worktree nuevo y limpio bajo `C:\Users\fila4\Desktop\SeryMente\Temporal\SI-Audio-Isolation-20261113`, como `CENTRAL\fila4`; MantenimientoRCI solo proporcionó elevación.
- Siguiente paso técnico: esperar y verificar los workflows de PR #95 en HEAD `c6dc398c...`; corregir cualquier nueva regresión antes de considerar aceptación. Después, el operador debe probar en Chrome autorizado y realizar una comparación acústica real y controlada de ambos requisitos. La PR permanece draft, sin fusión ni liberación.

## 16. Cierre de CI y revisión estática de audio · 2026-11-13

Esta sección supersede el estado pendiente de CI que quedó escrito como corte provisional en §15. No modifica ni reinterpreta las salidas acústicas aún no medidas.

### 16.1 CI final de PR #95

- PR #95: OPEN / DRAFT / NOT MERGED; `mergeable=true`.
- Rama: `fix/call-audio-isolation-20261113`.
- Base: `2ad9886878278a800d351dfde76a707d1f46e2e2`.
- HEAD exacto aprobado por CI: `c6dc398cf66c2f081e3eea151e78241cf54cba44`.
- Cuatro workflows completados SUCCESS sobre ese mismo HEAD:
  - Package integrity · run `43460003877`.
  - Signal Interpreter extension package · run `43460003924`.
  - signal-observability-audit · run `43460004062`.
  - native-caption-host-build · run `43460003922`.
- El primer HEAD `664d64d94f1fbb322cc63c6a0429406f729f5a26` tuvo audit FAIL porque `tools/call-earnings-baseline-tests.mjs` dependía del helper retirado `callAlertInFlight` como límite textual de `startCall`. Se corrigió la prueba usando `function alertOnConnect(event)` como límite estable. `CALL_EARNINGS_BASELINE_TEST=PASS`; segundo commit publicado en la misma rama. Los resultados 4/4 corresponden exclusivamente a `c6dc398c...`.

### 16.2 Revisión de ruta RTP y audio auxiliar

- Búsqueda estática en la extensión: no se encontró `setSinkId`, `RTCRtpSender.setParameters`, `createMediaStreamDestination` ni `DynamicsCompressorNode`.
- `extension/mic-guard-main.js` observa/retiene referencias de pistas y senders y aplica `MediaStreamTrack.enabled` para mute/unmute; no inserta un procesador DSP ni sustituye la pista RTP por una pista transformada. No se modificó este archivo en PR #95.
- No se halló modificación de constraints de captura ni resampling en la ruta RTP de micrófono atribuible al guard de la extensión.
- La pista secundaria de micrófono para Groq en PR #84 proviene de `getUserMedia` separado y solicita echo cancellation, noise suppression y auto gain. No equivale a la pista RTP saliente y no se probó que el receptor reciba esa misma señal. Su AudioWorklet silencia la salida de reproducción.
- Los sonidos locales que podían superponerse durante la llamada se retiraron/condicionaron en PR #95: alerta post-respuesta, beep/TTS de ruta confirmada, feedback MIC en llamada y prueba manual de sonido durante llamada. `CONNECT_ACCEPTED_PENDING` solo registra el estado y no genera audio.

### 16.3 Pruebas locales y límites de aceptación

- PASS: `CALL_AUDIO_ISOLATION`, `MICROPHONE_MAIN_GUARD`, `MICROPHONE_GLOBAL_TOGGLE`, `MICROPHONE_FEEDBACK`, `CALL_CAPTION_NATIVE_ONLY_RUNTIME`, `autoanswer-runtime-guard` (15 checks), hotload caption/active call, `CALL_EARNINGS_BASELINE_TEST` y regresión longitudinal.
- `verify-release-package`: 60/60 SHA-256; manifiesto/ID y hash de host nativo PASS.
- `node --check` de los archivos de runtime/tests tocados y `git diff --check`: PASS.
- Inspección estática no demuestra calidad perceptual ni integridad de extremo a extremo. No hubo llamada real, captura real, medición RMS/peak/clipping/SNR, jitter/pérdida, evaluación A/B ni verificación en el receptor del cliente o en auriculares.
- No se verificaron credencial Groq, ZDR o cuotas en la consola; no se usó API con audio. Chrome no se cargó ni recargó; no hubo aceptación del operador, merge, deploy ni release.
- Crónica de este ciclo: [C-SIGNAL-AUDIO-ISOLATION-20261113-G14.md](cronica/C-SIGNAL-AUDIO-ISOLATION-20261113-G14.md).

### 16.4 Siguiente compuerta terminal

Mantener PR #95 en draft. El siguiente paso material es una prueba acústica controlada en Chrome autorizado, midiendo separadamente audio remoto en la salida del intérprete y micrófono saliente en el extremo receptor. No almacenar audio clínico ni transcripciones privadas. La decisión de aceptación y liberación permanece reservada al operador.

## 17. Reconciliación de base de PR #95 tras persistencia documental · 2026-11-13

- `main` avanzó a `163d79cf867b0fc4ffb5a9385fa8cdcacd48ed6c` por tres commits documentales del frente posteriores al base inicial de PR #95; no contienen cambios de producto adicionales.
- PR #95 conserva HEAD `c6dc398cf66c2f081e3eea151e78241cf54cba44`, base original `2ad9886878278a800d351dfde76a707d1f46e2e2`, estado OPEN / DRAFT / NOT MERGED. Lectura directa actual de GitHub REST: `mergeable=true`, `mergeable_state=clean`.
- Comparación `main...fix/call-audio-isolation-20261113`: rama 2 commits adelante / 3 detrás, merge-base `2ad9886878278a800d351dfde76a707d1f46e2e2`; los tres commits del lado main son documentales y están fuera del diff de producto de PR #95.
- Diff exacto de la PR: 7 rutas (`.github/workflows/observability-audit.yml`, `extension/background.js`, `extension/content.js`, `payload-sha256.json`, `tools/call-audio-isolation-test.mjs`, `tools/call-earnings-baseline-tests.mjs`, `tools/microphone-guard-test.mjs`). `observations/**` no forma parte del diff.
- Crónica actualizada y leída de vuelta: [C-SIGNAL-AUDIO-ISOLATION-20261113-G14.md](cronica/C-SIGNAL-AUDIO-ISOLATION-20261113-G14.md), blob `ace2d89203985a6f8763128b97a52612232ad166`.
- No se intentó merge, rebase, deploy ni release. PR permanece draft hasta completar la validación acústica controlada y la aceptación del operador.

## 18. Corte final de main y estado estable de PR #95 · 2026-11-13

- `main` observado al cierre: `91fd9b7add5fd4c34a39e1caf4beee0c8f8dc098` antes de esta actualización; el avance desde la base inicial de PR `2ad9886878278a800d351dfde76a707d1f46e2e2` contiene exclusivamente cinco commits documentales y dos rutas modificadas: este OCP y la crónica de aislamiento de audio. No hay cambios de producto en esos cinco commits.
- La comparación `main...fix/call-audio-isolation-20261113` devuelve 2 commits de producto adelante / 5 documentales detrás; merge-base continúa en `2ad9886878278a800d351dfde76a707d1f46e2e2`.
- Lectura directa actual de GitHub REST para PR #95: OPEN / DRAFT / NOT MERGED, `mergeable=true`, `mergeable_state=clean`, HEAD `c6dc398cf66c2f081e3eea151e78241cf54cba44`.
- Los cuatro workflows siguen COMPLETED / SUCCESS sobre ese HEAD: audit, compile-and-protocol-smoke-test, package y package-integrity.
- El diff del PR sigue en siete rutas; no incluye `observations/**`. No se hizo merge, rebase, deploy ni release.
- Crónica con el último corte: [C-SIGNAL-AUDIO-ISOLATION-20261113-G14.md](cronica/C-SIGNAL-AUDIO-ISOLATION-20261113-G14.md), blob `61e9280b93478c4a31c2891a022e92fcc1ee2081`. Este OCP y la crónica se verificaron por read-back exacto en sus respectivas escrituras.
- Siguiente compuerta sin cambio: validación acústica controlada, por separado en la salida de auriculares y en el extremo receptor del micrófono; requiere Chrome autorizado y una llamada de prueba acordada. No almacenar audio clínico ni transcripciones privadas.

## 19. Confirmación terminal de PR #95 y base documental · 2026-11-13

- Antes de esta actualización, `main` estaba en `96c75be18e6a88c870dc3bee1c93bf0111ba0618`; desde la base original de PR `2ad9886878278a800d351dfde76a707d1f46e2e2` había 7 commits y el diff agregado del lado main afectaba únicamente este OCP y la crónica de audio. No se detectaron cambios de producto en ese delta.
- Lectura REST de PR #95: OPEN / DRAFT / NOT MERGED; `mergeable=true`, `mergeable_state=clean`; HEAD `c6dc398cf66c2f081e3eea151e78241cf54cba44`; base original conservada.
- Checks del HEAD exacto: audit, compile-and-protocol-smoke-test, package y package-integrity, los cuatro COMPLETED / SUCCESS.
- El diff de la PR conserva las siete rutas documentadas en §17. No contiene `observations/**`.
- Este registro es una escritura documental adicional sobre main; no modifica la rama de producto ni altera el SHA aprobado por CI.
- Decisión: mantener PR #95 en draft; no merge, rebase, deploy ni release. La siguiente acción sustantiva requiere la prueba acústica controlada y la aceptación del operador.



## 20. Retoma del objetivo del sprint y compuerta acústica pendiente · 2026-11-13

### Objetivo, sin desviación
- Preservar la calidad del audio remoto de la llamada que escucha el intérprete por los auriculares.
- Preservar la calidad del audio que el cliente recibe desde el micrófono del intérprete.

Los dos extremos deben probarse por separado. El resultado no se considera resuelto por CI ni por inspección estática.

### Corte verificado
- PR #95: OPEN / DRAFT / NOT MERGED; `mergeable=true`; HEAD `c6dc398cf66c2f081e3eea151e78241cf54cba44`.
- Cuatro workflows SUCCESS sobre el HEAD exacto. Sin reviews ni hilos de revisión.
- `main` previo a este asiento: `77c9676d0786e8c7b05eaf082e517ddee48f8fe6`. Ocho commits main-only posteriores a la base de PR; delta inverso limitado a este OCP y su crónica, sin cambios de producto. PR: dos commits propios y siete rutas de producto/pruebas/workflow.
- Identidad RDC verificada como `CENTRAL\\fila4`, perfil `C:\\Users\\fila4`; procesos Chrome observados bajo esa identidad. Comprobación de solo lectura; Chrome no fue manipulado.
- Crónica actualizada y lectura de vuelta exacta: [C-SIGNAL-AUDIO-ISOLATION-20261113-G14.md](cronica/C-SIGNAL-AUDIO-ISOLATION-20261113-G14.md).
- DUG v393 · NX-393m: metadato `document.gow_version=2.21` y objeto `glossary.version=2.22`; discrepancia registrada, DUG/GOW no modificados.

### Límite de aceptación
No se ejecutó llamada real ni captura/reproducción de audio; no existen mediciones acústicas en auriculares o en el extremo cliente. El control G14 mantiene prohibidos esos actos, junto con credenciales, aceptación humana, recarga/reinicio de Chrome, merge, deploy y release. No se eludió la restricción.

### Próxima acción permitida
Mantener PR #95 en draft. Para completar el sprint, el operador debe autorizar expresamente ampliar el control G14 a una prueba aislada y no productiva: audio de prueba no sensible, medición por separado de downlink y uplink, sin conservar las muestras y sin interferir con llamadas reales. La aceptación final será del operador. No fusionar ni desplegar antes de esa compuerta.


## 21. Retoma 0.10.51 y preflight de salida de audio · 2026-11-14

Este asiento recupera el corte exportado por el operador y supersede la espera de inventario consignada en §20. No acredita aceptación acústica ni autoriza las operaciones que siguen excluidas por G14.

### 21.1 Última salida recuperada literalmente

Fuente: `C:\Users\fila4\Downloads\ChatGPT-SI-20261114-1437.md`, 64,925 bytes; SHA-256 `2137268ADDE3DFB2FC6AAA599EE0BE3448C2EE01A32F3F6A16CF17D5F0F56684`; leído por RDC desde el perfil fila4. La exportación termina durante el ciclo, sin respuesta final posterior.

14/11/2026, 2:13:46 p.m. · gpt-6-t-mini-mini

La revisión de escritura encontró un límite de operaciones del conector antes de poder confirmar cambios. Estoy comprobando el estado de la rama para asegurar que no haya quedado ninguna actualización parcial; si sigue intacta, aplicaré el paquete en lotes pequeños con comparación de SHA antes de avanzar.

La rama sigue intacta: no quedó ninguna escritura parcial. Estoy aplicando ahora una candidata `0.10.51` con permiso explícito de captura de pestaña, controles y una prueba de regresión; se mantiene en la PR de borrador y no altera `main`.

El código y las pruebas ya están en la rama; ahora estoy recalculando el inventario SHA-256 con los bytes efectivamente guardados por GitHub. No voy a actualizar el inventario hasta cotejar cada archivo, porque es la compuerta que impide distribuir una mezcla de versiones.

### 21.2 Gobierno y control

- DUG canónico: Samantha v398, blob `410c85c9afd36202c1e56cb519c677f3bc0205a1`; encabezado `Firma de Carga NX-398m`, con una línea posterior que aún dice `NX-397m`. La discrepancia se conserva sin reinterpretación.
- GOW v2.25; Metacanon 1.31. Se consultaron §ARR, ART-031, CNP íntegro (P044/P001/P004/P005/P038/P043), Metacanon §4 y ART-032.
- Control blob `2f02cab6b3697f31b2af3d141204c4431fbc05cb`: G14 ACTIVO / agente único; G13 SUSTITUIDO; FOL1 PREPARADA/NO ACTIVA; folio PENDIENTE/NO ASIGNADO; MCP-NORMATIVO DESACTIVADO.
- El campo `revision_objeto_observada` del control refiere el blob OCP `6d1aeb99f3f710986b032a03073e02ee0f55d578`, mientras que el OCP leído antes de este asiento tenía blob `9d97fab8e3332c5e82b01e96d42f27a138189b8e`. Referencia interna desactualizada; no se modificó el control ni la titularidad.

### 21.3 Candidata 0.10.51 y corrección de auditoría

- PR #95: OPEN / DRAFT / NOT MERGED; `mergeable=true`. Rama `fix/call-audio-isolation-20261113`, base `2ad9886878278a800d351dfde76a707d1f46e2e2`. HEAD actual `96a960f96d770486dca65aca8b96af0347d38fd7`.
- Manifiesto raíz declara `0.10.51`; blob `a10b9f755193906efe7a9ea72ec34d88776d8b2d`. Inventario: 61 entradas; blob `c0b18de6dfe9d528cc5b6fe5db01bfdda9ddd8b6`.
- En el HEAD previo `583d01171cee92c3cb02302f696b8ac0caa83730`, Package integrity concluyó PASS: 61/61 SHA-256, identidad del manifiesto/host y contrato estático del preflight; run `43637790671`. También concluyeron SUCCESS el workflow de paquete y el de host nativo. El audit falló únicamente en `Live Caption static audit`, porque una aserción buscaba la cadena literal `/call/`; la implementación usa el patrón escapado `^\\/call\\/` dentro de `activeCall()`. La prueba funcional sintética `tab-audio-preflight-test` sí concluyó PASS.
- Se corrigió solo `tools/live-caption-static-audit.mjs` para verificar el bloque real `activeCall()`, `callState.callStartedAt`, el patrón de ruta y `test(path)`. Commit `96a960f96d770486dca65aca8b96af0347d38fd7`; blob de contenido leído de vuelta `e5f79cf4b3fc4809f6ec1fe0307944d07d401e98`. No se tocó el runtime ni el inventario SHA.
- La consulta de workflows para el HEAD actual no devolvió ejecuciones; no se proclama CI verde para `96a960f...`. Los resultados del HEAD anterior no se trasladan a este.
- El preflight de audio de pestaña se limita a `/profile/<id>`, solicita solo audio mediante `tabCapture`, inyecta tono sintético y devuelve la captura a la salida; requiere confirmación audible. Bloquea/cancela durante llamada o ruta `/call/`, libera pista y contexto, no solicita micrófono, no graba ni transmite.
- Se detecta discrepancia pendiente de layout: la candidata contiene `manifest.json` en la raíz y su README indica cargar esa raíz; las reglas operativas del frente conservan una ruta `extension` como destino de carga. No se carga ni se materializa hasta reconciliar expresamente ambas rutas.

### 21.4 Límites y siguiente acción

No hubo llamada real, captura/reproducción acústica en Chrome, carga/recarga, aceptación del operador, merge, rebase, deploy o release. G14 mantiene prohibidos audio/captura real, llamadas reales y manipulación de Chrome; no se eludió el control.

Persistencia de este corte: [C-SIGNAL-0.10.51-TAB-AUDIO-PREFLIGHT-20261114-G14.md](cronica/C-SIGNAL-0.10.51-TAB-AUDIO-PREFLIGHT-20261114-G14.md). La crónica fue creada y leída de vuelta desde main; blob `562f1ca7f1c3921506e6deac3e4eb49d7f80c11a`; commit de creación `9523cb6108a8a4c2837b7dc0e63b3c1928ed31d0`.

Siguiente paso: verificar workflows del HEAD `96a960f...` y mantener PR #95 en draft. La prueba acústica real requiere ampliar expresamente el control G14 y aceptación humana. No fusionar ni liberar antes de esa compuerta.


### 21.5 Seguimiento de CI del nuevo HEAD · 2026-11-14

- En `96a960f96d770486dca65aca8b96af0347d38fd7`, `Live Caption static audit` pasó y `Observability static audit` falló porque `tools/observability-static-audit.mjs:42` todavía esperaba `0.10.50`; el manifiesto ya declaraba `0.10.51`.
- Se actualizó esa única referencia a `0.10.51`. Commit actual `e8add360435eec1c3f444353578b2f71dd1679eb`; blob leído de vuelta `b677271aecb223d0689f5f5b72eb343c0ffe251c`.
- PR #95: OPEN / DRAFT / NOT MERGED; `mergeable=true`; HEAD `e8add360...`; 37 commits / 29 archivos modificados.
- La consulta de workflows del HEAD `e8add360...` no devolvió ejecuciones. CI de este SHA: NO REPORTADA / NO VERIFICADA. Los PASS previos no se atribuyen a este commit; la integración disponible no expone despacho manual de workflows.
- Mantener la PR en draft y obtener CI sobre este SHA antes de reconsiderar cualquier compuerta. Sin merge, deploy, release, Chrome ni audio real.


## 22. Corte de consolidación, Release estable 0.10.53 y depuración de PR · 2026-11-29

### 22.1 Estado ejecutado y evidencia

- PR #99 ([merge](https://github.com/SeryMente/signal-interpreter/pull/99)) quedó fusionada. HEAD validado: `882ab71e1e8ef1c07e69fb8fa4d67f89262877a0`; merge commit: `144f46852dc5b58ccc451c5c92d7e823cd70ce2e`. Los cuatro workflows oficiales sobre ese HEAD concluyeron SUCCESS: package run `46300785534`, package-integrity `46300785526`, audit `46300785559`, compile-and-protocol-smoke-test `46300785569`.
- El operador comunicó expresamente que 0.10.53 funcionó en Chrome tras su carga manual. Este asiento registra esa aceptación reportada para la candidata consolidada; no la extrapola a todos los equipos, perfiles, periféricos ni escenarios posibles.
- Release estable y permanente: [v0.10.53](https://github.com/SeryMente/signal-interpreter/releases/tag/v0.10.53). Tag commit: `370e262b7f97a45fbf842756fceb123eec41f20c`. El `manifest.json` del tag declara `0.10.53`; el `main` leído durante el corte también declara `0.10.53`.
- Assets publicados y releídos en GitHub Releases: `SignalInterpreter-0.10.53.zip` (968,578 bytes; SHA-256 `2fa531c82955e54c7410022ab9336e3c04136476477b81718067d3657bc5dbb8`) y `SignalInterpreter-0.10.53.zip.sha256` (101 bytes). Digest reportado por GitHub para el ZIP coincide con el SHA-256 del artefacto validado en CI.
- El tag antecede a la punta actual de `main`; el compare del corte mostró cinco commits y 28 rutas posteriores, todas bajo `observations/`. No se observó modificación posterior al Release de código runtime, manifiesto o bridge en ese delta.

### 22.2 Criterio de integridad del camino de llamadas

La línea base estable de llamadas queda en 0.10.53. No reintroducir ramas candidatas antiguas como merges directos ni mezclar código de los PRs históricos enumerados abajo. Cualquier evolución del camino crítico parte de la punta fresca de `main`, documenta su alcance y demuestra CI completo en un SHA único antes de merge. Los tests sintéticos no sustituyen la aceptación de Chrome/llamada comunicada por el operador ni garantizan ausencia universal de regresiones.

### 22.3 Preservación de propuestas de PRs abiertas y disposición prevista

Los siguientes PRs se conservan como procedencia de requisitos/propuestas, no como código aprobado ni como autorización de activar funciones. La limpieza de PRs los cierra con trazabilidad como obsoletos, divergentes o sustituidos; sus requisitos no aceptados permanecen en esta sección:

- **#97 — reparación P0 del micrófono:** su port selectivo está integrado en #99/0.10.53. Requisitos preservados: estado de mute compartido MAIN-world y hotload/migración legacy; wrappers no apilables; routing de mute/probe/unmute all-frames; solo verificar unmute con llamada activa y sender WebRTC saliente real; emergencia Ctrl+Alt+Shift+M; pruebas de frames, hotload, migración y regresión longitudinal. #97 no se fusiona de forma independiente.
- **#84 y #94 — Groq dual-source:** propuestas no aceptadas y fuera del runtime 0.10.53. Requisitos preservados: fuente remota de pestaña y micrófono del intérprete capturadas/transcritas por separado; reproducción local de la llamada intacta; ningún downmix que altere el audio original; etiqueta del remoto como hablante no verificado salvo metadata demostrable; fuente del intérprete etiquetada; no inferir identidad por voz/idioma/acento; whisper-large-v3 sin fallback silencioso; flags de activación y confirmación ZDR false por defecto; detener/liberar pistas al terminar, revocar permiso o fallar; audio, transcript gold, manifests e informes privados fuera de Git/telemetría. Aceptación bloqueada hasta revisar consentimiento, credencial aislada, ZDR efectivo/cuotas, identificación inequívoca de pestaña, corpus autorizado, anotación/adjudicación humana y benchmarks WER/CER, términos críticos, turnos, overlap, cronología y latencia. Umbrales propuestos en #84 son NO RATIFICADOS; nunca abrir el split test sin ratificación previa.
- **#70 y #75 — requisitos longitudinales / intérprete ASR y lector LIVE:** preservados como backlog, no integrados por esta limpieza. Permanecen los invariantes de mute por defecto/espera, unmute solo en llamada activa verificada, remute al terminar antes de limpiar referencias, errores fail-closed, separación speaker/source/language, texto temporal no persistido y no enviar texto/audio sensible a observabilidad. ASR Groq sigue apagado en main.
- **#80, #81 y #82 — Auto-Answer/micrófono late-track/fast path:** se conservan como propuestas no integradas. Requisitos: recuperación de pistas tardías con gate de llamada activa; guard de micrófono fail-closed; una sola activación normal de Connect; presence sample reciente y explícito, cacheado sin saltar verificación de frescura/generación; caducidad/lease one-use; no click cuando presencia/identidad/perfil/frame/readiness están desconocidos, inactivos o expirados; fin de llamada remute obligatorio.
- **#72, #73 y #74 — presencia/Auto-Answer:** se conserva la distinción entre idle, locked y consulta unavailable; errores transitorios no pueden convertirse en permiso afirmativo; al restaurar MV3 se revalidan presencia explícita, lock, perfil, configuración y umbral; normalización solo de barra/trailing path del perfil exacto sin admitir subpaths, origins ajenos ni subframes; autorización de Auto-Answer se revoca en condiciones confirmadas de inactividad/bloqueo o fin de sesión.
- **#76 — indicador contextual:** se preserva el significado del azul externo como indicador derivado exclusivamente del estado global verde de Cloud Interpreter; no otorga permiso de contestar. El estado verde requiere Auto-Answer habilitado, presencia armada, readiness fresca y Online confirmado.
- **#98 — retoma documental G15:** los documentos recuperados en #99 son la continuidad canónica para este corte. La crónica de procedencia original de la exportación se preservó literalmente desde la rama #98 en `docs/frentes/signal-interpreter/cronica/C-SIGNAL-RETOMA-20261129-1242-G15.md` (blob `951a8e7b498bf3664627ce05c2e36bc8b43976c9`). No se fusiona una segunda copia documental divergente.

**Regla de aceptación:** cerrar PRs no fusiona ni ratifica sus funciones. Los elementos propuestos que se enumeran arriba continúan como backlog sujeto a autorización y validación independientes. No activar Groq, captura remota ni nuevas conductas Auto-Answer por esta tarea.

### 22.4 Registro de operaciones de housekeeping

- PR #100 añadió exclusivamente el workflow de publicación estable; merge commit `f8a9d94ea74b7e719d34d08df3a8cac448e5c9e4`. Checks: Package integrity, signal-observability-audit y native-caption-host-build SUCCESS en su SHA `99dcccab83d326c03af0824884c3c9ae8826c6af`; la ejecución manual posterior de publicación se detuvo porque el Release existente ya había sido creado por `github-actions[bot]`. El read-back del Release existente es válido, con assets/digest correctos; no se sobrescribió.
- La limpieza de PRs y ramas se registra en los comentarios de cada PR; no equivale a merge del código de las ramas cerradas.


## 23. Candados objetivos de alcance y consistencia · 2026-11-29

La PR de blindaje `sprint/anti-regression-scope-lock-20261129` introduce dos compuertas automatizadas y un manifiesto obligatorio por PR de código:

1. **Scope Lock:** `.github/workflows/scope-guard.yml` ejecuta código de política obtenido desde la base confiable de la PR mediante `pull_request_target`; no ejecuta scripts del head candidato. Compara `base...head`. Todo cambio fuera de `docs/**` y `observations/**` debe incluir `.github/sprint-scope.json` dentro de esa PR y declarar `allowedPaths`; cualquier path fuera de la declaración falla. Los archivos críticos tienen clasificación fija en `tools/scope-guard.mjs`: manifiesto, content/presence/mic/background, `extension/live-caption-*`, `bridge/windows-uia/**`, instalador, prueba y comando de preparación. Cualquier modificación crítica falla salvo autorización explícita en el manifiesto con lista exacta de paths, aprobador, fecha, referencia y razón.
2. **Version Consistency:** `.github/workflows/version-consistency.yml` comprueba en el SHA candidato que `manifest.json`, `INSTALAR.ps1`, `PROBAR.ps1`, `INSTRUCCIONES-ENTREGA.txt` y `tools/verify-release-package.mjs` declaren la misma versión; exige cobertura de esos archivos en `payload-sha256.json` y verifica cada digest del inventario. El residuo 0.10.38 de las instrucciones se corrigió a 0.10.53; la entrada de inventario se recalculó.
3. **Bootstrap / comprobación del PR de incorporación:** `.github/workflows/package-integrity.yml` invoca los dos scripts sobre el SHA del PR y sus suites de regresión; esto permite validar los candados en la misma PR que los añade. Los workflows independientes usan el código de política de la base para todas las PRs futuras.

El alcance de esta PR no autoriza ni cambia runtime: no modifica `manifest.json`, `extension/*.js`, `bridge/**`, `INSTALAR.ps1`, `PROBAR.ps1` ni `PREPARAR-Y-CARGAR.cmd`. Modifica únicamente documentación, instrucciones de entrega, digest correspondiente, herramientas de CI/tests y workflows.

**Estado:** PR de blindaje pendiente de los workflows verdes y merge. Hasta la integración en `main`, estas compuertas se consideran candidatas; el Scope Lock y Version Consistency quedan activos para futuras PRs cuando se fusione esta política. La prueba de versión se ejecuta también en `package-integrity` de esta propia PR.


## 24. Retoma G16 y aprobación B/C del centro de control por pestañas · 2026-12-01

### 24.1 Fuente y literal del operador

Se recuperó por RDC, en modo lectura, el export `C:\Users\fila4\Downloads\ChatGPT-SI-20261201-0958.md`: 51,871 bytes, 1,217 líneas, creado el 2026-12-01 a las 15:58:30Z y exportado a las 09:58:30 hora de Ciudad de México. Se leyó completo. El original permanece en Downloads y no se copia al repositorio, porque contiene material personal ajeno al propósito técnico.

Instrucción literal de esta retoma:

```text
ChatGPT-SI-20261201-0958.md
Esta en Downloads de FIla4
Accedelo via RDC
Leelo cuidadosamente
Adquiere contexto

Documenta converacion  enfrente de trabajo: SIGNAL INTERPRETER

Repite textual/literal y con el mismo formto la salida del ultimo ciclo de la conversacion. 
Retomemos donde nos quedamos.
```

### 24.2 Aprobación expresa de arquitectura

La pregunta pendiente en la conversación recuperada exigía revisión explícita B/C de la distribución y jerarquía visual del TAB. La respuesta del operador fue literalmente:

```text
LA RESPUESTA ES SIIII
```

La frase exacta solicitada como clave de confirmación en el hilo anterior fue:

`REVISIÓN B/C APROBADA - ARQUITECTURA DEL TAB`

Esta aprobación autoriza iniciar/continuar la construcción de la arquitectura UX/UI propuesta: TAB dedicado, apertura idempotente desde el icono, seis áreas (Inicio, Audio, Disponibilidad, Subtítulos, Actividad y Ajustes), preservación de controles/IDs/handlers y navegación accesible. No equivale a aceptación visual en Chrome, aceptación funcional, permiso de merge, despliegue, release, intervención de llamadas, captura de audio o rearme de Auto-Answer.

### 24.3 Candidata preexistente y estado GitHub

Se identificó PR #106: [feat(signal-interpreter): tabbed control center overhaul](https://github.com/SeryMente/signal-interpreter/pull/106), rama `feat/signal-interpreter-0-10-56-tabbed-dashboard`, HEAD `db2071c3c4d661ad15de063bc5fe053132d24411`, base `feat/signal-interpreter-0-10-56-quick-autoanswer-widget` en `31c9a492f59bf5da0795f1761b3b8a5b700e60db`. Al corte de esta retoma estaba OPEN / NOT MERGED, no draft, mergeable respecto de su base actual y cuatro commits ahead de esa base.

La inspección del diff encontró el router `extension/action-router.js`, la navegación `extension/ui/dashboard-navigation.js`, estilos/markup del dashboard, manifiesto, inventario, pruebas y workflows. El router importa `background.js`, abre/reutiliza el TAB y evita aperturas concurrentes duplicadas. La navegación mueve nodos existentes en seis paneles, preserva IDs y carga los controladores existentes; incorpora contratos ARIA/teclado, responsive, foco visible y movimiento reducido. El PR no modifica `background.js`, `presence-guard.js`, `quick-autoanswer-widget.js` ni `popup.js` respecto de su base declarada y no agrega permisos respecto de esa base.

La consulta de ejecuciones asociadas devolvió cinco runs, todos completed/success; el cuerpo del PR declara 6/6 workflows. Esto es evidencia automatizada, no aceptación visual de Chrome.

### 24.4 Bloqueo de integración

La base del PR #106 está divergida de `main`: merge-base `d18a3fc7aecad81da889e2bbe06130089d7d068f`; `main` tiene 834 commits posteriores exclusivos y la base del PR tiene cuatro. Esos cuatro commits de la base contienen código funcional de la candidata 0.10.56, con cambios en `background.js`, `presence-guard.js`, `content.js`, widget de Auto-Answer, manifiesto y pruebas.

Por ello, PR #106 no debe fusionarse directamente a `main`. La aprobación B/C no ratifica por inferencia la base funcional 0.10.56. Mantener la PR sin merge hasta reconciliar expresamente la base con la punta fresca de `main`, preservar los cambios UX/UI autorizados y repetir inventario, antirregresión y CI en un único SHA. La revisión visual debe realizarse luego en un perfil Chrome aislado y sin llamadas laborales.

### 24.5 Estado local y salvaguardas

El worktree observado en `C:\Users\fila4\Desktop\SeryMente\signal-interpreter` estaba en `work/g14-groq-dual-clean-20261111`, HEAD `305d8d862be629af0fc96e35701adc29be15013c`, 12 commits ahead y 843 behind de `origin/main`, con 51 rutas modificadas, incluidas eliminaciones dentro de `extension/`. No se usó ni modificó ese worktree.

Auto-Answer permanece DESARMADO; no se modificó su preferencia ni su autorización. No se utilizó la GUI de Chrome, no se recargó la extensión, no se abrió ni intervino una llamada, no se capturó audio/micrófono real, no hubo merge, deploy ni release. La candidata no está visualmente aceptada.

Crónica de esta retoma: [C-SIGNAL-RETOMA-TABBED-DASHBOARD-20261201-G16-C2A41BFC.md](cronica/C-SIGNAL-RETOMA-TABBED-DASHBOARD-20261201-G16-C2A41BFC.md). La transferencia de responsabilidad G15→G16 y la aprobación B/C se registran en `CONTROL-RESPONSABILIDAD.json` mediante actualización condicionada al blob observado y lectura de vuelta.

## 25. Feedback de overlays dentro de llamada y reanudación tras reload · 2026-12-01

### 25.1 Fuente adquirida

Se localizó mediante RDC y se leyó completo el export:

- Archivo: `ChatGPT-SI-20261201-1349.md`
- Ruta local: `C:\\Users\\fila4\\Downloads\\ChatGPT-SI-20261201-1349.md`
- Equipo RDC: `PC10RCIF4EI4`
- Extensión: Markdown; 1,361 líneas.
- Encabezado del export: conversación creada el 2026-12-01 09:56:45, actualizada el 2026-12-01 13:44:18 y exportada a las 13:49:40 (horario local indicado en el archivo).

El archivo original permanece en Downloads. No se copia el transcript completo al repositorio; solo se registra la información técnica necesaria para continuar SIGNAL INTERPRETER.

### 25.2 Retroalimentación del operador

La instrucción recuperada en el export y confirmada para la continuidad del frente es:

```text
Ok, retroalimentación para que, para que corrija, se actualice la versión Estoy viendo que todavía falta el overlay, el control de overlay dentro de la llamada. Te recuerdo que el resumen de ganancias también debe de estar dentro de la llamada. Y también debe haber un control de overlay para la transcripción. Además, la transcripción debe de poder aparecer en un tab aparte. Es decir, se puede tener dentro de la llamada como una ventana de dimensiones reconfigurables arrastrando en los bordes o en las esquinas, como cualquier ventana de Windows, o mediante un botón moverla a un tab. No puede estar de las dos formas al mismo tiempo, o está en un solo tab o está dentro de la llamada. La ventana de la llamada debe de ser protegida. Obviamente no se debe ni de refrescar ni de alterar de ninguna manera porque se perdería y sería una falla crítica. Configura eso. Otra cosa, cuando recargo la extensión se debe de actualizar la, si no estoy en llamada, se debe de actualizar la ventana de la plataforma para que me aparezca el overlay posteriormente. Porque en estos momentos recargué la extensión. Bueno, ahora mismo, hace un momento cargué la extensión, pero no vi cambios en la pantalla de prellamada de Cloud Interpreter. Realiza todos estos cambios sin regresiones, sin afectar de ninguna manera los candados que tenemos para que no se afecten las llamadas en curso. Realiza con todos los cuidados pertinentes. Haz housekeeping eliminando push requests, mejor dicho, resolviendo push requests que estén pendientes y solo hasta que esté todo al día entregas
```

### 25.3 Requisitos funcionales que amplían la candidata 0.10.54

El feedback actual amplía la aceptación de overlays registrada en PR #109. La candidata que aparece en esa PR no debe darse por aceptada solo porque sus pruebas previas pasaron: el operador reporta que faltan controles dentro de la llamada y que no vio la actualización esperada en la pantalla prellamada de Cloud Interpreter.

Requisitos:

1. **Controles dentro de la llamada:** la interfaz de llamada debe disponer de controles explícitos para mostrar/ocultar los overlays pertinentes. El resumen de ganancias debe permanecer disponible dentro de la llamada; su control de visibilidad también debe estar dentro del contexto de llamada.
2. **Transcripción:** debe existir un control específico para su overlay. La transcripción podrá mostrarse en uno de dos modos excluyentes:
   - **Modo overlay en llamada:** ventana flotante dentro del contexto visual de la llamada, arrastrable y redimensionable desde bordes y esquinas.
   - **Modo TAB dedicado:** un botón mueve la transcripción a una pestaña propia, reutilizando/enfocando una existente cuando corresponda.
3. **Exclusión mutua:** nunca se renderiza la transcripción simultáneamente en overlay y TAB. El cambio de modo debe apagar/desmontar la presentación anterior antes de mostrar la nueva. La fuente de transcripción y su sesión no deben duplicarse ni reiniciarse por cambiar la presentación.
4. **Nombre y alcance:** la sección del producto sigue llamándose **Transcripción**, no Subtítulos. La retirada de Live Caption y de su infraestructura Windows UIA/Native Messaging continúa vigente; no se deben reintroducir por inferencia para resolver el nuevo requisito. La fuente real de los datos de transcripción debe verificarse antes de reactivar cualquier captura o pipeline.
5. **Actualización tras recargar la extensión:** cuando la extensión se recarga y no existe llamada activa ni pendiente, la pestaña de Cloud Interpreter debe actualizarse de forma controlada para que vuelva a ejecutar la integración de la versión nueva y aparezcan los overlays en la pantalla prellamada. La experiencia observada por el operador fue: recargó la extensión, pero no vio cambios en la pantalla prellamada.

La versión siguiente debe asignarse después de reconciliar las ramas y comprobar la versión real de la base elegida. No se fija aquí un número de versión por suposición.

### 25.4 Invariante crítico: protección absoluta de la ventana de llamada

La ventana/superficie de llamada es un recurso crítico. Ninguna operación de actualización de extensión, navegación, recuperación, cambio de modo de transcripción o housekeeping puede refrescarla, recargarla, navegarla, cerrarla, reemplazarla ni alterar el documento/superficie de llamada o sus controles. Una pérdida de llamada por una operación de overlay constituye una falla crítica.

Diseño de seguridad requerido:

- Los overlays deben ser una capa de interfaz propiedad de la extensión, desacoplada de los nodos, controles y ciclo de vida centrales de llamada.
- No interceptar ni sustituir handlers, controles, streams, audio, micrófono o estado de llamada para dibujar o mover los overlays.
- No usar la actualización de extensión como motivo para refrescar una pestaña que contenga una llamada activa o pendiente.
- Si no es posible demostrar que una ubicación de overlay es no invasiva, fallar de forma segura: no montar el overlay ni tocar la ventana de llamada.
- La detección de llamada activa/pendiente debe ser fail-closed. Estado desconocido, inconsistente o no verificable se trata como protegida, nunca como prellamada.

### 25.5 Contrato de actualización tras reload

Al detectar la recarga de la extensión:

- Si no hay llamada activa ni pendiente y la plataforma está en pantalla prellamada, localizar la pestaña de Cloud Interpreter y refrescarla de forma controlada para reinyectar/activar la integración.
- Si hay llamada activa, pendiente o estado incierto, no refrescar ni navegar la pestaña; diferir la actualización hasta que el guard confirme un estado seguro.
- La acción debe ser idempotente y no generar pestañas duplicadas ni reiniciar el estado de Auto-Answer.
- El proceso no debe modificar micrófono, salida de audio, streams, controles de llamada ni cálculos de ganancias.

### 25.6 Pruebas de aceptación y antirregresión requeridas

La nueva versión no se considera lista hasta cubrir, en el mismo SHA:

- Pantalla prellamada: al recargar la extensión sin llamada activa/pendiente, Cloud Interpreter se actualiza y los overlays configurados aparecen.
- Llamada activa y llamada pendiente: reload de extensión no provoca refresh, navegación, desmontaje ni sustitución de la ventana/superficie de llamada.
- Estado desconocido del guard: se bloquea la actualización y se preserva la llamada.
- Overlay de ganancias: disponible dentro de la llamada; su control no altera el cálculo ni el estado de la llamada.
- Transcripción en overlay: mostrar/ocultar, arrastrar y redimensionar por bordes y esquinas.
- Transcripción en TAB: abrir/enfocar TAB único y recuperar la sesión existente.
- Exclusión mutua: cambiar entre overlay y TAB nunca deja ambas presentaciones visibles al mismo tiempo.
- Cambio de modo: no crea sesiones ni fuentes duplicadas, no reinicia una llamada y no altera datos guardados.
- Auto-Answer, presence guard, micrófono, audio, ciclo de llamada, exportación, historial y notas manuales: regresión de sus contratos preexistentes.
- Live Caption, Windows UIA y Native Messaging: siguen retirados.
- Inventario SHA-256, identidad del paquete, versión y CI: todos corresponden al mismo SHA final.

Los ensayos de llamada real, audio o aceptación operativa requieren un entorno aislado y una autorización específica; nunca se deben probar sobre una llamada laboral activa.

### 25.7 Estado GitHub observado durante esta retoma

Repositorio: `SeryMente/signal-interpreter`. Se consultaron las cinco PR abiertas del frente:

| PR | Estado observado | Base / observación |
|---|---|---|
| #105 | OPEN · NOT MERGED · mergeable=false | Sprint Auto-Answer 0.10.54; requiere revisar si conserva cambios únicos antes de cerrar o integrar. |
| #106 | OPEN · NOT MERGED · mergeable=true | Dashboard 0.10.56; su base es `feat/signal-interpreter-0-10-56-quick-autoanswer-widget`, no `main`. |
| #107 | OPEN · NOT MERGED · mergeable=true | PR documental sobre `main`; esta actualización persiste el contexto dentro de esta rama. |
| #108 | OPEN · NOT MERGED · mergeable=false | Port del dashboard a `main`; trabajo parcialmente superpuesto con #106. |
| #109 | OPEN · NOT MERGED · mergeable=false | Overlay Auto-Answer y retiro de Live Caption; HEAD observado `9ef0e1561a2e4bea923eb65ebbd1750344409d98`, base `main`. No tiene hilos inline de revisión pendientes (0). |

La metadata de mergeability es una fotografía de la consulta; no certifica que una PR esté lista para integración. No se cerró, fusionó ni reescribió ninguna PR en esta actualización documental.

### 25.8 Secuencia mínima para retomar ingeniería

1. Usar una sola rama de implementación basada en la punta actual de `main`; revisar los diffs de #105, #106, #108 y #109 para conservar cambios únicos y evitar duplicar el dashboard.
2. Incorporar los requisitos de los apartados 25.3–25.5 y definir la siguiente versión desde el manifest de la base reconciliada.
3. Implementar guardas fail-closed y una capa de overlay desacoplada del ciclo de vida de llamada.
4. Añadir las pruebas del apartado 25.6 y ejecutar CI/integridad sobre el mismo SHA.
5. Resolver las PR pendientes de forma explícita: preservar primero todo cambio único; después cerrar o integrar únicamente las candidatas que se demuestren sustituidas o redundantes. No dejar PRs contradictorias como fuente de verdad.
6. Entregar la candidata y el estado de housekeeping cuando la rama, el paquete, las pruebas y las PR estén consistentes.

**Estado de esta actualización:** contexto y requisitos persistidos en documentación. No se modificó runtime, manifiesto, paquete instalable, navegador ni estado de llamada. No hubo merge, deploy ni release.
