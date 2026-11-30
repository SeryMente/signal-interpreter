# Signal Interpreter — informe de cierre de llamada

- Estado de recolección: **partial**
- Referencia opaca: 1357a910df906f2779c57ed5
- Versión runtime: unknown
- Modalidad/estado: unknown / unknown
- Inicio: 2026-11-29T23:08:05.219Z
- Fin: no observado
- Duración observada / plataforma / facturable asumida (s): unknown / unknown / unknown
- Ingreso estimado: unknown
- Fin por: unknown

## Confirmación de calificación

- Ruta de calificación observada: false
- Estrellas visibles confirmadas: false
- Método de detección: unknown
- Valor seleccionado observado: false
- Envío de valoración observado: false
- Checkpoint final entregado al paquete: false

## Entrega automática
- Checkpoint recibido: false
- Disparador del lote: no observado
- Envío automático: false
- Publicación del lote: no observada

## Diagnóstico de subtítulos
- Máximo de filas observado: 1
- Fragmentos nativos encaminados: 353
- Texto nativo fresco observado: true
- Preview de audio histórico (no permitido en 0.10.36): false
- Resultados de preview / con texto: 0 / 0
- Motivos registrados: ["spa-call-route-observed","target-changed","native-connected","native-text-not-exposed","global-overlays-hidden","native-caption-stale","native-caption"]
- Montaje visible o ausencia de errores no prueban reconocimiento de voz.

## Cobertura y señales

- Eventos correlacionados: 2411
- Warnings / errores / eventos fallidos-bloqueados: 3 / 0 / 3
- Muestras de rendimiento / media: 14 / 547
- Conteo por grupos: {"answerFlow":1275,"overlayActivation":45,"platformAndUi":52,"mediaAndCapture":548,"transcriptionAndCaptions":395,"other":39,"performanceAndNetwork":14,"microphoneAndSafety":23,"ratingAndClose":1,"billingAndEarnings":1,"observabilityPipeline":2,"runtimeAndRecovery":16}

## Señales ausentes o incompletas

- call-end-timestamp-not-observed
- rating-stars-confirmation-not-observed
- final-observability-checkpoint-not-observed

## Errores, advertencias y fallos

| Momento | Acción | Nivel | Categoría | Motivo |
|---|---|---|---|---|
| 2026-11-29T23:08:05.319Z | LIVE_CAPTION_OVERLAY_LOCAL_ROUTE_FALLBACK | warn | CAPTION | spa-call-route-observed |
| 2026-11-29T23:08:07.820Z | EARNINGS_OVERLAY_CHART_SYNC_ERROR | warn | RUNTIME |  |
| 2026-11-29T23:08:36.062Z | LIVE_CAPTION_OVERLAY_ACTIVATION_BLOCKED | info | CAPTION | global-overlays-hidden |
| 2026-11-29T23:08:36.063Z | LIVE_CAPTION_OVERLAY_VISIBILITY_CHANGED | warn | CAPTION | global-overlays-hidden |
| 2026-11-29T23:08:36.620Z | LIVE_CAPTION_OVERLAY_ACTIVATION_BLOCKED | info | CAPTION | global-overlays-hidden |

## Privacidad

- Audio/transcripción crudos, texto de transcripción, HTML/CSS/JS completos y credenciales no forman parte del informe.
- Las estrellas indican visibilidad del prompt; no se infiere ni afirma un valor seleccionado ni un envío.
- Los IDs de llamada se sustituyen por una referencia opaca.
