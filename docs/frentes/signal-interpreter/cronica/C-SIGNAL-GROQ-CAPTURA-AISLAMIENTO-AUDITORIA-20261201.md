# Auditoría de captura para Groq Whisper y aislamiento de audio · 2026-12-01

## 1. Propósito y límites

Auditar la implementación histórica de Groq dual-source, distinguirla de la corrección previa de tonos durante llamada y fijar criterios para una fuente secundaria que no intervenga en el circuito de audio de Cloud Interpreter.

Esta auditoría es de código y documentación. No se capturó audio, no se invocó Groq con audio, no se instaló ni ejecutó un helper nativo y no se abrió una llamada real. Los hallazgos sobre riesgo son análisis estático, no una atribución causal demostrada de una incidencia acústica histórica.

## 2. Implementación histórica inspeccionada: PR #84

- PR: [#84 · dual-source Groq Whisper](https://github.com/SeryMente/signal-interpreter/pull/84), cerrada sin merge.
- Rama histórica: `feat/groq-dual-main-20261111`.
- HEAD descrito por la PR: `6b14c0fad64cbc8eef364c496a6a96043c9dbbf1`.
- Código inspeccionado: `extension/groq-dialogue-capture.js`, `extension/whisper-window-processor.js`, `extension/groq-transcriber.js` y pruebas sintéticas asociadas.

### 2.1 Cómo obtenía el audio

1. Solicitaba el audio remoto mediante `navigator.mediaDevices.getDisplayMedia({ video: { displaySurface: "browser" }, audio: true, ... })` y validaba que la superficie elegida fuese browser.
2. Abría una segunda captura del dispositivo de micrófono mediante `navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false })`.
3. Creaba un `AudioContext` compartido a 16 kHz con `latencyHint: "interactive"`, registraba un `AudioWorklet` y construía dos carriles independientes: remoto e intérprete.
4. Cada carril generaba ventanas WAV PCM16 mono de 6.5 s, con 500 ms de solapamiento y avance de 6 s.
5. El hilo de audio entregaba buffers al código de página; este los convertía a Base64 y los enviaba al service worker para procesarlos secuencialmente por fuente.

### 2.2 Riesgos observados en el código

- Se ejecutan dos capturas independientes dentro del mismo Chrome durante la llamada: captura de audio de pestaña y segunda adquisición de micrófono.
- El trabajo de mezcla mono, conversión PCM16, construcción de WAV, empaquetado Base64 y envío de mensajes ocurre en una ruta de AudioWorklet y callbacks del mismo proceso de Chrome que atiende la llamada.
- `buildLane` conecta el source al worklet y el worklet a `context.destination`. El processor histórico llena explícitamente sus canales de salida con ceros; por tanto, el grafo no funciona como pass-through audible, pero sí mantiene un nodo y una ruta de renderización/planificación de audio adicionales.
- La captura de micrófono paralela solicita AEC, supresión de ruido y auto gain control propios; no demuestra que su señal sea idéntica a la pista de audio que WebRTC envía al cliente.
- La cola limita a dos ventanas pendientes por fuente y detiene ambos carriles ante backlog o fallo. Es una estrategia de integridad de datos, no una garantía de que la CPU, el planificador o el dispositivo de audio queden aislados.
- El stop puede esperar hasta 25 segundos para drenar solicitudes pendientes. Aunque ese wait no está dentro del callback de audio, mantiene recursos de captura/transcripción durante el drenaje.

**Conclusión:** la arquitectura no modifica explícitamente el track RTP original mediante replaceTrack ni mezcla los dos canales antes de Whisper, pero añade capturas y procesamiento concurrente dentro de Chrome y duplica acceso al micrófono. No satisface el criterio exigente de aislamiento hasta que se demuestre que no afecta continuidad, latencia ni calidad. El código histórico constituye un vector plausible de carga/contención; no hay evidencia de mediciones del incidente que permita afirmar que fue la causa única o exacta del fallo anterior.

## 3. Distinción respecto al trabajo de aislamiento del 13 de noviembre

Se inspeccionó el worktree local `Temporal/SI-Audio-Isolation-20261113`, limpio, rama `fix/call-audio-isolation-20261113`, HEAD `c6dc398cf66c2f081e3eea151e78241cf54cba44`. Su commit `664d64d94f1fbb322cc63c6a0429406f729f5a26` y `tools/call-audio-isolation-test.mjs` aíslan los tonos de control y alertas de la extensión durante una llamada activa. No construyen ni validan la captura de Whisper. No deben citarse como evidencia de aislamiento del subsistema de transcripción.

## 4. Estado del candidato 0.10.55 / PR #110

Rama inspeccionada: `feat/signal-interpreter-safe-call-overlays-20261201`, HEAD `771cee989af8d26f434196c2c3e5834c924f9fa9`.

- Los archivos ejecutables del puente antiguo `extension/live-caption-*.js`, `extension/native/*CaptionHost*`, `bridge/windows-uia/*`, adaptador YouTube y workflow Native Caption ya no están presentes en la rama candidata; el manifiesto tampoco los carga ni conserva `nativeMessaging`.
- El manifiesto todavía conserva el permiso `tabCapture`; en la búsqueda de los archivos runtime inspeccionados no apareció una llamada efectiva a `chrome.tabCapture`. `content.js` solo contiene el campo diagnóstico `tabCaptureUsed: false`. El permiso debe retirarse si no se identifica una necesidad vigente.
- `extension/background.js` aún contiene el subsistema legado: configuración `liveCaption*`, estado/historial `chrome-live-caption`, previews de YouTube, funciones `SignalCaptionBridge`/ `SignalCaptionLab`, handlers `SIGNAL_CAPTION_*` y tareas de recuperación/heartbeat asociadas. La rama lo mantiene detrás del stub `extension/transcription-disabled.js`, por lo que no equivale a captura activa, pero tampoco es una purga completa del código fuente.
- El texto `NativeMessagingError` permanece únicamente como un nombre de error en un registro de error dentro de `background.js`; no se encontró llamada a `sendNativeMessage` o `connectNative` en el archivo inspeccionado.
- El control visual de Transcripción, historial y notas manuales son parte del producto actual y deben conservarse. La eliminación debe dirigirse al motor/puente Live Caption, preview de YouTube y estado/API heredados, no al producto de Transcripción ni a sesiones manuales.

## 5. Candidatos de fuente secundaria

### 5.1 Audio remoto renderizado por Chrome

Windows Process Loopback permite activar una captura asociada al PID de un proceso y su árbol de procesos. El API oficial utiliza `ActivateAudioInterfaceAsync` con `VIRTUAL_AUDIO_DEVICE_PROCESS_LOOPBACK` y `AUDIOCLIENT_ACTIVATION_PARAMS`; la captura incluye o excluye el audio renderizado por el proceso objetivo y sus procesos hijos. Requiere Windows 10 build 20348 como mínimo para los parámetros de process loopback.

Fuentes oficiales:
- [Application loopback audio capture sample](https://learn.microsoft.com/en-us/samples/microsoft/windows-classic-samples/applicationloopbackaudio-sample/).
- [ActivateAudioInterfaceAsync](https://learn.microsoft.com/en-us/windows/win32/api/mmdeviceapi/nf-mmdeviceapi-activateaudiointerfaceasync).
- [AUDIOCLIENT_PROCESS_LOOPBACK_PARAMS](https://learn.microsoft.com/en-us/windows/win32/api/audioclientactivationparams/ns-audioclientactivationparams-audioclient_process_loopback_params).

**Ventaja potencial:** lee el render del proceso sin sustituir la salida de audio ni introducir `getDisplayMedia`/`tabCapture` en la pestaña de llamada.

**Límites:** captura audio renderizado por el proceso Chrome y sus hijos, no solo el elemento Cloud Interpreter; puede incluir otros sonidos de Chrome. No captura el micrófono ni la pista WebRTC saliente. El callback nativo y su DSP siguen consumiendo CPU/memoria, por lo que aislamiento de ruta no equivale a impacto cero.

### 5.2 Voz saliente del intérprete

El camino histórico de doble `getUserMedia` no demuestra fidelidad al audio realmente enviado por WebRTC. Debe investigarse una copia de la pista `RTCRtpSender.track` ya utilizada por la llamada, por ejemplo mediante `MediaStreamTrack.clone()`, sin sustituirla, cambiar sus constraints, silenciarla, conectarla a un destino ni alterar el sender original.

La API `clone()` crea un objeto de track duplicado con ID propio; no garantiza por sí misma que procesarlo no tenga coste ni que el código de Cloud Interpreter exponga de forma estable el sender correcto. La extensión actual ya mantiene referencias de sender/track en su guard de micrófono, pero esa superficie es crítica: no modificar `mic-guard-main.js` ni sus contratos como parte de un experimento de captura sin pruebas unitarias específicas y revisión de regresión independiente.

Referencia: [MediaStreamTrack.clone()](https://developer.mozilla.org/en-US/docs/Web/API/MediaStreamTrack/clone).

## 6. Dirección de diseño recomendada para el siguiente spike

1. Probar primero, con fuente sintética local y sin llamada, un helper nativo mínimo de Windows Process Loopback apuntado a un proceso de prueba controlado. Verificar que la captura recibe audio del proceso y que no sustituye la reproducción del proceso.
2. En paralelo, diseñar un lector pasivo de pista saliente WebRTC usando una copia del sender track, dejando intactos sender, track original, constraints y estado de mute. El experimento debe poder arrancar y detenerse sin tocar el flujo original.
3. Medir CPU, memoria, continuidad, latencia y errores de buffer por separado para cada fuente. Si la carga supera el presupuesto o la cola se atrasa, descartar transcripción; nunca ralentizar ni reencaminar audio.
4. Mover fragmentación, PCM/WAV, colas y llamadas HTTP a un helper/proceso secundario con memoria y cola acotadas. El service worker no debe recibir fragmentos de audio Base64 grandes en una cola sin límites.
5. Reconciliar timestamps de ambos canales después de la transcripción; atribuir hablantes por procedencia del canal, no por timbre, idioma ni heurística textual.
6. Mantener captura deshabilitada hasta tener pruebas de aislamiento y autorización separada para cualquier prueba con llamada real.

## 7. Criterios de aceptación

- Ninguna llamada a `getDisplayMedia`, `chrome.tabCapture` o segunda `getUserMedia` para tomar el audio de una llamada.
- La captura no reemplaza ni modifica `RTCRtpSender.track`, no cambia `enabled`, mute, constraints, volumen o dispositivo de la llamada.
- No existe conexión de la captura a `AudioContext.destination` ni una ruta de monitorización/retorno.
- La transcripción tiene colas acotadas, procesamiento asíncrono y descarte bajo congestión; ninguna petición HTTP bloquea captura ni audio.
- Tests negativos verifican que la llamada sigue operativa cuando el helper no existe, cae, pierde datos, se satura o Groq devuelve error.
- El rendimiento se compara con el mismo dispositivo/condiciones con transcripción apagada y encendida. Una aprobación sintética no se etiqueta como prueba acústica real.
- Si cualquiera de estas condiciones no se demuestra, no se activa la captura.

## 8. Disposición

**PR #84 no se rescata ni se integra como está.** Su cliente Groq y sus utilidades de evaluación pueden evaluarse de forma selectiva; la captura dual `getDisplayMedia + getUserMedia + AudioWorklet` no debe reactivarse.

**Siguiente tarea:** spike de Process Loopback para audio renderizado remoto y evaluación pasiva de copia de `RTCRtpSender.track` para voz saliente. Sin modificar todavía el runtime ni la superficie de llamada.
