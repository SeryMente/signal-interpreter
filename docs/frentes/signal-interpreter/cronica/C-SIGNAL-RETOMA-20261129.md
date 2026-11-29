# Retoma de continuidad — Signal Interpreter · 2026-11-29

## Fuente de retoma

- Export recuperado por RDC desde PC14, perfil Windows `PC 13`: `ChatGPT-SI-20261129-1211.md`.
- Exportado: 2026-11-29 12:11:56 (hora local, America/Mexico_City).
- Archivo: 456 líneas; 33,195 bytes.
- SHA-256 del original en Downloads: `6498D0D456816D0DFA3D75F45C9A5DCE9AC4854BEE7DD42DB4B560FED59F9E82`.
- El original se dejó intacto. No se copió el transcript completo al repositorio público; esta crónica conserva el estado operativo y su procedencia.

## Estado ejecutivo al recuperar el contexto

| Elemento | Estado verificado |
|---|---|
| Repositorio | `SeryMente/signal-interpreter` |
| `main` | `b8ed5b0aeb9783bd8b775435cde331091d7f0e37` |
| `main/manifest.json` | `0.10.52` · blob `87b67f7f35b13c9403ecf5f7a3039f642e4245e7` |
| Rama Sprint 2 | `fix/sprint-2-p0-completo-20261116` · HEAD `c0b0377c54dffc87eb0ddf177eccd291f89f8868` |
| Documentación Sprint 1 | `docs/sprint-1-antirregresion-mapa-vivo` · HEAD `f2fc9fdc80af658a5cd5e7a7c79fcd2390338bea` |
| PR #97 | OPEN / DRAFT / NOT MERGED · `mergeable=false` |
| Protección de `main` | Desactivada; sin checks obligatorios |
| Trabajo posterior a la creación de Sprint 2 | No aparece en la rama ni en la comparación remota; no se acredita port, pruebas o PR de Sprint 2 |

### Comparación de referencias

- La rama Sprint 2 conserva su SHA inicial. La comparación contra `main` informa 6,629 commits de avance de `main` respecto de esa rama; los 300 paths distintos devueltos pertenecen a `observations/`. No se detectaron paths de producto distintos en esa comparación.
- PR #97 apunta a `fc4114792551d175a2208405ad01dbd36bbd4590`, con base histórica `22470b66c86b68dad2757783eccc5aa0e2a3bb1c`. Frente al `main` actual, GitHub devuelve `diverged`, 45 commits de la PR y 9,603 de diferencia de la otra punta, con 27 archivos de producto afectados.
- PR #97 incluye, entre otros, `extension/mic-guard-main.js`, `extension/background.js`, `manifest.json`, `INSTALAR.ps1`, `README.md`, `payload-sha256.json` y los nuevos tests `tools/microphone-frame-routing-test.mjs` y `tools/microphone-legacy-hotload-test.mjs`.
- El manifiesto de `main` continúa en 0.10.52; PR #97 propone 0.10.53. La conclusión de portabilidad de Sprint 1 se basó en un `main` anterior y no certifica compatibilidad con el árbol actual.
- El endpoint de ramas devuelve `protected=false` para `main`, `protection.enabled=false` y `required_status_checks` vacío/desactivado.

### Documentación ya existente

La rama `docs/sprint-1-antirregresion-mapa-vivo` conserva los cuatro archivos creados por Sprint 1:

| Archivo | Blob SHA |
|---|---|
| `REGISTRO-INCIDENCIAS.md` | `06ecb96787881c02e6f777fcb7b831908e5d55a6` |
| `MAPA-VIVO.md` | `9c9766c6a4b909d0fdb7dbc28343e12a66d84ee8` |
| `ANALISIS-PORTABILIDAD-PR97.md` | `193844f521868d2297f0ecc5000fd8e04df1230e` |
| `OBJETO-CANONICO.md` | `b9c7498d0ae73c6d29c0444e127b74cac28220cf` |

Estos archivos no están en `main`; se conservan en la rama documental. La crónica actual se agrega en una rama nueva basada en esa punta documental, sin modificar el árbol de producto ni presentar el registro como integrado en `main`.

## Resultado real del Sprint 1

Sprint 1 cerró la preparación documental: mapa vivo, registro de ocho incidencias, análisis de portabilidad de PR #97 y actualización del objeto canónico. Las ocho incidencias quedaron pendientes; ninguna fue cerrada por documentación solamente. No se modificó código de producto ni se fusionó PR #97.

Hallazgos que siguen relevantes:

- **INC-001 (P0):** guard de micrófono, routing all-frames, migración de wrappers legacy y recuperación tras hotload/desinstalación.
- **INC-002 (P0):** recibo de observabilidad ausente y desajuste de versión/frescura.
- **INC-003 (P1):** `PROBAR.ps1` desfasado respecto al manifiesto.
- **INC-004 (P1):** contradicción histórica sobre raíz portable frente a `extension/`.
- **INC-005 (P1):** documentación del relay desalineada con límites del código.
- **INC-006 (P0):** `main` sin protección ni checks obligatorios; confirmado de nuevo en esta retoma.
- **INC-007 (P1):** informe de llamada `complete` sin evidencia suficiente de captions visibles.
- **INC-008 (P0):** falta de evidencia que permita atribuir una versión exacta al runtime Chrome de PC14 durante el incidente.

## Estado del Sprint 2

La instrucción del operador incorporada en el export aprobó ejecutar la solución P0 completa y estableció límites claros: partir de un `main` fresco, no usar `fc41147` como base, integrar limpiamente la documentación de Sprint 1, portar selectivamente, abrir PR, detenerse antes de merge y no operar Chrome/llamadas reales ni fabricar recibos.

La última ejecución registrada solo leyó `main` en `c0b0377c54dffc87eb0ddf177eccd291f89f8868` y creó `fix/sprint-2-p0-completo-20261116`. La comprobación actual confirma que esa rama no avanzó desde ese SHA. Por tanto:

- No se acredita que se hayan portado los cambios de PR #97.
- No se acredita que se hayan incorporado los cuatro documentos a la rama de integración.
- No se acredita ejecución de tests locales, nuevos workflows ni apertura de PR de Sprint 2.
- Los cuatro checks SUCCESS que la descripción de PR #97 declara pertenecen al SHA antiguo `fc411479...`; no se transfieren a otra rama ni a un SHA futuro.
- La aceptación de carga manual en Chrome, permiso/captura de micrófono, llamada real y audio WebRTC sigue reservada al operador.

## Secuencia recomendada para continuar

1. Leer de nuevo `refs/heads/main` justo antes de crear una nueva rama de integración. El SHA actual registrado aquí es un punto de referencia, no una autorización para ramificar más tarde desde un valor obsoleto.
2. Crear una rama de integración nueva desde el `main` fresco e incorporar los cuatro documentos de Sprint 1, conservando este historial documental.
3. Revisar el diff actual de PR #97 archivo por archivo contra ese nuevo `main`. No hacer merge completo ni portar cambios de `observations/`.
4. Incorporar primero los tests de routing multi-frame y migración legacy; probar el contrato fail-closed y los casos negativos antes/después del port.
5. Portar como unidad coherente y revisada los cambios que sigan siendo necesarios en `mic-guard-main.js` y `background.js`. Sincronizar después manifiesto 0.10.53, instalador, `PROBAR.ps1`, inventario de hashes y README solo si el diff vigente lo justifica.
6. Investigar observabilidad en el código/workflows actuales. No emitir ni simular recibos: solo batches reales con sello server-side, versión coincidente y health fresco pueden cerrar INC-002.
7. Antes de proteger `main`, identificar qué actor/token publica automáticamente `observations/` y garantizar que la política no rompa esa publicación. Aplicar protección únicamente cuando la autorización y el mecanismo estén verificados.
8. Ejecutar las suites y los cuatro checks (`package`, `package-integrity`, `audit` y `compile-and-protocol-smoke-test`) sobre el mismo SHA final. Abrir PR y detenerse antes del merge para revisión y aprobación del operador.

## Límites respetados en esta retoma

- Solo lectura de PC14 por RDC para encontrar, leer y calcular SHA-256 del export.
- Lecturas GitHub de refs, árbol comparado, manifiesto, PR #97 y documentación existente.
- No se abrió Chrome, no se recargó extensión, no se intervino una llamada ni se capturó audio.
- No se modificó el host nativo C#, no se generaron recibos sintéticos y no se cambió la protección de `main`.
- No se cerró ninguna incidencia ni se declaró aceptación funcional.
- La carpeta local del frente no fue localizada en el perfil PC13. La documentación canónica recuperada está en el repositorio y en su rama documental.

## Última salida de la conversación exportada · 2026-11-16

> Voy a trabajar desde GitHub, no desde la carpeta extraída de PC14: primero releeré `main` y revisaré los permisos y mecanismos de publicación de observabilidad; después crearé una única rama desde ese SHA, integraré la documentación de Sprint 1 y aplicaré los cambios P0 de forma selectiva. Ejecutaré pruebas, abriré la PR y me detendré antes de cualquier merge. Chrome y llamadas reales quedan fuera de alcance.
>
> El repositorio concede `push` y `admin` al actor conectado. La punta de `main` cambia continuamente por batches automáticos; por eso usaré el SHA devuelto por la lectura directa de `refs/heads/main` y crearé la rama en la misma secuencia, sin intercalar operaciones. La lectura de protección de ramas, en cambio, devuelve `403` al conector: no asumiré que tengo permiso para administrarla.
>
> PC14 tiene Node `v24.22.3`, pero PowerShell bloquea el shim `npm.ps1`; se puede invocar `npm.cmd` sin cambiar la política de ejecución. La descarga de fuentes no empezó porque el chequeo se detuvo antes. Ajusto la llamada y sigo sin instalar herramientas ni modificar la configuración del equipo.
>
> **Base de Sprint 2 registrada:** `c0b0377c54dffc87eb0ddf177eccd291f89f8868`. Creé `fix/sprint-2-p0-completo-20261116` directamente desde ese SHA. No parte de PR #97.
>
> Hay dos límites iniciales que ya estoy tratando como tales: PC14 no tiene `git` disponible en `PATH`, y GitHub devuelve `403` al consultar la protección de `main`, aunque los metadatos del repositorio anuncian permisos `admin`. No voy a confundir esos metadatos con autorización efectiva para cambiar reglas. Para continuar usaré los objetos Git de GitHub y una copia ZIP aislada para las pruebas locales.

## Referencia metodológica consultada

- Repositorio canónico: `SeryMente/metodologia` · `main` en `f07a8faed2f14cc69de5dca1376022a1349e1274`.
- DUG: blob `eae4e4d80e4d198b3417235c1e9f218a9ab9dd8e`, modificado el 2026-11-16 18:04:04Z. Cabecera/objeto declaran Samantha `v400 · NX-400m`; el pie del HTML declara `v395 · NX-395m`. La discrepancia impide certificar consistencia de versión/firma.
- GOW: el encabezado actual del apartado `#glosario` declara `v2.25`. §ARR es un vocabulario introductorio: instruye leer las definiciones enlazadas antes de interpretar el resto de las instrucciones personalizadas y aclara que el vocabulario no sustituye las reglas de gobernanza.
- ART-027-6 del DUG ordena adquirir GOW:ARR, verificar procedencia/versiones, seleccionar solo principios pertinentes y consultar sus definiciones canónicas exactas antes de aplicarlos.
- IPZ: no se localizó ni verificó en esta retoma una revisión fuente independiente que permita afirmar su frescura. No se asigna generación, UUID ni folio nuevo.

## Próximo punto de control

**Reanudar en GitHub, no desde la carpeta de Sprint 2 obsoleta:** hacer lectura fresca de `main` y crear una rama de integración actual. Esta crónica documenta el estado recuperado; no equivale a integración, CI, aceptación ni liberación.



## Addendum de retoma y diagnóstico · 2026-11-29 · export 12:42

### Procedencia

- Archivo leído por RDC desde PC14, perfil Windows `PC 13`: `C:\\Users\\PC 13\\Downloads\\ChatGPT-SI-20261129-1242.md`.
- Tamaño: 15,527 bytes; SHA-256: `ADDCBADD8611561748F6F38BB49761041AAFBB83DC91AC261D7AB04B359A6F3A`.
- El original permanece intacto en Downloads. No se publica el transcript completo en este repositorio público.
- La carpeta local propia del frente no se encontró en las ubicaciones inspeccionadas; la documentación canónica se mantiene en este repositorio y en la rama documental indicada.

### Diagnóstico contenido en el export (lectura de solo lectura, 12:38)

| Elemento | Resultado en ese corte |
|---|---|
| Rama `fix/sprint-2-p0-completo-20261116` | HEAD `c0b0377c54dffc87eb0ddf177eccd291f89f8868`; idéntica a su base; 0 commits adelante, 0 atrás y 0 archivos cambiados |
| PR vinculada a Sprint 2 | No encontrada |
| `main` en ese corte | `b8ed5b0aeb9783bd8b775435cde331091d7f0e37`; `manifest.json` = `0.10.52` |
| Divergencia de `main` frente a Sprint 2 | 6,629 commits adelante; el cotejo de árboles reportó 6,512 rutas distintas, todas en `observations/`; cero rutas distintas fuera de esa carpeta en ese corte |
| Rama Sprint 1 documental | `docs/sprint-1-antirregresion-mapa-vivo`, HEAD `f2fc9fdc80af658a5cd5e7a7c79fcd2390338bea` |
| PR #97 | OPEN / DRAFT / NOT MERGED; HEAD `fc4114792551d175a2208405ad01dbd36bbd4590`; base histórica `22470b66c86b68dad2757783eccc5aa0e2a3bb1c` |
| Protección de `main` | Desactivada; checks requeridos vacíos |
| Health | `receipt-unavailable`; versión observada `0.10.51`, esperada `0.10.52`; recibo no verificado |

El export de las 12:38 registró `mergeable=true` para PR #97. Ese valor era una fotografía del momento, no una garantía de integración.

### Revalidación remota para esta actualización

La rama documental se mantuvo en `docs/retoma-contexto-signal-interpreter-20261129`, HEAD `7a5d9f33a6c0bb65ff795ab057a0b3e1683cef92`, antes de este addendum.

- `main` actual: `2f8cc81e902be1244ecfcece2fc6be143ff29c9b`, commit del 29 de noviembre a las 18:50:25 UTC (12:50:25, America/Mexico_City).
- `manifest.json` sigue en `0.10.52`; blob `87b67f7f35b13c9403ecf5f7a3039f642e4245e7`.
- Comparación `b8ed5b0a... → 2f8cc81e...`: 2 commits adelante. El único archivo modificado en ese delta es `docs/frentes/signal-interpreter/CONTROL-RESPONSABILIDAD.json`; no se detectó cambio de producto en ese delta.
- Comparación `c0b0377c... → main`: 6,631 commits adelante, 0 atrás. La lista de rutas del compare es extensa; se conserva como diferencia histórica la lectura de 12:38 y se identifica aparte la actualización posterior del control.
- La rama `fix/sprint-2-p0-completo-20261116` sigue apuntando exactamente a `c0b0377c54dffc87eb0ddf177eccd291f89f8868`; no contiene avances.
- PR #97 continúa OPEN / DRAFT / NOT MERGED, HEAD `fc4114792551d175a2208405ad01dbd36bbd4590`, base `22470b66c86b68dad2757783eccc5aa0e2a3bb1c`. La lectura actual de GitHub devuelve `mergeable=false`. No fusionar ni portar la PR completa a ciegas.
- La rama `main` devuelve `protected=false`; `protection.enabled=false` y `required_status_checks` está desactivado.

### Observabilidad

El archivo actual `observations/health/github-build.json` tiene blob `866eebf4c09e6de9ae2ccfea1c98fc81c6878efc` y `generatedAt=2026-11-20T19:43:31.425Z`. Reporta:

- Estado `receipt-unavailable`; `latestRelayReceivedAt=null`; `receiptVerified=false`.
- `extensionVersion=0.10.51` frente a `expectedExtensionVersion=0.10.52`; `runtimeVersionMismatch=true`.
- 2,309 errores de screenshots.
- 23 informes de llamada; el último está fechado el 14 de noviembre y figura `complete`.

Es un snapshot antiguo, no telemetría fresca de hoy. El estado `complete` no demuestra por sí solo captions visibles ni aceptación funcional. No se fabricó ni se modificó ningún recibo.

### Aptitud operativa

**No utilizar la extensión en llamadas reales de trabajo todavía.** La corrección P0 del micrófono permanece sin integrar en `main` y sin validación de Chrome/llamada controlada. PR #97 no está fusionada; sus checks históricos no prueban el comportamiento del paquete de producción. La extensión puede servir para pruebas no críticas y aisladas, pero no se recomienda para una llamada con cliente.

### Control y alcance de esta retoma

- Control vigente en `main`: blob `c3116d1224b9f748a830aa6bf17c01da8d76d396`.
- G15 ACTIVO, agente único; G14 SUSTITUIDO. Alias operativo G15: `chatgpt-signal-interpreter-01a228a2-baa0-7935-bac5-4b1755dca232`.
- FOL1 PREPARADA / NO ACTIVA; folio PENDIENTE / NO ASIGNADO.
- La autorización vigente cubre esta retoma documental, la lectura del export y la actualización de crónica/OCP en esta rama. No incluye implementar Sprint 2 ni cambiar código de producto.
- DUG canónico leído: el cuerpo/título declara Samantha v400 · NX-400m; aparece también un residuo de pie v395 · NX-395m. Consistencia global de versión/firma: NO VERIFICADA. No se modificó el DUG.
- No se abrió Chrome, no se hizo llamada ni captura de audio, no se tocó el host nativo, no se hizo merge, deploy o release.

### Siguiente paso

Retomar Sprint 2 desde un `main` recién leído, crear una rama de integración nueva y reconciliar contra ella la documentación de Sprint 1 y el diff actual de PR #97. Portar selectivamente solo después de revisar el diff vigente; ejecutar los candados y CI sobre un mismo SHA; abrir PR y detenerse antes del merge para aprobación del operador. No continuar desde la rama Sprint 2 antigua como base de integración.
