# Signal Interpreter — llamadas entrantes, últimos diez minutos

- Ventana UTC: 2026-11-29T20:56:37.491Z → 2026-11-29T21:06:37.491Z
- Generado: 2026-11-29T21:06:37.491Z
- Eventos: 400 · lotes fuente: 49
- Reloj cliente corregido con recibo relay: 0
- Reloj cliente sin verificación de recibo: 400

## Resumen
- Intentos observados: 2
- Contestadas: 0 · perdidas confirmadas: 1
- Clic sin ruta: 0 · timbrados sin diálogo correlacionado: 1
- Sin desenlace concluyente: 1
- Detecciones de diálogo/botón: 1 / 1
- Bloqueos de autocontestación: 1 · clics: 0

## Intentos

### 8c0e9923-de7c-4d55-a689-016f88382a64 — missed
- Detectada: 2026-11-29T20:57:26.257Z · modalidad: OPI
- Tab: 396052238 · eventos: 13
- Botón: {"found":true,"notFound":false,"disabled":false} · estado readiness: {"blockedReasons":["SESSION_ENDED_CONFIRM_AGAIN"],"ready":false,"availability":"online","authorizedProfile":true,"configEnabled":true,"labSafetyLock":false,"presenceArmed":false,"presenceReason":"session-ended-confirm-again","presenceGeneration":12,"reason":"availability","reasonCode":"availability"}
- Desenlace/motivo: "dialog_closed_without_connect"
- Señales ausentes: ninguna identificada
  - 2026-11-29T20:57:26.257Z · INCOMING_DIALOG_DETECTED · info
  - 2026-11-29T20:57:26.258Z · CONNECT_BUTTON_FOUND · info
  - 2026-11-29T20:57:26.258Z · AUTO_ANSWER_BLOCKED · warn
  - 2026-11-29T20:57:26.422Z · AUTO_ANSWER_READINESS · info · availability
  - 2026-11-29T20:57:27.463Z · AUTO_ANSWER_READINESS · info · availability
  - 2026-11-29T20:57:27.652Z · AUTO_ANSWER_READINESS · info · availability
  - 2026-11-29T20:57:27.653Z · INCOMING_DIALOG_CLOSED · info · dialog-removed
  - 2026-11-29T20:57:27.656Z · PAGE_VISIBILITY_CHANGED · info
  - 2026-11-29T20:57:27.665Z · PAGE_LIFECYCLE · info
  - 2026-11-29T20:57:29.457Z · PAGE_LIFECYCLE · info
  - 2026-11-29T20:58:47.676Z · INCOMING_ATTEMPT_REGISTERED · info
  - 2026-11-29T20:58:50.290Z · INCOMING_DIALOG_CLOSED_OBSERVED · info · dialog-removed
  - 2026-11-29T20:58:52.912Z · MISSED_CALL_CLASSIFIED · warn · dialog_closed_without_connect

### ring-bf2a23defcd2b572024ef21d — ring_unmatched
- Detectada: 2026-11-29T20:58:48.160Z · modalidad: desconocida
- Tab: 396052238 · eventos: 4
- Botón: {"found":false,"notFound":false,"disabled":false} · estado readiness: null
- Desenlace/motivo: null
- Señales ausentes: INCOMING_DIALOG_DETECTED, TERMINAL_CALL_OUTCOME
  - 2026-11-29T20:58:43.724Z · PLATFORM_SCREENSHOT_UPLOAD_ERROR · error · tab-loaded
  - 2026-11-29T20:58:46.219Z · AUTO_ANSWER_BOOTSTRAP_REQUESTED · info
  - 2026-11-29T20:58:48.160Z · INCOMING_RING_SIGNAL · info
  - 2026-11-29T20:58:48.400Z · AUTO_ANSWER_BOOTSTRAP_INJECTED · info

## Privacidad
- No se exportan audio, transcripciones, texto crudo del diálogo ni IDs de llamada completos.
