# Signal Interpreter — informe de cierre de llamada

- Estado de recolección: **complete**
- Referencia opaca: 4f1843e705f67d4a644c565e
- Versión runtime: 0.10.53
- Modalidad/estado: OPI / completed
- Inicio: 2026-11-29T21:09:01.585Z
- Fin: 2026-11-29T21:17:30.997Z
- Duración observada / plataforma / facturable asumida (s): 509.412 / 507 / 507
- Ingreso estimado: 1.69 USD
- Fin por: rating-route

## Confirmación de calificación

- Ruta de calificación observada: true
- Estrellas visibles confirmadas: true
- Método de detección: star-class-or-title-heuristic
- Valor seleccionado observado: false
- Envío de valoración observado: false
- Checkpoint final entregado al paquete: true

## Entrega automática
- Checkpoint recibido: true
- Disparador del lote: critical
- Envío automático: true
- Publicación del lote: 2026-11-29T21:22:28.867Z

## Diagnóstico de subtítulos
- Máximo de filas observado: 5
- Fragmentos nativos encaminados: 335
- Texto nativo fresco observado: true
- Preview de audio histórico (no permitido en 0.10.36): false
- Resultados de preview / con texto: 0 / 0
- Motivos registrados: ["global-overlays-hidden","target-changed","native-connected","native-text-not-exposed","native-caption-stale","native-caption"]
- Montaje visible o ausencia de errores no prueban reconocimiento de voz.

## Cobertura y señales

- Eventos correlacionados: 2544
- Warnings / errores / eventos fallidos-bloqueados: 1 / 2 / 3
- Muestras de rendimiento / media: 18 / 511
- Conteo por grupos: {"answerFlow":1437,"overlayActivation":43,"platformAndUi":59,"mediaAndCapture":512,"other":29,"performanceAndNetwork":18,"microphoneAndSafety":29,"transcriptionAndCaptions":385,"ratingAndClose":6,"billingAndEarnings":1,"observabilityPipeline":3,"runtimeAndRecovery":22}

## Señales ausentes o incompletas


## Errores, advertencias y fallos

| Momento | Acción | Nivel | Categoría | Motivo |
|---|---|---|---|---|
| 2026-11-29T21:09:02.663Z | LIVE_CAPTION_OVERLAY_ACTIVATION_BLOCKED | info | CAPTION | global-overlays-hidden |
| 2026-11-29T21:09:04.325Z | LIVE_CAPTION_OVERLAY_ACTIVATION_BLOCKED | info | CAPTION | global-overlays-hidden |
| 2026-11-29T21:09:06.971Z | EARNINGS_OVERLAY_CHART_SYNC_ERROR | warn | RUNTIME |  |
| 2026-11-29T21:22:26.798Z | CALL_ENDED_MICROPHONE_POLICY_APPLIED | error | SESSION |  |
| 2026-11-29T21:22:27.088Z | CALL_ENDED_MICROPHONE_POLICY_NOT_VERIFIED | error | SESSION |  |

## Privacidad

- Audio/transcripción crudos, texto de transcripción, HTML/CSS/JS completos y credenciales no forman parte del informe.
- Las estrellas indican visibilidad del prompt; no se infiere ni afirma un valor seleccionado ni un envío.
- Los IDs de llamada se sustituyen por una referencia opaca.
