# Frente de trabajo — Signal Interpreter

El [núcleo operativo único](OBJETO-CANONICO.md) contiene propósito, gobierno, permisos, estado, aceptación, pendientes y mapa de consulta. Leerlo primero y adquirir sus fuentes obligatorias; este README no es otro estado.

- `antecedentes/`: corte íntegro histórico, no gobierno activo paralelo.
- `originales/`: mensajes disponibles con procedencia, secuencia y límites.
- `cronica/`: explicación de acciones, evidencia, límites y checkpoint.
- `evidencias/`: recibo de fuentes/migración y comprobaciones.
- [Prompt operativo único de Signal Interpreter](PROMPT-SIGNAL-INTERPRETER.md) · una instancia responsable; no hay prompts ni papeles paralelos.
- [Backlog provisional de retroalimentación de llamada · 2026-10-30](BACKLOG-RETROALIMENTACION-LLAMADA-20261030.md) · persistido en `main`; estados SI-FB-01–06 reconciliados y SI-REG-01–04 añadidas para las regresiones reportadas el 2026-11-10. Véase [crónica G14](cronica/C-SIGNAL-BACKLOG-REGRESIONES-20261110-G14.md).

Repositorio público: no cargar originales privados, secretos ni datos de llamadas. Código/artefactos operativos permanecen en sus rutas de distribución; sus referencias están en el núcleo. La ruta antigua remite aquí sin sostener estado.

- [Cronica de retoma G9 a G10 - 2026-11-06](cronica/C-SIGNAL-RETOMA-20261106-G10-95D9F8B5.md) y [recibo del export](evidencias/RECIBO-EXPORT-CHATGPT-SI-20261106-1517.json). El original se conserva byte-exacto solo en la copia local originales/ChatGPT-SI-20261106-1517.txt, excluida de Git; no se publica por contener detalles privados y telemetria relacionada con llamadas.
- [Crónica de retoma G10→G11 - 2026-11-07](cronica/C-SIGNAL-RETOMA-20261107-G11-6495BAA5.md) y [recibo saneado del export](evidencias/RECIBO-EXPORT-CHATGPT-SI-20261107-1105.json). El original fue leído y su SHA cotejado, pero no se copió al OCP ni se publicó; custodia privada pendiente.

- [PR #71 fusionada](https://github.com/SeryMente/signal-interpreter/pull/71) en `main` mediante merge commit `2546d967f15759c2eabac7b4026cc5b4f1cbd081`; la referencia 0.10.40 y su preparación de carpeta son un corte histórico, no la versión actual. Véase [crónica G11, sección 14](cronica/C-SIGNAL-RETOMA-20261107-G11-6495BAA5.md).

- [Crónica de retoma G11→G12 · 2026-11-07](cronica/C-SIGNAL-RETOMA-AUTOANSWER-20261107-G12.md) y [recibo saneado del export 13:50](evidencias/RECIBO-EXPORT-CHATGPT-SI-20261107-1350.json). El original se copió byte-exacto a `originales/ChatGPT-SI-20261107-1350.txt` en custodia local privada; SHA-256 origen/destino coincide (`CDF60CA3DEBDE34EC74CAB6769376C0514362C8910FCD003A0EE698D3D9C60FC`) y quedó excluido de Git. No se publicó ni se estableció respaldo remoto privado del original.
- [Crónica de corrección urgente de missed calls / Auto-Answer G13 · 2026-11-08](cronica/C-SIGNAL-MISSED-CALL-AUTOANSWER-20261108-G13-D8FB3E62.md): diagnóstico, cambio 0.10.41, pruebas sintéticas, paquete local y límites de aceptación.
- **Responsabilidad actual:** G14 ACTIVO, agente único, según `CONTROL-RESPONSABILIDAD.json`; FOL1 PREPARADA, NO ACTIVA; folio pendiente/no asignado.
- **Corte histórico 2026-11-11:** main declaraba 0.10.47 y PR #80/las ramas previas conservaban sus compuertas pendientes. Este dato ya no es la versión vigente; véase §13 del OCP para 0.10.48.
- **Backlog vigente:** SI-FB-01–SI-FB-06 y SI-REG-01–SI-REG-05. Véase [crónica de retoma G14 · 2026-11-10](cronica/C-SIGNAL-RETOMA-20261110-G14-CURRENT.md) para la salida literal, pruebas repetidas, CI observado, límites y checkpoint.

## Retoma vigente y tareas provisionales · G14 · 2026-11-12

- [Checkpoint actual G14 · 2026-11-12 · prueba previa del micrófono 0.10.48](cronica/C-SIGNAL-RETOMA-20261112-G14-CURRENT.md)
- [Recibo de custodia del export SI · 2026-11-12](evidencias/RECIBO-EXPORT-CHATGPT-SI-20261112-1125.json)
- [Tareas provisionales Groq dual: 12 tareas priorizadas con dependencias, acciones y criterios de salida](TAREAS-PROVISIONALES-GROQ-DUAL-G14.md)
- [Instrucciones recientes del operador, conservadas literalmente](originales/CHATGPT-SI-AUTORIZACIONES-RETOMA-20261110-G14.txt)
- [Prompt operativo único actualizado al estado G14](PROMPT-SIGNAL-INTERPRETER.md)
- [OCP único](OBJETO-CANONICO.md) · sección 13 es el estado operativo vigente y supersede las referencias antiguas de estado sin borrar historia.

PR #90 está fusionada en main en 0.10.48; la CI de su HEAD fue 4/4 SUCCESS. La prueba previa del micrófono está empaquetada y materializada localmente. Chrome, permiso físico, llamada real y aceptación E2E siguen pendientes. PR #84 es independiente y conserva sus compuertas Groq dual y benchmark acústico.

## Recuperación del frente Groq dual · 2026-11-10 · G14

- [Conversación recuperada, literal](originales/CHATGPT-SI-RECUPERADO-GROQ-20261110.txt)
- [Instrucciones verbatim y plan provisional reconciliado](INSTRUCCIONES-Y-PLAN-PROVISIONAL-GROQ-DIALOGO-20261110.md)
- [Crónica de recuperación y evidencia](cronica/C-SIGNAL-RECUPERACION-GROQ-20261110-G14.md)
- [Crónica de integración selectiva y CI · 2026-11-11](cronica/C-SIGNAL-GROQ-DUAL-PORT-20261111-G14.md)
- [PR #84 · implementación dual sobre main](https://github.com/SeryMente/signal-interpreter/pull/84) · draft, CI 3/3 PASS, aceptación Chrome/Groq pendiente.
- [SI-OP-03 · transcripción dual Groq](REGLAS-OPERATIVAS.md)
- [Backlog de retroalimentación y estado Groq dual](BACKLOG-RETROALIMENTACION-LLAMADA-20261030.md)

La conversación preservada es texto aportado por el operador, no una exportación nativa. El estado vigente y los límites se rigen por OBJETO-CANONICO.md.

- [Recibo de custodia de la exportación SI del 2026-11-11](evidencias/RECIBO-EXPORT-CHATGPT-SI-20261111-0913.json). El TXT completo está preservado únicamente en el checkout local de Fila 4, con SHA cotejado y exclusión Git; no se publica por tratarse de una exportación de conversación privada. La última salida visible literal se incorpora a la [crónica G14 actualizada](cronica/C-SIGNAL-RETOMA-20261111-G14-CURRENT.md) §11.2.

## Última retoma verificada · G14 · 2026-11-11 · 9301dade

- [OCP único, §12.8](OBJETO-CANONICO.md) · gobierno, base/head actual, estado CI y compuertas.
- [Crónica de retoma G14, §12](cronica/C-SIGNAL-RETOMA-20261111-G14-CURRENT.md) · evidencia, sincronización, cambios y límites.
- [Tareas provisionales Groq dual, §7](TAREAS-PROVISIONALES-GROQ-DUAL-G14.md) · backlog reconciliado.

PR #84 permanece OPEN/DRAFT/NOT MERGED; head `9301dade6cde46a181a7260397223d2d45ea0478`, base `5f80297e1b08bcca4736e549363f47187748df11`, 36 archivos; `observations/` fuera del diff. El CI de ese SHA no tenía ejecuciones/checks observables en el último read-back. No confundir validación local ni CI de otros SHA con aceptación. Chrome/Groq/ZDR/audio real y benchmark acústico siguen pendientes.

## Retoma más reciente · 2026-11-29 · 17:32

- [Crónica de retoma G15 · export 17:32](cronica/C-SIGNAL-RETOMA-20261129-1732-G15.md) y [recibo de custodia](evidencias/RECIBO-EXPORT-CHATGPT-SI-20261129-1732.json).
- [OCP único](OBJETO-CANONICO.md) · §24: estado de 0.10.53, revalidación de INC-006 y siguiente compuerta.

## Corte de cierre INC-006 · 2026-11-29

- [OCP §25](OBJETO-CANONICO.md) registra el intento de cierre autónomo, la rama #104 aún existente, las 119 referencias activas, el estado de acceso Vercel y el endpoint que continúa respondiendo `branch: main`.
