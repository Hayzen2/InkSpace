# Inkspace — web illustration starter

A **browser-first, local-first digital drawing app** with an optional backend for accounts and cloud projects.
The default Docker build includes a small **Rust → WebAssembly raster brush**; TypeScript/Canvas 2D remains the fallback. Intended as a foundation for a Clip Studio Paint-inspired editor **without animation**, not an equivalent finished editor.

## Current functionality

- **Vue 3 + Vite + TypeScript + Pinia + Tailwind 4:** studio layout, responsive controls, editable document title, brush/eraser, color/size/opacity/stabilization, zoom, raster layers (add/delete/visibility/opacity), PNG export.
- **Wacom-style tablet input:** browser Pointer Events (`pressure`, coalesced samples when available); mouse input also works. Basic touch strokes are disabled to reduce palm interference. Test actual tablet/driver/browser compatibility.
- **Rust/WASM drawing path:** a stamp-based, pressure-dependent brush performs bounded patch-based RGBA compositing with basic procedural grain; built into the browser bundle by Docker. When unavailable, the app falls back to its Canvas 2D implementation. The studio footer shows the active engine: `Rust / WASM` or `Canvas 2D`.
- **Several open documents:** each tab keeps its own layers, undo steps, zoom and save status. Switching reads and decodes nothing, and all documents share one memory limit.
- **Project library:** search, sorting, rename, duplicate, export and permanent delete for the projects in this browser. It follows changes made in other tabs.
- **Local editing:** bounded undo/redo, IndexedDB local autosave/recovery, downloadable/editable `.inkproj` ZIP files, ZIP import. No account and no backend required.
- **Cloud UI is a labelled mock.** The *Mock cloud* dialog, demo sign-in and *Simulate upload* run entirely in the browser session ("Session preview only"); no account or project data is sent to a server. The dialog also shows whether the Inkspace server is reachable, which never means cloud saving is active.
- **Backend API (not yet used by the UI):** Java 25 (LTS) + Spring Boot 4.0.10 + Spring Security/JWT + PostgreSQL + S3-compatible MinIO. Register/login and project create/list/open/replace/delete endpoints exist and are tested; wiring them into the UI is planned (features F019 and F020 in [docs/tasks.md](docs/tasks.md)).
- **Backend foundation:** RFC 9457 error responses with a `code` and `requestId`, an `X-Request-Id` header on every response, validated configuration that fails fast, Flyway migrations, health probes, and a storage layer that keeps the API running while MinIO is down.
- **Infrastructure:** Docker Compose, Testcontainers integration tests, CI, and a versioned pre-commit check.

Architecture and flow diagrams are in [docs/](docs/README.md).

## Run it

Three ways, from the lightest to the full stack. Commands assume the repository root; on Windows use PowerShell, on Linux/macOS replace `Copy-Item` with `cp`.

### Frontend only (no backend)

Requires Node.js 22.

```powershell
cd frontend
npm ci
npm run dev
```

Open http://localhost:5173. Drawing, local saving, export and the mock cloud all work. The *Mock cloud* dialog reports "Inkspace server unavailable. Local work is unaffected." Without a built WASM asset, the footer shows `Canvas 2D`.

### Full stack with Docker (Windows / Linux / macOS)

Prerequisites: Docker Desktop with Docker Compose and internet access to pull/build dependencies; on Windows, the WSL2 backend is recommended.

```powershell
Copy-Item .env.example .env   # required: Compose refuses to start without these variables
docker compose up --build --wait
```

`--wait` returns once PostgreSQL, MinIO and the API report healthy. `.env.example` holds **local development** credentials; change them if you like.

| Service | Address |
|---|---|
| Drawing application (nginx, proxies `/api`) | http://localhost:5173 (override with `FRONTEND_PORT` in `.env`) |
| API health | http://localhost:8080/api/health |
| MinIO console | http://localhost:9001 (`MINIO_ROOT_USER` / `MINIO_ROOT_PASSWORD`) |
| PostgreSQL | localhost:5432 |

All ports are bound to `127.0.0.1` only. Docker compiles the Rust module with `wasm-pack`, builds the Vue app and serves it through nginx; the footer shows `Rust / WASM`. It is a **build-and-run** setup, not a hot-reloading container:

- **Rebuild after editing files:** `docker compose up --build --wait`
- **Stop:** `docker compose down` (data is kept in named volumes)
- **Reset all server data — destructive:** `docker compose down -v` deletes the PostgreSQL and MinIO volumes. Browser-local projects live in IndexedDB and are not affected.

### Hybrid: Vite with hot reload against the Docker backend

```powershell
Copy-Item .env.example .env
docker compose up -d --build --wait api postgres minio
cd frontend
npm ci
npm run dev
```

Vite proxies `/api` to `http://localhost:8080` (change it with `VITE_API_PROXY_TARGET`; see [frontend/.env.example](frontend/.env.example)). To run the API itself from your IDE instead, start only `postgres minio` and give the API the variables from `.env`: `DB_PASSWORD`, `JWT_SECRET_BASE64`, `MINIO_ACCESS_KEY` (= `MINIO_ROOT_USER`) and `MINIO_SECRET_KEY` (= `MINIO_ROOT_PASSWORD`); the other settings default to localhost (see `backend/src/main/resources/application.yml`).

To use the Rust/WASM brush with Vite (requires Rust/rustup and wasm-pack):

```powershell
rustup target add wasm32-unknown-unknown
cargo install wasm-pack --version 0.15.0 --locked
cd rust/ink-brush
wasm-pack build --release --target web --out-dir ../../frontend/public/wasm
```

Then refresh Vite. `frontend/public/wasm/` is generated and git-ignored.

## Health and degraded mode

| Endpoint | Meaning |
|---|---|
| `GET /api/health/liveness` | The API process is up. Used by the Docker healthcheck. |
| `GET /api/health/readiness` | `200` when PostgreSQL and object storage are reachable, `503` when either is down. Bounded: answers within a few seconds even if a dependency hangs. |
| `GET /api/health` | Overall status plus each component's status (`db`, `storage`, …), with no details. |

Health responses are Actuator JSON (`{"status":"UP", …}`), not error documents, and never include versions, hosts or credentials. No other Actuator endpoint is exposed.

**Degraded storage.** If MinIO is down at startup or later, the API still starts and stays live: readiness returns `503` with `storage` DOWN, file operations return `503` with code `STORAGE_UNAVAILABLE`, and everything else (login, project listing) keeps working. When MinIO comes back, readiness returns to `200` and the bucket is created if needed, with no API restart. Local drawing in the browser is never affected.

**Errors.** API errors use `application/problem+json` with `type`, `title`, `status`, `detail`, `instance`, a stable `code` and the `requestId`; validation errors add an `errors` list. Quote the `requestId` (also in the `X-Request-Id` response header and in every API log line) when reporting a problem.

## Try it

1. Open the drawing app and click **Start drawing**. The footer shows `Rust / WASM` when the WASM package loaded, otherwise `Canvas 2D`.
2. Draw with a Wacom, Huion, XP-Pen or a mouse. For Wacom on Windows in Chrome/Edge, Windows Ink may need to be enabled in the tablet driver.
3. Add a layer, change the color or brush size, and try **B** (brush), **E** (eraser), **Ctrl+Z** (undo), **Ctrl+Shift+Z** (redo).
4. Refresh to test local IndexedDB recovery, and export a native `.inkproj` as a separate backup (**Ctrl+S**).
5. Open **Studio menu → Mock cloud** to see the server status, sign in to the demo and **Simulate upload**. This is a session-only simulation: your drawing does not leave the browser.

Local autosave does **not** imply any cloud backup.

## Tests and checks

```powershell
# Frontend
cd frontend
npm ci
npm run lint
npm run format:check
npm run build
npm test                 # Vitest
npm run e2e              # Playwright, all browsers (builds first)

# Rust (requires the Rust toolchain)
cargo test --manifest-path rust/ink-brush/Cargo.toml

# Backend (requires Java 25 and Maven)
cd backend
mvn -B clean test        # unit tests only, no Docker needed
mvn -B clean verify      # unit + Testcontainers integration tests (PostgreSQL, MinIO): Docker required
```

Playwright runs at most two workers; see [CLAUDE.md](CLAUDE.md) for the targeted runs per area.

**Full-stack smoke test.** With the Docker stack running, point Playwright at it; this runs the opt-in `tests/stack` specs (server reachable, `Rust / WASM` footer):

```powershell
cd frontend
$env:PLAYWRIGHT_BASE_URL = 'http://127.0.0.1:5173'   # bash: PLAYWRIGHT_BASE_URL=http://127.0.0.1:5173 npx playwright …
npx playwright test tests/stack --project=chromium --workers=2
Remove-Item Env:PLAYWRIGHT_BASE_URL
```

CI runs the frontend checks, Playwright on chromium, the Rust tests and WASM build, and `mvn -B clean verify` on every push; the full-stack job runs on pushes to `main` and on manual dispatch.

**Git hooks (once per clone).** The pre-commit hook lints and format-checks the frontend whenever a commit stages files under `frontend/`. The commit-msg hook rejects commit messages that credit an AI assistant:

```powershell
git config core.hooksPath .githooks
```

## Troubleshooting

| Symptom | Fix |
|---|---|
| `required variable … is missing a value` / `Set POSTGRES_DB in .env` | Create `.env` from `.env.example`. |
| Port 5173, 8080, 5432, 9000 or 9001 already in use | Stop the other program, or for the app set `FRONTEND_PORT=5174` in `.env`. Docker Desktop can silently skip a binding that another process holds on the same address. |
| Playwright tests an old build | Run `npm run build` first, and stop any old `vite preview` still running on port 4173 (Playwright reuses it). |
| API exits with `Flyway … checksum mismatch` | An applied migration file was edited. Restore it and add a new `V<n>__…` migration instead (see `backend/src/main/resources/db/migration/README.md`). For throwaway local data only: `docker compose down -v` (**destructive**). |
| API exits at startup naming `app.jwt-secret-base64` or `app.storage…` | A required setting is missing or too weak: check `.env` (the JWT secret must decode to at least 32 bytes). |
| MinIO unhealthy | `docker compose logs minio`. The API keeps running in degraded mode; readiness recovers by itself once MinIO is healthy. |
| API unhealthy | `docker compose logs api`; check that PostgreSQL is healthy (`docker compose ps`). |
| *Mock cloud* says the server is unavailable | Expected in frontend-only mode. Otherwise check `curl http://localhost:8080/api/health/readiness`. |
| Footer shows `Canvas 2D` instead of `Rust / WASM` | The WASM package was not built or failed to load: rebuild the Docker frontend, or run the `wasm-pack build` command above for Vite. Drawing works either way. |

## Source layout

```text
frontend/
  src/
    app/                  Page shell, dialogs, opening and closing documents, project actions
    features/
      canvas-creation/    New canvas dialog, sizes and units; presets/ has the catalog and saved presets
      studio/             Workspace, document tabs, inspector panels, pointer input, shortcuts, tool settings
      library/            Project gallery, search and order, project information
      account/, cloud/    Demo sign-in and mock cloud dialog
    session/              The open documents: autosave, save order, open requests, closing; steps of project changes
    persistence/          Projects in IndexedDB and .inkproj archives
    services/             Service contracts, mock/ adapters (selected) and http/ adapters
    editor/               Drawing engine, independent of Vue
      document/           Project format and the state of the open document
      engine/             The engine's public class, its documents, stroke history, document conversion
      raster/             Pixel buffers, memory budget, layer images
      rendering/          Compositing, redraws, previews
      brush/              Canvas 2D brush and the Rust / WASM adapter
    shared/               Dropdown, modal, preferences, downloads
    styles/               Global and studio styles
  tests/                  Playwright specs and screenshots (opt-in: stack/, perf/, compat.spec.ts)
  public/wasm/            GENERATED by wasm-pack (not committed)
rust/ink-brush/           Rust brush and its tests
backend/src/main/java/dev/inkspace/api/
  auth/, project/         Accounts and projects
  storage/                Storage contract; storage/minio/ is the only MinIO code
  common/api/, config/, health/   Errors and request IDs, settings and security, readiness
compose.yaml              All services, bound to localhost
docs/                     Architecture and flow diagrams, feature backlog
specs/                    Feature specifications, plans and verification logs
.githooks/                Versioned pre-commit and commit-msg checks
```

Where to start:

| To change | Look in |
|---|---|
| How a canvas size or preset works | `features/canvas-creation/` |
| Which documents are open, and which one is shown | `session/workspace.ts` |
| When a project is saved or opened | `session/`, then `app/use-documents.ts` |
| What happens when a document is closed | `session/leave-document.ts`, `app/use-closing.ts` |
| What an `.inkproj` file contains, and how it is checked | `editor/document/drawing-document.ts`, `persistence/project-reader.ts` |
| How projects are kept in the browser | `persistence/project-database.ts`, `persistence/project-storage.ts` |
| How the library finds and orders projects | `features/library/library-view.ts`, `features/library/use-library.ts` |
| Renaming, duplicating or deleting a project | `app/use-project-actions.ts`, `session/project-change.ts` |
| Strokes, undo or layers | `editor/engine/drawing-engine.ts` |
| Pen, touch and zoom behaviour | `features/studio/canvas-input.ts` |

Unit tests are in a `__tests__` folder next to the code they check. Fakes and helpers are in `test-support`, and stored sample files in `fixtures`.

## Scope boundaries and security notes

- The Rust brush is a simple **CPU rasterizer**, not a watercolor simulation or a guarantee of faster performance than optimized TypeScript or GPU code. Patch readback (`getImageData`/`putImageData`) can be costly. Benchmark real hardware before expanding the WASM path.
- No PSD, masks, clipping, selections, tiled layer engine, sophisticated brush textures/tilt, full CSP compatibility, multiplayer, animation, real cloud saving in the UI, or cloud conflict resolution yet.
- Local persistence uses **IndexedDB** and keeps the latest revision of each project; older checkpoints are a future upgrade. Moving from an earlier version takes the projects over once. Close or reload older Inkspace tabs afterwards. An earlier version cannot show projects that were moved, so do not go back to one.
- Project files can have up to 64 MiB, and 100 MiB unpacked. Versions before this limit open at most 25 MiB. Clearing website data can delete local work: export backup files. Deleting a project in the library is permanent. There is no trash.
- Project layers are stored as PNG data URLs inside ZIP; memory/performance and file sizes are intentionally limited. Raster memory is counted against a budget of at most 1 GiB, lowered on devices that report less memory. The 1 GiB ceiling is a provisional choice, not a limit measured to be safe in every browser; calibrating it is planned (F029). Larger projects open only after a confirmation, and growing them is refused. The prototype keeps only 12 stroke-history entries and limits canvases to 4096px per dimension and 40 layers.
- The credentials and JWT secret in `.env.example` are **local examples**. Do not deploy publicly without replacing secrets, enabling HTTPS, adding robust project validation, rate limits/quotas, backup/version recovery and security monitoring.
- **MinIO image:** Compose uses the pinned **unofficial** `ghcr.io/intikhab49/minio-from-source:RELEASE.2025-10-15T17-29-55Z`, because MinIO's upstream Docker distribution changed in 2026. It is for **local development and tests only**; audit its provenance and license, or substitute a trusted S3-compatible service, before any other use. The integration tests use the same image.
- The existing JWT endpoints issue tokens that expire after 8 hours, with no refresh token. Server-side authorization uses project ownership checks.
- Docker build and runtime require external package/image downloads.
