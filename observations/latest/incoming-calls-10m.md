# Signal Interpreter — llamadas entrantes, últimos diez minutos

- Ventana UTC: 2026-11-29T20:36:33.014Z → 2026-11-29T20:46:33.014Z
- Generado: 2026-11-29T20:46:33.014Z
- Eventos: 147 · lotes fuente: 24
- Reloj cliente corregido con recibo relay: 0
- Reloj cliente sin verificación de recibo: 147

## Resumen
- Intentos observados: 1
- Contestadas: 0 · perdidas confirmadas: 1
- Clic sin ruta: 0 · timbrados sin diálogo correlacionado: 0
- Sin desenlace concluyente: 0
- Detecciones de diálogo/botón: 1 / 1
- Bloqueos de autocontestación: 1 · clics: 0

## Intentos

### 462dc3b6-ec7a-4847-bc49-e4e[PHONE] — missed
- Detectada: 2026-11-29T20:44:03.678Z · modalidad: OPI
- Tab: 396052238 · eventos: 18
- Botón: {"found":true,"notFound":false,"disabled":false} · estado readiness: {"blockedReasons":["SESSION_ENDED_CONFIRM_AGAIN"],"ready":false,"availability":"online","authorizedProfile":true,"configEnabled":true,"labSafetyLock":false,"presenceArmed":false,"presenceReason":"session-ended-confirm-again","presenceGeneration":8,"reason":"availability","reasonCode":"availability"}
- Desenlace/motivo: "dialog_closed_without_connect"
- Señales ausentes: ninguna identificada
  - 2026-11-29T20:44:03.678Z · INCOMING_DIALOG_DETECTED · info
  - 2026-11-29T20:44:03.678Z · CONNECT_BUTTON_FOUND · info
  - 2026-11-29T20:44:03.679Z · AUTO_ANSWER_BLOCKED · warn
  - 2026-11-29T20:44:03.959Z · PLATFORM_SURFACE_SNAPSHOT · info
  - 2026-11-29T20:44:03.960Z · AUTO_ANSWER_READINESS · info · heartbeat
  - 2026-11-29T20:44:03.963Z · AUTO_ANSWER_READINESS · info · availability
  - 2026-11-29T20:44:03.982Z · AUTO_ANSWER_BOOTSTRAP_REQUESTED · info
  - 2026-11-29T20:44:04.100Z · AUTO_ANSWER_READINESS · info · heartbeat
  - 2026-11-29T20:44:05.500Z · AUTO_ANSWER_BOOTSTRAP_INJECTED · info
  - 2026-11-29T20:44:05.534Z · AUTO_ANSWER_READINESS · info · availability
  - 2026-11-29T20:44:05.709Z · AUTO_ANSWER_READINESS · info · availability
  - 2026-11-29T20:44:05.710Z · INCOMING_DIALOG_CLOSED · info · dialog-removed
  - 2026-11-29T20:44:05.718Z · PAGE_VISIBILITY_CHANGED · info
  - 2026-11-29T20:44:05.726Z · PAGE_LIFECYCLE · info
  - 2026-11-29T20:44:05.775Z · INCOMING_RING_SIGNAL · info
  - 2026-11-29T20:44:06.097Z · INCOMING_ATTEMPT_REGISTERED · info
  - 2026-11-29T20:44:09.442Z · INCOMING_DIALOG_CLOSED_OBSERVED · info · dialog-removed
  - 2026-11-29T20:44:11.946Z · MISSED_CALL_CLASSIFIED · warn · dialog_closed_without_connect

## Privacidad
- No se exportan audio, transcripciones, texto crudo del diálogo ni IDs de llamada completos.
