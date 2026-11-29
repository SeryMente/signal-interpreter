# Sprint 2A — Entrega Funcional P0 · Signal Interpreter · 2026-11-29

## Encargo y alcance

El operador autorizó priorizar una entrega funcional P0 de Signal Interpreter para preparar la extensión 0.10.53 para carga manual en Chrome lo antes posible. Se trabaja mediante GitHub y GitHub Actions, con una rama nueva desde `main` fresco. El alcance excluye expresamente Sprint 2B: Vercel/receipt-unavailable (INC-002), screenshots/informes de llamada (INC-007), protección de `main` (INC-006), cambios al host C# y Groq dual.

## Punto de partida

- Repositorio: `SeryMente/signal-interpreter`.
- SHA de `main` consultado inmediatamente antes de ramificar: `2f8cc81e902be1244ecfcece2fc6be143ff29c9b`.
- Versión de `main` en ese corte: 0.10.52.
- Rama nueva: `fix/sprint-2a-entrega-0-10-53`.
- PR: [#99 — Sprint 2A: Entrega funcional P0](https://github.com/SeryMente/signal-interpreter/pull/99).
- PR #97 permanece OPEN/DRAFT/NOT MERGED; su HEAD `fc4114792551d175a2208405ad01dbd36bbd4590` no fue base ni objeto de merge.

## Implementación

- Port selectivo del guard `extension/mic-guard-main.js` y routing de micrófono en `extension/background.js` desde la candidata PR #97.
- `manifest.json`, instalador y README fijan versión 0.10.53.
- `PROBAR.ps1` alinea su comprobación al manifiesto 0.10.53.
- `payload-sha256.json` incluye 64 rutas; se actualizó el SHA del PROBAR y del verificador de paquete.
- Candados integrados: `tools/microphone-guard-test.mjs`, `tools/microphone-frame-routing-test.mjs`, `tools/microphone-legacy-hotload-test.mjs`, `tools/signal-interpreter-longitudinal-regression-test.mjs`.
- Se conservaron regresiones existentes de Auto-Answer OPI y captions nativos: `tools/autoanswer-runtime-guard-test.mjs`, `tools/call-caption-runtime-test.mjs` y `tools/live-reader-native-caption-regression-test.mjs`.
- El workflow de paquete crea una ZIP con la raíz operativa completa, incluyendo las 64 rutas del inventario, `payload-sha256.json`, README, `PREPARAR-Y-CARGAR.cmd`, `INSTALAR.ps1`, `PROBAR.ps1`, `manifest.json` y `extension/`. El manifiesto cargable queda en la raíz de extracción.
- `docs/OBSERVABILITY-RELAY-VERCEL-SETUP.md` se alinea con las constantes del handler versionado: cuerpo máximo 4,200,000 bytes, screenshot 2,500,000 bytes, máximo 200 eventos.

## Invariantes

- Unmute fail-closed: requiere llamada activa y al menos una pista WebRTC saliente viva y verificada; un frame sin sender no es éxito.
- Guard de estado compartido entre reinyecciones; migración de wrappers antiguos y liberación de emergencia `Ctrl+Alt+Shift+M`.
- Auto-Answer OPI y su guard de presencia no se modifican.
- `native-text-only` permanece; no se agrega captura de audio ni Groq.
- No se cambia el host C#, no se toca Vercel ni la telemetría/screenshot en Sprint 2A.

## Documentación Sprint 1 integrada

- `REGISTRO-INCIDENCIAS.md`
- `MAPA-VIVO.md`
- `ANALISIS-PORTABILIDAD-PR97.md`
- `OBJETO-CANONICO.md`

El registro marca los candados automatizados y deja prueba real Chrome pendiente; INC-002, INC-006 e INC-007 quedan diferidas a Sprint 2B.

## Pruebas y aceptación

La primera ejecución tests-first sobre la base 0.10.52 falló intencionalmente en `MICROPHONE_MAIN_GUARD_TEST`, con razón `guard-wrappers-must-use-shared-mutable-state`; package-integrity pasó. Este resultado confirma que el test detectaba la ausencia del fix antes del port. Los resultados de esa ejecución no son resultados de la versión final.

Los cuatro checks requeridos se deben leer en GitHub sobre el mismo HEAD final de PR #99: `package`, `package-integrity`, `audit`, `compile-and-protocol-smoke-test`. La presencia del ZIP depende de la ejecución exitosa del workflow package. No se declara aceptación hasta comprobar manualmente carga y comportamiento en Chrome.

## Límites operativos

No se abrió Chrome ni se hizo una llamada real, no se capturó audio, no se realizó merge, deploy o release. La carga manual, la prueba controlada con el micrófono y la aceptación funcional quedan en manos del operador. No usar para llamadas reales de trabajo hasta completar esa prueba y aceptar.
