# F001 — System Foundation: Specification

| Field | Value |
|---|---|
| Feature | F001 — System Foundation (original F001 Backend Foundation, original F002 Frontend Service Integration) |
| Backlog source | [`docs/tasks.md`](../../docs/tasks.md) |
| Companion documents | [design.md](design.md) · [implementation-plan.md](implementation-plan.md) |
| Status | Approved direction. Gate G0 resolved on 2026-12-20 (see design §16). Nothing in this document is implemented yet unless it is marked **Existing**. |
| Audit date | 2026-12-20, against `main` at `ae31eab` |

Status markers used in this document:

- **Existing (verified):** present in the repository and exercised by a passing check (CI run on `main`, or a local run during this audit).
- **Existing (unverified):** present in the repository, but no check exercises it.
- **Missing:** not present.
- **Proposed:** what F001 will add or change.

---

## 1. Feature overview

F001 turns the existing Inkspace starter into a dependable base for later vertical slices. It covers two parts:

1. **Backend foundation.** A Spring Boot API with clear package boundaries, validated configuration, one error format, health and readiness endpoints, verified PostgreSQL/Flyway and object storage integration, and a reproducible Docker Compose environment.
2. **Frontend service integration.** A single HTTP client, typed service contracts, a strict split between mock and real adapters, explicit adapter selection, and one verified frontend-to-backend call (the readiness check).

F001 adds no product feature. Drawing, editing, local saving and the current mock cloud preview must behave exactly as they do today.

## 2. Problem statement

The repository contains working parts, but they have never been verified together, and they lack the shared conventions that later features need:

- No test starts the Spring application context. Flyway migration, JPA schema validation, MinIO bucket creation and the Docker stack are unverified. The README states that a full Docker build was never run.
- The backend has no shared error format. Errors come from `ResponseStatusException` and the Spring default error page, with `server.error.include-message: always`. That setting can expose internal exception messages.
- `/api/health` returns a static `ok`. It does not report whether PostgreSQL or object storage is reachable.
- The backend fails to start if MinIO is unreachable for about 40 seconds (20 retries, 2 s apart), so a storage outage makes the whole API unavailable.
- Object storage is a concrete MinIO class with no interface, so it cannot be replaced and is hard to test.
- On the frontend, `App.vue` imports mock services directly. The real client (`src/lib/cloud.ts`) is not imported anywhere. It has no timeout, no cancellation and no typed error. Later features have no clear place to plug in real adapters.
- Prettier is installed but not configured or enforced. ESLint does not run in CI or on `tests/`. There are no pre-commit checks. CI runs `mvn -B test` without `clean`.
- The README and `docs/README.md` contain claims that no longer match the code (cloud save is wired to the UI; no diagrams exist).

## 3. Objectives

- O1. Prove that the full stack starts from a clean checkout and survives restarts without data loss.
- O2. Establish backend conventions (packages, configuration, API, errors, validation, logging) that F019–F022 can follow without rework.
- O3. Make PostgreSQL, Flyway and object storage integration verifiable by automated tests.
- O4. Give the frontend one HTTP client and a replaceable adapter layer, with mocks kept separate and clearly labelled.
- O5. Demonstrate one real frontend-to-backend round trip while keeping the app fully usable without a backend.
- O6. Make local checks and CI enforce the same quality gates.

## 4. Existing system assessment

### 4.1 Backend (`backend/`)

| Item | Evidence | Status |
|---|---|---|
| Spring Boot 4.0.10, Java 21, Maven build | `backend/pom.xml` | Existing (verified): CI `mvn -B test` passes |
| Packages `auth`, `config`, `project`, `storage` under `dev.inkspace.api` | source tree | Existing (unverified as a running app) |
| `GET /api/health` returns `{"status":"ok","service":"inkspace-api"}` | `config/HealthController.java` | Existing (unverified). Static, no dependency checks |
| JWT security chain, BCrypt, CORS for one origin | `config/SecurityConfig.java` | Existing. Key-length check unit-tested |
| Register/login, project CRUD with ownership checks | `auth/AuthController.java`, `project/ProjectController.java` | Existing (unverified prototype). Scope of F019/F020 |
| `ObjectStorageService` (MinIO, put/get/delete, bucket creation with retry) | `storage/ObjectStorageService.java` | Existing (unverified). Concrete class, no interface, `throws Exception` |
| Bean Validation starter, used on auth credentials | `pom.xml`, `AuthController` | Existing. No shared validation error format |
| Configuration through `@Value` and env placeholders | `application.yml` | Existing. No typed or validated properties, no profiles |
| Centralized exception handling | none | Missing |
| Readiness endpoint, Actuator | none | Missing |
| Request identifiers, logging configuration | none | Missing |
| Tests | `SecurityConfigTest`, `ProjectTest` (two unit tests) | Existing (verified). No context, database or storage tests |

### 4.2 Database

| Item | Evidence | Status |
|---|---|---|
| Flyway with PostgreSQL module | `pom.xml` | Existing (unverified at runtime) |
| `V1__create_tables.sql`: `app_users`, `projects`, index on `(owner_id, updated_at DESC)` | `db/migration` | Existing (unverified at runtime) |
| `spring.jpa.hibernate.ddl-auto: validate`, `open-in-view: false` | `application.yml` | Existing. Non-destructive by design |
| ERD | `docs/architecture/database.json` / `.svg` | Existing. Matches V1 |

### 4.3 Object storage

| Item | Evidence | Status |
|---|---|---|
| MinIO Java client 9.0.4 with `okhttp-jvm` 5.5.1 | `pom.xml` | Existing (verified compile) |
| Compose image `ghcr.io/intikhab49/minio-from-source:RELEASE.2025-10-15T17-29-55Z` (unofficial) | `compose.yaml`, README | Existing (unverified). Provenance flagged in README |
| MinIO healthcheck uses `curl` inside that image | `compose.yaml` | Existing (unverified). Whether the image ships `curl` is unknown |
| Named volume `minio_data` | `compose.yaml` | Existing (unverified persistence) |

### 4.4 Docker and infrastructure

| Item | Evidence | Status |
|---|---|---|
| Services `frontend`, `api`, `postgres` (17-alpine), `minio`, all bound to `127.0.0.1` | `compose.yaml` | Existing (unverified) |
| `api` waits for healthy `postgres` and `minio` | `compose.yaml` | Existing (unverified) |
| `api` healthcheck | none | Missing |
| `frontend` depends on `api` without a condition; nginx resolves `api` when it starts | `compose.yaml`, `nginx.conf` | Existing. The frontend container cannot start without the `api` container |
| Required variables fail fast when `.env` is missing | none (plain `${VAR}`) | Missing. Compose substitutes empty strings with warnings |
| `.env.example` | root | Existing. Lacks `CORS_ALLOWED_ORIGIN` and frontend variables |
| Multi-stage frontend image builds WASM and Vue, served by nginx with an `/api` proxy | `frontend/Dockerfile`, `nginx.conf` | Existing (unverified) |
| Backend image runs as a non-root user | `backend/Dockerfile` | Existing (unverified) |

### 4.5 Frontend (`frontend/`)

| Item | Evidence | Status |
|---|---|---|
| Vue 3, Vite 8, TypeScript 5.9 `strict: true`, Pinia 3, Tailwind 4 | `package.json`, `tsconfig.json` | Existing (verified): CI build passes |
| Mock services `mockAuth`, `projects`, `sync` with interfaces `AuthService`, `ProjectService`, `SyncService`, and `samples` fixtures in one file | `src/lib/services.ts` | Existing (verified by E2E). Mock and contract share one module |
| UI labels mock cloud explicitly ("Mock cloud", "Simulated", "Session preview only") | `App.vue`, `Gallery.vue`, `frontend/PRODUCT.md` | Existing (verified by `studio.spec.ts`). Must be preserved |
| `App.vue` imports mock implementations directly; `Gallery.vue` imports the `samples` fixture | source | Existing. Components depend on mock modules |
| Real client `src/lib/cloud.ts` (fetch, bearer token, error message parsing) | source | Existing, **not imported anywhere** |
| Timeout, cancellation, typed API errors, configurable base URL | none (`/api` hard-coded) | Missing |
| Vite dev proxy `/api` → `VITE_API_PROXY_TARGET` or `http://localhost:8080` (preview inherits it) | `vite.config.ts` | Existing |
| Local persistence (IndexedDB via Dexie, `.inkproj` ZIP) | `src/lib/projects.ts` | Existing (verified by E2E). Out of F001 scope |

### 4.6 Rust/WASM

| Item | Evidence | Status |
|---|---|---|
| `ink-brush` crate, `paint_patch` export, three unit tests | `rust/ink-brush` | Existing (verified): CI `cargo test` passes |
| `wasm-pack` 0.15.0 build into `frontend/public/wasm` | CI, `frontend/Dockerfile` | Existing (verified in CI) |
| Loader probes `wasm/ink_brush.js` and falls back to Canvas 2D; footer shows `Rust / WASM` or `Canvas 2D` | `src/editor/wasm-brush.ts`, `Workspace.vue` | Existing. The fallback runs in every E2E run, because preview has no WASM. No test asserts the label |
| CI builds WASM but the frontend job does not consume it | `ci.yml` | Existing. Integration is only exercised by the Docker build (unverified) |

### 4.7 Quality tooling

| Item | Evidence | Status |
|---|---|---|
| ESLint 10 (typescript-eslint, eslint-plugin-vue) on `src` | `eslint.config.js` | Existing (verified locally: passes). Not run on `tests/`, not in CI |
| Prettier 3 | `package.json` | Installed only. No config, no script. Check fails on 36 files with defaults, 7 files with `--no-semi --single-quote` |
| Vitest 4 (`src/editor/*.test.ts`) | `package.json` | Existing (verified in CI) |
| Playwright, 3 browsers, `workers: 2`, visual baselines on chromium | `playwright.config.ts` | Existing. Not in CI |
| Git hooks | `.git/hooks` has only samples | Missing |
| CI jobs: frontend (install, build, test), rust (test, wasm-pack), backend (`mvn -B test`) | `.github/workflows/ci.yml` | Existing (verified green). Missing lint, format check, `clean`, E2E, `npm ci` |

### 4.8 Documentation

- `docs/architecture` and `docs/flows` contain Archify models and rendered SVGs. Solid outlines mean "implemented".
- `docs/architecture/system.json` draws the client path `doc → Manual cloud save → Nginx` as implemented, and flows `05-cloud-sync` and `06-authentication` draw client-side sign-in and upload as implemented. The UI actually uses the mock adapters. This is a pre-existing inaccuracy (see design §2.4).
- `README.md` says the repository has no architecture diagram and that users can sign up and save to the cloud from the UI. Both statements are out of date.

## 5. Scope

In scope:

- Backend configuration, package boundaries, API and error conventions, validation format, request IDs, logging, liveness and readiness.
- Verification and hardening of PostgreSQL, Flyway, object storage and Docker Compose, without new business tables.
- A replaceable object storage interface, with the existing MinIO implementation behind it.
- The frontend HTTP client, service contracts, separation of mock and real adapters, adapter selection, and a readiness status in the existing mock cloud dialog.
- ESLint, Prettier, pre-commit checks, test configuration, Playwright foundation tests, and CI gates.
- Verification of the Rust/WASM build and fallback, with no change to the brush.
- README and technical documentation updates, and diagram updates where F001 changes the architecture.

## 6. User stories

- US-1. As a developer, I can clone the repository, copy `.env.example` and run one command to get a working stack, so that I can start feature work without fixing infrastructure first.
- US-2. As a developer, I get a clear error naming the missing setting when configuration is incomplete, so that I don't have to debug a half-started stack.
- US-3. As a developer building a later feature, I follow documented API, error and validation conventions, so that every endpoint behaves consistently.
- US-4. As a developer, I can swap or test object storage behind an interface, so that storage logic is not tied to one vendor client.
- US-5. As a developer, I can run the frontend alone with `npm run dev`, so that I can work on drawing features without Docker.
- US-6. As an artist, I can draw, edit and save locally while the server is down or absent, and I never see a failure that blocks drawing.
- US-7. As an artist, I can see whether the Inkspace server is reachable, and I am never told that a simulated cloud operation reached a real server.
- US-8. As a maintainer, I rely on CI and pre-commit checks to catch lint, format, type, test and build failures before they reach `main`.
- US-9. As an operator of a local stack, I can restart or rebuild containers without losing saved database rows or stored files.

## 7. Functional requirements

Each requirement has a unique ID. Design choices that the requirements depend on are referenced as design decisions D-n (see design §16). All were approved at gate G0.

### 7.1 Backend application foundation (FR-BE)

| ID | Requirement |
|---|---|
| FR-BE-01 | The backend builds and starts from the existing `backend/` Maven project (Java 21, Spring Boot 4) without restructuring the existing `auth` and `project` modules. |
| FR-BE-02 | Backend code is organised into documented package boundaries: configuration, shared API and error handling, health, storage infrastructure, and feature modules. Foundation packages do not depend on feature packages. |
| FR-BE-03 | Application settings come from environment variables bound to typed, validated configuration properties. When a required setting is missing or invalid, startup fails and the log names the setting, never its value. |
| FR-BE-04 | REST endpoints follow the documented conventions for route naming, HTTP methods, content types, success bodies and status codes. |
| FR-BE-05 | Every error response produced by the application, including Spring MVC and Spring Security errors, uses one problem-details format (RFC 9457) with the extension properties `code` and `requestId`. This covers authentication (401), authorization (403), validation and malformed requests (400), unknown resources (404), wrong methods (405), unsupported media types (415), oversized requests (413), conflicts (409), unavailable dependencies (503) and unexpected server errors (500). Unexpected errors return a generic message with no stack trace, exception class, SQL, hostname or internal message. **Excluded from this contract:** Actuator health responses, which keep Actuator's own JSON format, including their 503 status; and errors produced by infrastructure before a request reaches the application, such as nginx or Vite proxy 502/504 responses and nginx 413 responses above `client_max_body_size`. |
| FR-BE-06 | Request validation uses Bean Validation. Validation failures return 400 with a list of field-level errors in the problem-details body. |
| FR-BE-07 | Every request has a request identifier. The API accepts a valid incoming `X-Request-Id` or generates one, returns it in the response header, includes it in error bodies, and adds it to log lines for that request. |
| FR-BE-08 | A public liveness endpoint reports that the process is running, without checking dependencies. |
| FR-BE-09 | A public readiness endpoint reports overall status and per-component status for the database and object storage. It returns 200 when ready and 503 when not, and reveals no hostnames, credentials or exception messages. |
| FR-BE-10 | Application logs go to stdout and include timestamp, level, logger and request ID. Passwords, tokens, secrets, `Authorization` headers and request bodies are never logged. |
| FR-BE-11 | Credentials and sensitive configuration are never exposed through API responses, health output, error bodies or logs. The health endpoints are the only Actuator endpoints exposed. |
| FR-BE-12 | The existing security chain stays the single authentication extension point. Public endpoints are listed explicitly, and every other `/api/**` route requires authentication. Existing auth and project endpoints keep their routes and status codes. |

### 7.2 PostgreSQL and database migrations (FR-DB)

| ID | Requirement |
|---|---|
| FR-DB-01 | The backend connects to PostgreSQL using the configured URL, username and password. |
| FR-DB-02 | Flyway runs pending migrations on startup, before JPA schema validation. |
| FR-DB-03 | The existing `V1__create_tables.sql` applies cleanly to an empty database, and the resulting schema passes Hibernate `validate` against the existing entities. |
| FR-DB-04 | Migration conventions are documented: file naming, forward-only changes, no edits to applied migrations, and one logical change per migration. |
| FR-DB-05 | Database initialization is reproducible. An empty database always reaches the same schema, and repeated startups against a migrated database apply nothing and succeed. |
| FR-DB-06 | Ordinary startup never drops or recreates the schema. `ddl-auto` is `validate` (or `none`), Flyway `clean` is disabled, and no shipped configuration uses `create`, `create-drop` or `update`. |

### 7.3 Object storage foundation (FR-OS)

| ID | Requirement |
|---|---|
| FR-OS-01 | The backend connects to the configured S3-compatible endpoint with the configured credentials. |
| FR-OS-02 | Storage initialization (ensuring the configured bucket exists) is idempotent: the bucket is created when absent and left unchanged when present. Initialization is separate from availability checking. If it fails at startup, it is retried later, and success is never taken as proof that storage is still available. |
| FR-OS-03 | Vendor-specific storage dependencies (the MinIO SDK `io.minio` and its HTTP client `okhttp3`) are confined to the storage infrastructure package `dev.inkspace.api.storage.minio`. Feature, health, configuration and shared code use only the vendor-neutral storage interface and exceptions in `dev.inkspace.api.storage`. |
| FR-OS-04 | Put, get, exists and delete are verified by automated integration tests against a real S3-compatible server. |
| FR-OS-05 | The API starts while storage is unreachable (D3). Readiness performs a live, time-bounded storage check on every request, so it detects storage that becomes unavailable after a successful startup. Storage-dependent requests fail with 503 problem details within the configured timeouts. When storage becomes reachable again, readiness and storage operations recover without restarting the API. |
| FR-OS-06 | Stored objects survive container stop, restart and rebuild by using a named volume. Only an explicit volume removal deletes them. |

### 7.4 Docker and development infrastructure (FR-DX)

| ID | Requirement |
|---|---|
| FR-DX-01 | `docker compose up --build`, run from a clean checkout with a `.env` copied from `.env.example`, starts a working stack. |
| FR-DX-02 | Compose defines `frontend`, `api`, `postgres` and `minio` with documented responsibilities and ports bound to `127.0.0.1`. |
| FR-DX-03 | Service dependencies match what each service needs to start. `api` waits for a healthy `postgres`, because Flyway migrations and schema validation run at startup. `api` does not wait for `minio`, so it can start with storage unavailable (FR-OS-05). The `api` container healthcheck uses liveness, which means the application has started, migrated and is serving. Readiness, including storage, is reported by the readiness endpoint and does not mark the container unhealthy. `frontend` does not require `api` to start. |
| FR-DX-04 | PostgreSQL and object storage data use named volumes. |
| FR-DX-05 | Required environment variables fail fast with a clear message when missing. `.env.example` lists every variable the stack reads, with comments, and contains only labelled local-development values. |
| FR-DX-06 | Container-to-container communication is verified: browser → nginx → `api`, `api` → `postgres`, and `api` → `minio`. |
| FR-DX-07 | Frontend-only development works: `npm run dev` with no backend, and the `frontend` container without `api`, both load the app and allow drawing. |
| FR-DX-08 | Documentation covers startup, shutdown, rebuild, data reset, hybrid development (Vite plus containerised backend) and troubleshooting. |

### 7.5 Frontend service integration foundation (FR-FE)

| ID | Requirement |
|---|---|
| FR-FE-01 | All real HTTP calls go through one shared API client module. No component or store calls `fetch` for API requests. |
| FR-FE-02 | Typed service contracts exist for health, authentication, cloud projects and cloud upload. Components and stores depend on the contracts, not on implementations. |
| FR-FE-03 | Mock adapters and real HTTP adapters live in separate modules. Components never import mock fixtures or adapter modules directly. |
| FR-FE-04 | Adapter selection is explicit and configured in one place. Cloud features default to the mock adapters until their feature (F019/F020) ships. The health service always uses the real adapter. |
| FR-FE-05 | API failures are represented by one typed error that distinguishes network failure, timeout, cancellation, HTTP error (with status, problem-details fields and request ID) and invalid response. |
| FR-FE-06 | The API base URL is configurable, with `/api` as the default. It is routed through the Vite dev and preview proxy and the nginx proxy. |
| FR-FE-07 | Every request accepts an `AbortSignal` and has a default timeout that callers can override. |
| FR-FE-08 | When the backend is unavailable, the app produces no unhandled promise rejections or blocking dialogs. Drawing, editing and local saving work unchanged. |
| FR-FE-09 | The frontend makes one verified backend call: the readiness check. Its result appears in the existing mock cloud dialog as checking, available, degraded or unavailable. The wording describes server reachability only and states that cloud saving in this build is still simulated. A reachable server never implies that real cloud saving is active. |
| FR-FE-10 | Existing mock cloud behaviour, and its explicit "Mock" and "Simulated" labelling, are preserved. No mock result is presented as a real remote operation. |
| FR-FE-11 | The existing frontend mockup is preserved. The only visible change is the status line in the mock cloud dialog, styled with existing dialog styles. Responsive layouts, light and dark modes, local drawing, local saving and the Canvas 2D fallback behave as before. The status line reserves its space before the check finishes, so the result causes no layout shift or flicker. Existing visual baselines do not change. |

### 7.6 Development quality foundation (FR-QA)

| ID | Requirement |
|---|---|
| FR-QA-01 | ESLint runs on frontend `src` and `tests` and passes. |
| FR-QA-02 | Prettier has a committed configuration that matches the current code style, and a format check passes on the frontend. |
| FR-QA-03 | TypeScript strict mode stays enabled, and `vue-tsc --noEmit` passes. |
| FR-QA-04 | A versioned pre-commit check runs the fast frontend checks (lint and format) on commits that touch the frontend. |
| FR-QA-05 | Vitest, backend unit tests and `cargo test` run and pass with the documented commands. Backend unit tests run with `mvn test` and do not need Docker. Backend Testcontainers integration tests run with `mvn verify`. When Docker is unavailable they fail, and they never skip silently. |
| FR-QA-06 | Playwright keeps `workers: 2`. A foundation spec covers the checking, available, degraded and unavailable states, as well as layout stability, and drawing with no backend. A stack smoke spec runs against the Compose stack. |
| FR-QA-07 | CI runs the frontend build, lint, format check, unit tests and chromium E2E, plus backend `mvn -B clean verify` (unit and integration tests), Rust tests and the WASM build. The backend job fails if no integration test ran. |
| FR-QA-08 | The Rust/WASM build and its frontend integration are verified (WASM active in the Docker stack, Canvas 2D fallback without the asset), with no change to brush behaviour. |
| FR-QA-09 | Before F001 is complete or merged, a full-stack smoke test passes: a clean `docker compose up --build --wait` followed by the Playwright stack smoke spec against it. Routine CI runs it only on `main` and on manual dispatch. |

### 7.7 Documentation (FR-DOC)

| ID | Requirement |
|---|---|
| FR-DOC-01 | The README and `docs/` describe the actual state of the system: what is real, what is mocked and what is planned. Diagrams changed by F001 are updated and re-rendered, and no proposed feature is drawn as implemented. |

## 8. Non-functional requirements

Numeric values below are **targets**, not measured results. They are chosen for a single-developer local stack and are re-evaluated in F030.

| ID | Area | Requirement | How it is checked |
|---|---|---|---|
| NFR-01 | Maintainability | No class in the configuration, shared API, health or storage packages imports from `auth` or `project`. Each new foundation class has one responsibility. | Package import check in review (grep), backend tests |
| NFR-02 | Reproducible builds | CI and Docker install frontend dependencies with `npm ci` from `package-lock.json`. Backend versions are managed by the Spring Boot parent or pinned in `pom.xml`. Container images are pinned by tag. Local and CI commands are identical. | CI config review, clean build |
| NFR-03 | Configuration security | No real secret in the repository. `.env` is ignored. Host ports are bound to `127.0.0.1`. Health output exposes component status only. Error bodies never contain stack traces. | Tests on error and health bodies, config review |
| NFR-04 | Local-first independence | The app loads, draws, undoes, saves locally and exports with no backend process running, and needs no network request for those actions. | Existing `studio` and `canvas` E2E running without a backend, plus the foundation spec |
| NFR-05 | Service reliability | When PostgreSQL or storage becomes reachable again, readiness returns to UP without restarting the API. A storage outage does not stop the API from starting. | Integration test, manual Compose check |
| NFR-06 | Data persistence | Database rows and stored objects survive `docker compose restart`, `down`/`up` and `up --build`. Only `down -v` removes them, and the documentation calls it destructive. | Compose verification task |
| NFR-07 | Error handling | Every application error status (400, 401, 403, 404, 405, 409, 413, 415, 500, 503) returns `application/problem+json` with `status`, `title`, `code` and `requestId`, and no internal details. Actuator health responses and proxy-generated errors are excluded (FR-BE-05). | Backend web tests |
| NFR-08 | Frontend responsiveness | API calls never block the main thread or the canvas. Target default timeout: 15 s for JSON requests; target for the readiness check: 5 s. Both are long enough for a cold local JVM response and short enough that a dead backend shows within one dialog interaction. Uploads get their own limits in F020. | Vitest timeout tests, Playwright offline test |
| NFR-09 | Testability | Storage, health and cloud services are interfaces with injectable implementations. The HTTP client can be tested with a stubbed `fetch`. Backend unit tests need no Docker. Backend integration tests use disposable containers. | Test suites exist and pass |
| NFR-10 | Developer experience | Each routine action (full stack, frontend only, hybrid, tests, reset) is one documented command. Every documented failure has a troubleshooting entry. | README review against the commands |

## 9. Acceptance criteria

Each criterion can be verified on its own. "Stack" means the Docker Compose environment.

| ID | Scenario | Given / When / Then | Covers |
|---|---|---|---|
| AC-01 | Fresh stack startup | Given a clean clone, no Inkspace volumes and `.env` copied from `.env.example`, when `docker compose up --build --wait` runs, then all four services report running, `postgres`, `minio` and `api` report healthy, `api` started only after `postgres` became healthy, and `GET /api/health/readiness` returns 200. | FR-BE-01, FR-DX-01, FR-DX-02, FR-DX-03 |
| AC-02 | Missing `.env` or required variable | Given no `.env`, or a required variable removed, when `docker compose up` (or `docker compose config`) runs, then Compose stops with an error naming the variable, and no container starts with empty credentials. | FR-DX-05 |
| AC-03 | Invalid backend configuration | Given the API started with a missing or invalid required property (for example a JWT key shorter than 32 bytes, or a blank storage bucket), when it starts, then it exits non-zero, the log names the property, and the log contains no secret value. | FR-BE-03, FR-BE-11 |
| AC-04 | PostgreSQL initialization | Given an empty database, when the API starts, then `flyway_schema_history` records V1 as successful, `app_users` and `projects` exist, and Hibernate validation passes. | FR-DB-01, FR-DB-02, FR-DB-03, FR-DB-05 |
| AC-05 | Repeated startup | Given a migrated database, when the API restarts, then Flyway applies 0 migrations, existing rows are unchanged, and startup succeeds. | FR-DB-05, FR-DB-06 |
| AC-06 | Migration failure | Given a migration that fails, or an applied migration whose checksum changed, when the API starts, then startup fails with a Flyway error and the schema is not dropped. | FR-DB-04, FR-DB-06 |
| AC-07 | Database unavailable | Given PostgreSQL stopped after the API started, when readiness is requested, then it returns 503 with `db` DOWN, and liveness still returns 200. | FR-BE-08, FR-BE-09, NFR-05 |
| AC-08 | Storage connectivity | Given a reachable S3-compatible server and a missing bucket, when the API starts, then the bucket exists afterwards. Starting again with the bucket present succeeds and leaves its contents unchanged. | FR-OS-01, FR-OS-02 |
| AC-09 | Storage operations | Given the integration test container, when the test puts, reads, checks and deletes an object through the storage interface, then the bytes read equal the bytes written, and `exists` is false after delete. | FR-OS-03, FR-OS-04 |
| AC-10 | Storage outage at runtime | Given an API that started with storage available and readiness at 200, when storage becomes unreachable (container paused or stopped), then the next readiness request returns 503 with `storage` DOWN, without relying on any earlier successful check, and a storage-dependent request returns 503 problem details (`STORAGE_UNAVAILABLE`) within the configured timeout. When storage is reachable again, readiness returns 200 and storage operations succeed, without restarting the API. | FR-OS-02, FR-OS-05, NFR-05 |
| AC-11 | Restart without data loss | Given a stored object and a database row, when the stack runs `restart`, then `down` + `up`, then `up --build`, then the row and the object are still present after each step. | FR-OS-06, FR-DX-04, NFR-06 |
| AC-12 | Health endpoints | Given a running ready API, when `GET /api/health/liveness` and `GET /api/health/readiness` are called without credentials, then both return 200 JSON, and the body contains no hostnames, credentials or version strings. When readiness is DOWN, it returns 503 in Actuator's JSON format with component statuses only. It is not a problem-details body, as FR-BE-05 excludes health responses. | FR-BE-05, FR-BE-08, FR-BE-09, FR-BE-11 |
| AC-13 | Error contract | Given each of these requests: no token on a protected route (401); an expired or wrongly signed token (401); an authenticated request to a route that requires a permission the caller lacks (403, on a test-only route); a malformed JSON body (400); an invalid field (400 with field errors); an authenticated request to an unknown route (404); a wrong method (405); an unsupported content type (415); a multipart upload over the configured limit (413); and a forced internal error (500). When each is sent, then each returns `application/problem+json` with the correct status and `code`, and a `requestId` that matches the `X-Request-Id` response header. No body contains a stack trace, exception class name, SQL, hostname, storage endpoint, token or password. The 500 body has only the generic detail. | FR-BE-04, FR-BE-05, FR-BE-06, FR-BE-07, FR-BE-11, NFR-07 |
| AC-14 | Request ID and logging | Given a request with a valid `X-Request-Id`, when it is processed, then the response echoes the same value and the log lines for it include that value. A request without the header gets a generated ID. Log output for a login request contains no password or token. | FR-BE-07, FR-BE-10 |
| AC-15 | Existing endpoints unchanged | Given the existing auth and project endpoints, when they are called with the existing test inputs, then routes and status codes are unchanged, and protected routes without a token return 401. | FR-BE-12 |
| AC-16 | Frontend-to-backend communication | Given the stack is running, when the user opens the mock cloud dialog at `http://localhost:5173`, then the dialog shows that the server is reachable and that cloud saving is still simulated, and the network log shows one `GET /api/health/readiness` returning 200 through nginx. No other `/api` request is made. | FR-FE-06, FR-FE-09, FR-DX-06 |
| AC-17 | Backend degraded | Given readiness returns 503, when the user opens the mock cloud dialog, then it shows the degraded state, and mock cloud actions remain available and labelled as simulated. | FR-FE-05, FR-FE-09, FR-FE-10 |
| AC-18 | Backend unavailable | Given no backend (connection refused, 502 or timeout), when the user opens the app, draws, undoes, saves locally, exports PNG and opens the mock cloud dialog, then every drawing action succeeds, the dialog shows "unavailable", and the page logs no unhandled rejection. | FR-FE-07, FR-FE-08, NFR-04, NFR-08 |
| AC-19 | Frontend-only operation | Given only `npm run dev` (no Docker), and separately only the `frontend` container, when the app loads, then the welcome page and studio render and drawing works. | FR-DX-07, NFR-04 |
| AC-20 | Adapter separation | Given the source tree, when it is searched, then no `.vue` file imports from a mock or HTTP adapter module or a mock fixture (the `samples` artworks are product content, not a mock), no file outside the API client calls `fetch` for `/api`, and with the default configuration the cloud services resolve to mock adapters. Unit tests assert the selection for each configuration value. | FR-FE-01, FR-FE-02, FR-FE-03, FR-FE-04 |
| AC-21 | HTTP client behaviour | Given a stubbed `fetch`, when the client receives a problem-details error, a non-JSON error, a network failure, a timeout and an abort, then it raises the typed error with the correct kind, status and request ID in each case. | FR-FE-05, FR-FE-07 |
| AC-22 | Mock behaviour preserved | Given the default configuration, when the existing `studio` E2E mock-cloud test runs, then it passes unchanged and the UI still shows "Simulated". | FR-FE-10 |
| AC-23 | Rust/WASM build and fallback | Given CI, when the Rust job runs, then `cargo test` passes and `wasm-pack build` produces `ink_brush.js` and `ink_brush_bg.wasm`. Given the stack, the studio footer shows `Rust / WASM`. Given `vite preview` without the asset, the footer shows `Canvas 2D` and drawing works. | FR-QA-08 |
| AC-24 | Code quality checks | Given a clean checkout, when `npm ci`, `npm run lint`, `npm run format:check`, `npm run build` and `npm test` run in `frontend/`, then all pass. A commit that touches the frontend with a lint error is rejected by the pre-commit check. | FR-QA-01, FR-QA-02, FR-QA-03, FR-QA-04 |
| AC-25 | Automated test suites | Given a machine **without** Docker, when `mvn -B clean test` runs, then the backend unit tests pass. Given a machine with Docker, when `mvn -B clean verify`, `cargo test --manifest-path rust/ink-brush/Cargo.toml` and `npx playwright test --project=chromium --workers=2` run, then all pass, and the Failsafe report shows more than zero integration tests. Given no Docker, when `mvn -B clean verify` runs, then it fails with a Testcontainers error and does not report the integration tests as skipped. | FR-QA-05, FR-QA-06 |
| AC-26 | CI gates | Given a push, when CI runs, then the lint, format, build, unit, chromium E2E, backend `clean verify`, Rust test and WASM build steps all run, any one failure fails the run, and a run in which no backend integration test executed fails. | FR-QA-07 |
| AC-27 | Package boundaries | Given the backend source, when imports are searched, then no class in `config`, `common`, `health` or `storage` imports `dev.inkspace.api.auth` or `dev.inkspace.api.project`, and `io.minio` and `okhttp3` are imported only under `dev.inkspace.api.storage.minio`. | FR-BE-02, FR-OS-03, NFR-01 |
| AC-28 | Documentation accuracy | Given the updated README, when a developer follows it on a clean machine, then each documented command works as described, and the README no longer claims that the UI uses real cloud save. | FR-DX-08, FR-DOC-01 |
| AC-29 | Degraded-storage startup | Given a clean stack and `minio` not running, when `docker compose up -d --wait postgres api` runs, then `api` starts and reports healthy, readiness returns 503 with `db` UP and `storage` DOWN, and a request that does not use storage (for example login) succeeds. When `docker compose up -d --wait minio` runs afterwards, then the bucket is created, readiness returns 200 and a project upload succeeds, without restarting `api`. | FR-DX-03, FR-OS-02, FR-OS-05, NFR-05 |
| AC-30 | Error contract exclusions | Given readiness DOWN and, separately, the `frontend` container running without `api`, when `/api/health/readiness` is requested directly and through nginx, then the direct response is Actuator JSON with status 503, and the nginx response is a proxy 502. The frontend maps both to its own states without treating them as problem details. | FR-BE-05, FR-FE-05 |
| AC-31 | Frontend preservation | Given the updated build, when the existing `visual`, `stability` and `studio` specs run, then they pass with no baseline update. In the mock cloud dialog, in light and dark themes and at 390 px and 1440 px widths, the dialog's bounding box has the same height while checking as after each result, with no layout shift. | FR-FE-11 |
| AC-32 | Full-stack smoke gate | Given the final F001 branch commit, when a clean `docker compose up --build --wait` runs, followed by `PLAYWRIGHT_BASE_URL=http://localhost:5173 npx playwright test tests/stack --project=chromium --workers=2`, then both succeed, and the result is recorded in the verification log (or in a manually dispatched CI `stack` run on that commit) before merge. | FR-QA-09 |

## 10. Dependencies and assumptions

Dependencies:

- Docker Desktop (or Docker Engine) with Compose v2.20 or later, for `--wait`, `${VAR:?}` and health conditions.
- Node 22, Java 21, Maven 3.9, Rust stable with `wasm32-unknown-unknown`, and `wasm-pack` 0.15.0. Locally verified during the audit: Node 22.23, Java 21.0.7, Maven 3.9.11, Cargo 1.100.1, Docker 29.8.2. `wasm-pack` is not installed on the audit machine.
- GitHub-hosted Ubuntu runners provide Docker, which the backend integration tests (`mvn verify`) and the stack smoke job need. Backend unit tests (`mvn test`) need no Docker.

Assumptions (to confirm during implementation):

- A1. The pinned unofficial MinIO image is used for local development and tests only, never for production. Its provenance is documented (design §8.4).
- A2. The existing auth and project endpoints are prototypes owned by F019 and F020. F001 changes only their error body format and their storage dependency type, not their behaviour.
- A3. No foundation-only database table is needed. Readiness uses a connection check, and Flyway's own history table proves migration state.
- A4. The backlog file the request calls `task-list.md` is [`docs/tasks.md`](../../docs/tasks.md). That file names the per-feature plan `tasks.md`. This feature uses `implementation-plan.md`, as requested.
- A5. Browsers in the Playwright matrix support `AbortSignal.timeout` and `AbortSignal.any`. If one does not, the client falls back to a manual `AbortController` (design §5.4).

## 11. Edge cases and failure scenarios

| ID | Scenario | Required behaviour |
|---|---|---|
| E-01 | `.env` missing | Compose fails before starting containers (AC-02). |
| E-02 | Postgres volume exists from an older, incompatible schema | Flyway validation fails and startup stops. The schema is not dropped. The troubleshooting docs explain how to reset local data. |
| E-03 | Storage reachable but credentials wrong | Readiness reports `storage` DOWN. The log names the failure category but not the credential. |
| E-04 | Bucket deleted while the API runs | The next readiness check finds the bucket missing, reports `storage` DOWN and schedules re-initialization. A later check reports UP once the bucket exists again. A storage operation reports 503 until then. The API does not crash. |
| E-05 | Slow or hanging storage | Connect and read timeouts end the call. A request returns 503, and readiness reports DOWN within its shorter probe timeout, instead of hanging. |
| E-15 | Storage available at startup, lost later | Readiness detects the loss on the next request (FR-OS-05). An earlier successful initialization does not mask it. |
| E-06 | Readiness request times out in the browser | The frontend shows "unavailable" and does not retry in a loop. |
| E-07 | nginx running, `api` container absent | Static files are still served. `/api/*` returns 502, which the frontend maps to "unavailable". |
| E-08 | Incoming `X-Request-Id` that is too long or contains invalid characters | It is replaced with a generated ID and is not reflected into logs. |
| E-09 | Malformed JSON, unsupported media type, payload over 25 MiB | 400, 415 and 413 problem details respectively. |
| E-10 | Browser offline (`navigator.onLine` false) | The existing mock offline messages still apply. The readiness check reports "unavailable" without waiting for a timeout when `fetch` fails immediately. |
| E-11 | WASM asset present but corrupt | The loader returns null and Canvas 2D is used, as today. The footer shows `Canvas 2D`. |
| E-12 | Port 4173, 5173, 8080, 5432, 9000 or 9001 already in use | Compose or Vite fails with a port error. Troubleshooting lists how to find the process holding the port. |
| E-13 | Stale `vite preview` server on 4173 | Documented. Playwright reuses it, so developers must stop it before targeted runs (see `CLAUDE.md`). |
| E-14 | A developer without Docker runs backend tests | `mvn test` runs the unit tests and passes. `mvn verify` fails with a clear Testcontainers message and never skips the integration tests silently. The README states that Docker is required for `mvn verify` (D9). |

## 12. Out-of-scope functionality

F001 does not implement:

- New document or raster rendering engines (F002).
- New brush algorithms or changes to `ink-brush` behaviour (F010, F025).
- Advanced drawing tools (F016, F017).
- Full authentication and account management: registration UI wiring, sessions, refresh tokens, password recovery (F019).
- Complete cloud project management: wiring the library or upload UI to the real API, quotas, versioning (F020, F021).
- Cloud synchronization and conflict resolution (F022).
- Production deployment, HTTPS, monitoring, backups and rate limiting (F030).
- Advanced local storage and recovery, OPFS, checkpoints (F004, F008).
- UI redesign. F001 adds one status line inside an existing dialog using existing styles.
- Artwork animation.
- Removing the existing mock adapters. Each feature removes its own mocks.

## 13. Success criteria

F001 is successful when:

- SC-1. Every acceptance criterion in §9 (AC-01 to AC-32) has been executed and passed, with evidence recorded in the verification log (implementation plan §7).
- SC-2. A clean clone reaches a healthy stack with the documented commands only, starts in degraded mode without storage (AC-29), and loses no data in the restart sequence in AC-11.
- SC-2a. The full-stack Docker and Playwright smoke test (AC-32) has passed on the final commit before merge.
- SC-3. CI on the F001 branch is green with the extended gates, and no existing E2E or visual baseline changed unless the change was intended and recorded.
- SC-4. Later features can add an endpoint, a storage call or a real frontend adapter by following the conventions in design.md, without touching foundation code beyond configuration.
- SC-5. The app is fully usable for drawing and local saving with no backend, as before.
