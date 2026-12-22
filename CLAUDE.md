# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

PhD Nexus V3: a research platform for Raman/SERS spectroscopy plus lab management (samples, logbooks, tasks, reports). `MASTER.md` is the canonical architecture and style guide; read the relevant section before changing Map Analyzer or SPECTROview.

## Commands

```bash
npm run dev                       # Next.js on :3000 (web UI; also enables desktop features, see isDesktop below)
npm run tauri dev                 # Desktop shell; starts `npm run dev` itself
python python-engine/start.py     # Science engine on 127.0.0.1:8888 (uvicorn --reload)
npm run build
npm run typecheck
npm run lint                      # eslint src
npm run check                     # typecheck + lint
```

### Tests

There is no test framework. Every test is a standalone script, run from the repo root; running a single test means running its file:

```bash
node scripts/test-sample-index.mjs
python python-engine/tests/test_vault_assets.py
python python-engine/tests/test_wip_library.py LibraryTests.test_move_verify_duplicate_and_locate   # one unittest case
```

- Groups: `npm run test:loading`, `test:samples`, `test:desktop`, `test:raman-drive`, `test:google`. Several scripts (`test-spectroview-*`, `test-workspace-*`, `test-canvas-grid`, `test-wip-*`, `test-telegram-security`...) belong to no group and must be run directly.
- The Node tests transpile TypeScript sources and run them in a `vm` context with stubs, sometimes extracting code from a source file by text. Renaming, moving or adding imports to a function can break its test without any behavior change.
- WIP tests that need a private `.wip` fixture look in `Reference/*.wip` (or `WIP_TEST_FILE` for `test_wip_import.py`) and skip when it is absent.
- `test_spectroview_integration.py` must run under the isolated interpreter: `SPECTROview/.venv/Scripts/python.exe python-engine/tests/test_spectroview_integration.py`. `test_spectroview_api.py` runs under the normal Python but still launches that worker. Create the venv with Python 3.13 following `SPECTROview/SETUP.md`, or point `PHDNEXUS_SPECTROVIEW_PYTHON` at one.

### Things that look usable but are not

- `npm run db:*`: the `scripts/db-*.js` files do not exist.
- `scripts/gen-types.ps1` points at an old project and path. Generated DB types live in `src/types/supabase.ts`.
- `tauri build`: `tauri.conf.json` expects a static export in `out/`, but `next build` does not produce one (the app needs a server). The desktop app is only run in dev mode.
- Port 8765 in `python-engine/README.md` and docstrings is outdated; the engine uses 8888.

## Architecture

Three runtimes cooperate:

1. **Next.js 16 App Router (`src/`)**, deployed on Vercel and also loaded by the Tauri shell. Talks to Supabase from the server and, on desktop, directly from the browser to the Python engine.
2. **Python science engine (`python-engine/`)**, FastAPI, always local. The client side is `src/lib/desktop.ts` (`SCIENCE_ENGINE_URL`) plus feature clients such as `spectroview/client.ts` and `samples/wip-client.ts`. Most endpoints are in `main.py`; WIP, vault assets and SPECTROview have their own routers.
3. **Isolated SPECTROview worker**, a separate Python 3.13 venv invoked as a subprocess by `python-engine/spectroview_integration/bridge.py`. Never install its dependencies in the main Python environment.

Supabase stores metadata, relationships and settings. Spectral data stays in the local **Data Vault** (a user-selected folder) and is never uploaded to Supabase.

`isDesktop` is true in Tauri *and* on any localhost page, and always false during server rendering, so it cannot be used for server-side decisions.

### Web vs desktop

Both run the same `src/` code against the same Supabase project (`rufjebyqbdpdgnofuzaq`).

- **Web**: pushing to `main` deploys to production on Vercel (phd-nexusv3.vercel.app). No science engine or vault access; Map Analyzer is hidden from the sidebar.
- **Desktop**: Tauri opens `localhost:3000`, so it needs the local Next server, plus the Python engine started separately. It adds Map Analyzer, vault import, native file dialogs and native Google Drive OAuth (`src-tauri/src/google_drive.rs`, tokens kept in the OS credential store). A Vercel deploy does not update it; pull the code and restart instead.

### Not part of the application

`scratch/` (one-off scripts; `scratch/SPECTROview` is an upstream clone recorded as an unconfigured gitlink), `Referencia, codigos/`, `Nueva carpeta/`, `_archive/`, `backups/`, `.gemini/`, `.agent/`, and the root `ts-err*.txt` / `strict-errors.txt` dumps. Do not use them as a reference for current behavior. The exception is `scratch/test_vault/`, which the WIP tests use as their temp root.

### Frontend conventions

- Routes under `src/app/(platform)/[groupId]/` are thin server pages that fetch in parallel and render components from `src/features/<module>/`. Each feature owns its `actions.ts` (server actions), `components/` and types.
- Everything is scoped to a group. `src/proxy.ts` (Next 16's middleware) handles the session; `[groupId]/layout.tsx` requires an active membership. Authorization ultimately depends on Supabase RLS, so new tables and RPCs need policies that check `group_members.status = 'active'`.
- On the server, use `createClient`/`getUser` from `src/lib/supabase/server.ts` and the helpers in `queries.ts` and `auth/roles.ts`. They are wrapped in React `cache()` to deduplicate per request; do not share this data across requests.
- Roles: a manager is `supervisor`, `labmanager`, `owner`, the group creator or a system admin. Use `getGroupAccess()` (`src/lib/auth/roles.ts`) instead of comparing role names; the database applies the same rule through `private.active_group_ids()` and `private.managed_group_ids()` (`db/changes/roles_permissions.sql`), which new policies should use. Only the owner and system admins change supervisors and lab managers (`canAppointManagers`, `private.owned_group_ids()`). Test: `node scripts/test-roles.mjs`.
- Module visibility per role is defined in `src/lib/auth/module-permissions.ts` and enforced by `requireModule()` in each page. It controls navigation, not data access.
- Sample create/update/delete do not use server actions from the UI: client helper (`mutate-samples.ts`, `update-sample.ts`) → `/api/samples/*` → `features/samples/server/*` → Supabase. Create and delete call the `*_safe` RPCs, with a client-generated `requestId` for idempotent creation. Results are only reported as successful once confirmed by the returned ids.

### Data Vault invariants

Full contracts: `docs/CHARACTERIZATIONS-VAULT-CONTRACT.md` and `AUDITORIA-CICLO-DATOS.md`.

- HDF5 is only for Raman and SERS. Every other technique (SEM, AFM, XRD...) keeps its original format and filename. Despite its name, `local_h5_paths` can contain non-HDF5 files: check the extension before any `h5py` or `rename-prepare` call.
- Never modify source `.h5` acquisitions; derived pipelines write new child files with `parent_file` provenance. Never rename or delete `.wip` projects as part of a characterization.
- Deletion moves unreferenced files to `.phdnexus-recovery/`, it does not erase them.
- Paths are stored relative to a logical root so the vault works across computers. File identity and metadata live in the versioned `data.asset_manifest`; filenames are only a fallback.
- Never infer map geometry (e.g. `sqrt(N)`) as scientific metadata; a display-only estimate must be labelled as such.

### Database

SQL is written by hand and applied to Supabase separately. `db/migrations/` holds the older numbered files; recent changes go in `db/changes/<name>.sql`, usually with matching files in `db/rollback/` and `db/tests/` (transactional tests that end in ROLLBACK). `db/README.md` describes an earlier schema.

## Working method

1. Read the feature's code and its contract doc first; find the root cause before changing anything.
2. Keep changes small and do not mix refactors with behavior changes. Add new code in focused modules instead of growing `rgi-view.tsx`, `rgi2-view.tsx`, `comparison-view.tsx`, `characterization-modal.tsx` or `main.py`.
3. Run `npm run check` plus the test scripts for the affected area. The scripts are independent, so they can run in parallel. Set `PYTHONDONTWRITEBYTECODE=1` for Python: some `.pyc` files are tracked.
4. Report failures and skipped checks as they are. Do not commit, push (`main` deploys to production), or change Supabase unless the user asks.

### Security and correctness rules

- Never store secrets in a table that users can read broadly, and never send them to the client. RLS filters rows, not columns.
- Policies need `TO authenticated` and an active membership; pending members must not read group data.
- An RLS-blocked UPDATE or DELETE returns no error and zero rows. Add `.select()` and check the result before reporting success.
- `python-engine/local_access.py` restricts every engine route to the local app; do not widen it or the CORS list. Resolve client paths with `vault_path()` in `main.py`, or `bounded()`/`portable()` from `vault_assets.py`, never by joining strings. `test_local_access.py` covers both.
- Scientific steps must fail visibly: never replace a failed baseline or fit with zeros, or record a step that did not run. Convert spectra to float before processing.
- Validate numerical changes against synthetic data with known values (height, area, FWHM). State whether an amplitude is a height or an area.

## Project rules

- The user writes in Spanish. Reply in Spanish, but everything implemented must be in English: UI text, error messages, AI prompts, identifiers, comments, commit messages, SQL and new docs. Never copy Spanish wording from a request into the code. Many docs and existing strings are still in Spanish; translate the ones in the code you touch.
- Views rendered inside `DesktopMapAnalyzer` need `w-full flex-1 h-full min-h-0` on their root element, otherwise the dark container shows through. Avoid `max-w-*` wrappers there.
- Parameter changes in processing views update previews automatically: debounced effect (250–450 ms) with an `AbortController`, keeping the previous plot mounted while loading. No manual "Preview" buttons.
- In SPECTROview, preparation → peak model → test fit are dependent steps; changing one must invalidate the later ones (`preparationKey` → `modelKey` → `previewKey`).
- `.env` is tracked in git on purpose and encrypted with dotenvx. Never write plaintext values into it; local plaintext values go in `.env.local`. `.env.keys` must stay untracked.
- Both git remotes (`origin` and `v3`) point to pHD-NexusV3. The warning in `.agent/workflows/git_push.md` about `origin` being V2 is outdated.
