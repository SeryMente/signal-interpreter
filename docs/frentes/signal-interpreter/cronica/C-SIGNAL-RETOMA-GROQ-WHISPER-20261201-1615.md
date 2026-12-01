# Retoma de continuidad · Groq Whisper en vivo y aislamiento acústico · 2026-12-01

## 1. Fuente y alcance

Se leyó completo por RDC el export local `ChatGPT-SI-20261201-1615.md`: 674 líneas. El encabezado indica creación el 2026-12-01 13:48:19, última actualización 16:04:28 y exportación 16:15:50 (hora local del equipo, America/Mexico_City). El archivo original permanece local; este documento conserva solo contexto técnico, decisiones y tareas necesarias. No se copia el transcript íntegro al repositorio público.

Alcance de esta retoma: persistir la continuidad técnica de SIGNAL INTERPRETER y su lista de trabajo. No actualizar el registro de gobernanza, no asignar generación/folio ni ejecutar transferencia. No se modifican código, manifiesto, paquete, Chrome, llamadas ni audio.

## 2. Estado de producto y GitHub contrastado

Repositorio: `SeryMente/signal-interpreter`.

- `main/manifest.json` declara **0.10.53** (blob `c676ce6623119fa8c680b374682e59c0316d8422`). El manifiesto de `main` todavía carga `live-caption-core.js` y `live-caption-overlay.js`, y conserva los permisos `nativeMessaging` y `tabCapture`. Por tanto, la eliminación de Live Caption **no está completada en la línea estable**.
- La candidata de [PR #110](https://github.com/SeryMente/signal-interpreter/pull/110), rama `feat/signal-interpreter-safe-call-overlays-20261201`, declara **0.10.55** (HEAD `771cee989af8d26f434196c2c3e5834c924f9fa9`; base `main` observada en `501323f0d643d5cbe1af6957c8ea907b6f0bc89e`). Su manifiesto ya no carga los scripts de Live Caption y elimina `nativeMessaging`, pero conserva `tabCapture`; esa capacidad residual debe auditarse antes de afirmar la purga completa.
- PR #110 está **abierta, no fusionada y mergeable=true**. Tiene 17 commits y 83 archivos modificados. La descripción declara matriz local de regresión PASS e inventario 52/52; la consulta actual de Actions encontró dos runs asociados al SHA (Extension package y Package integrity), ambos `completed/success`. La consulta del estado combinado no devolvió entradas. No se infiere de esto aceptación en Chrome ni seguridad acústica real.
- Estado de PRs consultado durante esta retoma: #105 abierta/no fusionada/mergeable=false; #106 abierta/no fusionada/mergeable=true, pero basada en la rama feature 0.10.56 y no directamente en main; #107 documental abierta/no fusionada/mergeable=false; #108 cerrada sin merge; #109 cerrada sin merge; #110 abierta/no fusionada/mergeable=true. No se cerró, fusionó ni reescribió ninguna PR.
- La candidata 0.10.55 no está instalada, aceptada visualmente ni liberada. La línea estable sigue declarando 0.10.53.

## 3. Alcance real de la transcripción

El código dispone de un cliente `extension/groq-transcriber.js` y una prueba unitaria de respuesta simulada. La auditoría anterior del frente identifica el endpoint de Groq, modelo `whisper-large-v3-turbo`, temperatura 0, salida de texto/segmentos y manejo de errores/timeout. Esto acredita una pieza cliente y una prueba aislada; **no acredita captura ni transcripción de llamadas reales**.

Estado funcional registrado:

- El módulo Groq no está conectado a una fuente autorizada de audio del runtime.
- La captura conversacional y el envío continuo están desactivados.
- `offscreen.js` rechaza las solicitudes de captura; el control de captura de la interfaz permanece deshabilitado.
- El panel de Transcripción de 0.10.55 es una capa de presentación; conserva sesiones históricas y notas manuales, pero no recibe segmentos de audio en vivo.
- No existe aún una cadena demostrada de captura independiente, segmentación, cola acotada, envío continuo a Whisper, reconciliación temporal e identificación fiable de hablantes.

## 4. Requisito acústico no negociable

La transcripción es secundaria y no puede degradar, interrumpir, retrasar, alterar ni reencaminar el audio que recibe el intérprete ni el que recibe el cliente. Si cualquier parte de la transcripción se congestiona, falla, pierde conectividad o consume recursos por encima del presupuesto, se descarta o detiene la transcripción; la llamada y su audio continúan sin esperar a ese subsistema.

Consecuencias de arquitectura:

1. No insertar procesamiento, espera, mezcla, filtros, codificación ni dependencias de red en el camino de reproducción o transmisión de la llamada.
2. Investigar fuentes de copia verdaderamente independientes para **cada dirección**: audio remoto recibido y voz del intérprete enviada. No asumir que una fuente de loopback de salida cubre ambos lados.
3. WASAPI Process Loopback es solo una hipótesis para investigar respecto del audio renderizado por el proceso; no está seleccionado, implementado ni validado y no demuestra por sí solo la captura de la pista saliente del intérprete.
4. Mantener canales/direcciones separados hasta después de transcribir. La atribución CLIENTE/INTÉRPRETE debe derivarse de la procedencia de cada canal, no de heurísticas sobre el texto.
5. La cola de transcripción debe ser acotada y no bloqueante. Ante backlog, presión de CPU/memoria o fallo, descartar fragmentos de transcripción antes que afectar el audio principal.
6. No habilitar captura real ni probar durante llamadas laborales. Las pruebas acústicas requieren entorno aislado y autorización específica posterior.

No es responsable declarar riesgo cero sin medición. La condición de aceptación será demostrar que la transcripción no introduce esperas ni modificaciones en la ruta original y medir latencia, jitter, cortes, CPU, memoria y recuperación ante fallos con transcripción apagada/encendida en entorno controlado.

## 5. Tareas pendientes, en orden

1. **Cerrar la auditoría de retirada de Live Caption:** inspeccionar referencias, archivos, Native Messaging/Windows UIA, manifiestos, scripts de instalación e inventarios. La candidata #110 ya no carga los scripts en el manifiesto, pero la línea estable aún los carga. Auditar expresamente el permiso `tabCapture` y conservarlo solo si existe un uso vigente, justificado y ajeno a Live Caption.
2. **Diseñar las dos fuentes aisladas:** identificar cómo obtener una copia del audio remoto recibido y otra de la voz del intérprete enviada sin sustituir, mutar, detener ni añadir espera a las pistas originales. Evaluar WASAPI Process Loopback solo como candidato para la dirección que realmente pueda cubrir. No elegir una fuente por conveniencia sin prueba de aislamiento.
3. **Diseñar el pipeline secundario:** fragmentación con marcas temporales, canales independientes, cola acotada, backpressure por descarte, llamadas asíncronas a Groq, timeout/cancelación y límites de recursos. La red/API nunca debe ser dependencia del audio de la llamada.
4. **Reconstruir transcripción fiel:** unir fragmentos sin duplicaciones, conservar timestamps y asignar hablante mediante el canal de origen. No inventar texto ni atribuir hablantes cuando falte evidencia.
5. **Probar aislamiento antes de activar:** pruebas sintéticas y de fallos, saturación, pérdida de red, timeout y backlog; medir recursos y métricas acústicas frente a una línea base. Ninguna prueba en llamada real se da por autorizada.
6. **Conservar la protección de llamada de #110:** la superficie `/call/` no se refresca, navega, reemplaza ni cierra; actualizaciones/hotload se difieren ante llamada activa, pendiente, finalización, ruta de llamada abierta o estado incierto. Mantener la exclusión mutua Transcripción-overlay/TAB y los controles separados de Earnings/Transcripción.
7. **Reconciliar housekeeping sin perder trabajo:** #105 y #106 conservan trabajo independiente; #108 y #109 están cerradas sin merge; #110 es la candidata actual de overlays. Comparar cualquier cambio único antes de cerrar o integrar otra PR. No tratar mergeability como aceptación.

## 6. Estado al cierre de esta retoma

**Persistido:** contexto de 674 líneas, estado observado del repositorio/PRs, límites reales de Groq, invariante de audio y tareas ordenadas.

**No ejecutado:** cambios de código, captura, procesamiento de audio, llamadas a la API de Groq con audio, pruebas acústicas, instalación/carga/recarga de Chrome, llamada real, merge, deploy o release.

**Siguiente acción de ingeniería:** diseñar y verificar una fuente de copia no bloqueante para cada dirección de audio, empezando por demostrar qué cubre realmente WASAPI Process Loopback y qué alternativa independiente existe para la voz saliente del intérprete. No conectar Groq al runtime antes de cerrar esa demostración.
