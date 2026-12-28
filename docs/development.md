# Development guide

Commands assume the repository root and PowerShell. On Linux/macOS, replace `Copy-Item` with `cp`. The basic ways to run the app are in the [README](../README.md).

## Full stack with Docker

On Windows, use Docker Desktop with the WSL2 backend.

```powershell
Copy-Item .env.example .env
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

## Hybrid: Vite with hot reload against the Docker backend

```powershell
Copy-Item .env.example .env
docker compose up -d --build --wait api postgres minio
cd frontend
npm ci
npm run dev
```

Vite proxies `/api` to `http://localhost:8080` (change it with `VITE_API_PROXY_TARGET`; see [frontend/.env.example](../frontend/.env.example)). To run the API itself from your IDE instead, start only `postgres minio` and give the API the variables from `.env`: `DB_PASSWORD`, `JWT_SECRET_BASE64`, `MINIO_ACCESS_KEY` (= `MINIO_ROOT_USER`) and `MINIO_SECRET_KEY` (= `MINIO_ROOT_PASSWORD`); the other settings default to localhost (see `backend/src/main/resources/application.yml`).

## Rust/WASM brush with Vite

Without this build, Vite uses the Canvas 2D brush. To build the WASM brush (requires Rust/rustup and wasm-pack):

```powershell
rustup target add wasm32-unknown-unknown
cargo install wasm-pack --version 0.15.0 --locked
cd rust/ink-brush
wasm-pack build --release --target web --out-dir ../../frontend/public/wasm
```

Then refresh Vite. `frontend/public/wasm/` is generated and git-ignored.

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

Playwright runs at most two workers; see [CLAUDE.md](../CLAUDE.md) for the targeted runs per area.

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

## Health and degraded mode

| Endpoint | Meaning |
|---|---|
| `GET /api/health/liveness` | The API process is up. Used by the Docker healthcheck. |
| `GET /api/health/readiness` | `200` when PostgreSQL and object storage are reachable, `503` when either is down. Bounded: answers within a few seconds even if a dependency hangs. |
| `GET /api/health` | Overall status plus each component's status (`db`, `storage`, …), with no details. |

Health responses are Actuator JSON (`{"status":"UP", …}`), not error documents, and never include versions, hosts or credentials. No other Actuator endpoint is exposed.

**Degraded storage.** If MinIO is down at startup or later, the API still starts and stays live: readiness returns `503` with `storage` DOWN, file operations return `503` with code `STORAGE_UNAVAILABLE`, and everything else (login, project listing) keeps working. When MinIO comes back, readiness returns to `200` and the bucket is created if needed, with no API restart. Local drawing in the browser is never affected.

**Errors.** API errors use `application/problem+json` with `type`, `title`, `status`, `detail`, `instance`, a stable `code` and the `requestId`; validation errors add an `errors` list. Quote the `requestId` (also in the `X-Request-Id` response header and in every API log line) when reporting a problem.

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
| Tablet pressure does not work on Windows | For Wacom in Chrome or Edge, Windows Ink may need to be enabled in the tablet driver. |
