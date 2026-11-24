# PhD Nexus V3 — Master Architecture, Style & Development Guide (`MASTER.md`)

This document is the canonical reference for **PhD Nexus V3**. All developers and AI coding agents must read and follow this guide before adding features, modifying existing modules, or refactoring code to ensure **architectural, visual, and linguistic coherence** across the entire platform.

---

## 1. System Overview & Architecture

**PhD Nexus V3** is a hybrid cloud-and-desktop scientific research platform for spectroscopy (Raman, SERS Au & Graphene, hyperspectral 2D maps, peak deconvolution, and multivariate analysis) combined with laboratory management (Sample Logbooks, Tasks, Reports, Knowledge Base, and Group Administration).

```mermaid
flowchart LR
    subgraph Desktop_Frontend ["Frontend (Next.js 16 + React 19 + Tauri)"]
        Platform["Platform UI (Samples, Logbooks, Reports, Tasks)"]
        MapAnalyzer["Map Analyzer Workspace"]
        SV_UI["SPECTROview Guided Module"]
    end

    subgraph Cloud_Layer ["Cloud Layer (Supabase + Google Drive)"]
        Supabase["Supabase (Auth, RLS, Samples, Workspaces, Templates)"]
        GDrive["Google Drive / Docs Sync"]
    end

    subgraph Local_Engines ["Local Science Engines (127.0.0.1:8888)"]
        FastAPI["Python Science Engine (FastAPI :8888)"]
        SV_Worker["Isolated SPECTROview Worker (SPECTROview/.venv)"]
        Vault["Local Data Vault (Immutable .h5 & .spectroview/runs)"]
    end

    Platform <--> Supabase
    Platform <--> GDrive
    MapAnalyzer <--> Supabase
    MapAnalyzer <--> FastAPI
    SV_UI <--> FastAPI
    FastAPI <--> SV_Worker
    FastAPI <--> Vault
    SV_Worker <--> Vault
```

### Three-Tier Runtime
1. **Frontend (`src/`)**:
   - Built with **Next.js 16 (App Router)**, **React 19**, **TypeScript**, **Tailwind CSS**, and **Plotly.js (`react-plotly.js`)**.
   - Packaged as a native desktop application via **Tauri (`src-tauri/`)** when running locally (`isDesktop` in `src/lib/desktop.ts`).
2. **Primary Python Science Engine (`python-engine/`)**:
   - FastAPI server listening on `http://127.0.0.1:8888` (`SCIENCE_ENGINE_URL` in `src/lib/desktop.ts`).
   - Handles `.wip` / `.mat` / `.wdf` / `.h5` ingestion, heatmap slicing, pipeline preprocessing (`pipeline_engine.py`), classic RGI/RGI2 (`scripts/rgi_engine.py`, `scripts/rgi2_engine.py`), and acts as the HTTP gateway for SPECTROview (`spectroview_integration/router.py`).
3. **Isolated SPECTROview Scientific Worker (`SPECTROview/` + `python-engine/spectroview_integration/`)**:
   - Uses a dedicated Python 3.13 virtual environment (`SPECTROview/.venv`) pinning CEA-MetroCarac's `SPECTROview` (`v26.44.2`, commit `d40ec6278fe982a7efda6e4ab15646016995a2db`).
   - Invoked headlessly by `python-engine/spectroview_integration/bridge.py` via `python -m spectroview_integration <operation>` so `SPECTROview`'s heavy dependencies (`numpy>=2`, `scipy>=1.17`, `pybaselines`, `PySide6`) never pollute or conflict with the main Nexus Python environment.

---

## 2. Mandatory Coherence & Coding Standards

### 2.1 Language Policy: 100% English
- **All user-facing UI text** (buttons, tabs, step titles, form labels, status badges, tooltips, help drawers, toast notifications, and error alerts) **MUST be written in English**.
- **All code identifiers** (variables, functions, components, types, API payloads, database columns) and **code comments/docstrings** **MUST be written in English**.
- *Why*: The platform navigation (`Active Context`, `Standard`, `Graphene`, `Analytics`, `Pipeline`, `Deconvolution`, `Fitting (SV)`, `RGI Workspace`, `Compare`, `Vault Library`, etc.) is in English. Mixing Spanish and English inside panels breaks visual and professional consistency.

### 2.2 Layout & Viewport Sizing Rules (No Empty / Dark Gaps)
In `DesktopMapAnalyzer` (`src/features/map-analyzer/components/desktop-map-analyzer.tsx`), the main workspace container is a horizontal flex container with a dark background intended for raw WebGL/canvas contrast:
```tsx
<div className="flex-1 relative border-b border-slate-200 bg-slate-900 overflow-hidden flex shadow-inner">
```
Therefore, **every mode component rendered inside `DesktopMapAnalyzer` MUST**:
1. Include `w-full flex-1 h-full min-h-0` on its root container (e.g., `<div className="flex h-full w-full flex-1 min-h-0 flex-col bg-slate-50 text-slate-800">`).
2. **Never omit `w-full` or `flex-1` on the root element**, otherwise the flex child shrinks to its intrinsic content width and exposes a dark navy (`bg-slate-900`) void on the right side of the screen.
3. **Avoid arbitrary `max-w-[...]` wrappers** on main workspace views so scientific plots and tables expand naturally across widescreen monitors (`1280×800`, `1440×900`, `1920×1080`, and `2560×1440`).

### 2.3 Reactive In-Situ Previews (No Manual "Preview" Clicks)
- Interactive preprocessing and preparation steps (such as **Pipeline** and **SPECTROview Preparation / Baseline**) must execute **in situ automatically** whenever the user changes a parameter (spectral crop range, baseline method, $\log_{10}\lambda$, polynomial order, or spectrum index).
- **Implementation pattern**:
  - Use a debounced `useEffect` (`250ms–450ms`) paired with an `AbortController` to cancel superseded in-flight requests.
  - Keep the previous valid plot trace data mounted while `busy` is true (`uirevision` preserved) so the Plotly chart updates smoothly in place without unmounting or flashing white.
  - Display a subtle live status pill (`Updating baseline in situ…` / `In-situ preview up to date`) rather than forcing the user to click a manual "Preview" button after every input change.

### 2.4 Scientific Data Integrity & Immutability
1. **Never overwrite source HDF5 (`.h5`) acquisitions**:
   - Source `.h5` files in the Data Vault are opened strictly read-only (`h5py.File(path, 'r')`) and verified by `SHA-256` hash (`dataset.py`).
   - Derived pipelines create new child `.h5` files preserving `parent_file` provenance; `SPECTROview` runs persist versioned manifests and compressed `.npz` block checkpoints inside `{vault}/.spectroview/runs/{run_id}/`.
2. **Never fabricate spatial coordinates**:
   - Each spectrum is identified by its 0-based row index (`spectrum_index`).
   - Physical coordinates come only from `/spectrum/coordinates` or validated `wip_provenance.spatial_geometry.matrix_um`. Never infer `width = sqrt(N)` when explicit grid metadata is missing.
3. **Explicit dependency invalidation**:
   - In `SPECTROview`, changing the spectral crop or baseline invalidates preparation, peak model review, and test fit review (`preparationKey` $\rightarrow$ `modelKey` $\rightarrow$ `previewKey`).
   - Changing peak parameters invalidates the model and test fit review without invalidating baseline preparation.
   - Changing optimizer settings (`loss`, `max_ite`, `xtol`, `ftol`, `f_scale`, `coef_noise`) invalidates the test fit without invalidating preparation or peak model evaluation.

---

## 3. Repository Structure & Module Inventory

### 3.1 Frontend (`src/`)
- **`src/app/`**: Next.js App Router pages.
  - `(auth)/login`: Authentication and Google OAuth entry.
  - `(platform)/[groupId]/`: Group-scoped application routes (`dashboard`, `samples`, `logbook`, `map-analyzer`, `reports`, `tasks`, `knowledge`, `settings`, `admin`).
- **`src/features/map-analyzer/`**: Hyperspectral & Raman Map Analyzer suite.
  - `components/desktop-map-analyzer.tsx`: Top-level shell managing the collapsible `VaultLibrary` sidebar, active measurement context header, and mode switcher.
  - `components/vault-library.tsx` & `vault-explorer-modal.tsx`: Sample-grouped acquisition tree, search, measurement chips, and Supabase/local vault import.
  - `components/heatmap-canvas.tsx` & `spectrum-inspector.tsx`: **Standard** mode 2D spatial heatmap and interactive bottom spectrum inspector.
  - `components/graphene-canvas-grid.tsx` & `graphene-analytics-view.tsx`: **Graphene** & **Analytics** modes ($I_D/I_G$, $I_{2D}/I_G$, position/FWHM maps, correlation scatter plots, histograms).
  - `components/pipeline-editor.tsx`: **Pipeline** mode for sequential in-situ preprocessing (Crop, Despike, Baseline, Normalization) and template persistence.
  - `components/deconvolution-view.tsx` & `fitting-view.tsx`: Legacy single/map peak deconvolution and fitting workspaces.
  - `components/rgi-view.tsx` & `rgi2-view.tsx`: Classic RGI and RGI2 workspaces (kept for backward compatibility).
  - `components/comparison-view.tsx`: **Compare** mode for multi-file overlay and comparison sets.
  - `spectroview/`: **SPECTROview** guided module (see Section 4).
- **`src/features/samples/`**: Sample registry, nomenclature, characterization records, `.wip` ingestion metadata, and Google Drive reference synchronization.
- **`src/features/logbook/`**: Experimental logbooks, entries, and template cloning.
- **`src/features/admin/`**: Group & system administration panel.
- **`src/lib/`**: Shared utilities (`desktop.ts` for Tauri/engine detection, `supabase/` clients, `auth/roles.ts`).

### 3.2 Backend (`python-engine/` & `SPECTROview/`)
- **`python-engine/main.py`**: FastAPI application entrypoint (`127.0.0.1:8888`), CORS middleware, and endpoint registration.
- **`python-engine/pipeline_engine.py` & `processor.py`**: Spectral preprocessing and HDF5 data slicing.
- **`python-engine/vault_assets.py` & `wip_api.py`**: Local vault scanning, `.wip` project extraction, and spatial affine geometry parsing.
- **`python-engine/spectroview_integration/`**:
  - `router.py`: FastAPI router mounted at `/api/spectroview/v1` (`capabilities`, `inspect`, `prepare`, `preview`, `preview-selection`, `runs`, `create`, `start`, `status`, `cancel`, `map`, `spectrum`, `export`).
  - `bridge.py`: Subprocess bridge invoking `SPECTROview/.venv/Scripts/python.exe -m spectroview_integration`.
  - `dataset.py`: Read-only `NexusDataset` HDF5 reader with descending-axis reversal, SHA-256 verification, and WIP affine coordinate resolution.
  - `preparation.py`: Standalone crop + baseline evaluation (`arpls`, `airpls`, `asls`, `modpoly`, or `none`) via `eval_baseline_batch`.
  - `preview.py`: Single-spectrum and multi-spectrum (`1..32` indices) initial evaluation and Levenberg-Marquardt fitting.
  - `engine.py`: AST-validated parameter expressions, bounds checking, fixed-model evaluation, and vectorized `VBFengine` execution.
  - `runs.py`: Atomic JSON manifest and `.npz` block checkpoint manager with OS file locking (`msvcrt`/`fcntl`), cancellation, and block-boundary resume.
- **`SPECTROview/`**:
  - `upstream/`: Unmodified reference clone of `CEA-MetroCarac/SPECTROview` (`v26.44.2`). Ignored by outer Git.
  - `.venv/`: Isolated Python 3.13 environment running the upstream scientific solver.
  - `planning/` & `validation/`: Architectural plans (`PLAN.md`, `NEXT_STEPS.md`, `MEMORY.md`, `FEATURES.md`, `GUIDED_WORKFLOW.md`), lockfiles, and benchmark reports.

---

## 4. Inside the `SPECTROview` Module (`src/features/map-analyzer/spectroview/`)

The `SPECTROview` tab inside Map Analyzer implements a 5-step guided scientific workflow:

| Step | Component / File | Responsibility |
|---|---|---|
| **1. Data** | `workspace.tsx` | Displays `.h5` path, spectrum count, channel count, axis/intensity units, geometry/provenance warnings, and raw spectrum plot. |
| **2. Preparation** | `preparation-panel.tsx` | Configures spectral crop (`[min, max]`) and baseline (`none`, `arpls`, `airpls`, `asls`, `modpoly`). **Executes in situ automatically** via `/api/spectroview/v1/prepare` and plots Original + Baseline + Corrected signal. |
| **3. Peak Model** | `model-editor.tsx` & `model-operations.ts` | Manages peak components (`Lorentzian`, `Gaussian`, `PseudoVoigt`, `GaussianAsym`, `LorentzianAsym`, `Fano`, `DecaySingleExp`, `DecayBiExp`), bounds (`min`, `value`, `max`), fixed flags (`vary`), and inter-peak expressions (`P1_x0 + 20`), with live unoptimized curve preview (`mode: 'initial'`) and click-to-add peak on plot. |
| **4. Test Fit** | `workspace.tsx` & `selection-preview.tsx` | Configures optimizer loss (`linear`, `soft_l1`, `huber`), negative intensity weighting, noise threshold (`coef_noise`), `max_ite`, `xtol`, `ftol`, `f_scale`. Runs single-spectrum fit or compares up to 32 selected indices (`/preview-selection`). Allows adopting fitted values as model seeds (`preview-state.ts`). |
| **5. Map & Results** | `workspace.tsx` & `parameter-map.tsx` | Saves recipe or starts a full-map background worker (`/create`, `/start`), polls block progress (`/status`), supports stop/resume (`/cancel`, `/start`), visualizes spatial/index parameter maps and processing statuses (`/map`), overlays saved fits on clicked pixels (`/spectrum`), and exports CSV (`/export`). |

---

## 5. How to Modify Code & Verify Changes

Whenever you modify PhD Nexus V3 or SPECTROview:

1. **Check Language & Layout First**:
   - Ensure every new label, button, status, and error message is in **English**.
   - Ensure full-height/full-width flex containers (`flex-1 w-full h-full min-h-0`) are used in workspace views.
   - Ensure interactive parameters trigger debounced in-situ previews with `AbortController` cleanup.
2. **Run Frontend Verification Scripts**:
   ```powershell
   node scripts/test-spectroview-model.mjs
   node scripts/test-spectroview-preview.mjs
   node scripts/test-spectroview-workflow.mjs
   node scripts/test-workspace-display.mjs
   node scripts/test-canvas-grid.mjs
   ```
3. **Run TypeScript & ESLint Checks**:
   ```powershell
   npx eslint src/features/map-analyzer/spectroview
   ```
4. **Run Python Engine & SPECTROview Tests**:
   ```powershell
   SPECTROview/.venv/Scripts/python.exe python-engine/tests/test_spectroview_integration.py
   python python-engine/tests/test_spectroview_api.py
   ```
5. **Restart the Python Science Engine** whenever backend routes (`python-engine/`) are added or modified:
   ```powershell
   python python-engine/start.py
   ```

