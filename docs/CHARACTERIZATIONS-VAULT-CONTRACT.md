# Contrato de Caracterizaciones y Data Vault por Técnica

> **Propósito:** Documentar cómo se organizan, guardan y gestionan los archivos de cada técnica de caracterización en el Data Vault local y en Supabase, para evitar que cambios en una técnica (por ejemplo Raman/WIP) rompan o alteren el comportamiento de otras técnicas (como SEM, AFM, XRD, UV-Vis, etc.).

## 1. Principio fundamental: independencia por técnica

Cada técnica de caracterización tiene sus propios formatos de datos y se añade de forma independiente:

- **`.h5` / `.hdf5` es exclusivo de Raman y SERS.** Solo los espectros/mapas Raman y SERS se convierten o extraen a HDF5 para ser consumidos por el *Map Analyzer* y *SPECTROview*.
- **Ninguna otra técnica convierte archivos a `.h5`.** Técnicas como **SEM** (`.tif`, `.tiff`, `.png`, `.jpg`, `.bmp`, etc.), **AFM**, **XRD**, **UV-Vis**, **XPS**, **TEM** u otras técnicas personalizadas conservan siempre su **formato original** y su **nombre de archivo original**.
- **Los proyectos fuente `.wip` (WITec) son independientes** y nunca se borran, renombran ni gestionan como archivos de una caracterización individual; permanecen intactos en la biblioteca WITec (`WITec Projects/Projects/`).

---

## 2. Organización de carpetas en el Data Vault

Todas las técnicas comparten únicamente la jerarquía de carpetas del Vault definida en `python-engine/processor.py` (`_build_vault_subpath`):

```text
<Data Vault Root>/
  └── <LogbookName>/
      └── <SampleCode - SampleName>/
          └── <TECHNIQUE>/          # RAMAN, SERS, SEM, AFM, XRD, ...
              └── <Year>/
                  ├── ...           # Archivos según las reglas de cada técnica
```

---

## 3. Flujo por tipo de caracterización

### A. Raman y SERS (flujo HDF5)

Documentado en detalle en [`AUDITORIA-CICLO-DATOS.md`](../AUDITORIA-CICLO-DATOS.md).

1. **Ingesta:**
   - Archivos manuales (`.txt`, `.mat`, `.mrspectra`) → `/api/ingest` los convierte a `.h5` con metadatos embebidos.
   - Proyectos WITec (`.wip`) → el importador WIP extrae cada objeto seleccionado a `.h5` (y sus imágenes ópticas asociadas en `.png`), conservando el `.wip` original sin tocarlo.
2. **Nomenclatura y renombrado:**
   - Usan `python-engine/vault_naming.py` (`<Sample>_RAMAN_<parámetros>_SpotN.h5`).
   - Al guardar/editar en `prepareCharacterizationSave`, **solo los archivos `.h5` / `.hdf5`** pasan por `rename-prepare` / `rename-finish` para actualizar su nombre y atributos internos con `h5py`.
3. **Manifiesto (`data.asset_manifest`):**
   - Registra `kind` (`raman_hdf5`, `derived_hdf5`, `image`), ruta relativa portable, `sha256`, tamaño y rango espectral.

### B. Resto de técnicas (SEM, AFM, XRD, UV-Vis, personalizadas, etc.)

1. **Ingesta (`Save to Vault`):**
   - El modal (`src/features/samples/components/characterization-modal.tsx`) llama a `/api/ingest` con `is_generic: true`.
   - El motor ejecuta `copy_file_to_vault()` en `python-engine/processor.py`: copia el archivo **sin conversión** a `<Logbook>/<Sample>/<TECHNIQUE>/<Year>/<nombre_original>` (añadiendo sufijo `_1`, `_2` solo si ya existe otro archivo con el mismo nombre).
2. **Guardado del registro (`Save Record`):**
   - **No** deben pasar por `rename-prepare` ni por `h5py`.
   - Solo se resuelven sus rutas relativas respecto a la raíz del Vault (`/api/vault-assets/resolve`) y se describen sus metadatos básicos (`sha256`, tamaño, tipo de archivo) en `/api/vault-assets/describe` para guardarlos en `data.asset_manifest`.
   - El campo histórico `local_h5_paths` se reutiliza actualmente en frontend para guardar rutas relativas de archivos ingestados en el Vault (incluidos archivos genéricos como `.tif`). **Nunca debe asumirse que todas las rutas de `local_h5_paths` son archivos `.h5`.**
3. **Eliminación y recuperación:**
   - Al eliminar una caracterización, los archivos no referenciados por otros registros se mueven a `.phdnexus-recovery/<operation_id>/` (cuarentena recuperable), sin eliminar nada permanentemente.

---

## 4. Invariantes técnicas que NO deben romperse

1. **No bloquear formatos de otras técnicas en `vault_assets.py`:**
   - La restricción contra `.wip` existe únicamente para proteger proyectos fuente de WITec (`WITec Projects`), no para prohibir formatos válidos de caracterización como `.tif`/`.tiff` (SEM), `.csv`, `.txt`, `.pdf`, `.xlsx`, etc.
   - `bounded()` en `python-engine/vault_assets.py` debe impedir salir de la raíz del Vault, impedir archivos ocultos/internos (`.phdnexus-*`) e impedir gestionar archivos `.wip`, pero **no** rechazar archivos de caracterizaciones genéricas.
2. **Operaciones HDF5 estrictamente filtradas por extensión:**
   - `rename_prepare`, `workspace_metadata`, `audit` y cualquier llamada a `h5py.File(...)` deben aplicarse **únicamente** a archivos `.h5` / `.hdf5`.
   - En `src/features/samples/characterization-assets.ts` (`prepareCharacterizationSave`), `rename-prepare` solo debe invocarse sobre rutas que terminen en `.h5` / `.hdf5`.
3. **Separación de responsabilidades en `characterization-modal.tsx`:**
   - Los parámetros experimentales (ej. `HV`, `Curr` en SEM) y las condiciones de cada técnica son completamente independientes del formato de archivo y del flujo Raman/WIP.

---

## 5. Referencias de código

- Ingesta y copia genérica: `python-engine/main.py` (`/api/ingest`) y `python-engine/processor.py` (`copy_file_to_vault`, `_build_vault_subpath`).
- Gestión de activos del Vault: `python-engine/vault_assets.py` y `python-engine/vault_assets_api.py`.
- Guardado de caracterizaciones en frontend: `src/features/samples/components/characterization-modal.tsx`, `src/features/samples/characterization-assets.ts` y `src/features/samples/characterization-data.ts`.
- Especificación del ciclo Raman/WIP: `AUDITORIA-CICLO-DATOS.md`.
