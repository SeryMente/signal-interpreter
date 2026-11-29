# Signal Interpreter — informe de cierre de llamada

- Estado de recolección: **complete**
- Referencia opaca: 60f9c24069b711a62b163f5f
- Versión runtime: 0.10.53
- Modalidad/estado: OPI / completed
- Inicio: 2026-11-29T20:20:03.063Z
- Fin: 2026-11-29T20:29:08.362Z
- Duración observada / plataforma / facturable asumida (s): 545.299 / 543 / 543
- Ingreso estimado: 1.81 USD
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
- Publicación del lote: 2026-11-29T20:31:57.441Z

## Diagnóstico de subtítulos
- Máximo de filas observado: 63
- Fragmentos nativos encaminados: 328
- Texto nativo fresco observado: true
- Preview de audio histórico (no permitido en 0.10.36): false
- Resultados de preview / con texto: 0 / 0
- Motivos registrados: ["spa-call-route-observed","target-changed","native-connected","native-text-not-exposed","native-caption-stale","native-caption"]
- Montaje visible o ausencia de errores no prueban reconocimiento de voz.

## Cobertura y señales

- Eventos correlacionados: 3394
- Warnings / errores / eventos fallidos-bloqueados: 3 / 2 / 1
- Muestras de rendimiento / media: 19 / 547
- Conteo por grupos: {"answerFlow":1880,"overlayActivation":49,"platformAndUi":64,"mediaAndCapture":548,"transcriptionAndCaptions":713,"other":60,"microphoneAndSafety":30,"performanceAndNetwork":19,"ratingAndClose":6,"billingAndEarnings":1,"observabilityPipeline":3,"runtimeAndRecovery":21}

## Señales ausentes o incompletas


## Errores, advertencias y fallos

| Momento | Acción | Nivel | Categoría | Motivo |
|---|---|---|---|---|
| 2026-11-29T20:20:03.126Z | LIVE_CAPTION_OVERLAY_LOCAL_ROUTE_FALLBACK | warn | CAPTION | spa-call-route-observed |
| 2026-11-29T20:20:07.197Z | EARNINGS_OVERLAY_CHART_SYNC_ERROR | warn | RUNTIME |  |
| 2026-11-29T20:21:00.954Z | CALL_OBSERVABILITY_EXPORT_PENDING | warn | SESSION | pending-retry |
| 2026-11-29T20:31:55.851Z | CALL_ENDED_MICROPHONE_POLICY_APPLIED | error | SESSION |  |
| 2026-11-29T20:31:56.048Z | CALL_ENDED_MICROPHONE_POLICY_NOT_VERIFIED | error | SESSION |  |

## Privacidad

- Audio/transcripción crudos, texto de transcripción, HTML/CSS/JS completos y credenciales no forman parte del informe.
- Las estrellas indican visibilidad del prompt; no se infiere ni afirma un valor seleccionado ni un envío.
- Los IDs de llamada se sustituyen por una referencia opaca.
