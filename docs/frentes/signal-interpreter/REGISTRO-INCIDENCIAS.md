# Registro de incidencias — Signal Interpreter

## Corte de ejecución · Sprint 2A · 2026-11-29

Este addendum supersede los estados de Sprint 1 que describían el fix P0 solo como candidato en PR #97. La línea de integración Sprint 2A es `fix/sprint-2a-entrega-0-10-53`, abierta como PR #99 hacia `main`, desde la base fresca `2f8cc81e902be1244ecfcece2fc6be143ff29c9b`. PR #97 permanece independiente, OPEN/DRAFT/NOT MERGED; no se fusionó ni se usó como base.

- **INC-001:** fix de guard y routing portado selectivamente; candados incorporados al workflow de paquete. Tests exactos: `tools/microphone-guard-test.mjs`, `tools/microphone-frame-routing-test.mjs`, `tools/microphone-legacy-hotload-test.mjs` y `tools/signal-interpreter-longitudinal-regression-test.mjs`. Se mantienen además las regresiones `tools/autoanswer-runtime-guard-test.mjs`, `tools/call-caption-runtime-test.mjs` y `tools/live-reader-native-caption-regression-test.mjs` en audit. La aceptación manual/controlada en Chrome y llamada permanece **PENDIENTE DEL OPERADOR**; CI no equivale a esa aceptación.
- **INC-002:** diferida expresamente a Sprint 2B. No se reparó Vercel ni `receipt-unavailable`; el health antiguo no se usa para certificar runtime.
- **INC-003:** `PROBAR.ps1` actualizado a `0.10.53`; `tools/verify-release-package.mjs` valida la correspondencia del comprobador con el manifiesto; inventario SHA-256 incluye el nuevo hash. La validación oficial corresponde al CI de la PR.
- **INC-004:** el único directorio cargable es la raíz extraída que contiene `manifest.json`. Las instrucciones históricas que indican seleccionar `extension/ ` quedan obsoletas para el paquete portable actual.
- **INC-005:** documentación de fuente alineada al handler `batch.js`: 4,200,000 bytes de cuerpo, 2,500,000 bytes por screenshot y máximo 200 eventos. Esto describe el código versionado, no acredita el deployment activo de Vercel.
- **INC-006:** diferida expresamente a Sprint 2B; no se cambió protección ni rulesets de `main`.
- **INC-007:** diferida expresamente a Sprint 2B; no se investigaron ni repararon screenshots ni informes de llamada.
- **INC-008:** permanece ABIERTO. El historial no permite demostrar qué versión estaba cargada en Chrome durante el incidente.

La PR debe superar los cuatro checks oficiales (`package`, `package-integrity`, `audit`, `compile-and-protocol-smoke-test`) en un mismo SHA final. Hasta leer esos resultados sobre el HEAD exacto no se declara CI PASS. El merge permanece reservado al operador.

---

> **Filosofía obligatoria: «Un error no debe tenerse dos veces».** Toda incidencia debe terminar vinculada a una causa raíz, un invariante, un candado automatizado o una declaración explícita de ausencia de candado, y una prueba de aceptación. Una prueba sintética o un CI verde no equivalen a aceptación en Windows/Chrome.

## Alcance y reglas de lectura

Este registro se reconstruyó desde el estado de **main** fijado en **8a096410101634a86e5042e6a75c9f617660577b** (16-11-2026 18:48:31Z), más los artefactos locales de PC14 inspeccionados en solo lectura y los PR citados. Los hallazgos distinguen **hecho verificado**, **inferencia** y **No verificable / Falta información**. Las referencias históricas conservan su fecha y SHA: no se convierten automáticamente en estado actual.

**Estado general de aceptación:** todas las incidencias de este registro permanecen **PENDIENTE en entorno real** mientras el cambio correspondiente no se integre sobre un main fresco, supere sus candados en el mismo SHA y reciba una prueba controlada del operador. Este Sprint 1 es documental; no corrige código ni acepta producto.

### Flujo obligatorio de cierre de una incidencia

1. Registrar el síntoma reproducible y el artefacto/test que lo demuestra; no duplicar una incidencia ya existente.
2. Identificar causa raíz con evidencia del SHA y de la ruta exacta. Mantener separadas causa confirmada e hipótesis.
3. Convertir el invariante en un test determinista que falle antes del fix y pase después.
4. Ejecutar el test y el CI aplicable sobre el **mismo SHA final**. Un resultado de otro commit no es transferible.
5. Verificar empaquetado, inventario SHA-256 y lectura de vuelta cuando cambie un paquete distribuible.
6. Ejecutar la aceptación real controlada reservada al operador. Registrar versión/commit realmente cargados, resultado y evidencia saneada.
7. Cerrar solo cuando las seis etapas estén satisfechas; de lo contrario conservar el estado **ABIERTO / PENDIENTE**.

---

## INC-001 — Guard de micrófono: wrappers MAIN-world, enrutamiento parcial y liberación tras hotload/desinstalación

- **Severidad:** P0 — seguridad y disponibilidad del canal de voz.
- **Estado:** CERRADO PARA LA CANDIDATA 0.10.53 POR ACEPTACIÓN REPORTADA DEL OPERADOR · PR #99 integrada; no implica garantía universal para todo hardware, perfil o escenario.
- **Versiones / SHAs afectados:**
  - main en la base de Sprint 1: versión 0.10.52; manifest blob 87b67f7f35b13c9403ecf5f7a3039f642e4245e7.
  - extension/background.js blob 04025393a947f5537f8c744297ee4a3dfeb89c79.
  - extension/mic-guard-main.js blob de61d78afab7b6f8fe99d5fe02b260ae0f686e37.
  - Candidata de origen PR #97 HEAD fc4114792551d175a2208405ad01dbd36bbd4590; port selectivo validado en PR #99 HEAD 882ab71e1e8ef1c07e69fb8fa4d67f89262877a0, manifest 0.10.53; merge commit 144f46852dc5b58ccc451c5c92d7e823cd70ce2e.
- **Causa raíz — HECHOS VERIFICADOS:**
  - El flujo de órdenes de micrófono en el background.js de la base selecciona frameIds:[0] para inyectar/dirigir la orden MAIN-world; el manifiesto declara mic-guard-main.js con all_frames:true, pero ese alcance del manifiesto no convierte automáticamente una orden posterior dirigida al frame 0 en una orden a todos los frames.
  - El guard de main conserva wrappers en métodos WebRTC y estado versión 1.0. La prueba nueva de PR #97 reproduce explícitamente wrappers históricos 0.10.52 con marca __signalMicWrapped, sin puntero al método original y con una variable de mute cerrada sobre un estado antiguo.
  - El backlog operativo exige desinstalar como salida de emergencia y **recargar la pestaña** de Cloud Interpreter para limpiar los wrappers MAIN-world asociados al documento.
  - PR #97 añade enumeración de todos los frames, inyección solo en frames sin guard, órdenes all-frames, migración del estado compartido a 2.0, release de emergencia y compatibilidad con wrappers antiguos.
- **Causa raíz — INFERENCIA CONTROLADA:** el comando que solo cubre el frame 0 puede dejar sin controlar pistas creadas en otros frames; un wrapper ya inyectado pertenece al contexto JavaScript del documento y no desaparece necesariamente solo por retirar la extensión. La propia instrucción histórica de emergencia exige reload para limpiar ese contexto, pero no se encontró un experimento de desinstalación aislado que pruebe todas las variantes de Chrome.
- **No verificable / Falta información:** no hay registro fiable de los frames que contenían pistas/senders durante el incidente, ni una captura saneada del estado de cada pista. La persistencia exacta tras desinstalar, sin recargar, no está probada por una prueba real preservada.
- **Mitigación conocida:** usar una liberación explícita y, cuando sea necesario, cerrar/recargar la pestaña de Cloud Interpreter para destruir el contexto anterior; PR #97 es una candidata técnica que agrega Ctrl+Alt+Shift+M, limpia el watchdog y coloca un shim pasivo de compatibilidad para wrappers antiguos. No declarar la mitigación candidata como desplegada.
- **Invariante inviolable:** la orden de mute/unmute debe alcanzar todos los frames pertinentes; solo se puede quitar mute cuando una llamada está confirmada como activa y existe al menos una pista de audio saliente viva, verificada mediante su sender WebRTC. Todos los wrappers deben leer un estado mutable compartido; una liberación de emergencia no puede ser anulada por una clausura antigua. Si no se verifica, permanecer muteado.
- **Candado automatizado — SPRINT 2A:**
  - Integrados en el workflow de paquete: `tools/microphone-guard-test.mjs`, `tools/microphone-frame-routing-test.mjs`, `tools/microphone-legacy-hotload-test.mjs` y `tools/signal-interpreter-longitudinal-regression-test.mjs`.
  - Regresiones existentes mantenidas en el workflow audit: `tools/autoanswer-runtime-guard-test.mjs`, `tools/call-caption-runtime-test.mjs` y `tools/live-reader-native-caption-regression-test.mjs`.
  - La cobertura automatizada del guard, all-frames, migración legacy y seguridad longitudinal quedó integrada en PR #99. Los cuatro workflows oficiales concluyeron SUCCESS sobre el mismo HEAD 882ab71e1e8ef1c07e69fb8fa4d67f89262877a0: package run 46300785534; package-integrity run 46300785526; audit run 46300785559; compile-and-protocol-smoke-test run 46300785569.

- **Verificación en entorno real:** **ACEPTACIÓN DEL OPERADOR REPORTADA**. El operador confirmó expresamente que la versión 0.10.53 (PR #99) funcionó en Chrome tras su carga manual. El asistente no manipuló llamadas reales ni operó Chrome. Esta aceptación aplica a la prueba comunicada y no se extrapola a todos los entornos/periféricos. El ZIP estable y su SHA están publicados en https://github.com/SeryMente/signal-interpreter/releases/tag/v0.10.53.


- **Trazabilidad de release:** tag v0.10.53 -> 370e262b7f97a45fbf842756fceb123eec41f20c; asset ZIP SHA-256 2fa531c82955e54c7410022ab9336e3c04136476477b81718067d3657bc5dbb8; sidecar .sha256 publicado y releído en GitHub Releases.
## INC-002 — Observabilidad sin recibo confiable y con versión de runtime divergente

- **Severidad:** P0 — integridad de evidencia y decisiones de aceptación.
- **Estado:** ABIERTO · DIFERIDO EXPRESAMENTE A SPRINT 2B. No se modifica relay, Vercel, health ni recibos en Sprint 2A.
- **Versiones / SHAs afectados:**
  - Base de Sprint 1: 8a096410101634a86e5042e6a75c9f617660577b.
  - observations/manifest.json blob e73548c9275766c8c90108a149a97669bcaf111b.
  - observations/health/github-build.json blob a24070da162eebccc3e368963ec0ad27bc75f593.
  - Último batch observado en el paquete: batch-488418b1-ccae-44a8-a9bb-9b4ca0c150b1, versión reportada 0.10.50; otro batch posterior en inbox, batch-20fe272e-1c53-4340-9395-d91bbcb83f9a, también reporta 0.10.50.
- **Causa raíz — HECHOS VERIFICADOS:**
  - Health declara extensionVersion=0.10.50, expectedExtensionVersion=0.10.52, runtimeVersionMismatch=true.
  - latestBatchRelayReceivedAt=null, freshness.status="receipt-unavailable", receiptVerified=false, inboxRemaining=0, estado general receipt-unavailable.
  - El batch persistido sí lleva createdAt y campos del cliente, pero ese timestamp no sustituye el sello de recepción confiable del relay.
- **Causa raíz — INFERENCIA:** la pérdida del sello puede originarse en una ruta de recepción/compatibilidad histórica o en una versión del cliente que no produjo el dato esperado. La evidencia disponible no permite decidir cuál sin inspeccionar la secuencia completa de publicación y procesamiento del batch.
- **No verificable / Falta información:** no puede certificarse el reloj de origen del batch ni establecerse qué build concreta estaba cargada en cada sesión a partir de esos datos sin recibo. Los 23 informes de llamada y un estado complete no corrigen esa carencia.
- **Mitigación conocida:** el relay actual agrega relayReceivedAt en el servidor. El auditor marca recibo ausente, actividad retrasada/obsoleta, backlog y desajuste de versión; el workflow de frescura corre cada dos minutos. En la lectura actual el auditor debe fallar, no convertir la hora cliente en recibo.
- **Invariante inviolable:** un batch solo puede servir como evidencia temporal de runtime si tiene recibo verificable del relay, versión runtime igual a la versión esperada, frescura dentro de los límites y backlog cero. Un dato ausente conserva estado desconocido.
- **Candado automatizado:** existe tools/observability-freshness-audit.mjs, su test tools/observability-freshness-audit-test.mjs y .github/workflows/observability-freshness.yml. El test incluye recibo ausente, delayed/stale, backlog y mismatch. **Cobertura detectiva existente; enforcement como requisito de protección/merge/release no está verificado.**
- **Verificación en entorno real:** **PENDIENTE**. Requiere batches nuevos con sello server-side y versión coincidente, seguidos por health fresh, receiptVerified=true y auditor PASS sobre el paquete actualizado.

## INC-003 — PROBAR.ps1 conserva una versión esperada obsoleta

- **Severidad:** P1 — fiabilidad de diagnóstico y aceptación del paquete.
- **Estado:** CORREGIDO EN LA CANDIDATA SPRINT 2A · `PROBAR.ps1` valida 0.10.53 y `tools/verify-release-package.mjs` comprueba la coherencia con el manifiesto; CI final pendiente.
- **Versiones / SHAs afectados:**
  - main base: manifest 0.10.52; PROBAR.ps1 blob d41b91bfe4328bac2b2d945488f552b1d2d4465a.
  - PC14, paquete extraído actual inspeccionado: manifest.json declara 0.10.53; INSTALAR.ps1 también exige 0.10.53; el PROBAR.ps1 local inspeccionado exige 0.10.47.
- **Causa raíz — HECHOS VERIFICADOS:** PROBAR.ps1 contiene una comparación literal contra 0.10.47. En PC14, ese literal no coincide ni con el manifiesto local 0.10.53 ni con el manifiesto de main 0.10.52.
- **Causa raíz — INFERENCIA:** el comprobador quedó fuera de la secuencia de actualización de versión y no se actualizó junto con el instalador/manifiesto.
- **No verificable / Falta información:** no se ejecutó PROBAR.ps1 en esta auditoría (no era necesario para observar el literal y podría abrir Chrome/lab); no se afirma qué mensaje produjo en una ejecución real.
- **Mitigación conocida:** no usarlo como fuente de verdad de la versión hasta corregirlo. Verificar el manifiesto y la identidad directamente con el procedimiento canónico; reservar la prueba del operador para la carga real.
- **Invariante inviolable:** un comprobador no puede imponer un número de versión distinto del artefacto que está comprobando. La versión debe derivarse del manifiesto o validarse contra una única constante versionada y un test de consistencia.
- **Candado automatizado:** tools/verify-release-package.mjs valida la versión e inventario del paquete; tools/portable-root-test.mjs verifica el layout, pero ninguno inspecciona el literal de versión dentro de PROBAR.ps1. **SIN CANDADO - PENDIENTE P0** para la consistencia manifiesto–instalador–probador.
- **Verificación en entorno real:** **PENDIENTE**. Tras alinear el comprobador en un sprint de producto autorizado, verificarlo contra paquete limpio sin cargar ni recargar Chrome automáticamente.

## INC-004 — Ambigüedad histórica sobre la carpeta que se debe cargar en Chrome

- **Severidad:** P1 — riesgo de selección de paquete incorrecto.
- **Estado:** CORREGIDO DOCUMENTALMENTE EN SPRINT 2A · la raíz con `manifest.json` es el único directorio de carga; referencias antiguas a `extension/ ` son obsoletas.
- **Versiones / SHAs afectados:**
  - main base 8a096410101634a86e5042e6a75c9f617660577b; manifest blob 87b67f7f35b13c9403ecf5f7a3039f642e4245e7.
  - tools/portable-root-test.mjs blob ede039f047df496f879743bd1800e50132026e41.
  - README.md raíz blob dcf486998a1baf9dc4b69f53d8432aa7b8b03fdc.
- **Causa raíz — HECHOS VERIFICADOS:** el manifiesto cargable está en la raíz del paquete; sus rutas de servicio y scripts apuntan dentro de extension/. El README raíz y el README local PC14 0.10.53 indican cargar la carpeta raíz que contiene manifest.json, no la subcarpeta extension/. La prueba portátil afirma que extension/manifest.json no debe existir y verifica las rutas desde la raíz. El backlog histórico contiene una instrucción anterior de aceptación que indicaba seleccionar signal-interpreter\extension.
- **Causa raíz — INFERENCIA:** se confundió la carpeta de código fuente (extension/) con la raíz del paquete distribuible.
- **No verificable / Falta información:** no se dispone de evidencia de que el incidente reciente se debiera efectivamente a haber seleccionado extension/.
- **Mitigación conocida:** seguir el README raíz del SHA objetivo y validar con tools/portable-root-test.mjs; no seguir instrucciones antiguas del backlog sin cotejar la versión.
- **Invariante inviolable:** la ruta cargable es siempre la raíz exacta que contiene el manifiesto del paquete. El subdirectorio extension/ contiene implementación, no otro paquete cargable.
- **Candado automatizado:** existe tools/portable-root-test.mjs y el workflow observability-audit.yml lo ejecuta. Ese candado verifica estructura técnica; no valida todas las frases de documentación histórica. **Cobertura parcial; falta auditoría automatizada de consistencia documental.**
- **Verificación en entorno real:** **PENDIENTE**. La prueba final debe comprobar ID/versión visibles tras carga manual del operador, sin asumir que la ubicación de archivos implica que la extensión está cargada.

## INC-005 — Límite de tamaño documentado del relay no coincide con el código

- **Severidad:** P1 — configuración, operación y diagnóstico de transporte.
- **Estado:** DOCUMENTACIÓN RECONCILIADA EN SPRINT 2A · límites de código fuente actualizados; deployment activo de Vercel no verificado.
- **Versiones / SHAs afectados:**
  - Base de Sprint 1 8a096410101634a86e5042e6a75c9f617660577b.
  - docs/OBSERVABILITY-RELAY-VERCEL-SETUP.md blob 4324c00ab07fa3c8c48c8a0090387876b20cc956.
  - tools/observability-relay/api/batch.js blob 9112c015f0e4494cff5aec431ba0f6b8bbd69b8e.
- **Causa raíz — HECHOS VERIFICADOS:** la guía indica un payload de 1.5 MB; el handler actual define MAX_BODY_BYTES=4200000 (4,200,000 bytes), MAX_SCREENSHOT_BYTES=2500000 (2,500,000 bytes) y MAX_EVENTS=200.
- **Causa raíz — INFERENCIA:** la documentación no se actualizó después de cambiar el límite del handler o de separar límites de lote e imagen.
- **No verificable / Falta información:** la lectura estática no demuestra el límite efectivo del deployment de Vercel actualmente activo; se tendría que comparar el deployment publicado y su SHA.
- **Mitigación conocida:** al diagnosticar, tomar el handler del SHA como contrato de código y no usar 1.5 MB como límite efectivo confirmado del deployment. Reconciliar guía y prueba cuando se autorice el cambio documental/productivo.
- **Invariante inviolable:** cada límite operativo debe tener una única fuente de verdad y un test que falle cuando la documentación se separe del contrato; distinguir siempre cuerpo total, imagen y cantidad de eventos.
- **Candado automatizado:** tools/observability-relay-batch-test.mjs verifica la marca de recepción, no la igualdad guía–constantes de tamaño. **SIN CANDADO - PENDIENTE P0** para el contrato de tamaños y su reflejo documental.
- **Verificación en entorno real:** **PENDIENTE**. Comparar el deployment relay activo con el código y ejecutar pruebas límite autorizadas, sin enviar audio/texto clínico.

## INC-006 — Rama main sin protección ni checks obligatorios

- **Severidad:** P0 — riesgo estructural de integridad de la línea base.
- **Estado:** ABIERTO · DIFERIDO EXPRESAMENTE A SPRINT 2B. La protección de `main` permanece desactivada y no fue modificada.
- **Versiones / SHAs afectados:** configuración observada en la referencia main al crear Sprint 1, HEAD 8a096410101634a86e5042e6a75c9f617660577b; confirmada de nuevo en main a62ab529fb1fa17b7b0053c7dd19d5b02f732df5.
- **Causa raíz — HECHOS VERIFICADOS:** la API de GitHub devolvió protected:false; required_status_checks.enforcement_level="off"; listas contexts y checks vacías.
- **Causa raíz — INFERENCIA:** la ausencia de una regla de protección permite que la política de integridad dependa de disciplina manual y de los workflows que se disparen, en vez de estar bloqueada por configuración del repositorio.
- **No verificable / Falta información:** no se inspeccionaron todas las reglas org-wide o rulesets que pudieran aplicar indirectamente. La lectura de protección de la rama no mostró protección efectiva.
- **Mitigación conocida:** ninguna aplicada en este Sprint 1. Documentar como riesgo P0 y solicitar al propietario activar reglas de protección/ruleset con checks obligatorios, bloqueo de force-push y reglas de aprobación según la política del operador.
- **Invariante inviolable:** no aceptar cambios de producto en main sin checks obligatorios en el mismo SHA final; la ausencia de checks no debe interpretarse como PASS.
- **Candado automatizado:** **SIN CANDADO - PENDIENTE P0**. No hay protección ni checks obligatorios confirmados en la rama. Los workflows existentes no sustituyen la protección del ref.
- **Verificación en entorno real:** **PENDIENTE**. Debe comprobarse read-back de las reglas aplicadas; no se aplicó ninguna modificación de configuración.

## INC-007 — Informe de llamada complete sin evidencia de captions visibles

- **Severidad:** P1 — semántica de aceptación y diagnóstico.
- **Estado:** ABIERTO · DIFERIDO EXPRESAMENTE A SPRINT 2B. No se investigaron screenshots ni informes de llamadas en Sprint 2A.
- **Versiones / SHAs afectados:**
  - Base 8a096410101634a86e5042e6a75c9f617660577b.
  - observations/latest/latest-call-report.json blob 1aaeedb4dd718ff12d273e1170e82681c3018e7d.
  - Manifest del paquete blob e73548c9275766c8c90108a149a97669bcaf111b.
- **Causa raíz — HECHOS VERIFICADOS:** el reporte declara status="complete", pero captionDiagnosis.captureScope="not-observed", nativeTextForwarded=0, maximumVisibleRows=0, nativeFreshObserved=false; los reason codes incluyen native-text-not-exposed. La evidencia de exportación final/checkpoint se marca entregada.
- **Causa raíz — INFERENCIA:** el estado complete describe la completitud del checkpoint/informe de cierre, no la calidad de la transcripción ni la visibilidad de captions. La etiqueta puede ser malinterpretada si se usa como PASS de producto.
- **No verificable / Falta información:** no hay evidencia aquí de por qué el texto nativo no quedó expuesto (permisos, Windows/Chrome, disponibilidad de Live Caption o condiciones de sesión).
- **Mitigación conocida:** interpretar complete como cierre de reporte; leer siempre captionDiagnosis y no afirmar que hubo transcripción cuando el número de filas/texto es cero.
- **Invariante inviolable:** separar al menos tres estados: cierre/checkpoint exportado, captura nativa observada y texto visible. Ninguno sustituye a los otros.
- **Candado automatizado:** existen tools/call-observability-report-test.mjs, tools/call-caption-runtime-test.mjs y tools/live-reader-native-caption-regression-test.mjs; el workflow de auditoría ejecuta tests de reporte/runtime. **Cobertura parcial:** los tests sintéticos no prueban que Windows/Chrome haya expuesto captions en una sesión real ni impiden por sí solos que el estado complete se lea como aceptación.
- **Verificación en entorno real:** **PENDIENTE**. Se requiere una sesión controlada por el operador y evidencia saneada de texto nativo visible, sin registrar audio ni transcripción cruda.

## INC-008 — Procedencia de la versión realmente cargada en PC14 no demostrable tras el incidente

- **Severidad:** P0 — trazabilidad de release/aceptación.
- **Estado:** ABIERTO · versión cargada durante el incidente desconocida.
- **Versiones / SHAs afectados:**
  - main al crear Sprint 1: 0.10.52, SHA 8a096410101634a86e5042e6a75c9f617660577b.
  - Última telemetría observada en base/inbox: 0.10.50, batch batch-20fe272e-1c53-4340-9395-d91bbcb83f9a.
  - Paquete extraído actual de PC14: 0.10.53; INSTALAR.ps1 valida 0.10.53.
  - Antecedente OCP de 2026-11-15 informa que PC14 recibió 0.10.52 y que 61/61 hashes pasaron, pero también declara que la recarga de Chrome quedó no ejecutada/no verificada.
- **Causa raíz — HECHOS VERIFICADOS:**
  - En PC14 no se encontró INSTALACION-RESULTADO.json en el paquete extraído ni en el Desktop inspeccionado.
  - La carpeta de extensión con ID ldpbjhobnfgmhdoehehdmnbhhjckebmj no existe actualmente bajo el perfil Chrome Default consultado, coherente con la desinstalación que informó el operador.
  - El manifiesto del paquete extraído es 0.10.53; el manifest de main en la base es 0.10.52; la telemetría más reciente inspeccionada reporta 0.10.50.
- **Causa raíz — INFERENCIA:** hubo artefactos de distintas etapas/cortes en el equipo o en la cadena observabilidad–repositorio. No es correcto elegir una de esas versiones como la efectivamente cargada en el momento del incidente.
- **No verificable / Falta información:** **versión exacta de Chrome que estaba cargada al producirse el incidente: No verificable / Falta información.** No hay recibo de instalación local disponible ni extensión instalada en el perfil actual tras la desinstalación. Tampoco existe un SHA/commit asociado al directorio extraído 0.10.53 inspeccionado; por tanto, no puede probarse que ese paquete sea byte a byte el artefacto de PR #97 HEAD fc411479.
- **Mitigación conocida:** conservar recibo de instalación, paquete/manifest SHA, rama/commit del artefacto y prueba manual del operador que lea la versión/ID efectivamente mostrados por Chrome; adjuntar esa evidencia a la aceptación y cruzarla con la telemetría verificada.
- **Invariante inviolable:** versión de paquete en disco, versión que emite telemetría y versión cargada en Chrome son hechos distintos. No inferir el tercero desde el primero o segundo. Toda aceptación real debe registrar versión + SHA del artefacto y read-back del runtime visible.
- **Candado automatizado:** el instalador puede emitir INSTALACION-RESULTADO.json con ChromeLoaded="NO_VERIFICADO" y RealCall="NO_VERIFICADA", pero no se encontró un candado que pruebe qué versión está activa en Chrome después de carga manual. **SIN CANDADO - PENDIENTE P0** para read-back verificable de versión cargada.
- **Verificación en entorno real:** **PENDIENTE**. Solo el operador puede efectuar la carga manual y aceptar el resultado en Windows/Chrome; este Sprint 1 no accedió a la GUI ni reinstaló nada.

---

## Criterio global de liberación

Ninguna incidencia P0 puede declararse cerrada por ausencia de eventos, por tener paquetes en disco, por CI de un SHA anterior ni por un reporte de llamada complete. Para cambios de micrófono, release y aceptación requieren: tests de guard y frames, migración hotload, compilación/protocolo nativo cuando aplique, inventario SHA-256, CI verde en el SHA final y prueba controlada del operador. Para observabilidad, el recibo, versión y frescura deben ser válidos antes de usar sus datos como evidencia. Toda falta se mantiene como **PENDIENTE / NO VERIFICADA**.


## Actualización de control CI y aceptación 0.10.53 · 2026-11-29

- La aceptación de INC-001 se limita a la versión 0.10.53 y a la prueba Chrome confirmada expresamente por el operador. El control automatizado aporta tests de guard/frames/hotload/regresión longitudinal, inventario SHA y Native Messaging; por separado, el operador confirma funcionamiento en Chrome. Ninguna de estas evidencias debe convertirse en garantía absoluta de ausencia de regresiones futuras.
- Release estable permanente: https://github.com/SeryMente/signal-interpreter/releases/tag/v0.10.53. ZIP SHA-256 `2fa531c82955e54c7410022ab9336e3c04136476477b81718067d3657bc5dbb8`.
- Los candados Scope Lock y consistencia de versión/inventario se implementan en una fase posterior por PR separada; hasta que esa PR se fusione y sus checks se lean de vuelta, su estado es PROPUESTO / NO ACTIVO.


## Candados CI de alcance y consistencia · 2026-11-29

- La PR de blindaje añade `.github/workflows/scope-guard.yml` y `.github/workflows/version-consistency.yml`. La primera usa `pull_request_target`, lee la política desde el SHA base confiable y rechaza cambios de código sin `.github/sprint-scope.json`, fuera de `allowedPaths`, o sobre el Camino Crítico sin autorización explícita y enumeración exacta.
- Camino Crítico cubierto: `manifest.json`, `extension/content.js`, `extension/presence-guard.js`, `extension/mic-guard-main.js`, `extension/background.js`, `extension/live-caption-*`, `bridge/windows-uia/**`, `INSTALAR.ps1`, `PROBAR.ps1`, `PREPARAR-Y-CARGAR.cmd`.
- Version Consistency comprueba versión única coincidente en manifest/instalador/PROBAR/instrucciones/verificador y verifica SHA-256 de todas las entradas de `payload-sha256.json`, incluida la cobertura obligatoria de esos archivos. `INSTRUCCIONES-ENTREGA.txt` se alineó de 0.10.38 a 0.10.53 y el hash de su entrada del inventario se regeneró.
- `.github/workflows/package-integrity.yml` ejecuta ambos controles y sus pruebas de regresión sobre el SHA del PR de incorporación; los dos workflows dedicados quedan habilitados para las PRs posteriores tras su merge. Sus checks se deben leer de vuelta como SUCCESS; un fallo no se interpreta como aviso.
- Estos controles no cambian lógica de llamada; esta PR no modifica manifiesto, JS de la extensión, bridge ni scripts del camino de instalación. El `main` de base no se modifica hasta el merge aprobado.

## INC-006 — Desacoplamiento del plano de datos `observations` · corte 2026-11-29

**Decisión operativa:** `main` queda reservado a código y documentación revisados por Pull Request. Los artefactos dinámicos de observabilidad pasan a la rama de datos `observations`; no se abrirá una PR por batch ni se concederán bypass de rama a identidades de relay o Actions.

- Los endpoints Vercel `api/batch` y `api/screenshot` resuelven el destino mediante `OBSERVATIONS_BRANCH`, cuyo valor por defecto es `observations`. La configuración rechaza `main` y nombres de rama inválidos.
- `observability-build.yml` obtiene el código confiable de `main`, lee el árbol `observations/` desde la rama de datos y publica el paquete derivado únicamente con `HEAD:observations`. El barrido programado conserva el procesamiento sin depender de commits de datos en `main`.
- `observability-freshness.yml` conserva el código de auditoría en `main`, pero lee `observations/health/github-build.json` desde la rama de datos.
- `observability-model-context-access.mjs` consulta y escribe el marcador de acceso sobre la misma rama configurada; no utiliza `ref=main` ni `branch=main`.
- La copia histórica de `observations/` que permanece en `main` no se elimina ni se reescribe durante esta migración. Después del corte, la fuente canónica viva es la rama `observations`.
- La auditoría de scripts y workflows no encontró otros escritores GitHub activos de este plano fuera de los dos endpoints, el pipeline de Actions y el script de marcador de acceso. Las herramientas de auditoría/derivación que aceptan una ruta local consumen el directorio de datos montado por sus workflows.

**Compuerta de cierre:** INC-006 solo puede marcarse CERRADO después de comprobar en producción que `GET https://signal-interpreter-observability-re.vercel.app/api/batch` devuelve `branch: "observations"`, que las nuevas escrituras persisten en esa rama y que no hay nuevas escrituras del relay a `main`. La consulta previa al corte devolvió `branch: "main"`. El proyecto Vercel no es visible en la integración Vercel conectada en esta sesión, por lo que no se atribuye autodeploy sin leer el endpoint después del merge. Si no se despliega automáticamente, el propietario debe redeplegar la última versión de producción desde `main`; `OBSERVATIONS_BRANCH` es opcional porque el código cae por defecto en `observations` y rechaza `main`.

La protección administrativa estricta de `main` permanece desactivada hasta superar esa compuerta. No se concede bypass a `1interprete1` ni a `github-actions[bot]`. El Release permanente `v0.10.53` no forma parte del cambio.



## Verificación RDC de fila4 — 2026-12-02

El operador informó que esta candidata contestó llamadas correctamente. Auditoría de archivos realizada por RDC, sin operar la GUI de Chrome ni reiniciar procesos: manifest 0.10.54; 53 archivos locales copiados y cotejados mediante SHA-256. Los cinco archivos de identidad contienen únicamente 0.10.54. Inventario: 52 entradas, cero discrepancias. Sintaxis: 25/25 JavaScript. Pruebas disponibles: 7/8 correctas; verify-release-package.mjs falla en línea 116 porque falta tools/microphone-global-toggle-test.mjs en el paquete local. Esta aceptación de uso del operador no equivale a seis checks de CI aprobados.

El widget cubre /profile y sus subrutas appointments/statistics, con selector idle 1/3/5/10 minutos, ocultación y supresión durante llamada. /logs está excluido; no existe local-version-watcher.js. No se encontró registro de carga de Signal Interpreter en los archivos de preferencias de Chrome consultados; la versión actualmente cargada no está verificada.

Mic Guard local es idéntico a main. El paquete local desactiva transcripción y omite Live Caption/native; esta sincronización conserva intactos extension/live-caption-* y bridge/windows-uia/ del repositorio. El verificador de la candidata exige ausencia de esos componentes y del workflow native-caption-host.yml: hay incompatibilidad pendiente entre el paquete local y el contrato de CI vigente, que requiere compile-and-protocol-smoke-test. No se modifica ni se elimina esa protección para obtener verde.

Estado de entrega: candidata preservada para revisión; merge y Release bloqueados hasta success en scope-guard, version-consistency, package, package-integrity, audit y compile-and-protocol-smoke-test. No se declara nueva versión estable. v0.10.53 permanece como fallback histórico. Pendientes: resolver integridad/completitud del paquete y compatibilidad de CI, autorrecarga local ausente, alcance /logs no implementado, comprobar hot grant/notificaciones en la implementación concreta y carga de Chrome por el operador. INC-002/INC-006/INC-007 y Groq dual P1 no se consideran cerrados por esta subida.
