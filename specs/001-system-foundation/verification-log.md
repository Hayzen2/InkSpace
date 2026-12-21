# F001 — System Foundation: Verification Log

This log records commands that were actually run, with their real results. A result counts as evidence only for the tree state named in its section.

Environment:

| Item | Value |
|---|---|
| OS | Windows 11 Home (10.0.26300), Git Bash and PowerShell 5.1 |
| Node / npm | 22.23.4 |
| Java / Maven | 21.0.7 / 3.9.11 |
| Cargo (host) | 1.100.1, target `x86_64-pc-windows-msvc` only |
| Docker / Compose | Docker 29.8.2 (Docker Desktop), Compose v5.6.0 |
| wasm-pack | not installed on the host |

Environment notes:

- **No MSVC linker on the host.** `cargo test` on the host fails before compiling the crate: from Git Bash, the coreutils `link` shadows `link.exe` (`link: extra operand …`); from PowerShell, `linker 'link.exe' not found`. This is a machine limitation, not a repository failure. Rust checks therefore run in the official `rust:1-bookworm` image, the same base the frontend Dockerfile uses for the WASM build:
  `docker run --rm -v "<repo>/rust/ink-brush:/src:ro" -e CARGO_TARGET_DIR=/tmp/t -w /src rust:1-bookworm cargo test`
- **Port 5173 on `[::1]` is held by an unrelated Vite dev server** from another project on this machine. It was left running. Compose binds `127.0.0.1:5173`, so all stack checks use `http://127.0.0.1:5173` explicitly, never `localhost`.
- No `.env` exists in the working tree. Compose verification uses `--env-file .env.example` with the dedicated project name `inkspace-verify` (plan §9), so no developer volume is touched and no `.env` file is created.

---

## T01 — Baseline (before any F001 change)

Tree: `63ced06` (clean), 2026-12-20.

| Check | Command | Result |
|---|---|---|
| Install | `cd frontend && npm ci --no-audit --no-fund` | **pass** — 218 packages; one deprecation warning (`lucide-vue-next@0.468.0`) |
| Type check + build | `npm run build` | **pass** — `vue-tsc --noEmit` clean, Vite build in 0.9 s |
| Vitest | `npm test` | **pass** — 2 files, 5 tests |
| ESLint | `npm run lint` (`eslint src`) | **pass** — no findings (tests and config files are not linted yet) |
| Prettier | `npx prettier --check src tests` (defaults, no config) | **fail (expected)** — `Code style issues found in 36 files.` No Prettier config exists yet; this is the pre-existing state described in spec §4.7 |
| Playwright | `npx playwright test --project=chromium --workers=2` (no server on 4173 beforehand) | **pass** — 37 passed (44.8 s) |
| Rust (host) | `cargo test --manifest-path rust/ink-brush/Cargo.toml` | **fail (environment)** — no MSVC linker, see the environment notes |
| Rust (container) | `docker run … rust:1-bookworm cargo test` | **pass** — `test result: ok. 3 passed; 0 failed` (+ 0 doc tests) |
| Backend | `cd backend && mvn -B clean test` | **pass** — 2 tests, 0 failures, `BUILD SUCCESS` |
| Stack | `docker compose -p inkspace-verify --env-file .env.example up --build --wait` | see below |

Stack baseline (`63ced06`, `docker compose -p inkspace-verify --env-file .env.example up --build --wait --wait-timeout 600`):

- **pass**: exit 0. `postgres` and `minio` healthy; `api` and `frontend` running (they have no healthcheck, so `--wait` only waits for them to start).
- **pass**: the MinIO image ships `curl`, `wget` and `mc` (`ls /usr/bin`), so its existing `curl` healthcheck works. The Temurin API image ships `curl` (`/usr/bin/curl`).
- **pass**: API log shows `Successfully applied 1 migration to schema "public", now at version v1`, then `Started InkspaceApplication in 24.829 seconds`. `flyway_schema_history`: version 1, success `t`. Bucket `inkspace-projects/` exists (`mc ls`).
- **pass**: `curl http://127.0.0.1:8080/api/health` returned `{"status":"ok","service":"inkspace-api"}` with 200. `/api/health/readiness` returned 401 (it does not exist yet and is not public).
- **environment conflict**: `http://127.0.0.1:5173` was refused from the host. `docker inspect` shows the requested binding `127.0.0.1:5173` but an empty actual binding (`"80/tcp":[]`), because the unrelated Vite server already holds port 5173. Docker Desktop did not report an error. Inside the container, nginx served `/` (200), proxied `/api/health` to the API (`{"status":"ok",…}`) and served `/wasm/ink_brush_bg.wasm` (200), so the image itself works. Follow-up: T13 makes the host port configurable (`FRONTEND_PORT`, default 5173), and later stack checks use a free port.
- Cleanup: `docker compose -p inkspace-verify --env-file .env.example down -v`.

---

## T13 — Compose and proxy hardening

Working tree after T13 (uncommitted; the user asked for no commits in this run).

| Check | Command | Result |
|---|---|---|
| AC-02, no `.env` | `docker compose config` | **pass** — exit 1: `required variable POSTGRES_PASSWORD is missing a value: Set POSTGRES_PASSWORD in .env (copy .env.example)` (plus the other required variables) |
| AC-02, one variable removed | `docker compose --env-file <.env.example without JWT_SECRET_BASE64> config`, then `… up -d frontend` | **pass** — exit 1 naming `JWT_SECRET_BASE64`; `up` also refused, and `docker ps -a` shows no `inkspace-verify` container |
| Config with `.env` | `docker compose --env-file .env.example config` | **pass** — exit 0; `api.depends_on` = `postgres: condition: service_healthy` only; `frontend` has no `depends_on` |
| MinIO / API image tools | `ls /usr/bin` in MinIO, `command -v curl` in the API image (T01) | `curl` present in both, so the existing MinIO healthcheck and the new API liveness healthcheck use `curl` unchanged |
| Frontend alone (FR-DX-07) | `FRONTEND_PORT=5174 docker compose -p inkspace-verify --env-file .env.example up -d --build --wait frontend` | **pass** — only `frontend` started; `GET /` 200; `GET /api/health/readiness` `HTTP/1.1 502 Bad Gateway`; `/wasm/ink_brush_bg.wasm` 200 |

## T14 — Compose stack verification

Command: `scratchpad/t14.sh` (project `inkspace-verify`, `--env-file .env.example`, `FRONTEND_PORT=5174` because the host's 5173 is taken, see the environment notes). All URLs use `127.0.0.1`.

| Scenario | Observed | AC |
|---|---|---|
| Degraded start: `up -d --build --wait postgres api` | exit 0; `api` healthy without `minio`; liveness 200; readiness **503** `{"components":{"db":{"status":"UP"},"readinessState":{"status":"UP"},"storage":{"status":"DOWN"}},"status":"DOWN"}`; register 200; login 200; project upload **503** `STORAGE_UNAVAILABLE` (problem details, generic detail) | AC-29 **pass** |
| Recovery: `up -d --wait minio` | readiness 200 after 4 s; project upload **201**; `api` `StartedAt` unchanged (`2026-12-20T12:13:43.717Z`), so no restart | AC-29 **pass** |
| Healthy stack: `up --build --wait` | exit 0; `postgres`, `minio`, `api` healthy, `frontend` up; readiness direct 200 and through nginx 200; `/` 200; WASM asset 200 | AC-01 **pass** |
| `restart` | project listed; download 200, bytes equal to the upload | AC-11 **pass** |
| `down` then `up -d --wait` | project listed; download 200, bytes equal | AC-11 **pass** |
| `up -d --build --wait` | project listed; download 200, bytes equal | AC-11 **pass** |
| Flyway against the volume | `flyway_schema_history`: one row `1|1|t|2026-12-20 12:13:49` (the first start); the current container logs `Schema "public" is up to date. No migration necessary.` | AC-04, AC-05 **pass** |
| Runtime outage: `stop minio` | readiness 503 in 121 ms with `storage` DOWN, `db` UP; download 503 `STORAGE_UNAVAILABLE`; liveness 200; container still `healthy` | AC-10 **pass** |
| `start minio` | readiness 200 after 2 s; download 200; no API restart | AC-10 **pass** |
| Exclusion: readiness DOWN direct | `HTTP/1.1 503`, `Content-Type: application/vnd.spring-boot.actuator.v3+json` (Actuator JSON, not problem details) | AC-30 **pass** |
| Exclusion: `api` stopped | through nginx `HTTP/1.1 502 Bad Gateway`, `Content-Type: text/html`; static `/` still 200 | AC-30, E-07 **pass** |
| Network path | browser → nginx → api (readiness via 5174), api → postgres (Flyway, data), api → minio (upload/download) | AC-16 (network level), FR-DX-06 **pass** |

Cleanup: `docker compose -p inkspace-verify --env-file .env.example down -v`.

## Backend automated suites (T05–T12)

`cd backend && mvn -B clean verify` (Docker running): **BUILD SUCCESS** — Surefire 71 tests, 0 failures; Failsafe 27 integration tests, 0 failures (`DatabaseMigrationIT` 6, `ObjectStorageIT` 5, `StorageStartupOutageIT` 1, `HealthIT` 6, `ExistingApiRegressionIT` 9). Re-run for the final tree in T23.

## Frontend tasks (T15–T19)

| Task | Command | Result |
|---|---|---|
| T15 client | `npx vitest run src/lib/api` | 18 passed (19 after T17 added the error-body test) |
| T16 contracts/adapters | `npx vitest run`; `VITE_CLOUD_ADAPTER=foo npm run build`; `=http` | 37 passed; both builds exit 1 with `VITE_CLOUD_ADAPTER must be one of: mock (got "…")`; mock build exit 0 |
| T17 health + cloud prototype | `npx vitest run` | 57 passed (7 files); the only `fetch(` outside `lib/api/client.ts` is the WASM `HEAD` probe |
| T18 dialog status line | Browser check against `vite preview` with stubbed readiness | 4 states × light/dark × 390/1440 px: dialog height constant (289 px); copy as designed |
| T18 regression | `npx playwright test tests/studio.spec.ts tests/stability.spec.ts tests/visual.spec.ts --project=chromium --workers=2` | first run 15/16: `library and mock account states` failed on its `afterEach` guard (the new readiness request got a 502 from the backend-less preview proxy — an intended request, not an app error). Fixed by stubbing readiness with an Actuator `UP` fixture in that test and asserting the status text; guard unchanged. Re-run 16/16, no baseline changed |
| T19 foundation spec | `npx playwright test tests/foundation.spec.ts --project=chromium --workers=2` | 10/10 |
| T19 mutation check | removed the invisible sizer spans, rebuilt, ran the stability tests | 4/4 failed (bounding box changed); restored |
| T19 related, all browsers | `npx playwright test tests/foundation.spec.ts tests/studio.spec.ts --workers=2` | 45/45 |
| T19 full chromium | `npx playwright test --project=chromium --workers=2` | 47/47 (baseline 37 + 10) |

## T20 — Rust/WASM build and fallback

`wasm-pack` is not installed on this machine, and host `cargo` cannot link (no MSVC `link.exe`), so both ran in Docker:

| Check | Command | Result |
|---|---|---|
| Rust tests | `docker run --rm -v <repo>/rust/ink-brush:/src:ro -e CARGO_TARGET_DIR=/tmp/t -w /src rust:1-bookworm cargo test` | 3 passed (doc-tests 0) |
| WASM build | `docker build -f frontend/Dockerfile --target wasm .` (wasm-pack 0.15.0, `--release --target web`), output copied to `frontend/public/wasm` | `ink_brush.js`, `ink_brush_bg.wasm` (18 667 B), `.d.ts`, `package.json` |
| Git-ignore | `git check-ignore -v frontend/public/wasm/x.wasm`; `git status --short frontend/public` | `.gitignore:22:frontend/public/wasm/`; nothing listed |
| WASM in preview | `npm run build`, `vite preview`, start drawing | footer `… · Rust / WASM`; a stroke draws |
| Fallback | `rm -rf frontend/public/wasm`, `npm run build`, preview | footer `… · Canvas 2D`; a stroke draws |

The stack-side `Rust / WASM` label is checked by `tests/stack/smoke.spec.ts` in T23.

## T21 — Pre-commit hook

Tested in a throwaway clone in the session scratchpad (the user asked for no commits in this repository), with `core.hooksPath .githooks` and `frontend/node_modules` linked to the real install:

| Case | Result |
|---|---|
| Staged file with an ESLint error | commit rejected (`no-unused-vars`), HEAD unchanged — AC-24 **pass** |
| Same file fixed | commit succeeds |
| Commit with no `frontend/` path | checks skipped, commit in 200 ms — AC-24 **pass** |
| Staged file with a Prettier violation | commit rejected, HEAD unchanged |

`--no-verify` was never used. The clone was removed afterwards.

## T23 — Clean-environment verification (2026-12-20/21)

**Tree.** No commit exists yet (the user asked for no commits), so instead of a clone the commit-equivalent tree was exported into an empty folder: every tracked file plus every new non-ignored file, minus deleted files (`git ls-files --cached --others --exclude-standard`, 207 files). No `.env`, `node_modules`, `target/`, `dist` or `public/wasm`. A stray untracked `rust/ink-brush/Cargo.lock` (created by the T01 host `cargo` attempt) was removed first. Everything below ran in that folder, following the README.

| Check | Result |
|---|---|
| `npm ci`, `npm run lint`, `npm run format:check`, `npm run build` | all exit 0 |
| `npm test` (Vitest) | 57 passed (7 files) |
| `cargo test` (Docker, `rust:1-bookworm`, container-local copy) | 3 passed |
| `mvn -B clean verify` (Docker running) | BUILD SUCCESS — Surefire 71/71, Failsafe 27/27 |
| `mvn -B clean test` with Docker Desktop stopped | BUILD SUCCESS — 71/71 (unit tests need no Docker) |
| `mvn -B clean verify` with Docker Desktop stopped | exit 1: "Could not find a valid Docker environment", integration tests error (no silent skip) |
| Full stack: `Copy-Item .env.example .env` (+ `FRONTEND_PORT=5174`), `docker compose up --build --wait` | exit 0; postgres, minio, api healthy; frontend up; readiness through nginx 200; `/api/health` lists component statuses only; app 200; WASM asset 200 — AC-01 **pass** |
| **Merge gate (AC-32):** `PLAYWRIGHT_BASE_URL=http://127.0.0.1:5174 npx playwright test tests/stack --project=chromium --workers=2` | 1/1 passed (dialog "reachable", footer `Rust / WASM`) — **pass** |
| Persistence: upload via API, then `restart`, `down` + `up --wait`, `up --build --wait` | project listed and downloaded bytes identical after each step — AC-11 **pass** |
| Degraded start: `down`, `up -d --wait postgres api frontend` (no MinIO) | api healthy; liveness 200; readiness 503 in 30 ms (`storage` DOWN, `db` UP); login and list 200; download 503 `STORAGE_UNAVAILABLE` with `requestId` |
| Recovery: `up -d --wait minio` | readiness 200 after ~1 s; download 200; API container not restarted — AC-29 **pass** |
| `frontend` container alone | app 200; `/api/health/readiness` 502 `text/html`; browser: footer `Rust / WASM`, dialog "Inkspace server unavailable. Local work is unaffected.", no page errors |
| Hybrid: `docker compose up -d --build --wait api postgres minio` + `npm run dev` | dev proxy readiness 200; browser: dialog "reachable … still simulated", footer `Canvas 2D` (no local WASM build, as documented) |
| Frontend only: backend stopped, `npm run dev` | dev proxy readiness 502; browser: dialog "unavailable", no page errors — AC-19 **pass** |
| Cleanup | `docker compose down -v` on volumes created by this run only (created 16:57 UTC); Docker Desktop stopped again |

Vite dev ran with `--host 127.0.0.1 --port 5175 --strictPort` and the stack with `FRONTEND_PORT=5174` because another application on this machine holds port 5173.

**Playwright, all three browsers (`npx playwright test --workers=2`):**

| Run | Result |
|---|---|
| 1 | 123 passed, 2 failed — Firefox `controls` (dark 1440) and `dropdown` (390): home gallery not visible within 5 s after `goto('/')` |
| 2 | 120 passed, 5 failed — four Firefox tests, same symptom at their first `goto('/')` (including one foundation stability test, before its own assertions); Chromium `recovery` "stable editor frames with motion enabled": layout shift 0.0000198, expected 0 |
| 3 | **125 passed, 0 failed** |
| Baseline `63ced06`, same machine | 95 passed, 0 failed (one run) |
| Firefox project only, alternating | F001 39/39 twice; baseline 29/29 twice; no gallery timeouts |
| Firefox time to first sample card, 8 loads each | baseline avg 329 ms, F001 avg 323 ms |

Assessment: the failures are intermittent, did not reproduce in isolation, and F001 does not slow the first render. They are consistent with load-induced stalls over the 5 s default assertion timeout. That they are pre-existing is **not proven**: the single baseline full run was clean. Visual baselines were never updated; `visual` passed on chromium in every run.

**Not verified here (at T23 time):** CI (AC-26) — requires a push, which was not approved then; see the finalization section below. `git config core.hooksPath .githooks` was verified in a scratch clone (T21) because the export has no `.git`.

## Finalization (2026-12-21)

### Intermittent Playwright failures: investigation

Symptom in every Firefox failure so far: the first assertion after `goto('/')` (or after opening a project) times out at 5 s. The error-context snapshot shows the page rendered but stuck on `status: Opening library…` (or, after opening a project, before "Saved locally"). For a signed-out user the only pending work at that point is the IndexedDB read in `refresh()` (`storage.list()`, Dexie), code F001 does not change.

Comparison on the same machine, runs alternated so that load conditions are equivalent (`npx playwright test --workers=2`, all three browsers):

| Build | Run 1 | Run 2 | Run 3 |
|---|---|---|---|
| Baseline `63ced06` (95 tests) | 94 passed, **1 failed**: Firefox `studio` "library and mock account states", stuck on "Opening library…" | 95 passed | 95 passed |
| F001 without `foundation.spec` (the same 95 tests) | 95 passed | 95 passed | 95 passed |
| F001 full (125 tests) | 121 passed, **4 failed**: all Firefox, all one run; 3 stuck on "Opening library…", 1 before "Saved locally" | 125 passed | 125 passed |

Assessment: the Firefox stall **reproduces on the baseline** with the same snapshot, so it is pre-existing and not an F001 regression. Failures cluster within a single run, which points to a temporary IndexedDB stall in Firefox under load rather than to a specific test. No assertion, timeout or retry was changed. The Chromium `recovery` layout-shift failure seen once during T23 (0.0000198) did not recur in the 8 runs above or the 2 final runs; that test exercises editor panels F001 does not touch. Logs and snapshots were kept in the session scratch folder.

### Review fixes

A fresh reviewer read the whole change. Fixed:

| Finding | Fix | Test |
|---|---|---|
| An operation could wait up to ~70 s behind a hung bucket attempt (nginx would answer 504) | `StorageInitializer` redesigned: background attempts through the probe client, 5 s retry, operations wait at most 5 s then 503; one attempt at a time; an attempt that started before the bucket was reported missing does not count; interrupts are kept | `StorageInitializerTest` (13), `MinioObjectStorageServiceTest` (14). Written before the new implementation but, honestly recorded, not run against the old code before it was replaced |
| Readiness not bounded: the DB check waited for Hikari's 5 s connection timeout | `DatabaseHealthIndicator` runs the check on a separate thread and reports DOWN after 2 s; the late connection is still closed | `aHungConnectionBorrowIsDownWithinTheBoundAndTheLateConnectionIsClosed` RED (10.03 s, bound 2.5 s) → GREEN |
| Two storage calls per probe (region lookup) | Region set on both clients; probe call limit 2 s | `HealthIT` bounds tightened from 5 s / 15 s to 3 s |
| Storage 503 log lost the failure category | Log the exception message (operation and category only) | — |
| The prototype cloud adapter installed a global token provider at import | Provider removed from the shared client; the adapter adds the header to project calls only | `cloud.test.ts`: two new tests RED → GREEN |
| `readAll` wrapper, outdated readiness comment in `client.ts` | Inlined; comment corrected (about 4 s worst case) | — |
| CI stack job checked readiness once, right after `compose up` | `curl --retry 10 --retry-delay 2 --retry-all-errors` (fails after about 20 s) | — |

Not changed (reviewed and kept): `exists` stays on the storage interface (the spec requires it); the security-exception rethrow handler stays (it routes 401/403 through Spring Security's writer).

### Checks on the final tree

| Check | Result |
|---|---|
| `npm run lint`, `npm run format:check`, `npm run build` | all exit 0 |
| `npm test` (Vitest) | 59 passed (7 files) |
| `mvn -B clean verify` (Docker running) | BUILD SUCCESS — Surefire 78/78, Failsafe 27/27 |
| `cargo test` (Docker `rust:1-bookworm`, container-local copy) | 3 passed |
| **Playwright full suite, all three browsers, `--workers=2`, consecutive** | run 1: **125 passed**; run 2: **125 passed** |
| `visual` (chromium, part of the runs above) | passed; no baseline updated |
| Stack: `.env` from `.env.example` + `FRONTEND_PORT=5174`, `docker compose up --build --wait` | exit 0; postgres, minio, api healthy; readiness 200 (all components UP) |
| **Smoke (AC-32):** `PLAYWRIGHT_BASE_URL=http://127.0.0.1:5174 npx playwright test tests/stack --project=chromium --workers=2` | 1/1 passed |
| MinIO paused | readiness 503 in 2.04 s (`storage` DOWN), liveness 200; after unpause readiness 200 |
| PostgreSQL paused | readiness 503 in 2.02 s (`db` DOWN); after unpause 200 |
| MinIO stopped or removed | readiness 503 in 2.01–2.03 s (steady state) |
| Upload with MinIO paused | 503 `STORAGE_UNAVAILABLE` with `requestId` after 30.0 s (operations read timeout); upload before the pause 201 |
| Degraded start without MinIO, then `up minio` | readiness 503 (first request after a cold start took 3.87 s); WARN "Object storage is not ready (UnknownHostException); retrying every 5 s"; 7 s after MinIO started readiness was 200 with no request in between; API not restarted — AC-29 **pass** |
| Cleanup | `docker compose down -v` (volumes created by this run), `.env` removed |
| Diagrams | `database.json` and `render.mjs` "Planned · T080–083" corrected to "Planned · F021"; `database.svg` re-rendered (one line), `system.svg` unchanged |
| `/impeccable doctor --target frontend` | one finding: `PRODUCT.md` uses the legacy schema; fixed by running `/impeccable init`, which is interactive and left to the user |

### CI on the branch (AC-26)

| Run | Commit | Event | Result |
|---|---|---|---|
| 50710832451 | `ae18333` | push | frontend, rust pass; **backend failed**: Maven Central answered `429 Too Many Requests` for the parent POM (no cache yet for the changed `pom.xml`); **e2e failed**: 10 screenshot comparisons |
| 50710853828 | `ae18333` | dispatch | frontend, rust, backend, **stack** pass; e2e failed (same 10 screenshots) |
| 50730590570 | `9ebc69d` | push | frontend, e2e, rust, backend **all pass** |
| 50730619221 | `9ebc69d` | dispatch | frontend, e2e, rust, backend, **stack all pass** (AC-32 in CI) |
| 50731424344 | `cd4f479` (throwaway `ci/lint-probe`, one unused variable) | push | **frontend failed at `npm run lint`** (`'lintProbe' is assigned a value but never used`), so the run failed; other jobs passed. Branch deleted afterwards |

The backend failure was an external rate limit; the same commit passed in the next run and the cache is now populated. The screenshot failures were caused by the operating system, not the code: the baselines were rendered on Windows and CI renders on Linux. Text rasterization differed by about 1% of pixels (tolerance 0.1%) while the layout was identical (diff images inspected). With the user's approval, a separate `tests/baselines/linux` set was generated from the current code in `mcr.microsoft.com/playwright:v1.66.0-noble`, and the e2e job now runs in that image. The existing Windows baselines are unchanged. Before pushing, the chromium suite passed twice in that image (47/47, 47/47), and the screenshot specs passed on Windows (10/10). A run with zero integration tests fails through Failsafe `failIfNoTests=true` in `pom.xml`.

Also on the final tree: `mvn -B clean test` with Docker Desktop stopped — BUILD SUCCESS, 78/78.

### Acceptance criteria summary

Every result below comes from a run recorded in this log on the final code (or, where marked T23, on the tree before the review fixes, in an area those fixes did not change).

| AC | Result | Evidence |
|---|---|---|
| AC-01 | Pass | T23 and finalization stack runs: `up --build --wait` exit 0, three services healthy, readiness 200 |
| AC-02 | Pass | T13 (`docker compose config` without `.env` names the missing variable) |
| AC-03 | Pass | `AppPropertiesTest` (missing or short JWT key, blank secret, blank bucket; log names the property, no secret) |
| AC-04 | Pass | `DatabaseMigrationIT.tablesAndIndexExist`, Hibernate validation in every IT context |
| AC-05 | Pass | `DatabaseMigrationIT.secondMigrateAppliesNothing`; restart steps in AC-11 |
| AC-06 | Pass | `DatabaseMigrationIT.failingMigrationFailsWithoutDroppingTheSchema`, `changedChecksumFailsValidationWithoutDroppingTheSchema` |
| AC-07 | Pass | `HealthIT.databaseOutageIsReportedWhileLivenessStaysUp`; stack with PostgreSQL paused: 503 `db` DOWN in 2.02 s |
| AC-08 | Pass | `ObjectStorageIT.startupCreatesTheMissingBucket`, `initializingAgainLeavesExistingContentsUnchanged` |
| AC-09 | Pass | `ObjectStorageIT.putGetExistsDeleteRoundTrip` |
| AC-10 | Pass | `HealthIT.storageOutageAfterStartupIsDetectedOnTheNextRequestAndRecovers`, `ObjectStorageIT.runtimeOutageFailsWithinTheTimeoutAndRecoversWithoutRestart`; stack: readiness 503 in 2.04 s, upload 503 `STORAGE_UNAVAILABLE` |
| AC-11 | Pass | T23 restart sequence (`restart`, `down`/`up`, `up --build`): row and bytes unchanged |
| AC-12 | Pass | `HealthIT` (liveness, readiness, aggregate public; no other Actuator endpoint), `StorageHealthIndicatorTest` (no details) |
| AC-13 | Pass | `ErrorContractTest` (21 tests covering every case the criterion lists) |
| AC-14 | Pass | `RequestIdFilterTest` (7), `ErrorContractTest` log checks (request ID present; no password or token) |
| AC-15 | Pass | `ExistingApiRegressionIT` (9) |
| AC-16 | Pass | Stack smoke (`tests/stack/smoke.spec.ts`), locally and in CI run 50730619221 |
| AC-17 | Pass | `foundation.spec` "readiness degraded is shown in the Mock cloud dialog" (all browsers) |
| AC-18 | Pass | `foundation.spec` "drawing, undo, local save, PNG export and mock upload work with every API call failing" and the slow-readiness test |
| AC-19 | Pass | T23: `npm run dev` without backend and the `frontend` container alone |
| AC-20 | Pass | Source search on the final tree: no `.vue` file imports `services/mock`, `services/http` or `services/adapters`; the only `fetch` outside `lib/api/client.ts` is the WASM asset probe; `services/index.test.ts` resolves the default to mock |
| AC-21 | Pass | `client.test.ts` (problem+json, non-JSON, network, timeout, abort, request ID) |
| AC-22 | Pass, with a recorded change | `studio` "library and mock account states" passes and still shows "Simulated". The test gained a readiness stub and an assertion for the new line (design §16.1); nothing was weakened |
| AC-23 | Pass | CI rust job (`cargo test`, `wasm-pack build`); stack footer `Rust / WASM` (smoke); `foundation.spec` Canvas 2D fallback |
| AC-24 | Pass | Frontend checks on the final tree; pre-commit rejection verified in T21 |
| AC-25 | Pass | `mvn -B clean test` without Docker 78/78; `mvn -B clean verify` 78 + 27; `cargo test` 3/3; chromium E2E in the full runs |
| AC-26 | Pass | CI table above: all jobs green on `9ebc69d`; the lint probe failed the frontend job |
| AC-27 | Pass | `PackageBoundaryTest` (2) |
| AC-28 | Pass | T23 followed the README on an exported clean tree |
| AC-29 | Pass | `StorageStartupOutageIT`; stack degraded start and background recovery (finalization) |
| AC-30 | Pass | T23: Actuator 503 direct, nginx 502 without `api`, dialog "unavailable" |
| AC-31 | Pass | `visual`, `stability`, `studio` pass on all final runs; Windows baselines unchanged; `foundation.spec` dialog layout tests at 390 and 1440 px, light and dark |
| AC-32 | Pass | Local smoke on the final code, and CI `stack` job on `9ebc69d` |
