# Asistente guiado — 04-11-2026

Petición del usuario: sustituir la pantalla de controles simultáneos por un recorrido didáctico que explique qué hace cada operación, muestre su efecto antes de continuar y distinga configuración, cálculo, revisión y ejecución.

## Recorrido implementado

1. **Datos**: adquisición, unidades, intervalo, señal original y advertencias de procedencia/geometría. Elegir índice de revisión.
2. **Preparación**: intervalo → método de fondo → parámetros → vista original/fondo y señal corregida. Confirmación explícita después de una vista válida. Nuevo endpoint `prepare`, independiente del modelo de picos.
3. **Modelo de picos**: perfiles, parámetros, restricciones y curva inicial sin optimizar. Ayuda general y contextual por perfil. Confirmar modelo antes de la prueba.
4. **Ajuste de prueba**: pérdida, negativos, opciones avanzadas, ajuste individual/selección, componentes y residuos. Convergencia y revisión son estados separados. Adoptar semillas vuelve al modelo y exige nueva revisión.
5. **Mapa y resultados**: resumen de receta y alcance, guardar receta sin ejecutar, ejecutar nueva corrida, consultar/reanudar anterior y exportar. Seleccionar una corrida no sobrescribe el borrador; copiar su receta es explícito.

Navegación libre para inspección y regreso. Las acciones de avance dependen de la preparación/modelo vigentes y la revisión del ajuste. Una corrida anterior conserva la posibilidad de reanudarse con su receta guardada.

## Invalidación y trazabilidad

- Firma de preparación: adquisición + intervalo + fondo.
- Firma de modelo: firma de preparación + componentes/restricciones.
- Firma de prueba: adquisición + índice + configuración completa, incluyendo optimizador.
- Cambiar pérdida no invalida revisión del fondo; cambiar fondo invalida preparación, modelo y prueba. Cambiar índice requiere revisar su propio ajuste.
- El historial local contiene fecha, paso, índice, explicación y copia de receta de las últimas 100 acciones. Los estados de revisión del ajuste temporal no se restauran como si existieran resultados calculados.
- Al guardar, el manifiesto recibe `workflow` con los estados y el historial. La receta científica y los bloques siguen siendo los contratos existentes. Este registro describe revisiones del usuario; no certifica calidad científica ni es un log inmutable de auditoría.

## Ayuda

Descripciones de los cuatro métodos de fondo, ausencia de corrección, λ y grado; fórmulas/convenciones de los ocho perfiles según código fijado; límites/fijos/expresiones; pérdida, negativos, ruido, iteraciones y tolerancias; RMSE/R² y estados del optimizador. Referencia externa: documentación oficial de pybaselines enlazada desde preparación. PseudoVoigt usa la convención upstream α·G+(1−α)·L; Fano no presenta ampli como altura máxima.

## Verificación y límites

7 pruebas API pasan: incluyen los cinco casos de fondo (ninguno y cuatro métodos), equivalencia de preparación con baseline de preview, conservación de fuente, rechazo de rangos/parámetros inválidos y restauración de historial guardado. Regresión de firmas frontend verifica dependencia entre preparación/modelo/optimización.

El usuario decidió realizar la revisión visual. No declarar recorrido completo de escritorio probado. Se necesita reiniciar el motor Nexus para registrar `/prepare`. Se conservan nombres técnicos de perfiles y algunos controles existentes en inglés. No se han añadido procesamiento de cósmicos, normalización ni métodos manuales a este flujo.
