# F001 — System Foundation: Technical Design

| Field | Value |
|---|---|
| Specification | [spec.md](spec.md) |
| Plan | [implementation-plan.md](implementation-plan.md) |
| Status | Approved. All decisions in §16 were resolved at gate G0 on 2026-12-20, with the corrections incorporated. |

This design describes how F001 meets the requirements in spec.md. Requirement IDs (FR-, NFR-, AC-) refer to that document. Existing code is described as it is on `main` at `ae31eab`.

---

## 1. Design overview

F001 keeps the current modular monolith and the current repository layout. It adds a thin layer of shared infrastructure to each side and verifies what already exists:

```mermaid
flowchart LR
  subgraph Browser
    UI["Vue components (unchanged look)"] --> SVC["services/index.ts<br/>adapter selection"]
    SVC --> MOCK["services/mock/*<br/>(auth, projects, sync)"]
    SVC --> HTTP["services/http/*<br/>(health; cloud prototypes unselected)"]
    HTTP --> CLIENT["api/client.ts<br/>timeout · abort · ApiError"]
    UI --> ENGINE["Drawing engine + WASM/Canvas 2D<br/>(no network)"]
  end
  CLIENT -->|"/api via Vite proxy or nginx"| API
  subgraph API["Spring Boot API"]
    RID["RequestIdFilter"] --> SEC["SecurityConfig"]
    SEC --> CTRL["Controllers: auth · project · health"]
    CTRL --> ERR["GlobalExceptionHandler<br/>(problem+json)"]
    CTRL --> STORE["storage: ObjectStorageService (interface)"]
    STORE --> MINIOIMPL["storage.minio: MinioObjectStorageService"]
    CTRL --> JPA["JPA repositories"]
  end
  JPA --> PG[("PostgreSQL 17<br/>Flyway")]
  MINIOIMPL --> S3[("S3-compatible storage<br/>(MinIO)")]
```

Principles:

- **Verify first, change second.** Every existing part gets a test or a recorded manual check before it is modified.
- **Smallest change that establishes the convention.** F001 adds the shared error handler, configuration properties, storage interface, health checks and the frontend client. It does not rewrite the auth or project modules.
- **Local-first is non-negotiable.** No foundation change puts a network call on the drawing or local save path.
- **Mock stays mock.** Cloud UI keeps using the labelled mock adapters until F019 and F020 replace them.

## 2. Existing architecture assessment

### 2.1 Backend

`dev.inkspace.api` contains four packages: `auth` (entity, repository, controller issuing HS256 JWTs), `config` (security, health controller), `project` (entity, repository, multipart controller) and `storage` (MinIO service plus a package-private configuration class in the same file). The structure is a reasonable modular monolith and is kept.

Gaps that the design addresses:

| Gap | Effect | Addressed in |
|---|---|---|
| `@Value` injection with no validation, `JWT_SECRET_BASE64` and storage keys with no defaults | Unclear startup failures | §9.2 |
| `server.error.include-message: always`, no exception handler | Possible leakage of internal messages; inconsistent error bodies | §6, §13 |
| Static `/api/health` | Cannot tell whether the API is ready | §6.6, §11 |
| Startup bucket loop throws after 20 failures | The API cannot start without storage | §8.3 |
| Concrete MinIO class, checked `Exception` everywhere | Not replaceable; storage errors become generic 500s | §8 |
| No context, database or storage tests | Startup, Flyway and storage are unverified | §15 |
| `HealthController` lives in `config` | Package responsibility is unclear | §4 |

### 2.2 Frontend

- `src/lib/services.ts` mixes four concerns: service interfaces, mock implementations (`mockAuth`, `projects`, `sync`), product sample data (`samples`) and a browser download helper.
- `App.vue` imports `mockAuth`, `projects`, `sync` and `download` from that file. `Gallery.vue` imports `samples`.
- `ProjectService.open` also opens **local** and **sample** items (unpacking `.inkproj` files and rasterising sample images), not only mock cloud items.
- `src/lib/cloud.ts` is a real client for the existing backend (bearer token in `sessionStorage`, error parsing that reads `detail` or `message`, ZIP blob responses). Nothing imports it. Its `request` function has no timeout, no cancellation and no typed errors.
- The current contracts do not match the backend. `AuthService.login(email, register)` takes no password. `SyncService.upload` returns simulated states (`'Pending' | 'Conflict' | 'Simulated'`) that the backend does not produce. A real adapter therefore cannot implement today's contracts, which is a key reason why real cloud wiring stays in F019 and F020.

### 2.3 Infrastructure and tooling

See spec §4.4 and §4.7. The main structural issues: the `frontend` container hard-depends on `api` (because nginx resolves `api` when it starts), `api` has no healthcheck, required variables are not enforced, CI lacks lint, format, `clean` and E2E, and there are no Git hooks.

### 2.4 Diagrams

| Diagram | Current content | Accuracy |
|---|---|---|
| `docs/architecture/system.json` / `.svg` | Client: input → engine → WASM or Canvas 2D → document → IndexedDB, and document → *Manual cloud save* → Nginx → REST API → PostgreSQL and MinIO, all solid | The client cloud path is drawn as implemented, but the UI uses mock adapters. The backend part exists but is unverified. |
| `docs/architecture/database.json` / `.svg` | `app_users`, `projects` | Matches V1. |
| `docs/flows/05-cloud-sync.json` | Client nodes *Signed in?*, *Upload via REST* drawn as implemented | The client side is mocked. |
| `docs/flows/06-authentication.json` | Client nodes *Sign in*, *Store session* drawn as implemented | The client side is mocked. |
| `docs/flows/01`–`04`, `07` | Local journey, drawing, layers, autosave, import/export | Not affected by F001. |

## 3. Proposed component changes

| Component | Change | Kind |
|---|---|---|
| `backend/pom.xml` | Add `spring-boot-starter-actuator` (D1). Add test dependencies `spring-boot-testcontainers` and the Testcontainers PostgreSQL and JUnit modules (D9). Exact artifact IDs are taken from the Spring Boot 4.0.10 dependency management during implementation, because Testcontainers 2.x renamed its modules. Declare `maven-failsafe-plugin` (version from the Boot parent) for `*IT` classes with `failIfNoTests=true`. Surefire keeps running `*Test` classes. | Modify |
| `application.yml` | Typed `app.*` keys, Actuator health settings, problem details, safe error settings, Flyway and logging settings | Modify |
| `config/AppProperties` | New `@ConfigurationProperties` record with validation | Add |
| `common/api/*` | `GlobalExceptionHandler`, `ProblemCodes`, `ProblemResponseWriter` (for Spring Security), `RequestIdFilter` | Add |
| `health/StorageHealthIndicator` | Readiness contributor that runs a live storage check | Add |
| `config/HealthController` | Removed. Actuator serves `/api/health` (D1, D13). | Remove |
| `storage/*` | `ObjectStorageService` becomes a vendor-neutral interface, with `StorageAvailability` and the storage exceptions. A new `storage/minio/` package holds `MinioObjectStorageService`, `MinioStorageConfiguration` and `StorageInitializer`. | Refactor |
| `config/SecurityConfig` | Public health paths, a problem-details entry point and access-denied handler, `X-Request-Id` in CORS headers, `@Value` replaced by properties | Modify |
| `project/ProjectController` | One call site updated to `put(key, data, contentType)`. No behaviour change. | Modify (minimal) |
| `compose.yaml`, `.env.example`, `frontend/nginx.conf`, `backend/Dockerfile` | Required variables; `api` depends only on a healthy `postgres`; liveness healthcheck for `api`; decoupled frontend; runtime DNS resolution; complete example environment | Modify |
| `frontend/src/lib/api/client.ts` | Shared HTTP client | Add |
| `frontend/src/lib/services/**` | Contracts, mock adapters (moved), HTTP adapters, selection | Add (split of `services.ts`) |
| `frontend/src/lib/cloud.ts` | Migrated onto the shared client as unselected prototype adapters (D6) | Move/refactor |
| `App.vue`, `Gallery.vue` | Import paths only, plus a readiness line in the existing mock cloud dialog | Modify (minimal) |
| `frontend/vite.config.ts` | Validate `VITE_CLOUD_ADAPTER` at build time | Modify |
| `frontend/playwright.config.ts` | Optional `PLAYWRIGHT_BASE_URL` for the stack smoke test. `workers: 2` unchanged. | Modify |
| `frontend/.prettierrc.json`, `.prettierignore`, `package.json` scripts | Formatting configuration and scripts | Add/modify |
| `.githooks/pre-commit` | Versioned pre-commit check (D8) | Add |
| `.github/workflows/ci.yml` | Lint, format, `npm ci`, `mvn -B clean verify`, chromium E2E job, stack smoke job on `main` and manual dispatch (D11) | Modify |
| `rust/ink-brush` | No change | — |

## 4. Backend module structure

```text
dev.inkspace.api
├── InkspaceApplication
├── config/                 # cross-cutting configuration, no business logic
│   ├── AppProperties       # @ConfigurationProperties("app"), @Validated
│   └── SecurityConfig      # filter chain, JWT beans, CORS, public endpoint allowlist
├── common/
│   └── api/                # shared HTTP conventions
│       ├── GlobalExceptionHandler   # @RestControllerAdvice, extends ResponseEntityExceptionHandler
│       ├── ProblemCodes             # stable machine-readable error codes
│       ├── ProblemResponseWriter    # writes problem+json for Spring Security 401/403
│       └── RequestIdFilter          # X-Request-Id, MDC
├── health/
│   └── StorageHealthIndicator      # readiness contributor; calls ObjectStorageService.checkAvailability()
│                                   # (the DB indicator comes from Actuator)
├── storage/                # vendor-neutral storage port; no project knowledge
│   ├── ObjectStorageService        # interface
│   ├── StorageAvailability         # result of a live check: AVAILABLE / UNAVAILABLE / NOT_INITIALIZED
│   ├── StorageUnavailableException
│   ├── StorageObjectNotFoundException
│   └── minio/              # storage infrastructure boundary: the only place for vendor code
│       ├── MinioObjectStorageService   # implements ObjectStorageService
│       ├── MinioStorageConfiguration   # MinioClient and OkHttp client with timeouts
│       └── StorageInitializer          # bucket creation in the background, retried until it succeeds
├── auth/                   # existing feature module (F019 owns behaviour)
└── project/                # existing feature module (F020 owns behaviour)
```

Dependency rules (NFR-01, FR-OS-03, AC-27):

- `config`, `common`, `health` and `storage` never import `auth` or `project`.
- Feature modules may import `common.api` (exceptions, codes) and `dev.inkspace.api.storage` (interface and exceptions only), never `storage.minio`.
- `io.minio` and `okhttp3` may be imported only by classes in `dev.inkspace.api.storage.minio`. No other package, including `health` and `config`, references vendor types.
- The rules are checked with a grep step in the plan. A dedicated architecture-test library is not added (§16, trade-off T3).

No module is moved except `HealthController`, which is deleted because Actuator replaces it.

## 5. Frontend service architecture

### 5.1 Layout

```text
src/lib/
├── api/
│   └── client.ts          # apiRequest, ApiError, base URL, default timeouts
├── services/
│   ├── contracts.ts       # HealthService, AuthService, ProjectService, SyncService, Item, BackendStatus
│   ├── index.ts           # the only module components import; selects adapters
│   ├── mock/
│   │   ├── auth.ts        # mockAuth (moved verbatim)
│   │   ├── projects.ts    # projects (moved verbatim, see 5.5)
│   │   └── sync.ts        # sync (moved verbatim)
│   └── http/
│       ├── health.ts      # real readiness adapter (selected)
│       └── cloud.ts       # former lib/cloud.ts on the shared client (not selected, D6)
├── samples.ts             # sample artworks (product content, not a mock)
└── download.ts            # browser download helper
```

`services.ts` is removed after the split. Components import from `lib/services` (the folder index), so a later swap from mock to HTTP changes only `index.ts`.

### 5.2 Contracts

```ts
// contracts.ts (illustrative)
export type BackendStatus = 'available' | 'degraded' | 'unavailable'
export interface HealthService {
  /** Resolves with a status and never rejects, except with an AbortError when the caller aborts. */
  readiness(signal?: AbortSignal): Promise<BackendStatus>
}
// AuthService, ProjectService and SyncService keep their current signatures in F001.
// F019 and F020 redefine them when the real adapters replace the mocks (see 2.2).
```

### 5.3 Adapter selection

- `VITE_CLOUD_ADAPTER` selects the auth, projects and sync adapters. In F001 the only accepted value is `mock`, which is also the default. `http` is reserved for F019 and F020. `vite.config.ts` fails the build for any other value, so a typo cannot ship a silently broken bundle and the app never fails at runtime because of this setting (D5).
- The health service always uses the HTTP adapter. In frontend-only mode it simply reports `unavailable`.
- `index.ts` exports one object with all four services. Unit tests import the selection function and assert the result for each input (AC-20).

### 5.4 Shared HTTP client

```ts
// client.ts (illustrative)
export type ApiErrorKind = 'network' | 'timeout' | 'aborted' | 'http' | 'invalid-response'
export class ApiError extends Error {
  kind: ApiErrorKind
  status?: number          // HTTP status for kind 'http'
  code?: string            // problem "code" property
  requestId?: string       // from the problem body or the X-Request-Id header
  fieldErrors?: { field: string; message: string }[]
}
export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  body?: BodyInit | object   // objects are sent as JSON
  headers?: HeadersInit
  signal?: AbortSignal
  timeoutMs?: number         // default API_TIMEOUT_MS
  responseType?: 'json' | 'blob' | 'none'
}
export function apiRequest<T>(path: string, options?: RequestOptions): Promise<T>
```

Behaviour:

- **Base URL:** `import.meta.env.VITE_API_BASE_URL ?? '/api'`, with the path appended. The default relies on the same-origin proxy (§12).
- **Timeout:** default 15 s for JSON requests and 5 s for the readiness check. These are targets (NFR-08). The client creates its own `AbortController`, aborts it from a `setTimeout` deadline, and forwards an abort of the caller's signal to it (§16.1: this works the same in every browser and with fake timers, so no fallback path is needed). A timeout becomes kind `timeout`, a caller abort becomes kind `aborted`, and the two are told apart by checking the caller's signal.
- **Errors:** a `fetch` rejection becomes kind `network`. A non-2xx response becomes kind `http`. If the body is `application/problem+json` or JSON, the client reads `detail`, `title`, `code`, `requestId` and `errors`. Otherwise the message is `Request failed (<status>)`. A JSON parse failure on a 2xx response becomes kind `invalid-response`.
- **No auth hook.** The client adds no credentials of its own; a caller passes headers explicitly. The unselected cloud prototype (`services/http/cloud.ts`) adds `Authorization: Bearer …` to its project calls only, so the token never reaches readiness or sign-in requests (§16.1). F019 owns token storage.
- **No retries.** Retry policy belongs to the features that need it (F022).

### 5.5 Mock adapters

The mocks move file by file without logic changes. That includes `navigator.onLine` handling, the `error@example.com` failure path, the in-memory `remote` map and the `'Simulated'` result. `ProjectService.open` keeps its local and sample branches for now. This mixed responsibility is recorded as known debt for F005 (project library) to split. The UI strings "Mock cloud", "Simulated" and "Session preview only" stay as they are (FR-FE-10).

### 5.6 Readiness in the UI

- **Trigger:** when the existing `Mock cloud` dialog opens, `App.vue` calls `services.health.readiness(signal)`. Closing the dialog aborts the call. Nothing runs at app start, so pages without the dialog make no API request. This keeps the existing E2E runs free of proxy errors.
- **Display:** one line of text inside the dialog, using the dialog's existing paragraph style. No new component, icon, colour or token is added. It is rendered as soon as the dialog opens, in a *checking* state with the same single-line content box, so the result replaces text in place and causes no layout shift or flicker (FR-FE-11). Long translations or narrow widths wrap within the existing dialog width, as the other paragraphs already do.
- **Wording:** the line reports **server reachability only** and must not suggest that cloud saving is real (FR-FE-09). Proposed copy, to be finalised with the `impeccable` skill without changing the layout:
  - checking: *Checking the Inkspace server…*
  - available: *Inkspace server reachable. Cloud saving here is still a preview.*
  - degraded: *Inkspace server reachable, but its storage or database is down.*
  - unavailable: *Inkspace server unavailable. Local work is unaffected.*

  The existing "Session preview only… No remote backup." paragraph and the "Simulate upload" button stay as they are.
- **Unchanged:** the footer button text (`cloudStatus`), the dialog structure, other dialogs, responsive drawers, and light and dark themes. No existing visual baseline covers this dialog, so the existing baselines must not change. Layout stability is asserted with bounding-box checks in `foundation.spec.ts` (§15).
- **Mapping:** HTTP 200 with status `UP` → available. HTTP 503 with an Actuator JSON body → degraded. Network error, timeout, 502, 504, 500 or a non-Actuator body → unavailable. Health and proxy responses are not parsed as problem details (§6.4).

## 6. API conventions

### 6.1 Routes

- All endpoints live under `/api`. Resource collections are plural kebab-case nouns, for example `/api/projects`. Individual resources use `/api/{resource}/{id}` with UUID ids. Sub-resources look like `/api/projects/{id}/file`.
- Prefer resource-oriented routes over verbs. The existing `/api/auth/login` and `/api/auth/register` are accepted exceptions for authentication actions.
- No version prefix (D12). The SPA and the API are built and deployed from one repository. Breaking changes are made in the same commit on both sides, and `/api/v2/...` can be introduced later if third-party clients appear.

### 6.2 Methods and status codes

| Operation | Method | Success | Notes |
|---|---|---|---|
| Read a collection or item | GET | 200 | Lists are JSON arrays. Pagination is introduced by the feature that needs it. |
| Create | POST | 201 | New endpoints add a `Location` header. The existing project create returns 201 without one, which F020 may correct. |
| Replace | PUT | 200 | Returns the updated representation. |
| Partial update | PATCH | 200 | Only when a feature needs it. |
| Delete | DELETE | 204 | Idempotent from the caller's view. |

| Status | Use |
|---|---|
| 400 | Malformed body, invalid parameter, failed validation |
| 401 | Missing, invalid or expired token |
| 403 | Authenticated but not allowed (reserved; ownership currently uses 404) |
| 404 | Unknown resource, or a resource owned by someone else (the existing behaviour does not reveal existence) |
| 405, 415 | Wrong method, unsupported content type |
| 409 | Conflict with current state (for example, email already registered) |
| 413 | Payload larger than the configured limit |
| 500 | Unexpected error, with a generic message |
| 503 | A required dependency (database or storage) is unavailable |

Unknown routes without a token return 401, because every unlisted route requires authentication. With a valid token they return 404. This is intended: route existence is not revealed to anonymous callers.

### 6.3 Success responses

Plain JSON resource representations, with no envelope (`{"data": ...}` is not used). This matches the existing controllers and keeps the frontend typing simple. Timestamps are ISO-8601 UTC strings, and ids are UUID strings. Binary downloads use the correct `Content-Type` and `Content-Disposition`.

### 6.4 Error responses

**Scope of the contract.** The contract applies to every error response that the Spring application produces for `/api/**`, through Spring MVC or Spring Security. Two kinds of response are explicitly **excluded**:

1. **Actuator health responses** (`/api/health`, `/api/health/liveness`, `/api/health/readiness`). They keep Actuator's JSON format, `{"status": ..., "components": ...}`, including when they return 503 (§6.6). Clients interpret them through `status`.
2. **Infrastructure-level errors** produced before a request reaches the application: nginx 502/504 when `api` is absent or slow, nginx 413 above `client_max_body_size 27m`, the Vite dev or preview proxy's error responses, and connection failures. They can be HTML or empty. The frontend client treats any non-problem error body as a generic HTTP error (§5.4).

Coverage inside the contract: 400 (validation, malformed body, type mismatch), 401 (missing, invalid or expired token), 403 (authenticated but not permitted), 404, 405, 409, 413 (Spring multipart limit), 415, 500 and 503.

RFC 9457 problem details through Spring's built-in `ProblemDetail` (`spring.mvc.problemdetails.enabled: true`), plus two extension properties:

```json
{
  "type": "about:blank",
  "title": "Bad Request",
  "status": 400,
  "detail": "Request validation failed",
  "instance": "/api/auth/register",
  "code": "VALIDATION_FAILED",
  "requestId": "3f2a9c1e-...",
  "errors": [
    { "field": "email", "message": "must be a well-formed email address" }
  ]
}
```

- `code` is a stable value from `ProblemCodes`: `VALIDATION_FAILED`, `MALFORMED_REQUEST`, `UNAUTHENTICATED`, `FORBIDDEN`, `NOT_FOUND`, `METHOD_NOT_ALLOWED`, `UNSUPPORTED_MEDIA_TYPE`, `PAYLOAD_TOO_LARGE`, `CONFLICT`, `SERVICE_UNAVAILABLE` (database), `STORAGE_UNAVAILABLE` and `INTERNAL_ERROR`. Features may add codes. Clients branch on `code` or `status`, never on `detail` text.
- `errors` appears only for validation failures (from `MethodArgumentNotValidException`, `HandlerMethodValidationException` and `ConstraintViolationException`).
- `type` stays `about:blank`. Custom type URIs are not introduced until something can resolve them.
- `ResponseStatusException` (used throughout the existing controllers) is mapped with its developer-written reason as `detail`, so existing messages such as "Email already registered" are kept.
- Any other exception is logged with its stack trace at ERROR level, together with the request ID, and returns 500 with the detail "An unexpected error occurred." The body never contains the exception message or class, SQL, hostnames, storage endpoints, bucket names, tokens or passwords. Storage and database exceptions map to 503 with fixed, generic details ("Storage is temporarily unavailable." / "The service is temporarily unavailable.").
- 401 bodies never echo the submitted token. No current endpoint returns 403 (ownership failures return 404), so the 403 path is verified through a test-only route that requires a scope the test token lacks.
- Spring Security failures bypass MVC. A custom `AuthenticationEntryPoint` and `AccessDeniedHandler` use `ProblemResponseWriter` to write the same format for 401 and 403. The resource server's `WWW-Authenticate` header is kept.
- `server.error.include-message`, `include-stacktrace` and `include-binding-errors` are set to `never`. `/error` dispatches are permitted in the security chain so that container-level errors (for example, a multipart size limit) also produce problem details.

### 6.5 Request identifiers

`RequestIdFilter` runs at the highest precedence, before Spring Security:

1. It reads `X-Request-Id`. The value is accepted only if it matches `^[A-Za-z0-9._-]{1,64}$`. Otherwise a new random UUID is generated, which prevents log injection (spec E-08).
2. It stores the ID in the SLF4J MDC as `requestId`, sets the response header, and clears the MDC in `finally`.
3. Problem bodies read the ID from the MDC.

CORS adds `X-Request-Id` to the allowed and exposed headers, which matters only for cross-origin development. The default path is same-origin through a proxy.

### 6.6 Health endpoints (D1, D13)

Served by Spring Boot Actuator on the application port:

```yaml
management:
  endpoints.web:
    base-path: /api
    exposure.include: health
  endpoint.health:
    probes.enabled: true
    show-details: never
    show-components: always
    group.readiness.include: readinessState,db,storage
  info.env.enabled: false
```

| Path | Meaning | Checks | Status codes |
|---|---|---|---|
| `GET /api/health/liveness` | The process is running | liveness state only | 200; 503 only if Spring marks the app broken |
| `GET /api/health/readiness` | The API and its dependencies can serve requests | readiness state, `db` (a bounded connection check, see below), `storage` (a live `checkAvailability()` call on every request, §8.3) | 200 UP, 503 DOWN |
| `GET /api/health` | Aggregate of all indicators | all | 200 or 503 |

The body shows status values only, for example `{"status":"DOWN","components":{"db":{"status":"UP"},"storage":{"status":"DOWN"}}}`. There are no details, hostnames or messages (FR-BE-09, FR-BE-11). These bodies are outside the problem-details contract (§6.4). All three paths are `permitAll` for GET. No other Actuator endpoint is exposed.

Readiness bound: Actuator runs the readiness contributors one after another. The `db` contributor is a custom `DatabaseHealthIndicator` (bean `dbHealthIndicator`, replacing Actuator's): it borrows and validates a connection on a separate thread and reports DOWN after 2 s. The storage probe client's call timeout is also 2 s. Readiness therefore answers in about 4 s at worst, when both dependencies hang, and in about 2 s when one does (§16.1).

Roles: the **Docker healthcheck uses liveness**. After startup, liveness means the context started, Flyway migrated and the web server is serving. **Readiness** is what the frontend and the verification steps check. Keeping storage out of the container healthcheck lets the `api` container be healthy while storage is down (FR-DX-03, AC-29).

Compatibility: today `/api/health` returns `{"status":"ok","service":"inkspace-api"}`. After F001 it returns Actuator's `{"status":"UP",...}`. The only known consumer is the README, so the change is documented there.

### 6.7 Authentication extension points

- `SecurityConfig` stays the single place for access rules. Public endpoints are listed explicitly: `POST /api/auth/login`, `POST /api/auth/register`, `GET /api/health/**`, and the `/error` dispatch. Everything else under `/api/**` requires a valid bearer JWT.
- Controllers receive identity as `JwtAuthenticationToken`, as they do today. F019 may introduce a small `CurrentUser` abstraction. F001 does not.
- Frontend: the shared client accepts per-request headers. F019 decides how its adapters attach tokens; the prototype adapter shows one way (§5.4).

## 7. Database configuration and migration strategy

### 7.1 Configuration

```yaml
spring:
  datasource:
    url: ${DB_URL:jdbc:postgresql://localhost:5432/inkspace}
    username: ${DB_USERNAME:inkspace}
    password: ${DB_PASSWORD:}
    hikari:
      connection-timeout: 5000      # target: fail a request fast when Postgres is down
  jpa:
    hibernate.ddl-auto: validate
    open-in-view: false
  flyway:
    enabled: true
    clean-disabled: true            # explicit, even though it is Flyway's default
    validate-on-migrate: true
    baseline-on-migrate: false
```

The application can start while PostgreSQL is down, which Hikari allows. Flyway, however, runs during context startup and needs the database, so startup **does** require the database. That is the intended behaviour: the database is the API's primary store, and Compose orders startup with `service_healthy`. After startup, losing the database shows up in readiness and as 503 on database-backed requests (spec AC-07). Mapping `DataAccessResourceFailureException` and `CannotCreateTransactionException` to 503 `SERVICE_UNAVAILABLE` is part of `GlobalExceptionHandler`.

### 7.2 Conventions (FR-DB-04)

- Location: `backend/src/main/resources/db/migration`.
- Naming: `V<n>__<snake_case_description>.sql`, with `n` increasing by 1 and no gaps. Repeatable `R__` migrations only for views or functions, if ever needed.
- Applied migrations are immutable. Checksum validation enforces this, and a fix is a new migration.
- Forward-only. Rollback means writing a compensating migration. `flyway clean` is never used outside disposable test databases.
- One logical change per migration. Constraints and indexes are explicit. Table names are plural snake_case. Primary keys are `UUID` generated by the application (the existing pattern). Timestamps are `TIMESTAMPTZ`.
- Each migration ships with the entity change that needs it and is verified by the context-load integration test, which runs Hibernate `validate`.
- F001 adds **no migration** (spec A3). The ERD does not change.

### 7.3 Reproducibility

The integration test starts `postgres:17-alpine` (the same image as Compose), runs the application context, and asserts that:

1. `flyway_schema_history` has V1 marked successful.
2. Both tables and the index exist.
3. A second Flyway `migrate()` on the same database applies 0 migrations.

The Compose verification repeats points 1 and 3 against the named volume.

## 8. Object storage integration

### 8.1 Interface

```java
// dev.inkspace.api.storage — vendor-neutral
public interface ObjectStorageService {
    void put(String key, byte[] data, String contentType);
    byte[] get(String key);          // throws StorageObjectNotFoundException
    boolean exists(String key);
    void delete(String key);         // no error if the object is absent
    StorageAvailability checkAvailability();   // live, time-bounded probe; never throws
}

public enum StorageAvailability { AVAILABLE, UNAVAILABLE, NOT_INITIALIZED }
```

Initialization (creating the bucket) is **not** part of this interface. It is an infrastructure concern of `storage.minio.StorageInitializer`, so feature code cannot depend on it.

- All methods throw unchecked exceptions: `StorageUnavailableException` for connectivity, timeout or credential failures (→ 503 `STORAGE_UNAVAILABLE`) and `StorageObjectNotFoundException` (→ 404 `NOT_FOUND`).
- Byte arrays match the existing 25 MiB limit and the existing controller. Streaming variants are left to F020 if larger files are needed.
- Keys are opaque strings, and the storage layer knows nothing about projects or owners. The existing key scheme `<ownerId>/<projectId>.inkproj` stays in `project.Project` (F020 owns it).
- Keeping the interface name `ObjectStorageService` means `ProjectController` changes only at its `put` call, which now passes `"application/zip"`.

### 8.2 MinIO implementation (`dev.inkspace.api.storage.minio`)

- `MinioStorageConfiguration` builds two `MinioClient` instances that share endpoint and credentials but use different OkHttp timeouts. The **operations client** has targets of 5 s connect and 30 s read and write, enough for a 25 MiB local transfer. The **probe client** has 2 s for connect and read and a 2 s limit on the whole call, so that a hung endpoint cannot stall readiness. Both clients set the region (`us-east-1`), which stops the SDK from asking the server for the bucket's region before each call (§16.1).
- Endpoint, access key, secret key and bucket come from `AppProperties.storage` (§9.2).
- Vendor exceptions (`ErrorResponseException` with code `NoSuchKey`, `IOException`, `MinioException`) are translated to the two storage exceptions. Credentials, endpoints and bucket names never appear in exception messages that can reach a response.

### 8.3 Initialization, live availability and recovery (D3)

Two separate concerns:

| Concern | Owner | Behaviour |
|---|---|---|
| **Initialization:** make sure the bucket exists | `StorageInitializer` | Attempts run on one background thread through the probe client, so startup never waits for storage. The first attempt starts with the application. On failure it logs one WARN with the failure category only, then retries every 5 s until it succeeds. A readiness check that finds the bucket missing, or an operation that arrives before the bucket is ready, starts an attempt at once. An operation waits at most 5 s for the bucket and then fails with 503 `STORAGE_UNAVAILABLE`. It is idempotent (create only if absent) and allows one attempt at a time; an attempt that started before the bucket was reported missing does not count. Its success is recorded only to avoid redundant *create* calls, and **never** counts as evidence of availability (§16.1). |
| **Live availability:** can storage serve requests now? | `MinioObjectStorageService.checkAvailability()` | Every call performs a real `bucketExists` request through the probe client. Results: reachable and bucket present → `AVAILABLE`; reachable and bucket missing → `NOT_INITIALIZED`, which also triggers re-initialization; connection, timeout or credential failure → `UNAVAILABLE`. Results are not cached between readiness requests. |

Consequences:

- **Startup without storage (AC-29):** the API starts, readiness reports `storage` DOWN, and the background retry creates the bucket within about 5 s of storage appearing (sooner if a readiness check or operation arrives first). Readiness then returns UP with no restart.
- **Outage after a successful startup (AC-10):** the next readiness request fails its live probe and reports DOWN, even though initialization had succeeded earlier. Operations fail with `StorageUnavailableException` (503) within the operation timeouts. When storage comes back, the next probe reports UP.
- **Bucket deleted at runtime (E-04):** the probe returns `NOT_INITIALIZED` (readiness DOWN) and re-initialization recreates the bucket.
- `StorageHealthIndicator` maps `AVAILABLE` to UP, and `UNAVAILABLE` or `NOT_INITIALIZED` to DOWN, without details.
- The container healthcheck uses liveness, not readiness (§6.6). Readiness is called on demand, by the frontend dialog and by verification steps, so a live probe on each request causes negligible load.
- This replaces today's 20 × 2 s retry loop, which kills the application when storage is down.

### 8.4 Storage distribution

- Local development: `ghcr.io/intikhab49/minio-from-source:RELEASE.2025-10-15T17-29-55Z`, a community build of MinIO from source, because upstream changed its Docker distribution in 2025. It is pinned by tag. Risks: unofficial provenance, unknown update cadence, and the AGPL-3.0 licence of MinIO. Approved for local development and automated tests only, never for production (spec A1, D10). The README records the image name, tag, the fact that it is not published by MinIO, and these risks. Alternatives, if not approved: another S3-compatible server such as SeaweedFS or Garage, or a self-built image. Because of the interface, either swap touches only Compose and configuration.
- Integration tests use the same image through a generic Testcontainers container, for parity (D10).
- Whether the image contains `curl` for the existing Compose healthcheck is unverified. If it does not, the healthcheck switches to `mc ready local` (if `mc` is present) or a TCP check (plan T11).

### 8.5 Separation from cloud project logic

Storage provides bytes by key and readiness. Ownership, key naming, metadata, versioning, quotas and orphan cleanup belong to F020 and F021.

## 9. Environment and configuration management

### 9.1 Ownership of variables

| Variable | Defined in | Read by | Required | Notes |
|---|---|---|---|---|
| `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD` | `.env` | Compose → `postgres`, `api` (as `DB_*`) | yes (`${VAR:?}`) | |
| `MINIO_ROOT_USER`, `MINIO_ROOT_PASSWORD` | `.env` | Compose → `minio`, `api` (as `MINIO_ACCESS_KEY`/`MINIO_SECRET_KEY`) | yes | |
| `MINIO_BUCKET` | `.env` | `api` | yes | |
| `JWT_SECRET_BASE64` | `.env` | `api` | yes | at least 32 bytes after Base64 decoding, already validated |
| `CORS_ALLOWED_ORIGIN` | `.env` (new, optional) | `api` | no, default `http://localhost:5173` | currently hard-coded in Compose |
| `DB_URL`, `DB_USERNAME`, `DB_PASSWORD`, `MINIO_URL`, `MINIO_ACCESS_KEY`, `MINIO_SECRET_KEY` | Compose (derived) or the shell when running the jar directly | `api` | yes, with local defaults for URL and username only | |
| `VITE_API_BASE_URL` | `frontend/.env.local` or a build argument | frontend build | no, default `/api` | |
| `VITE_API_PROXY_TARGET` | shell or `frontend/.env.local` | Vite dev and preview | no, default `http://localhost:8080` | already exists |
| `VITE_CLOUD_ADAPTER` | `frontend/.env.local` | frontend build | no, default `mock` | only `mock` accepted in F001 |
| `PLAYWRIGHT_BASE_URL` | shell | Playwright | no | stack smoke only |

New file `frontend/.env.example` documents the `VITE_*` variables. The root `.gitignore` already ignores `.env` and `.env.*` and keeps `.env.example` at any depth.

### 9.2 Backend typed properties

```java
@Validated
@ConfigurationProperties("app")
public record AppProperties(
    @NotBlank String jwtSecretBase64,
    @NotBlank String corsOrigin,
    @Valid @NotNull Storage storage) {
  public record Storage(@NotBlank String endpoint, @NotBlank String accessKey,
                        @NotBlank String secretKey, @NotBlank String bucket) {}
}
```

In `application.yml`, the keys keep their existing environment variable names, with empty defaults so that validation, not placeholder resolution, reports a missing value:

```yaml
app:
  jwt-secret-base64: ${JWT_SECRET_BASE64:}
  cors-origin: ${CORS_ALLOWED_ORIGIN:http://localhost:5173}
  storage:
    endpoint: ${MINIO_URL:http://localhost:9000}
    access-key: ${MINIO_ACCESS_KEY:}
    secret-key: ${MINIO_SECRET_KEY:}
    bucket: ${MINIO_BUCKET:inkspace-projects}
```

A binding failure prints the property name and the constraint (for example, `app.storage.secretKey must not be blank`). It does not print the value. The record's generated `toString` would include secrets, so it is overridden to redact them, and the record is never logged.

No Spring profiles are added. Environment variables cover local, Compose and CI. Tests set properties through `@DynamicPropertySource` or `@ServiceConnection`.

### 9.3 Logging

```yaml
logging:
  pattern:
    level: "%5p [%X{requestId:-}]"
  level:
    root: INFO
    dev.inkspace: INFO
```

Rules: no request or response body logging, no header dumps, and no logging of `AppProperties`. Exceptions with a status of 500 or higher are logged once, by the global handler. 4xx responses are logged at DEBUG at most. Structured JSON logs are deferred to F030.

## 10. Docker service configuration

| Service | Image / build | Responsibility | Host port (127.0.0.1) | Internal address | Volume |
|---|---|---|---|---|---|
| `frontend` | `frontend/Dockerfile` (Rust → WASM, Vue build, nginx) | Serves the SPA and proxies `/api/` to `api:8080` | 5173 → 80 | `frontend:80` | — |
| `api` | `backend/Dockerfile` (Maven build, Temurin 21 JRE, non-root) | REST API, Flyway, storage access | 8080 | `api:8080` | — |
| `postgres` | `postgres:17-alpine` | Relational metadata | 5432 | `postgres:5432` | `pg_data:/var/lib/postgresql/data` |
| `minio` | pinned community MinIO (§8.4) | Object storage, S3 API and console | 9000, 9001 | `minio:9000` | `minio_data:/data` |

All services share the default Compose network. Host ports stay bound to `127.0.0.1`. Postgres stays on major version 17; a major upgrade changes the data directory layout and needs a dump and restore, which is out of scope.

Planned Compose changes:

```yaml
services:
  frontend:
    # depends_on removed: the SPA must start without the API (FR-DX-07)
  api:
    environment:
      DB_PASSWORD: ${POSTGRES_PASSWORD:?Set POSTGRES_PASSWORD in .env (copy .env.example)}
      JWT_SECRET_BASE64: ${JWT_SECRET_BASE64:?Set JWT_SECRET_BASE64 in .env}
      CORS_ALLOWED_ORIGIN: ${CORS_ALLOWED_ORIGIN:-http://localhost:5173}
      # ... every credential uses ${VAR:?message}
    healthcheck:
      test: ["CMD-SHELL", "curl -fsS http://localhost:8080/api/health/liveness >/dev/null || exit 1"]
      interval: 10s
      timeout: 3s
      retries: 12
      start_period: 60s
    depends_on:
      postgres: { condition: service_healthy }   # required: Flyway and schema validation run at startup
      # minio is deliberately NOT a dependency: the API starts with storage unavailable (FR-OS-05)
  minio:
    # unchanged service; keeps its own healthcheck for `docker compose up --wait` and diagnostics
```

- The API healthcheck needs `curl` in `eclipse-temurin:21-jre`. It is believed to be present but unverified. If it is missing, the Dockerfile installs it, or the check uses `wget` (plan T13).
- `api` waits only for `postgres`. **Healthy stack:** `docker compose up --build --wait` returns when all services with healthchecks are healthy. `api` may start before `minio` is ready; readiness then reports `storage` DOWN briefly and becomes UP on its own (§8.3), and verification asserts readiness 200 after `--wait` (AC-01). **Degraded storage:** `docker compose up -d --wait postgres api` starts the API without `minio`, and the container is healthy (liveness) while readiness reports 503 (AC-29).
- The liveness healthcheck is deliberate. A readiness-based healthcheck would mark `api` unhealthy whenever storage is down, which contradicts the requirement that the API runs in degraded mode.
- nginx resolves `api` at request time instead of at startup:

```nginx
resolver 127.0.0.11 valid=10s ipv6=off;
location /api/ {
  set $api_upstream http://api:8080;
  proxy_pass $api_upstream;          # with a variable and no URI part, the original request URI is passed unchanged
  proxy_connect_timeout 5s;
  proxy_read_timeout 60s;
  # existing proxy_set_header lines are kept
}
```

With this change, `docker compose up frontend` starts on its own. `/api/*` returns 502 until `api` exists.

Build and startup behaviour: `docker compose up --build` rebuilds the images and recreates changed containers. Named volumes persist. `docker compose down -v` is the only command that deletes data, and the README labels it destructive.

Hybrid development: `docker compose up -d --build api postgres minio`, then `npm run dev` in `frontend/`. Vite proxies `/api` to `localhost:8080` (FR-DX-07, FR-DX-08).

## 11. Service startup and readiness flow

```mermaid
sequenceDiagram
  participant C as docker compose
  participant PG as postgres
  participant S3 as minio
  participant API as api (Spring Boot)
  participant FE as frontend (nginx)
  C->>PG: start
  C->>S3: start (not a dependency of api)
  C->>FE: start (independent)
  PG-->>C: pg_isready OK (healthy)
  C->>API: start (depends_on: postgres healthy only)
  API->>API: bind and validate AppProperties (fail fast)
  API->>PG: Flyway migrate (V1 once, then no-op)
  API->>API: Hibernate validate schema
  API->>S3: StorageInitializer: ensure bucket in the background (WARN on failure, retry every 5 s)
  API-->>C: liveness 200 → container healthy
  S3-->>C: health/live OK (healthy)
  Note over API,S3: Readiness = live probe on each request: storage DOWN until reachable, then UP.<br/>A later outage is detected on the next probe and recovers without a restart.
```

## 12. Frontend-to-backend request flow

```mermaid
sequenceDiagram
  participant U as User
  participant D as Mock cloud dialog (App.vue)
  participant H as services.health (http adapter)
  participant K as api/client.ts
  participant P as Proxy (Vite dev/preview or nginx)
  participant A as api
  U->>D: open dialog
  D->>H: readiness(signal)
  H->>K: GET /health/readiness, timeout 5 s
  K->>P: GET /api/health/readiness
  alt API ready
    P->>A: forward
    A-->>K: 200 {"status":"UP"}
    H-->>D: available
  else dependency down
    A-->>K: 503 {"status":"DOWN",...}
    H-->>D: degraded
  else API absent or slow
    P-->>K: 502 / connection refused / timeout
    H-->>D: unavailable
  end
  U->>D: close dialog
  D->>H: abort()
```

Drawing, undo, local autosave and export never enter this flow.

## 13. Error handling and failure recovery

| Failure | Backend behaviour | Frontend behaviour |
|---|---|---|
| Missing or invalid configuration | Startup fails, naming the property | n/a |
| Missing `.env` value | Compose refuses to start | n/a |
| Database down at startup | Flyway fails and the container exits; Compose ordering normally prevents this | n/a |
| Database down at runtime | Readiness 503 (`db` DOWN); data requests 503 `SERVICE_UNAVAILABLE` | Degraded state; drawing unaffected |
| Storage down at startup | API starts and its container is healthy (liveness); readiness 503; initialization retried in the background every 5 s; recovers without a restart | Degraded state |
| Storage lost after startup | Next readiness probe 503 (no cached success); storage requests 503 `STORAGE_UNAVAILABLE`; next probe after recovery 200 | Degraded state |
| Storage slow | Request ends after the client timeout; 503 | n/a in F001 |
| API down | n/a | Unavailable state; no retries loop; no unhandled rejections |
| Validation, malformed body, wrong method or type, too large | 400 / 405 / 415 / 413 problem details | `ApiError` kind `http` with `code` and `fieldErrors` |
| Missing or invalid token, not permitted | 401 / 403 problem details (Spring Security writer) | `ApiError` kind `http` |
| Proxy error (nginx/Vite 502, 504, 413) | Not produced by the application; outside the contract | `ApiError` kind `http`, generic message |
| Unexpected exception | 500 generic problem details, logged once with the request ID | `ApiError` kind `http` |
| Flyway checksum mismatch | Startup fails; data untouched | n/a |
| WASM load failure | n/a | Canvas 2D fallback (existing) |

Recovery: no component holds state that needs manual repair after a dependency outage. Restarting a container never removes data (§10).

## 14. Security considerations

- **Secrets:** only labelled local-development values in `.env.example`. `.env` is git-ignored. Compose fails on missing values instead of falling back to empty credentials. `AppProperties` redacts secrets in `toString`.
- **Exposure:** only health endpoints from Actuator, with no details. `server.error.*` set to `never`. Generic 500 messages. Storage and database exception texts are never returned to clients.
- **Network:** host ports are bound to `127.0.0.1`, as today. The MinIO console stays local-only.
- **Headers:** `X-Request-Id` is validated before use (log injection). CORS allows a single configured origin.
- **Authentication:** unchanged in behaviour. Health endpoints are deliberately public and reveal only UP or DOWN. The JWT key-length check is kept.
- **Supply chain:** the unofficial MinIO image is documented (§8.4). Images are pinned by tag; pinning by digest is deferred to F030. `npm ci` uses the lockfile.
- **Deferred to F030:** HTTPS, rate limiting, security headers at nginx, production secrets management, monitoring.

## 15. Testing strategy

| Layer | What | Tool | Location |
|---|---|---|---|
| Backend unit (`*Test`, Surefire, `mvn test`, **no Docker**) | `AppProperties` validation and redaction; `RequestIdFilter` (accept, reject, generate); exception-to-problem mapping for 400/401/403/404/405/409/413/415/500/503, including sensitive-data assertions (403 and 500 through test-only controllers in a `@WebMvcTest` slice); `StorageInitializer` and `checkAvailability()` with a mocked `MinioClient` (no cached success, `NOT_INITIALIZED` triggers re-initialization, timeouts map to `UNAVAILABLE`); storage exception translation; health indicator mapping | JUnit 5, Mockito, `MockMvc` | `backend/src/test/java/.../{config,common,health,storage}` |
| Backend integration (`*IT`, Failsafe, `mvn verify`, **Docker required**) | Context loads against real Postgres; Flyway V1 applied, then a second migrate is a no-op; Hibernate validate; storage put/get/exists/delete and bucket creation; startup with storage unreachable, then recovery; outage after a successful startup detected by readiness, then recovery without a restart; database outage in readiness; problem+json end to end with the real security chain; existing auth and project status codes | `@SpringBootTest` + Testcontainers (`postgres:17-alpine`, pinned MinIO image) | `backend/src/test/java/.../integration` |
| Frontend unit | `apiRequest`: success, problem parsing, non-JSON error, network, timeout, abort, invalid JSON; health mapping (Actuator and proxy bodies are not treated as problems); adapter selection; mock adapters unchanged (moved tests) | Vitest with stubbed `fetch` and fake timers | `frontend/src/lib/**/*.test.ts` |
| E2E (preview) | `foundation.spec.ts`: dialog shows checking, then available, degraded or unavailable (via `page.route`), with wording that never claims real cloud saving; dialog bounding box stable between checking and result, in light and dark themes at 390 px and 1440 px; drawing, undo, local save and export with `/api` aborted; no `pageerror`; footer shows `Canvas 2D` without the WASM asset | Playwright, chromium first, then all browsers before commit | `frontend/tests/foundation.spec.ts` |
| E2E (stack) | Against Compose on 5173: readiness available through nginx; footer shows `Rust / WASM`. **Required to pass before F001 is complete or merged** (FR-QA-09) | Playwright with `PLAYWRIGHT_BASE_URL` | `frontend/tests/stack/smoke.spec.ts` |
| Regression | Existing `canvas`, `controls`, `dropdown`, `recovery`, `stability`, `studio` and `visual` specs pass with no baseline update | Playwright | existing |
| Rust | `cargo test`; `wasm-pack build` | cargo, wasm-pack | CI |
| Infrastructure | Healthy fresh start, degraded-storage start, missing env, restart persistence, frontend-only container | Manual script steps recorded in the verification log | plan §7 |

Silent skipping is prevented in two ways. Integration tests do not use `@Testcontainers(disabledWithoutDocker = true)`, so a missing Docker daemon fails `mvn verify`. Failsafe runs with `failIfNoTests=true`, so a misconfigured include pattern also fails the build.

The F001 branch adds a `foundation` row to the "Which specs cover what" table in `CLAUDE.md`: "API client, service adapters, backend status → `foundation`".

## 16. Architectural decisions and trade-offs

All decisions were resolved at gate G0 on 2026-12-20. Where approval came with a correction, the decision text includes it.

| ID | Decision | Alternatives considered | Status |
|---|---|---|---|
| D1 | Spring Boot Actuator serves liveness and readiness under `/api/health` | A custom controller would re-implement probe state, aggregation and status codes | **Approved** |
| D2 | RFC 9457 problem details through Spring `ProblemDetail`, plus `code` and `requestId`. Actuator health responses and infrastructure proxy errors are excluded from the contract (§6.4) | A custom envelope | **Approved, with correction** |
| D3 | The API starts when storage is unavailable. Storage initialization is separate from live availability checking. Readiness probes storage live on every request (no cached success), so it detects outages after startup and recovers without a restart (§8.3). Compose makes `api` depend on a healthy `postgres` only, and the `api` healthcheck uses liveness (§10) | Fail fast (the current behaviour); a cached initialization flag (rejected: it would hide runtime outages) | **Approved, with correction** |
| D4 | The frontend checks readiness only when the mock cloud dialog opens. The wording separates server reachability from real cloud functionality, and the line reserves its space to avoid layout shift (§5.6) | Checking at app start or polling; a footer indicator | **Approved, with correction** |
| D5 | Build-time `VITE_CLOUD_ADAPTER`, with only `mock` valid until F019 and F020, validated in `vite.config.ts` | A runtime toggle; per-service flags | **Approved** |
| D6 | Keep `lib/cloud.ts` and move it onto the shared client as unselected prototype HTTP adapters with unit tests. Real cloud functionality stays inactive | Delete it; leave it unchanged | **Approved** |
| D7 | Prettier `{"semi": false, "singleQuote": true}`, matching the existing style (7 files to reformat), in one isolated commit | Prettier defaults (36 files reformatted) | **Approved** |
| D8 | Versioned `.githooks/pre-commit`, enabled with `git config core.hooksPath .githooks`, with installation documented in the README | husky or simple-git-hooks | **Approved** |
| D9 | Testcontainers for backend integration tests. Unit tests (`*Test`) run with `mvn test` and need no Docker. Integration tests (`*IT`) run through Failsafe with `mvn verify`, are mandatory in CI, fail without Docker, and fail the build if none ran | `disabledWithoutDocker` (rejected: silent skips); H2 (rejected: not real PostgreSQL) | **Approved, with correction** |
| D10 | Keep the pinned unofficial MinIO image for local development and tests only, with its provenance documented | SeaweedFS, Garage, or a self-built image | **Approved** |
| D11 | CI runs lint, format check, `npm ci`, `mvn -B clean verify` and a chromium Playwright job (`--workers=2`) on every push. A Compose stack smoke job runs on pushes to `main` and on manual dispatch. In addition, a successful full-stack Docker and Playwright smoke test (AC-32) is **required before F001 is complete or merged** | All browsers or the stack job on every push | **Approved, with correction** |
| D12 | No API version prefix; existing paths are kept | `/api/v1` | **Approved** |
| D13 | `/api/health` returns Actuator's body; the change is documented in the README | Keep the custom body | **Approved** (follows D1) |
| D14 | Branch `feat/001-system-foundation`, following the repository convention | `feature/001-system-foundation` | **Approved** |
| D15 | Correct `docs/architecture/system.json` and flows 05 and 06 to distinguish implemented, mocked and planned functionality | Leave the flows to F019 and F020 | **Approved** |
| D16 | Vendor SDK imports (`io.minio`, `okhttp3`) are confined to `dev.inkspace.api.storage.minio` (§4) | Allow vendor types in `health` or `config` | **Approved** (resolves the FR-OS-03 / AC-27 inconsistency) |

### 16.1 Implementation deviations

These changes were made during implementation and review. Each keeps the approved decisions and requirements; the sections above already describe the result.

| Area | Planned | Implemented | Why |
|---|---|---|---|
| Storage initialization (§8.3) | Startup attempt, then lazy retries before operations | Background attempts with a 5 s retry; operations wait at most 5 s, then 503 | A hung storage server could otherwise hold a request for over a minute (nginx would answer 504), and readiness right after `compose up` stayed DOWN until something triggered a retry |
| Database readiness (§6.6) | Actuator's DataSource indicator | `DatabaseHealthIndicator`, bounded at 2 s on a separate thread | Actuator validates with `isValid(0)`, which never times out when PostgreSQL is paused, and borrowing waits for Hikari's 5 s timeout |
| Readiness bound | About 3 s overall | About 4 s when both dependencies hang, about 2 s when one does | Actuator runs contributors one after another; each is bounded at 2 s. The 5 s browser timeout still covers it |
| Storage clients (§8.2) | Timeouts only | Region set; probe call limited to 2 s | Without a region every probe made two calls |
| Request timeouts (§5.4) | `AbortSignal.any` and `AbortSignal.timeout`, with a fallback | Manual `AbortController` and `setTimeout` | One path for every browser; works with fake timers in unit tests |
| Auth hook (§5.4) | `setAuthTokenProvider` in the shared client | Removed; the prototype adapter adds the header to project calls only | A global provider would send the token with every request, including readiness |
| `ApiError` (§5.4) | Kind, status, message, code, request ID | Also `body`, the parsed JSON of an HTTP error | The health adapter tells an Actuator 503 (degraded) from a proxy or problem 503 (unavailable) without a second request path |
| Compose (§10) | Fixed host port 5173 | `FRONTEND_PORT`, default 5173 | Docker Desktop silently skips a binding when the port is taken |
| Readiness line (§5.6) | Reserved space | Invisible copies of every state stacked in one grid cell inside `App.vue` | Reserves the height of the longest message without new CSS, tokens or components |
| Existing E2E (§15) | Unchanged | `studio.spec` stubs readiness with an Actuator UP fixture and asserts the line | The suite runs without a backend, and its existing guard fails on the new, intended proxy error |
| Diagrams (§17.1) | Four mocked client steps in flow 05 | Every client cloud step marked mocked | All of them run only against the mock |

Further trade-offs:

- T1. Byte-array storage API instead of streams: simpler and matches the 25 MiB limit, but F020 may need streaming for larger files.
- T2. No Spring profiles: fewer moving parts, but configuration differences between environments are expressed only through variables.
- T3. Package boundaries are checked by grep, not ArchUnit: no new dependency, but the check is weaker. F030 may add ArchUnit if boundaries erode.
- T4. Live storage probe inside readiness: each readiness request costs one `bucketExists` call, and a hung endpoint delays the response by up to the 2 s probe call timeout. This is acceptable because readiness is called on demand (dialog, verification), not by the container healthcheck.

## 17. Impact on existing codebase

- **Behaviour visible to users:** one added line in the mock cloud dialog. Nothing else changes.
- **Visual baselines:** none expected. The Prettier reformat (D7) changes whitespace only, and the `visual` spec runs after it to confirm.
- **API contract:** error bodies become problem details with the same status codes. `/api/health` changes its body (D13). New paths `/api/health/liveness` and `/api/health/readiness` are added. Auth and project routes are unchanged.
- **Configuration:** property keys `app.minio.*` become `app.storage.*`. Environment variable names are unchanged, so existing `.env` files keep working, except that previously optional values now fail fast.
- **Code moves:** `services.ts` is split; `cloud.ts` moves; `HealthController` is deleted; `ObjectStorageService` becomes an interface.
- **Developer workflow:** `npm ci`, `npm run format:check`, a one-time `git config core.hooksPath .githooks`, `mvn test` for unit tests without Docker, and `mvn verify` (Docker required) for integration tests.

### 17.1 Diagram updates

Updated after implementation, then re-rendered with `node docs/architecture/render.mjs` and `node docs/flows/render.mjs`:

| Diagram | Change | Reason |
|---|---|---|
| `docs/architecture/system.json` (+ `render.mjs` layout or legend if needed, + `system.svg`) | Distinguish implemented, mocked and planned in the same way as the flows. Rename the client node *Manual cloud save* to *Service adapters* with the note "cloud: mock until F019/F020". Draw the edge *Layers & document → Service adapters* for cloud saves as dashed (planned). Add a solid edge *Service adapters → Nginx* labelled `/api/health`. Label the *REST API → PostgreSQL* and *REST API → MinIO* edges with "readiness" in addition to the existing labels. | F001 adds the adapter layer and the readiness path, and the real cloud save from the UI does not exist yet |
| `docs/flows/05-cloud-sync.json`, `06-authentication.json` (+ SVGs) | Distinguish three states. **Implemented:** the backend nodes that exist in code (validate upload, check ownership, update PostgreSQL, write to MinIO, validate and hash, create user, issue JWT, JWT valid?, owner match?). **Mocked:** the client-side nodes the UI currently runs only through the session-only mock (*Signed in?*, *Upload via REST*, *Sign in*, *Store session*), relabelled to show they are mocked in the UI until F019/F020. **Planned:** the existing Planned sync nodes, unchanged. If the renderer has no style for "mocked", add a minimal one in `docs/flows/render.mjs` (for example a dotted outline with a legend entry) instead of reusing the Planned style | Approved correction of a pre-existing inaccuracy (D15) |
| `docs/architecture/database.json` | No change | No migration in F001 |
| `docs/flows/01`–`04`, `07` | No change | Unaffected |

`docs/architecture/README.md` and `docs/flows/README.md` cite legacy task IDs (T009, T080 and similar) that no longer exist in `docs/tasks.md`. Updating those references to feature IDs is included in the F001 documentation task, because it is docs-only and low-risk.

## 18. Dependencies and future integration points

| Future feature | Builds on |
|---|---|
| F004 / F008 (local persistence, recovery) | Nothing from the backend. Confirms that local paths stay independent of `services/` |
| F005 (project library) | Splits the local and sample logic out of `ProjectService.open` (§5.5) |
| F019 (authentication) | `SecurityConfig` allowlist, problem-details 401/403 writer, per-request headers in the shared client, prototype `http/cloud.ts` auth calls, redefined `AuthService` contract, then switches `VITE_CLOUD_ADAPTER` handling for auth |
| F020 (cloud projects) | `ObjectStorageService`, `STORAGE_UNAVAILABLE` mapping, prototype project calls, upload timeouts, `Location` header convention, removal of mock projects and sync |
| F021 (versioning, consistency) | Storage `exists`/`delete` semantics, migration conventions |
| F022 (sync) | Request IDs, `ApiError` kinds for retry decisions, readiness for connectivity hints |
| F023 (offline/PWA) | `HealthService` as a connectivity signal |
| F030 (production) | Actuator (more endpoints behind authentication), structured logging, image digest pinning, rate limiting, HTTPS, ArchUnit |
