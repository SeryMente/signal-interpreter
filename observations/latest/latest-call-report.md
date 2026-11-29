# Signal Interpreter — informe de cierre de llamada

- Estado de recolección: **complete**
- Referencia opaca: 180ddf7b36c8a1bc5c44b897
- Versión runtime: 0.10.53
- Modalidad/estado: OPI / completed
- Inicio: 2026-11-29T20:55:12.799Z
- Fin: 2026-11-29T20:57:11.711Z
- Duración observada / plataforma / facturable asumida (s): 118.912 / 117 / 117
- Ingreso estimado: 0.39 USD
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
- Publicación del lote: 2026-11-29T20:58:37.643Z

## Diagnóstico de subtítulos
- Máximo de filas observado: 2
- Fragmentos nativos encaminados: 26
- Texto nativo fresco observado: true
- Preview de audio histórico (no permitido en 0.10.36): false
- Resultados de preview / con texto: 0 / 0
- Motivos registrados: ["spa-call-route-observed","target-changed","native-connected","native-text-not-exposed","global-overlays-hidden","native-caption-stale","native-caption"]
- Montaje visible o ausencia de errores no prueban reconocimiento de voz.

## Cobertura y señales

- Eventos correlacionados: 625
- Warnings / errores / eventos fallidos-bloqueados: 3 / 2 / 3
- Muestras de rendimiento / media: 4 / 132
- Conteo por grupos: {"answerFlow":343,"overlayActivation":25,"platformAndUi":26,"mediaAndCapture":133,"other":22,"transcriptionAndCaptions":43,"microphoneAndSafety":14,"ratingAndClose":6,"billingAndEarnings":1,"performanceAndNetwork":4,"runtimeAndRecovery":5,"observabilityPipeline":3}

## Señales ausentes o incompletas


## Errores, advertencias y fallos

| Momento | Acción | Nivel | Categoría | Motivo |
|---|---|---|---|---|
| 2026-11-29T20:55:13.104Z | LIVE_CAPTION_OVERLAY_LOCAL_ROUTE_FALLBACK | warn | CAPTION | spa-call-route-observed |
| 2026-11-29T20:55:17.631Z | EARNINGS_OVERLAY_CHART_SYNC_ERROR | warn | RUNTIME |  |
| 2026-11-29T20:56:11.149Z | LIVE_CAPTION_OVERLAY_VISIBILITY_CHANGED | warn | CAPTION | global-overlays-hidden |
| 2026-11-29T20:56:11.149Z | LIVE_CAPTION_OVERLAY_ACTIVATION_BLOCKED | info | CAPTION | global-overlays-hidden |
| 2026-11-29T20:56:11.586Z | LIVE_CAPTION_OVERLAY_ACTIVATION_BLOCKED | info | CAPTION | global-overlays-hidden |
| 2026-11-29T20:58:35.532Z | CALL_ENDED_MICROPHONE_POLICY_APPLIED | error | SESSION |  |
| 2026-11-29T20:58:35.765Z | CALL_ENDED_MICROPHONE_POLICY_NOT_VERIFIED | error | SESSION |  |

## Privacidad

- Audio/transcripción crudos, texto de transcripción, HTML/CSS/JS completos y credenciales no forman parte del informe.
- Las estrellas indican visibilidad del prompt; no se infiere ni afirma un valor seleccionado ni un envío.
- Los IDs de llamada se sustituyen por una referencia opaca.
