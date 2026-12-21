# F001 — System Foundation: Implementation Plan

| Field | Value |
|---|---|
| Specification | [spec.md](spec.md) |
| Design | [design.md](design.md) |
| Branch | `feat/001-system-foundation` (D14) |
| Status | **Complete** (2026-12-21). All tasks T01–T25 are done, and every acceptance criterion passed; the evidence is in [verification-log.md](verification-log.md). Not merged into `main`. |

---

## 1. Implementation objective

Deliver every functional requirement in spec §7 so that all acceptance criteria in spec §9 pass. The work stays within F001: verify and harden the existing backend, database, storage, Docker and tooling, and add the shared frontend client and adapter layer. Drawing behaviour, the mock cloud preview and the visual design stay unchanged.

**Gate G0: resolved on 2026-12-20.** All decisions D1–D16 in design §16 are approved, including the corrections on Compose dependencies, storage readiness, error-contract scope, backend test split, the full-stack merge gate, package boundaries and frontend preservation. Tasks still name the decision they implement, for traceability.

## 2. Existing implementation inventory

| Area | Reuse as is | Reuse with changes | Replace or remove |
|---|---|---|---|
| Backend build | `pom.xml` (Spring Boot 4.0.10 parent, MinIO 9.0.4, okhttp-jvm) | Add Actuator and test dependencies | — |
| Backend modules | `auth/*`, `project/Project`, `ProjectRepository`, `SecurityConfig` key check | `SecurityConfig` (allowlist, problem writer, CORS headers), `ProjectController` (one `put` call) | `config/HealthController` (replaced by Actuator) |
| Storage | MinIO client usage (put/get/remove, bucket creation logic) | `ObjectStorageService` becomes an interface, `MinioObjectStorageService` implements it | The startup retry loop that kills the app |
| Database | `V1__create_tables.sql`, `ddl-auto: validate` | Explicit Flyway safety settings | — |
| Compose and Docker | Service set, images, named volumes, `127.0.0.1` bindings, multi-stage Dockerfiles | Required variables, API healthcheck, frontend decoupling, nginx runtime DNS | Hard-coded `CORS_ALLOWED_ORIGIN` |
| Frontend | Mock services and their labels, `samples`, `download`, Vite proxy, WASM loader and fallback | `services.ts` split into contracts, mock adapters and selection; `cloud.ts` moved onto the shared client | `services.ts` (after the split) |
| Tooling | `tsconfig` strict, ESLint config, Vitest, Playwright config (`workers: 2`), CI jobs | ESLint scope, Prettier config, CI steps | — |
| Rust | `ink-brush` crate and its tests, `wasm-pack` 0.15.0 | — | — |

## 3. Files and modules affected

Backend:

- `backend/pom.xml` (dependencies, Failsafe)
- `backend/src/main/resources/application.yml`
- `backend/src/main/java/dev/inkspace/api/config/AppProperties.java` (new), `SecurityConfig.java`, `HealthController.java` (deleted)
- `backend/src/main/java/dev/inkspace/api/common/api/{GlobalExceptionHandler,ProblemCodes,ProblemResponseWriter,RequestIdFilter}.java` (new)
- `backend/src/main/java/dev/inkspace/api/health/StorageHealthIndicator.java` (new)
- `backend/src/main/java/dev/inkspace/api/storage/{ObjectStorageService,StorageAvailability,StorageUnavailableException,StorageObjectNotFoundException}.java`
- `backend/src/main/java/dev/inkspace/api/storage/minio/{MinioObjectStorageService,MinioStorageConfiguration,StorageInitializer}.java` (the only place for `io.minio` and `okhttp3`)
- `backend/src/main/java/dev/inkspace/api/project/ProjectController.java` (one line)
- `backend/src/test/java/dev/inkspace/api/**` (new `*Test` unit tests and `*IT` integration tests)
- `backend/Dockerfile` (only if `curl` is missing)

Infrastructure:

- `compose.yaml`, `.env.example`, `frontend/.env.example` (new), `frontend/nginx.conf`
- `.githooks/pre-commit` (new), `.github/workflows/ci.yml`

Frontend:

- `frontend/src/lib/api/client.ts` (+ test, new)
- `frontend/src/lib/services/{contracts,index}.ts`, `services/mock/{auth,projects,sync}.ts`, `services/http/{health,cloud}.ts` (+ tests, new)
- `frontend/src/lib/samples.ts`, `frontend/src/lib/download.ts` (new, moved code)
- `frontend/src/lib/services.ts` and `frontend/src/lib/cloud.ts` (removed after the move)
- `frontend/src/App.vue`, `frontend/src/Gallery.vue` (imports, plus one dialog line in `App.vue`)
- `frontend/vite.config.ts`, `frontend/playwright.config.ts`, `frontend/eslint.config.js`, `frontend/package.json`, `frontend/.prettierrc.json`, `frontend/.prettierignore` (new)
- `frontend/tests/foundation.spec.ts`, `frontend/tests/stack/smoke.spec.ts` (new)

Documentation:

- `README.md`, `docs/README.md`, `docs/architecture/README.md`, `docs/flows/README.md`, `CLAUDE.md` (spec table row)
- `docs/architecture/system.json` / `.svg` (+ `render.mjs` if the layout needs it); `docs/flows/05-*`, `06-*` (D15) and possibly `docs/flows/render.mjs`
- `specs/001-system-foundation/verification-log.md` (new)

## 4. Implementation sequence

The order follows the initial guide, with one change: formatting and lint scope (T03, T04) move ahead of code changes. A whitespace-only reformat committed first keeps every later diff reviewable and stops the new format check from failing on unrelated files.

| Phase | Tasks | Guide step |
|---|---|---|
| 1. Audit | T01 | 1 |
| 2. Toolchain and quality baseline | T02, T03, T04 | 2, 12 (partly) |
| 3. Backend conventions | T05, T06, T07 | 3 |
| 4. Database | T08 | 4 |
| 5. Storage | T09, T10 | 5 |
| 6. Health | T11, T12 | 6 |
| 7. Docker | T13, T14 | 7 |
| 8. Frontend services | T15, T16, T17 | 8 |
| 9. Frontend integration | T18 | 9 |
| 10. Mock and unavailable behaviour, E2E | T19 | 10, 13 |
| 11. Rust/WASM | T20 | 11 |
| 12. Automated checks | T21, T22 | 12 |
| 13. Clean environment | T23 | 14 |
| 14. Documentation | T24, T25 | 15 |

## 5. Detailed task checklist

Every task ends with the checks for the areas it touched, as defined in `CLAUDE.md` (for backend tasks: `mvn -B clean test` and, from T08 on, `mvn -B clean verify`, until T24 updates `CLAUDE.md` accordingly), and is committed on its own with a Conventional Commit message (the suggested subject is given). Tests listed under "Required tests" are written before or together with the change.

### T01 — Audit the existing foundation and record the baseline

- [x] **Scope:** Run every existing check unchanged and record the command, the result and any failure output. Start the current stack once to record what works before any change (expected unknowns: MinIO healthcheck `curl`, API startup, bucket creation, nginx proxy). Do not fix anything in this task.
- **Files:** `specs/001-system-foundation/verification-log.md` (new)
- **Prerequisites:** none
- **Requirements:** baseline for all FRs
- **Acceptance criteria:** the log lists results for `npm ci`, `npm run build`, `npm test`, `npm run lint`, `npx prettier --check src tests`, `npx playwright test --project=chromium --workers=2`, `cargo test`, `mvn -B clean test`, and `docker compose up --build --wait` (using a separate project name, see §9). Each result is recorded as pass or fail with evidence.
- **Required tests:** existing suites only
- **Commit:** `docs(docs): record f001 foundation baseline`

### T02 — Verify build tools and add the backend dependencies

- [x] **Scope:** Confirm that `npm ci` installs from the lockfile, that `vue-tsc --noEmit` passes with `strict: true`, and that `mvn -B clean test` passes. Add `spring-boot-starter-actuator` (D1) and the Testcontainers test dependencies (D9), with artifact IDs from the Spring Boot 4.0.10 BOM. Declare `maven-failsafe-plugin` (version from the Boot parent) so that `*IT` classes run in `integration-test`/`verify`, while Surefire keeps running `*Test` classes in `test`. Confirm that the MinIO image can be pulled by Testcontainers.
- **Files:** `backend/pom.xml`
- **Prerequisites:** T01, G0
- **Requirements:** FR-BE-01, FR-QA-03, FR-QA-05, NFR-02
- **Acceptance criteria:** `mvn -B clean test` passes with Docker stopped (unit tests only). `mvn -B clean verify` runs the Failsafe goals. `failIfNoTests=true` is switched on in T08, together with the first `*IT`, so this commit stays green. `mvn dependency:tree` shows no duplicate OkHttp variants. The frontend build passes.
- **Required tests:** existing backend tests with Docker stopped; `npm run build`
- **Commit:** `chore(backend): add actuator, testcontainers and failsafe setup`

### T03 — Configure Prettier and apply the baseline format

- [x] **Scope:** Add `.prettierrc.json` (`semi: false`, `singleQuote: true`, per D7) and `.prettierignore` (`dist`, `public/wasm`, `test-results`, `playwright-report`, `tests/baselines`). Add the scripts `format` and `format:check` (`prettier --check src tests *.ts *.js`). Run `npm run format` and commit the result alone.
- **Files:** `frontend/.prettierrc.json`, `frontend/.prettierignore`, `frontend/package.json`, reformatted files (7 expected)
- **Prerequisites:** T01, G0 (D7)
- **Requirements:** FR-QA-02
- **Acceptance criteria:** `npm run format:check` passes. `git diff --stat` shows whitespace and punctuation changes only. The `visual` spec passes with no baseline update.
- **Required tests:** `npm run build`, `npm test`, `npm run lint`, `npx playwright test tests/visual.spec.ts --project=chromium --workers=2`, and the full chromium suite (this touches global styles: `style.css`)
- **Commit:** `chore(frontend): add prettier config and format sources`

### T04 — Extend ESLint to tests and configuration files

- [x] **Scope:** Change the lint script to `eslint src tests *.ts` and fix any findings without changing behaviour.
- **Files:** `frontend/package.json`, `frontend/eslint.config.js` (only if Playwright files need globals), `frontend/tests/*.ts`
- **Prerequisites:** T03
- **Requirements:** FR-QA-01
- **Acceptance criteria:** `npm run lint` passes on `src`, `tests`, `vite.config.ts` and `playwright.config.ts`.
- **Required tests:** `npm run lint`; affected specs on chromium if test files changed
- **Commit:** `chore(frontend): lint playwright tests and config files`

### T05 — Typed and validated backend configuration

- [x] **Scope:** Add `AppProperties` (design §9.2) with `@Validated`, enable it with `@ConfigurationPropertiesScan`, and override `toString` to redact secrets. Rename `app.minio.*` to `app.storage.*` in `application.yml`, keeping the environment variable names. Replace the `@Value` uses in `SecurityConfig` and the storage configuration.
- **Files:** `config/AppProperties.java`, `config/SecurityConfig.java`, `storage/ObjectStorageService.java` (its embedded `StorageConfiguration` class, which T09 moves to `storage/minio/`), `application.yml`
- **Prerequisites:** T02
- **Requirements:** FR-BE-03, FR-BE-11
- **Acceptance criteria:** AC-03. A context started without `JWT_SECRET_BASE64` or `MINIO_SECRET_KEY` fails with a message that names the property and does not contain any secret value.
- **Required tests:** unit tests for property validation (blank values, short key) using `ApplicationContextRunner`; a unit test that `toString` contains no secret
- **Commit:** `feat(backend): bind and validate configuration properties`

### T06 — Request identifiers and safe logging

- [x] **Scope:** Add `RequestIdFilter` (design §6.5), the logging pattern with `requestId`, and `X-Request-Id` in the CORS allowed and exposed headers.
- **Files:** `common/api/RequestIdFilter.java`, `config/SecurityConfig.java`, `application.yml`
- **Prerequisites:** T05
- **Requirements:** FR-BE-07, FR-BE-10
- **Acceptance criteria:** AC-14.
- **Required tests:** filter unit tests (valid ID echoed; invalid or overlong ID replaced; missing ID generated; MDC cleared afterwards); an output-capture test that a login request does not log the password or the issued token
- **Commit:** `feat(backend): add request ids to responses and logs`

### T07 — Centralized exception handling and problem details

- [x] **Scope:** Enable `spring.mvc.problemdetails.enabled`. Add `GlobalExceptionHandler` extending `ResponseEntityExceptionHandler`, with mappings for validation (field `errors`), `ResponseStatusException`, upload size, storage exceptions, database connectivity exceptions and a generic 500, plus `ProblemCodes`. Add `ProblemResponseWriter` as the Spring Security `AuthenticationEntryPoint` and `AccessDeniedHandler`. Permit the `/error` dispatch. Set `server.error.include-*` to `never`.
- **Files:** `common/api/{GlobalExceptionHandler,ProblemCodes,ProblemResponseWriter}.java`, `config/SecurityConfig.java`, `application.yml`
- **Prerequisites:** T06
- **Requirements:** FR-BE-04, FR-BE-05, FR-BE-06, FR-BE-11, FR-BE-12
- **Contract scope:** Actuator health responses and proxy-generated errors are excluded (design §6.4). The handler must not intercept Actuator responses.
- **Acceptance criteria:** AC-13, plus the error-body part of AC-15.
- **Required tests (unit, `mvn test`, no Docker):** `@WebMvcTest` slice with the real `SecurityConfig` and test-only controllers: 400 (validation with field `errors`, malformed JSON, type mismatch); 401 (no token; expired token; wrong signature); 403 (test-only route requiring a scope the test token lacks); 404 (authenticated unknown route); 405; 409; 413 (`MaxUploadSizeExceededException`); 415; 500 (test-only route throwing an exception whose message contains a fake secret and SQL); 503 (storage and database exceptions). For every response: `application/problem+json`, correct `code`, `requestId` equal to the response header, and the body does not contain the exception message, class name, `SELECT`, the fake secret, the submitted token or a hostname
- **Commit:** `feat(backend): return problem details for all api errors`

### T08 — Verify PostgreSQL and Flyway integration

- [x] **Scope:** Add explicit Flyway safety settings and the Hikari connection timeout (design §7.1). Add an integration test base class with a Testcontainers `postgres:17-alpine` and `@ServiceConnection`. Document the migration conventions (design §7.2) in `backend/src/main/resources/db/migration/README.md`.
- **Files:** `application.yml`, `backend/src/test/java/dev/inkspace/api/integration/{IntegrationTestBase,DatabaseMigrationIT}.java`, `db/migration/README.md`
- **Prerequisites:** T02, T05
- **Requirements:** FR-DB-01 to FR-DB-06, FR-BE-01
- **Acceptance criteria:** AC-04, AC-05, AC-06. The test also asserts that `ddl-auto` resolves to `validate` and that `clean-disabled` is true.
- **Required tests (integration, `mvn verify`, Docker):** context loads against an empty database; V1 recorded as successful; tables and index present; a second `Flyway.migrate()` reports 0 migrations; a test with a deliberately tampered migration location fails validation. Switch on Failsafe `failIfNoTests=true` in this commit, with the first `*IT`
- **Commit:** `test(backend): verify flyway migrations against postgres`

### T09 — Object storage interface and MinIO implementation

- [x] **Scope:** Turn `ObjectStorageService` into a vendor-neutral interface with `checkAvailability()` (design §8.1). Create the `storage.minio` package: `MinioObjectStorageService` (operations with exception translation, plus the live probe), `MinioStorageConfiguration` (operations and probe clients with separate OkHttp timeouts) and `StorageInitializer` (bucket creation at startup, non-fatal, retried lazily, never used as an availability signal). Remove the startup retry loop (D3). Update the one `put` call in `ProjectController`.
- **Files:** `storage/*`, `storage/minio/*`, `project/ProjectController.java`
- **Prerequisites:** T05, T07
- **Requirements:** FR-OS-01, FR-OS-02, FR-OS-03, FR-OS-05
- **Acceptance criteria:** AC-27 (`io.minio` and `okhttp3` only under `storage.minio`). The API context starts with storage unreachable (part of AC-29).
- **Required tests (unit, no Docker):** with a mocked `MinioClient`: `NoSuchKey` → `StorageObjectNotFoundException`; I/O failure or timeout → `StorageUnavailableException`; the initializer creates the bucket only when it is missing and allows one attempt at a time; a failed startup initialization does not throw; `checkAvailability()` calls `bucketExists` on **every** call, even after a successful initialization, and returns `UNAVAILABLE` when the client fails after an earlier success; a missing bucket returns `NOT_INITIALIZED` and triggers re-initialization; existing `ProjectTest` still passes
- **Commit:** `refactor(backend): put object storage behind an interface`

### T10 — Object storage integration tests

- [x] **Scope:** Add a Testcontainers `GenericContainer` with the pinned MinIO image (D10) and `@DynamicPropertySource`. Test the storage operations, bucket idempotence and outage recovery.
- **Files:** `backend/src/test/java/dev/inkspace/api/integration/ObjectStorageIT.java`, `IntegrationTestBase.java`
- **Prerequisites:** T08, T09
- **Requirements:** FR-OS-02, FR-OS-04, FR-OS-05
- **Acceptance criteria:** AC-08, AC-09, and the operation part of AC-10 and AC-29.
- **Required tests (integration, `mvn verify`):** put/get/exists/delete round trip; delete of a missing key succeeds; bucket pre-created → contents unchanged after startup; **startup failure:** context started while the MinIO container is paused → context starts, then after unpausing the first operation initializes the bucket and succeeds; **runtime outage:** after successful operations, pause the container → `StorageUnavailableException` within the timeout, unpause → operations succeed, all in the same context without a restart
- **Commit:** `test(backend): verify object storage against minio`

### T11 — Health and readiness endpoints

- [x] **Scope:** Configure the Actuator health endpoints (design §6.6). Add `StorageHealthIndicator`, which maps the live `checkAvailability()` result (no caching). Delete `HealthController`. Permit `GET /api/health/**`.
- **Files:** `application.yml`, `health/StorageHealthIndicator.java`, `config/HealthController.java` (deleted), `config/SecurityConfig.java`
- **Prerequisites:** T09, G0 (D1, D13)
- **Requirements:** FR-BE-08, FR-BE-09, FR-BE-11, FR-BE-12
- **Acceptance criteria:** AC-07, AC-12, the readiness part of AC-10 and AC-29, and the health part of AC-30.
- **Required tests:** unit: the indicator maps `AVAILABLE` to UP and `UNAVAILABLE`/`NOT_INITIALIZED` to DOWN without details. Integration (`mvn verify`): liveness 200; readiness 200 with both dependencies; **startup with MinIO paused** → readiness 503 (`storage` DOWN, `db` UP) and liveness 200, then unpause → readiness 200 without a restart; **runtime outage** → readiness 200, then pause MinIO → the very next readiness request returns 503, then unpause → 200; readiness 503 with `db` DOWN while Postgres is paused, with liveness still 200; bodies contain only `status` and `components` and are Actuator JSON, not `application/problem+json`; no other Actuator path responds (for example `/api/env` gives 401 or 404)
- **Commit:** `feat(backend): add liveness and readiness endpoints`

### T12 — Regression tests for existing endpoints and package boundaries

- [x] **Scope:** Add integration tests that pin the current behaviour of auth and project endpoints (status codes and routes), so that F001 changes cannot alter them silently. Add the import boundary check as a test or a CI step.
- **Files:** `backend/src/test/java/dev/inkspace/api/integration/ExistingApiRegressionIT.java`, optionally `.github/workflows/ci.yml` (grep step)
- **Prerequisites:** T07, T10, T11
- **Requirements:** FR-BE-02, FR-BE-12, NFR-01
- **Acceptance criteria:** AC-15, AC-27.
- **Required tests:** register 200 → duplicate 409; login wrong password 401; `/api/projects` without a token 401; create 201 → list 200 → download 200 → update 200 → delete 204 → download 404; another user's project 404; invalid file 400; file over 25 MiB 413; all error bodies are problem details. Boundary check: `grep -rE "import dev\.inkspace\.api\.(auth|project)" backend/src/main/java/dev/inkspace/api/{config,common,health,storage}` returns nothing, and `grep -rlE "import (io\.minio|okhttp3)" backend/src/main/java | grep -v /storage/minio/` returns nothing.
- **Commit:** `test(backend): pin existing auth and project api behaviour`

### T13 — Harden Docker Compose and the proxy

- [x] **Scope:** Apply the Compose changes in design §10: `${VAR:?}` for every credential; optional `CORS_ALLOWED_ORIGIN`; `api` depends only on `postgres: service_healthy` (remove the `minio` dependency); an `api` healthcheck on **liveness**; removal of the frontend's `depends_on`; and the nginx `resolver` with a variable upstream and timeouts. Check whether `curl` exists in the MinIO and Temurin images (`docker run --rm --entrypoint sh <image> -c 'command -v curl wget mc'`) and adjust the healthchecks or the backend Dockerfile accordingly. Complete `.env.example` with comments and add `frontend/.env.example`.
- **Files:** `compose.yaml`, `frontend/nginx.conf`, `.env.example`, `frontend/.env.example`, `backend/Dockerfile` (if needed)
- **Prerequisites:** T11
- **Requirements:** FR-DX-02, FR-DX-03, FR-DX-04, FR-DX-05, FR-DX-07
- **Acceptance criteria:** AC-02 (`docker compose config` without `.env` fails, naming the variable). `docker compose config` with `.env` succeeds and shows `api` depending only on `postgres`. The frontend container starts alone.
- **Required tests:** `docker compose config` with and without `.env`; `docker compose up --build --wait`; `docker compose up -d --build frontend` with no API running, then `curl -I http://localhost:5173/` returns 200 and `curl http://localhost:5173/api/health/readiness` returns 502
- **Commit:** `fix(infra): require env values and decouple frontend from api`

### T14 — Verify the Compose stack

- [x] **Scope:** Run and record the infrastructure scenarios using a dedicated project name, so that the developer's own volumes are never touched (§9).
- **Files:** `specs/001-system-foundation/verification-log.md`
- **Prerequisites:** T13
- **Requirements:** FR-DX-01, FR-DX-06, FR-OS-06, FR-DB-05, NFR-05, NFR-06
- **Acceptance criteria:** AC-01, AC-05 (against the volume), AC-11, AC-29, AC-30, and AC-16 at the network level.
- **Required tests (commands):**
  - **Degraded-storage startup first (AC-29):** `docker compose -p inkspace-verify up -d --build --wait postgres api` → `api` healthy; `curl -s -o /dev/null -w '%{http_code}' http://localhost:8080/api/health/readiness` → 503 with `storage` DOWN and `db` UP; register and log in a user → 200; then `docker compose -p inkspace-verify up -d --wait minio` → readiness 200 and a project upload succeeds, with `docker inspect` showing the same `api` container start time
  - **Healthy stack (AC-01):** `docker compose -p inkspace-verify up --build --wait` → all healthy; readiness 200
  - `curl -fsS http://localhost:8080/api/health/readiness` and `curl -fsS http://localhost:5173/api/health/readiness` (through nginx) → 200
  - Create a row and an object: register a user and create a project through the API with `curl`
  - `docker compose -p inkspace-verify restart`, then `down` + `up --wait`, then `up --build --wait`; after each step, list the project and download its file
  - `docker compose -p inkspace-verify logs api | grep -i "Successfully applied\|Schema .* is up to date"` → V1 applied once, then up to date
  - **Runtime outage:** `docker compose -p inkspace-verify stop minio` → readiness 503 on the next request; `start minio` → readiness 200 without restarting `api`
  - **Exclusions (AC-30):** readiness DOWN body is Actuator JSON; with `api` stopped, `curl -i http://localhost:5173/api/health/readiness` → nginx 502
  - `docker compose -p inkspace-verify down -v` to clean up
- **Commit:** `docs(docs): record f001 compose verification` (log only)

### T15 — Shared frontend API client

- [x] **Scope:** Implement `src/lib/api/client.ts` as described in design §5.4: base URL, JSON and blob handling, `ApiError`, timeout and abort with a fallback when `AbortSignal.any` is missing, and the optional token provider.
- **Files:** `frontend/src/lib/api/client.ts`, `frontend/src/lib/api/client.test.ts`
- **Prerequisites:** T04
- **Requirements:** FR-FE-01, FR-FE-05, FR-FE-06, FR-FE-07
- **Acceptance criteria:** AC-21.
- **Required tests (Vitest):** 200 JSON; 204 with no body; blob response; problem+json 400 with `errors` mapped to `fieldErrors`; non-JSON 502 gives the message `Request failed (502)`; `fetch` rejection gives kind `network`; fake-timer timeout gives kind `timeout`; caller abort gives kind `aborted`; 2xx with invalid JSON gives kind `invalid-response`; `requestId` read from the body and from the header; `VITE_API_BASE_URL` override; token header only when the provider returns a value
- **Commit:** `feat(frontend): add shared api client with timeouts and typed errors`

### T16 — Service contracts, mock adapters and selection

- [x] **Scope:** Split `services.ts` into `services/contracts.ts`, `services/mock/{auth,projects,sync}.ts`, `samples.ts` and `download.ts`, moving the code without logic changes. Add `services/index.ts` with the selection function (D5) and validate `VITE_CLOUD_ADAPTER` in `vite.config.ts`. Update the imports in `App.vue` and `Gallery.vue`. Delete `services.ts`.
- **Files:** `frontend/src/lib/services/**`, `frontend/src/lib/samples.ts`, `frontend/src/lib/download.ts`, `frontend/src/App.vue`, `frontend/src/Gallery.vue`, `frontend/vite.config.ts`
- **Prerequisites:** T15, G0 (D5)
- **Requirements:** FR-FE-02, FR-FE-03, FR-FE-04, FR-FE-10
- **Acceptance criteria:** AC-20 and AC-22. `grep -rn "services/mock\|services/http\|lib/samples" src/*.vue` matches only the allowed `samples` import in `Gallery.vue` (sample artworks are product content, not a mock). No `.vue` file imports `services/mock` or `services/http`.
- **Required tests:** Vitest for the selection function (unset → mock; `mock` → mock); Vitest for the mock adapters, moving the current behaviour into tests (offline error, `error@example.com`, conflict and then replace, sign-out clears the map); a build with `VITE_CLOUD_ADAPTER=foo` fails; the `studio` and `stability` specs on chromium
- **Commit:** `refactor(frontend): separate service contracts from mock adapters`

### T17 — Health adapter and the cloud prototype on the shared client

- [x] **Scope:** Implement `services/http/health.ts` with the status mapping in design §5.6, and select it in `index.ts`. Move `lib/cloud.ts` to `services/http/cloud.ts` on top of `apiRequest`, keeping its request shapes and session handling and leaving it unselected (D6). Delete `lib/cloud.ts`.
- **Files:** `frontend/src/lib/services/http/{health,cloud}.ts` and tests, `frontend/src/lib/services/index.ts`, `frontend/src/lib/cloud.ts` (deleted)
- **Prerequisites:** T16, G0 (D6)
- **Requirements:** FR-FE-01, FR-FE-02, FR-FE-09 (adapter part)
- **Acceptance criteria:** AC-20 (no `fetch('/api` outside `client.ts`, checked with `grep -rn "fetch(" src | grep -v client.ts` matching only the WASM probe and non-API uses). The mapping is covered by AC-16 and AC-17.
- **Required tests (Vitest):** 200 with `UP` → available; 503 with an Actuator body → degraded; 502, 500, network error and timeout → unavailable; abort rejects with an abort; cloud prototype: correct method, path, headers and form fields for each call against a stubbed `fetch`
- **Commit:** `feat(frontend): add readiness adapter on the shared api client`

### T18 — Show readiness in the mock cloud dialog

- [x] **Scope:** Invoke the `impeccable` skill first (`CLAUDE.md`), scoped to wording and fit inside the existing dialog, not a redesign. Add one status line to the existing `Mock cloud` dialog in `App.vue`, rendered immediately in the *checking* state so its space is reserved. Check readiness when the dialog opens and abort when it closes (D4). The wording reports server reachability only and keeps cloud saving clearly simulated (design §5.6). Use existing styles only; no new component, icon or token; the footer, other dialogs, drawers and themes are unchanged.
- **Files:** `frontend/src/App.vue`
- **Prerequisites:** T17, G0 (D4)
- **Requirements:** FR-FE-08, FR-FE-09, FR-FE-10, FR-FE-11
- **Acceptance criteria:** AC-16, AC-17, AC-18 (the UI part), AC-31. Mock labels are unchanged.
- **Required tests:** covered by T19; the `studio`, `stability` and `visual` specs on chromium with no baseline change
- **Commit:** `feat(frontend): show backend readiness in the cloud dialog`

### T19 — Playwright foundation spec and opt-in stack smoke test

- [x] **Scope:** Add `tests/foundation.spec.ts`. Add `PLAYWRIGHT_BASE_URL` support in `playwright.config.ts`: when it is set, use it as `baseURL` and skip `webServer`; otherwise ignore `tests/stack/**`. Keep `workers: 2`. Add `tests/stack/smoke.spec.ts`.
- **Files:** `frontend/playwright.config.ts`, `frontend/tests/foundation.spec.ts`, `frontend/tests/stack/smoke.spec.ts`
- **Prerequisites:** T18
- **Requirements:** FR-QA-06, FR-FE-08, FR-FE-10, FR-FE-11, NFR-04, NFR-08
- **Acceptance criteria:** AC-16, AC-17, AC-18, AC-19 (preview part), AC-22, AC-25 (E2E part), AC-31; `smoke.spec.ts` is the Playwright half of AC-32.
- **Required tests:**
  - `foundation.spec.ts`: `page.route('**/api/health/readiness')` returning 200, 503 and `abort('connectionrefused')`, with the dialog text asserted for each; a slow route (longer than 5 s) shows unavailable; with all `/api/**` aborted, draw a stroke, undo, save locally, export PNG, and assert no `pageerror` events; the mock cloud upload still shows "Simulated"; the footer shows `Canvas 2D`; the available-state text does not contain wording that claims real cloud saving; **layout stability:** with a delayed route, the dialog's bounding box (height and position) is recorded in the checking state and is equal after each result, in light and dark themes at 390 px and 1440 px widths (no new screenshot baselines)
  - `smoke.spec.ts` (stack only): the dialog shows available; the footer shows `Rust / WASM`
  - Commands: `npm run build`, then `npx playwright test tests/foundation.spec.ts --project=chromium --workers=2`; then all browsers: `npx playwright test tests/foundation.spec.ts tests/studio.spec.ts --workers=2`; stack: `PLAYWRIGHT_BASE_URL=http://localhost:5173 npx playwright test tests/stack --project=chromium --workers=2`
- **Commit:** `test(frontend): cover backend status and offline drawing in e2e`

### T20 — Verify the Rust/WASM build and fallback

- [x] **Scope:** Verification only, with no change to `rust/`. Run `cargo test`. Run `wasm-pack build` locally if `wasm-pack` 0.15.0 is installed (it is not installed on the audit machine; otherwise rely on the CI and Docker evidence). Confirm the files in `frontend/public/wasm`, the footer label in the stack (T19 smoke) and the fallback in preview (T19 foundation). Confirm that `public/wasm` stays git-ignored.
- **Files:** `specs/001-system-foundation/verification-log.md`
- **Prerequisites:** T14, T19
- **Requirements:** FR-QA-08
- **Acceptance criteria:** AC-23.
- **Required tests:** `cargo test --manifest-path rust/ink-brush/Cargo.toml`; `cd rust/ink-brush && wasm-pack build --release --target web --out-dir ../../frontend/public/wasm`; then `npm run build`, start preview, and check that the footer shows `Rust / WASM`; remove `public/wasm`, rebuild, and check that it shows `Canvas 2D`
- **Commit:** none, unless the log changes (log updates are committed with T23)

### T21 — Versioned pre-commit check

- [x] **Scope:** Add `.githooks/pre-commit` (POSIX `sh`, works in Git Bash). If staged paths include `frontend/`, it runs `npm --prefix frontend run lint` and `npm --prefix frontend run format:check`, and exits non-zero on failure. It never runs E2E or Maven, to stay fast. Document `git config core.hooksPath .githooks`.
- **Files:** `.githooks/pre-commit`, `README.md` (setup line)
- **Prerequisites:** T03, T04, G0 (D8)
- **Requirements:** FR-QA-04
- **Acceptance criteria:** AC-24 (a staged lint error blocks the commit; a commit without frontend changes skips the checks).
- **Required tests:** manual: stage a file with a lint error and confirm that the commit is rejected; revert and confirm that it succeeds. Never bypass the hook with `--no-verify`.
- **Commit:** `chore: add versioned pre-commit lint and format check`

### T22 — Extend CI

- [x] **Scope:** Frontend job: `npm ci`, `npm run lint`, `npm run format:check`, `npm run build`, `npm test`. New `e2e` job: `npm ci`, `npx playwright install --with-deps chromium`, `npm run build`, `npx playwright test --project=chromium --workers=2`, upload the report on failure. Backend job: `mvn -B clean verify` (unit and integration tests; Docker is available on `ubuntu-latest`; Failsafe `failIfNoTests` makes a run with zero integration tests fail). Rust job unchanged. `stack` job (D11) on `workflow_dispatch` and pushes to `main`: create `.env` from `.env.example`, run `docker compose up --build --wait`, `curl` readiness through nginx (expect 200), install chromium, run `PLAYWRIGHT_BASE_URL=http://localhost:5173 npx playwright test tests/stack --project=chromium --workers=2`, then `docker compose down -v`. Read the release notes of any action whose major version changes.
- **Files:** `.github/workflows/ci.yml`
- **Prerequisites:** T03, T04, T12, T19, G0 (D11)
- **Requirements:** FR-QA-07, FR-QA-09, NFR-02
- **Acceptance criteria:** AC-26 on the branch: all jobs green, and a deliberately broken lint in a throwaway branch fails the frontend job. The `stack` job can be dispatched manually on the feature branch to provide AC-32 evidence.
- **Required tests:** `gh run list --limit 1` after pushing the branch (pushing requires the user's approval); `gh run view <id> --log-failed` on any failure
- **Commit:** `ci: run lint, format, e2e and clean backend build`
- **As implemented:** the `e2e` job runs inside `mcr.microsoft.com/playwright:v1.66.0-noble` instead of installing browsers, and compares against a Linux baseline set (`tests/baselines/linux`), because Linux renders text differently from the Windows machine that made the original baselines (approved by the user). The `stack` job waits for readiness with `curl --retry`, since the API creates the bucket in the background a few seconds after storage starts. AC-26 evidence: CI runs 50730590570 and 50730619221 green on `9ebc69d`; the lint probe run 50731424344 failed the frontend job.

### T23 — Clean-environment verification

- [x] **Scope:** On a fresh clone in a temporary directory, follow only the README. Run the full stack, the degraded-storage start, frontend-only (`npm run dev`, and the `frontend` container alone) and hybrid modes, and the restart sequence. Run the complete check set and record the results. **Merge gate:** run the full-stack Docker and Playwright smoke test (AC-32) on the final branch commit, locally or through a manually dispatched CI `stack` run, and record it. F001 is not complete and is not merged until it passes.
- **Files:** `specs/001-system-foundation/verification-log.md`
- **Prerequisites:** T14, T20, T21, T22, T24 (the README must be final)
- **Requirements:** FR-DX-01, FR-DX-07, FR-DX-08, FR-QA-09, NFR-06, NFR-10
- **Acceptance criteria:** AC-01, AC-02, AC-11, AC-19, AC-24, AC-25, AC-28, AC-29 and AC-32, recorded with evidence.
- **Required tests:** see §7, full list
- **Commit:** `docs(docs): record f001 clean environment verification`

### T24 — Documentation updates

- [x] **Scope:** See §10.
- **Files:** `README.md`, `docs/README.md`, `docs/architecture/README.md`, `docs/flows/README.md`, `CLAUDE.md`, `backend/src/main/resources/db/migration/README.md` (from T08)
- **Prerequisites:** T13, T19, T21
- **Requirements:** FR-DX-08, FR-DOC-01
- **Acceptance criteria:** AC-28.
- **Required tests:** each documented command is executed during T23
- **Commit:** `docs: document foundation setup, conventions and troubleshooting`

### T25 — Diagram updates

- [x] **Scope:** Apply design §17.1 after T18 is merged: update `system.json`, adjust `render.mjs` only if a label no longer fits, and re-render. Update flows 05 and 06 (D15, approved) so that implemented, mocked and planned nodes are distinguishable, adding a minimal "mocked" style and legend entry to the renderers if needed. Do not draw any planned or mocked feature as implemented.
- **Files:** `docs/architecture/system.json`, `docs/architecture/system.svg`, `docs/flows/05-cloud-sync.{json,svg}`, `docs/flows/06-authentication.{json,svg}`, possibly `docs/architecture/render.mjs` and `docs/flows/render.mjs`
- **Prerequisites:** T18
- **Requirements:** FR-DOC-01
- **Acceptance criteria:** the SVGs regenerate without errors (`node docs/architecture/render.mjs`, `node docs/flows/render.mjs`). The diff touches only the listed diagrams. The adapter and readiness elements match the shipped code.
- **Required tests:** render scripts; visual inspection of the SVGs
- **Commit:** `docs(docs): mark mocked and planned cloud paths in diagrams`

## 6. Task dependencies

```mermaid
flowchart TD
  G0{{"G0: decisions approved (resolved)"}}
  T01 --> T02 & T03
  G0 --> T02 & T03
  T03 --> T04
  T02 --> T05 --> T06 --> T07
  T02 --> T08
  T05 --> T08
  T05 --> T09
  T07 --> T09
  T08 --> T10
  T09 --> T10
  T09 --> T11
  T07 --> T12
  T10 --> T12
  T11 --> T12
  T11 --> T13 --> T14
  T04 --> T15 --> T16 --> T17 --> T18 --> T19
  T14 --> T20
  T19 --> T20
  T03 --> T21
  T04 --> T21
  T12 --> T22
  T19 --> T22
  T13 --> T24
  T19 --> T24
  T21 --> T24
  T14 --> T23
  T20 --> T23
  T22 --> T23
  T24 --> T23
  T18 --> T25
```

Backend tasks (T05–T14) and frontend tasks (T15–T18) can proceed in parallel after T02–T04. T18 and T19 need T11 only for the stack smoke test, because the preview tests stub the API.

## 7. Testing and verification plan

### 7.1 Commands

Run from the folder shown. Before any targeted Playwright run, run `npm run build` and make sure no stale `vite preview` server is on port 4173.

| Area | Command |
|---|---|
| Frontend install | `cd frontend && npm ci` |
| Type check and production build | `cd frontend && npm run build` |
| ESLint | `cd frontend && npm run lint` |
| Prettier | `cd frontend && npm run format:check` |
| Vitest | `cd frontend && npm test` |
| E2E while iterating | `cd frontend && npx playwright test tests/foundation.spec.ts --project=chromium --workers=2` |
| E2E before a UI commit | related specs on all browsers: `npx playwright test tests/foundation.spec.ts tests/studio.spec.ts --workers=2`, plus `npx playwright test --project=chromium --workers=2` |
| E2E before a push (shared changes: services, `App.vue`, global styles) | `cd frontend && npx playwright test --workers=2` |
| Visual | `cd frontend && npx playwright test tests/visual.spec.ts --project=chromium --workers=2` (no `--update-snapshots` expected in F001) |
| Stack smoke (merge gate, AC-32) | `cd frontend && PLAYWRIGHT_BASE_URL=http://localhost:5173 npx playwright test tests/stack --project=chromium --workers=2` against a fresh `docker compose up --build --wait` |
| Backend unit tests (no Docker) | `cd backend && mvn -B clean test` |
| Backend unit and integration tests (Docker required; mandatory before commit and in CI) | `cd backend && mvn -B clean verify` |
| Rust | `cargo test --manifest-path rust/ink-brush/Cargo.toml` |
| WASM build | `cd rust/ink-brush && wasm-pack build --release --target web --out-dir ../../frontend/public/wasm` |
| Compose config | `docker compose config` (with and without `.env`) |
| Compose start, degraded storage | `docker compose -p inkspace-verify up -d --build --wait postgres api`, then `… up -d --wait minio` |
| Compose start, healthy stack | `docker compose -p inkspace-verify up --build --wait` |
| Compose restart | `docker compose -p inkspace-verify restart`; `… down && … up --wait`; `… up --build --wait` |
| Readiness | `curl -fsS http://localhost:8080/api/health/readiness`; `curl -fsS http://localhost:5173/api/health/readiness` |
| Frontend-only | `cd frontend && npm run dev` with no backend; `docker compose -p inkspace-verify up -d --build frontend` |
| Cleanup (verification project only) | `docker compose -p inkspace-verify down -v` |

### 7.2 Coverage matrix

Every functional requirement maps to at least one acceptance criterion and one task.

| Requirement | Acceptance criteria | Tasks |
|---|---|---|
| FR-BE-01 | AC-01 | T02, T08, T14 |
| FR-BE-02 | AC-27 | T12 |
| FR-BE-03 | AC-03 | T05 |
| FR-BE-04 | AC-13 | T07 |
| FR-BE-05 | AC-12, AC-13, AC-30 | T07, T11, T14 |
| FR-BE-06 | AC-13 | T07 |
| FR-BE-07 | AC-13, AC-14 | T06 |
| FR-BE-08 | AC-07, AC-12 | T11 |
| FR-BE-09 | AC-07, AC-12 | T11 |
| FR-BE-10 | AC-14 | T06 |
| FR-BE-11 | AC-03, AC-12, AC-13 | T05, T07, T11 |
| FR-BE-12 | AC-15 | T07, T11, T12 |
| FR-DB-01, FR-DB-02, FR-DB-03 | AC-04 | T08 |
| FR-DB-04 | AC-06 | T08 |
| FR-DB-05 | AC-04, AC-05 | T08, T14 |
| FR-DB-06 | AC-05, AC-06 | T08 |
| FR-OS-01 | AC-08 | T09, T10 |
| FR-OS-02 | AC-08, AC-10, AC-29 | T09, T10, T11, T14 |
| FR-OS-03 | AC-09, AC-27 | T09, T12 |
| FR-OS-04 | AC-09 | T10 |
| FR-OS-05 | AC-10, AC-29 | T09, T10, T11, T14 |
| FR-OS-06 | AC-11 | T14 |
| FR-DX-01 | AC-01 | T14, T23 |
| FR-DX-02 | AC-01 | T13 |
| FR-DX-03 | AC-01, AC-29 | T13, T14 |
| FR-DX-04 | AC-11 | T13, T14 |
| FR-DX-05 | AC-02 | T13 |
| FR-DX-06 | AC-16 | T14 |
| FR-DX-07 | AC-19 | T13, T23 |
| FR-DX-08 | AC-28 | T24, T23 |
| FR-FE-01 | AC-20 | T15, T17 |
| FR-FE-02, FR-FE-03, FR-FE-04 | AC-20 | T16 (T17 for health) |
| FR-FE-05 | AC-17, AC-21, AC-30 | T15, T17 |
| FR-FE-06 | AC-16 | T15 |
| FR-FE-07 | AC-18, AC-21 | T15 |
| FR-FE-08 | AC-18 | T18, T19 |
| FR-FE-09 | AC-16, AC-17 | T17, T18, T19 |
| FR-FE-10 | AC-17, AC-22 | T16, T18, T19 |
| FR-FE-11 | AC-31 | T03, T18, T19 |
| FR-QA-01 | AC-24 | T04 |
| FR-QA-02 | AC-24 | T03 |
| FR-QA-03 | AC-24 | T02 |
| FR-QA-04 | AC-24 | T21 |
| FR-QA-05 | AC-25 | T02, T07, T08, T10, T11 |
| FR-QA-06 | AC-25 | T19 |
| FR-QA-07 | AC-26 | T08, T22 |
| FR-QA-08 | AC-23 | T20 |
| FR-QA-09 | AC-32 | T19, T22, T23 |
| FR-DOC-01 | AC-28 | T24, T25 |

### 7.3 Verification log

`verification-log.md` records, for each acceptance criterion, the date, the commit, the command or steps, and the outcome (pass or fail with output). An acceptance criterion counts as met only when the log shows it passing on the final branch commit, or on a later commit that did not touch the related area.

## 8. Migration and compatibility considerations

- **Database:** no new migration. Existing local volumes already have V1 applied, and Flyway reports them up to date. The explicit `clean-disabled` and `validate` settings only make the current safe behaviour explicit.
- **Environment:** environment variable names are unchanged. Existing `.env` files keep working. Values that were silently optional (all credentials) now fail fast if missing; this is intended. `CORS_ALLOWED_ORIGIN` is new and optional.
- **Property keys:** `app.minio.*` becomes `app.storage.*`. These keys are internal (set from environment variables in `application.yml`), so no external configuration changes.
- **API:** status codes are unchanged. Error bodies change from Spring's default error JSON to problem details. The only client of error bodies (`cloud.ts`, unused) already reads `detail`. `/api/health` changes its body (D13). New paths are added.
- **Frontend:** import paths change. User-visible behaviour is unchanged apart from the dialog line. No IndexedDB schema, `.inkproj` format or preference key changes.
- **Visual baselines:** none should change. If the T03 reformat or the T18 dialog line alters a baseline, stop and review. Update a baseline only when the change is intended, and name it in the commit.
- **Developer machines:** `mvn test` keeps working without Docker (unit tests only). `mvn verify` needs Docker for the integration tests, and it fails rather than skips without Docker (D9). The pre-commit hook needs a one-time `git config core.hooksPath .githooks`.
- **Compose:** `api` no longer waits for `minio`, and its healthcheck uses liveness. Scripts that took a healthy `api` to mean storage is ready must check readiness instead (only the verification steps in this plan do that).

## 9. Failure handling and rollback considerations

- **One logical change per commit.** Each task can be reverted with `git revert <sha>` without touching other tasks. T03 (the format-only commit) can be reverted on its own.
- **Never touch a developer's real data.** All Compose verification uses `-p inkspace-verify`, which has its own volumes (`inkspace-verify_pg_data`, `inkspace-verify_minio_data`). Stop the developer's own stack first, because both use the same host ports. `down -v` is run only on the verification project.
- **Backend dependency risk (T02):** if the Testcontainers or Actuator artifacts conflict with the Spring Boot 4 BOM, stop and resolve before T05. Don't pin around the BOM without recording why.
- **MinIO image risk (T10, T13):** if the pinned image cannot be pulled or lacks a usable healthcheck command, apply the alternatives in design §8.4 and record the decision.
- **Health switch (T11):** if Actuator cannot be served under `/api/health` without conflicts, fall back to the custom controller alternative in D1. The frontend contract (200, 503 with status) stays the same.
- **Startup behaviour (T09, D3):** if lazy storage verification causes problems, the previous fail-fast behaviour can be restored by reverting the T09 commit. The interface stays.
- **CI (T22):** if a new job fails on `main` after a push, read `gh run view <id> --log-failed` and fix the cause before pushing anything else. Never stack commits on a red `main`.
- **Pushing** happens only when the user asks. Large or risky parts can go through a PR from the feature branch.

## 10. Documentation updates

| File | Update |
|---|---|
| `README.md` | Correct "Current functionality": cloud UI is a labelled session-only mock, while the backend API exists. Remove "There is deliberately no architecture diagram" and link `docs/`. Describe the health endpoints and the new `/api/health` body. Add frontend-only, hybrid and full-stack commands, `docker compose up --wait`, rebuild and reset (with `down -v` marked destructive), and the pre-commit setup. Change test commands to `npm ci`, `npm run format:check`, `mvn -B clean test` (unit, no Docker) and `mvn -B clean verify` (integration, Docker required). Describe degraded-storage mode (API up, readiness 503) and the full-stack smoke test. Record the MinIO image name, tag, unofficial provenance and its development/test-only status. Align the engine label to the UI (`Rust / WASM`). Add a troubleshooting section: ports in use, missing `.env`, stale preview server on 4173, Flyway checksum errors and local reset, MinIO unhealthy, API unhealthy, WASM not loading. |
| `docs/README.md` | Replace the "no diagrams" text with an index of `architecture/`, `flows/`, `tasks.md` and `../specs/`. |
| `docs/architecture/README.md`, `docs/flows/README.md` | Replace legacy task references (T009, T080 and similar) with feature IDs from `docs/tasks.md`. Note the adapter layer and readiness. |
| `CLAUDE.md` | Add a row to "Which specs cover what": API client, service adapters, backend status → `foundation`. Mention `npm run format:check` in the frontend checks. Change the backend check from `mvn -B clean test` to `mvn -B clean verify` in the commands table, the commit rules and the CI section, and note that `mvn -B clean test` runs unit tests only. |
| `backend/src/main/resources/db/migration/README.md` | Migration conventions (design §7.2). |
| `.env.example`, `frontend/.env.example` | Comment for every variable: purpose, default, and whether it is required. |
| `specs/001-system-foundation/verification-log.md` | Baseline, Compose verification, and final verification evidence. |
| Diagrams | Per design §17.1 (T25). |
| `docs/tasks.md` | Tick F001 only after the definition of done is met and verified. |

## 11. Definition of done

F001 is done when all of the following hold:

- [x] All tasks T01–T25 are complete, or explicitly descoped with the user's approval and recorded.
- [x] Every acceptance criterion AC-01 to AC-32 is recorded as passing in `verification-log.md`.
- [x] `npm ci`, `npm run build`, `npm run lint`, `npm run format:check` and `npm test` pass in `frontend/`.
- [x] `npx playwright test --workers=2` passes on all three browsers, and `visual` passes on chromium with no unintended baseline changes.
- [x] `mvn -B clean test` passes without Docker, and `mvn -B clean verify` passes with Docker, with more than zero integration tests executed.
- [x] `cargo test` passes, and the WASM build is consumed by the Docker frontend (footer shows `Rust / WASM`).
- [x] A fresh `docker compose up --build --wait` is healthy with readiness 200. A start without `minio` gives a healthy `api` with readiness 503 that recovers without a restart. The restart sequence loses no data.
- [x] **Merge gate:** the full-stack Docker and Playwright smoke test (AC-32) passed on the final branch commit and is recorded.
- [x] The app draws, undoes, saves locally and exports with no backend, and falls back to Canvas 2D without the WASM asset. The mock cloud is still labelled as simulated, and the readiness line never implies real cloud saving.
- [x] Existing visual baselines are unchanged. The dialog shows no layout shift in light or dark mode at 390 px and 1440 px.
- [x] No foundation package imports a feature package, and `io.minio` and `okhttp3` are imported only under `dev.inkspace.api.storage.minio`.
- [x] No secrets were added. Error and health responses expose no internals.
- [x] CI on the feature branch is green with the extended jobs.
- [x] README, `docs/` and `CLAUDE.md` are updated, and the changed diagrams are re-rendered without depicting planned work as implemented.
- [x] The shared definition of done in `docs/tasks.md` is satisfied where it applies (Ink & Persimmon styling, light and dark modes, responsive layout and accessibility preserved; no layout shifts or canvas resets).
