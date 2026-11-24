# Uso de la integración preliminar

En este equipo el entorno de SPECTROview ya está instalado en `.venv` dentro de esta carpeta. Nexus continúa con su Python original; no instalar el lock de SPECTROview en el entorno principal.

1. Reiniciar el motor Python habitual de Nexus para registrar el nuevo endpoint de preparación y recargar la interfaz.
2. En Map Analyzer, seleccionar la adquisición y abrir **SPECTROview**. El asistente empieza en **Datos** con la señal original.
3. **Preparación**: elegir intervalo y fondo, calcular **Previsualizar preparación**, comparar original/fondo/corregida y confirmar. El símbolo **ⓘ** explica la operación y los parámetros. No se necesita un modelo de picos válido para ver el fondo.
4. **Modelo de picos**: construir componentes, consultar la ayuda de cada perfil, revisar la curva inicial y confirmar. Cambiar el modelo exige revisar de nuevo su prueba.
5. **Ajuste de prueba**: elegir pérdida y pesos, ajustar uno o comparar hasta 32 índices, inspeccionar residuos y confirmar la revisión. Un estado `not_converged` exige revisar el ajuste; las opciones avanzadas incluyen iteraciones y tolerancias. Adoptar valores ajustados vuelve al paso de modelo.
6. **Mapa y resultados**: revisar la receta y el número de espectros; guardar sin ejecutar o aplicar una nueva corrida. Consultar/reanudar análisis anteriores usa su propia receta. Copiar una receta al asistente es una acción explícita.
7. Consultar mapa de parámetros/estados, inspeccionar puntos y exportar CSV. **Trazabilidad** muestra revisiones y recetas; el historial se conserva en el borrador y se incorpora al manifiesto al guardar.

La selección por índices del ajuste previo se conserva por adquisición en el navegador. Sus curvas son temporales; las corridas son persistentes. La revisión visual de un espectro no valida automáticamente todo el mapa. Cambiar intervalo/fondo invalida pasos dependientes; navegar hacia atrás está permitido sin modificar resultados guardados.

Los artefactos están en `{vault}/.spectroview/runs/{run_id}/`: manifiesto JSON, bloques NPZ sin pickle, lock y salida del worker. No son nuevos archivos HDF5 de adquisición. Guardar el vault completo para conservar análisis. Una sesión reabierta recupera sus corridas de esos manifiestos, independientemente del borrador local del navegador.

Si no aparece la pestaña, se está ejecutando una compilación anterior de la interfaz; reiniciar/recompilar Nexus por el procedimiento habitual. Si aparece un error de entorno, configurar `PHDNEXUS_SPECTROVIEW_PYTHON` con la ruta absoluta al Python aislado antes de iniciar el motor de Nexus.

## Reproducción en otro equipo Windows/Python 3.13

Desde la raíz del repositorio:

```powershell
python -m venv SPECTROview/.venv
SPECTROview/.venv/Scripts/python.exe -m pip install -r SPECTROview/validation/requirements-windows-py313.lock
SPECTROview/.venv/Scripts/python.exe -m pip check
SPECTROview/.venv/Scripts/python.exe python-engine/tests/test_spectroview_integration.py
python python-engine/tests/test_spectroview_api.py
SPECTROview/.venv/Scripts/python.exe SPECTROview/validation/benchmark.py
```

El lock fija el commit Git upstream y las versiones probadas. Es específico de Windows/Python 3.13; no representa aún un instalador portable. El test API usa FastAPI/httpx/h5py del entorno normal de Nexus y arranca el worker aislado. No necesita credenciales ni datos experimentales.

CLI de diagnóstico desde `python-engine/`:

```powershell
../SPECTROview/.venv/Scripts/python.exe -m spectroview_integration capabilities
```

## Autoría y licencia upstream

Motor: CEA-MetroCarac / SPECTROview, Van Hoan Le. Origen: https://github.com/CEA-MetroCarac/SPECTROview/tree/d40ec6278fe982a7efda6e4ab15646016995a2db. El paquete declara **GPL-3.0-or-later**. El código upstream instalado se conserva sin modificaciones; los adaptadores Nexus están separados. El clon de referencia conserva LICENSE y atribuciones. Antes de distribuir el producto integrado, completar la revisión de obligaciones de distribución descrita en el plan.
