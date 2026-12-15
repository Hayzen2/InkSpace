# Inkspace — Implementation Tasks

**Baseline:** `inkspace-rust-starter.zip` (2026-11-27)  
**Goal:** A professional, local-first 2D raster illustration web app inspired by Clip Studio Paint, with drawing tablet support and optional cloud projects.  
**Stack:** Vue 3, Vite, TypeScript, Pinia, Tailwind CSS; Rust/WASM; Canvas 2D initially, GPU rendering when justified; IndexedDB/OPFS; Java 21, Spring Boot, PostgreSQL, S3-compatible storage; Docker Compose.

## Task conventions

- `[ ]` = not verified complete; `[x]` = implemented and verified against its acceptance criterion. The starter contains prototype implementations but has not been fully built or tested here. No tasks are pre-checked.
- **P0** = foundational or MVP release gate; **P1** = illustration editor release; **P2** = professional enhancements. **V** = verify or harden existing code; **N** = new implementation; **R** = research/benchmark.
- Estimates are **focused engineering hours per work item**, with tasks intentionally sized at 1–3 hours. They cover the stated slice, not an entire production-grade subsystem. Include focused tests in implementation tasks; split further if a task exceeds three hours. Integration, debugging, tablet access and research may require additional time.
- `After` lists prerequisite task IDs; `—` means independent. A task may also rely on the starter baseline. Use mocks/fixtures where practical to parallelize work.
- Prefer a small PR per coherent task or group. Do not mark a task complete just because code exists: the acceptance criterion and applicable tests must pass. Update estimates as findings emerge.
- Keep architecture diagrams separate (user-owned); this file is a backlog, not an architecture document.

## Baseline inventory

| Area | Present in starter, not independently runtime-verified | Missing or incomplete |
|---|---|---|
| Infrastructure | Compose, nginx API proxy, WASM build, CI, Flyway | Full integration smoke test, reproducible builds, production configuration |
| Input and drawing | Pointer Events, pressure, smoothing, basic brush/eraser, Rust patch rasterization, fallback | Real tablet test matrix, pressure calibration, tilt, robust stroke lifecycle, advanced brushes |
| Canvas and layers | Basic viewport/zoom, raster layers, visibility, opacity, rename, PNG export | Custom documents, pan/rotate/mirror, tabs, groups, masks, selections, tiled rendering |
| History | Bounded 12-stroke prototype | Unified editing commands, pixel deltas, at least 50 operations under budget |
| Local files | IndexedDB, autosave latest project, v1 ZIP with PNG data URLs | Project library, durable versioned checkpoints, OPFS, safe binary format, offline app shell |
| Cloud | Register/login JWT, owner-scoped project CRUD, manual upload/download | Sessions hardening, quotas, version conflicts, durable revisions, offline sync, recovery |

## Phase 0 — Verify and stabilize the starter (P0)

**Exit gate:** A fresh checkout builds and runs; local drawing, save/reopen, and manual cloud round-trip work; baseline limitations are documented.

| Task | Work item | Type | Est. | After | Acceptance criterion |
|---|---|---|---:|---|---|
| [ ] T001 | Verify Docker Compose startup and service health | V | 2h | — | Fresh `.env` and build start frontend/API/Postgres/object store; health route and logs pass. |
| [ ] T002 | Lock and reproduce frontend/Rust dependencies | V | 2h | T001 | Commit appropriate lockfiles; clean npm/cargo builds use locked dependencies; WASM artifacts remain generated. |
| [ ] T003 | Verify storage image and configuration | V | 2h | T001 | Review unofficial MinIO image provenance/license, or select trusted S3-compatible alternative; bucket CRUD and persistent volume smoke tests pass. |
| [ ] T004 | Verify WASM build and fallback | V | 2h | T002 | Docker loads Rust brush; local Vite without WASM loads fallback; status and console behavior are accurate. |
| [ ] T005 | Run and repair baseline tests/CI | V | 3h | T002 | Frontend build/unit tests, Rust tests and Maven tests pass; CI reproduces the builds. |
| [ ] T006 | Add end-to-end Compose smoke test | N | 3h | T003,T004,T005 | Playwright verifies draw, local save/reopen, register/login, cloud upload/open/delete; no uncaught errors. |
| [ ] T007 | Establish editor performance benchmark fixtures | R | 2h | T004 | Reproducible 2K/10-layer test and sample stroke trace record frame timing, processing time and memory; document hardware/browser. |
| [ ] T008 | Validate local development workflow | V | 1h | T001,T002 | README commands work on Windows PowerShell and documented Linux shell; Vite hot reload and WASM rebuild steps are correct. |

## Phase 1 — Editor foundation and document workspace (P0)

**Exit gate:** Editor modules are independently testable; users can create and manage multiple canvases and navigate without changing artwork pixels.

| Task | Work item | Type | Est. | After | Acceptance criterion |
|---|---|---|---:|---|---|
| [ ] T009 | Extract editor controller and typed tool interfaces | N | 3h | T005 | Input/tool commands no longer depend directly on `App.vue`; a mock tool is testable without Vue. |
| [ ] T010 | Define versioned document and layer schema | N | 3h | T009 | Stable IDs, dimensions, DPI metadata, layer order and properties have validation and round-trip tests. |
| [ ] T011 | Extract viewport coordinate transforms | N | 2h | T009 | Screen/document transforms invert correctly at zoom, pan, rotation and mirrored settings. |
| [ ] T012 | Implement new-document dialog and canvas presets | N | 2h | T010 | Custom dimensions, resolution and background are validated; invalid/over-budget requests fail safely. |
| [ ] T013 | Implement zoom, pan and fit-to-screen | V | 3h | T011 | Cursor-anchored zoom and hand-tool pan work; canvas pixels are unchanged. |
| [ ] T014 | Implement viewport rotation and mirroring | N | 2h | T011,T013 | Drawing coordinates align after rotation/flip; reset restores default view. |
| [ ] T015 | Implement multi-document tabs and unsaved indicators | N | 3h | T010,T009 | Two documents maintain separate canvas/history/selection state; switching or closing does not lose unsaved work silently. |
| [ ] T016 | Implement canvas resize and crop | N | 3h | T010 | Resize/crop behavior is explicit, anchored correctly and bounded; unsupported sizes rejected. |
| [ ] T017 | Build workspace panel components | N | 3h | T009 | Toolbar, layer panel, brush settings, colors and status are separate Vue components with typed bindings. |
| [ ] T018 | Implement keyboard shortcut dispatcher | V | 2h | T009,T017 | Brush/eraser, hand, undo/redo, save and zoom shortcuts work without intercepting text fields. |

## Phase 2 — Tablet input and brush engine (P0)

**Exit gate:** Real Wacom pressure is verified; the brush is smooth, predictable and reliable on the agreed reference hardware; the fallback is safe.

| Task | Work item | Type | Est. | After | Acceptance criterion |
|---|---|---|---:|---|---|
| [ ] T019 | Normalize pen, mouse and touch input | V | 2h | T009,T011 | Sample type includes coordinates, pressure, tilt, time and pointer type; unsupported values use documented defaults. |
| [ ] T020 | Handle pointer capture, cancellation and focus loss | V | 2h | T019 | No stuck stroke after leaving canvas, focus loss, cancellation or lost capture; second pointer cannot corrupt active stroke. |
| [ ] T021 | Process coalesced samples and interpolation | V | 3h | T019,T020 | Fast strokes preserve sample order and have no unintended gaps; fallback works without coalesced events. |
| [ ] T022 | Add tablet diagnostics panel | N | 2h | T019 | Show live pointer type, pressure, tilt and event rate; test instructions include Windows Ink. |
| [ ] T023 | Validate Wacom tablet on Windows Chrome/Edge | V | 2h | T022,T021 | Record model, driver, browser and pressure trace; confirm light/heavy strokes, clicks and cancellation. |
| [ ] T024 | Add palm/touch policy and pen shortcut handling | V | 3h | T020 | Touch cannot accidentally paint in pen-only mode; supported eraser/button events work; unsupported mappings degrade gracefully. |
| [ ] T025 | Validate second tablet brand and document compatibility | V | 2h | T023,T024 | XP-Pen or Huion pressure smoke test recorded on available hardware; unavailable hardware remains an explicit blocker. |
| [ ] T026 | Extract shared brush settings and engine contract | N | 3h | T009,T019 | Rust and Canvas fallback share validated inputs, units and coordinate conventions; no Vue dependency. |
| [ ] T027 | Harden Rust rasterizer input and patch boundaries | V | 3h | T026 | Tests cover invalid sizes, edge clipping, zero-length stroke, transparent pixels, extreme coordinates and erasing without panic. |
| [ ] T028 | Implement stable stamp spacing and stroke continuity | V | 3h | T021,T027 | Stamp distance carries across samples; no duplicated endpoint deposits or visible seams on long strokes. |
| [ ] T029 | Implement pressure curves for size and opacity | N | 3h | T026,T027 | Configurable curve has bounded, deterministic mapping; mouse behavior remains usable. |
| [ ] T030 | Improve stroke stabilization | V | 3h | T021,T026 | Adjustable smoothing reduces jitter; start/end behavior preserves stroke intent and latency is measured. |
| [ ] T031 | Implement hardness, spacing, flow and opacity controls | N | 3h | T028,T029 | Each setting changes the expected brush behavior; opacity accumulation is defined and tested. |
| [ ] T032 | Add pencil, pen and soft airbrush presets | N | 2h | T031 | Presets produce distinct repeatable reference strokes; switching resets applicable settings correctly. |
| [ ] T033 | Persist and manage custom brush presets | N | 2h | T032 | Save, rename, duplicate, reset and delete presets; reload preserves them. |
| [ ] T034 | Add fallback capability and failure tests | V | 2h | T026,T027 | Missing or failed WASM initialization uses fallback; runtime failure cannot silently double-apply a partial stroke. |
| [ ] T035 | Benchmark Rust patches against Canvas 2D | R | 3h | T007,T028,T031 | Measure same workload including readback, WASM copies and render; record differences and choose the default path based on evidence. |

## Phase 3 — Layer engine, history and core rendering (P0)

**Exit gate:** 2048×2048 / 10-layer benchmark is usable, editing is reversible and common operations stay within documented memory limits.

| Task | Work item | Type | Est. | After | Acceptance criterion |
|---|---|---|---:|---|---|
| [ ] T036 | Implement layer reorder, duplicate and lock | N | 3h | T010,T009 | Order changes composite correctly; duplicate is independent; locked layer cannot be painted. |
| [ ] T037 | Harden layer visibility, opacity, rename and deletion | V | 2h | T036 | Active layer always valid; visibility/opacity affect composite, not underlying pixels; final-layer behavior defined. |
| [ ] T038 | Implement merge-down and flatten | N | 3h | T037 | Alpha and order preserved in expected composite; original operations can be undone once history is wired. |
| [ ] T039 | Define tile coordinates and raster storage abstraction | N | 3h | T010,T035 | Unit tests cover 256px starting tile size, edges, sparse empty regions and coordinate conversion. |
| [ ] T040 | Implement sparse raster tile allocation and access | N | 3h | T039 | Allocate only touched tiles; empty reads are transparent; memory accounting available. |
| [ ] T041 | Route brush painting across tile boundaries | N | 3h | T040,T028 | Cross-tile reference strokes have no missing or double-painted seams; eraser works across edges. |
| [ ] T042 | Implement tile dirty-region compositor | N | 3h | T040,T037 | Composite invalidates affected tiles on paint and property changes; transparent/hidden layers behave correctly. |
| [ ] T043 | Define unified document command history | N | 3h | T009,T010 | Command execute/undo/redo contracts cover raster and metadata operations; new edits clear redo. |
| [ ] T044 | Implement stroke history using before/after tile deltas | N | 3h | T041,T043 | A stroke is one operation; undo/redo restores exact affected pixels without full-document snapshots. |
| [ ] T045 | Add history for layer/document operations | N | 3h | T036,T038,T043,T016 | Add/delete/reorder/rename/opacity/merge/resize operations round-trip correctly; large destructive edits respect budget. |
| [ ] T046 | Implement bounded history and raster memory budget | N | 3h | T044,T045 | Target at least 50 typical operations; deterministic eviction and user warnings prevent unbounded allocations. |
| [ ] T047 | Separate renderer interface from editor core | N | 2h | T042 | Canvas 2D renderer is replaceable; reference fixtures render consistently without Vue. |
| [ ] T048 | Benchmark and fix core rendering bottlenecks | R | 3h | T035,T041,T042,T046,T047 | Record 2K/10-layer timing, memory and redraw counts; identify blockers and create follow-up tasks where needed. |

## Phase 4 — Core illustration tools and file export (P0)

**Exit gate:** Users can select and transform pixels, fill shapes, work with colors, import reference raster images and export flattened artwork.

| Task | Work item | Type | Est. | After | Acceptance criterion |
|---|---|---|---:|---|---|
| [ ] T049 | Implement color picker and palettes | V | 2h | T017 | HSV/RGB/hex input and swatches agree; palettes persist after reload. |
| [ ] T050 | Implement eyedropper tool | N | 2h | T042,T049 | Sample active layer or visible composite as configured; alpha handling is defined. |
| [ ] T051 | Implement bounded flood-fill algorithm | N | 3h | T040,T043 | Contiguous fill respects boundaries/tolerance and handles transparent pixels; test large region and cancellation. |
| [ ] T052 | Implement gradient tool | N | 3h | T040,T049,T043 | Linear gradient uses chosen endpoints/colors/alpha and supports undo. |
| [ ] T053 | Implement line, rectangle and ellipse tools | N | 3h | T011,T043,T040 | Preview and committed raster shape agree; fill/stroke options and undo work. |
| [ ] T054 | Define selection mask model | N | 3h | T040 | Selection coordinates and empty/full masks are deterministic; masks bound tool writes. |
| [ ] T055 | Implement rectangular and elliptical selection | N | 2h | T054,T011 | Drag produces correct document-space mask under viewport transformations. |
| [ ] T056 | Implement freehand lasso selection | N | 3h | T054,T011 | Closed path creates selection; cancel/clear work without pixel mutation. |
| [ ] T057 | Implement selection-aware brush and editing operations | N | 3h | T054,T041,T051 | Paint, erase and fill cannot change pixels outside active selection. |
| [ ] T058 | Implement selected-content move and transform preview | N | 3h | T054,T043,T011 | Move/scale/rotate/flip preview is non-destructive until commit; cancel restores original state. |
| [ ] T059 | Commit transforms and integrate with undo/redo | N | 3h | T058,T044 | Sampling and alpha are consistent; transform is one reversible operation. |
| [ ] T060 | Implement PNG/JPEG/WebP import | N | 3h | T010,T040 | Import as document or new layer; reject corrupt/oversized/unsupported images before unsafe allocation. |
| [ ] T061 | Implement PNG/JPEG/WebP export | V | 3h | T042 | Full-size composite exported, not current viewport; JPEG background and quality options work; dimensions verified. |

## Phase 5 — Local persistence, file integrity and offline support (P0)

**Exit gate:** Projects can be saved, reopened, backed up, recovered and edited offline without silent data loss.

| Task | Work item | Type | Est. | After | Acceptance criterion |
|---|---|---|---:|---|---|
| [ ] T062 | Introduce project repository interface | N | 2h | T010 | UI uses typed list/open/save/delete methods; persistence implementation is replaceable and mockable. |
| [ ] T063 | Add local project library UI and metadata CRUD | N | 3h | T062,T015 | Users can list, open, rename and delete multiple local projects; delete requires confirmation. |
| [ ] T064 | Design v2 binary-tile archive and v1 migration | N | 3h | T010,T039 | Versioned manifest and binary entry layout documented; old starter `.inkproj` fixtures migrate without layer loss. |
| [ ] T065 | Implement binary project serialization and export | N | 3h | T064,T040 | Save all supported metadata and tiles; round-trip fixtures preserve pixels and document structure. |
| [ ] T066 | Validate and safely import native project archives | V | 3h | T064,T065 | Bound compressed/expanded bytes, entries, dimensions and decoded pixels; reject duplicates, unsafe paths, malformed metadata and invalid tile records. |
| [ ] T067 | Add OPFS storage adapter with IndexedDB fallback | N | 3h | T062,T064 | Feature detection, staged writes, reads/deletes and fallback tested; data remains origin-local. |
| [ ] T068 | Implement immutable checkpoint writes and active revision | N | 3h | T067,T065 | Snapshot consistent document revision; activate only after required data validates; old checkpoint remains on failure. |
| [ ] T069 | Implement autosave scheduling and dirty revision tracking | V | 3h | T068 | Stable edits save within target 10 seconds under normal load; rapid edits and overlapping saves do not mark unsaved revisions clean. |
| [ ] T070 | Implement recovery, quota handling and checkpoint cleanup | N | 3h | T068,T069 | Failed write/crash restores last valid checkpoint; quota error is visible; cleanup cannot delete active/retained recovery checkpoint. |
| [ ] T071 | Move archive encode/decode to Web Worker | N | 3h | T065,T066 | Transfer bounded buffers, report progress and errors, cancel safely; live drawing remains responsive. |
| [ ] T072 | Add offline app shell and update policy | N | 3h | T004,T067 | After first successful load/cache, editor and WASM reopen offline; service worker updates do not interrupt unsaved work. |
| [ ] T073 | Test recovery, file backup and offline workflows | V | 3h | T063,T066,T070,T072 | Automated tests exercise two documents, refresh, staged failure, old-format import, offline reopen and downloaded backup restore. |

## Phase 6 — Secure optional cloud saving and synchronization (P0 manual cloud; P1 automatic sync)

**Exit gate:** Authenticated manual cloud CRUD is safe for private projects. P1 sync adds durable revisions, retry and conflict handling without blocking local drawing.

| Task | Work item | Type | Est. | After | Acceptance criterion |
|---|---|---|---:|---|---|
| [ ] T074 | Refactor backend project/auth service boundaries | V | 3h | T005 | Controllers delegate storage/business rules to services; repository and object store can be mocked. |
| [ ] T075 | Harden registration, login and JWT validation | V | 3h | T074 | BCrypt, normalized unique identities, input bounds, expiry/issuer checks and generic auth errors are tested. |
| [ ] T076 | Implement safe browser session and logout policy | N | 3h | T075 | Choose documented token/cookie strategy; handle expiry, logout and CSRF if cookies used; no credentials in logs. |
| [ ] T077 | Test per-owner project authorization | V | 2h | T074,T075 | Two-user fixtures cannot list, read, replace or delete each other's projects; missing/foreign IDs leak no content. |
| [ ] T078 | Enforce upload validation and size limits | V | 3h | T074,T066 | API rejects oversized/malformed archives; streaming or bounded allocation is used; invalid input leaves no published metadata/object. |
| [ ] T079 | Add project and storage quotas | N | 3h | T078 | Concurrent requests cannot bypass per-user quota; helpful limit errors and cleanup paths tested. |
| [ ] T080 | Implement immutable cloud version metadata | N | 3h | T074 | Flyway migration adds version identity, object key, checksum, size and revision; previous project rows migrate safely. |
| [ ] T081 | Implement versioned object writes and commit protocol | N | 3h | T080,T078 | New version is published only after object write/checksum succeeds; failed DB or storage step preserves old active version. |
| [ ] T082 | Implement conditional updates and conflict API | N | 3h | T081 | Expected revision/ETag prevents silent lost updates; stale client gets explicit conflict response. |
| [ ] T083 | Add cloud version list/download/restore APIs | N | 3h | T081,T077 | Owner-only version retrieval and restore work; restore creates a new active revision without mutating historical data. |
| [ ] T084 | Add safe deletion and orphan-object cleanup | N | 3h | T081,T079 | Retried deletion is idempotent; cleanup never removes referenced active versions; quota bookkeeping is consistent. |
| [ ] T085 | Improve cloud project UI and explicit save/load | V | 3h | T076,T081,T082,T063 | Upload progress, errors, last cloud revision and local/cloud state shown; cloud access never required for local editing. |
| [ ] T086 | Add backend integration tests with Postgres and object storage | V | 3h | T077,T078,T079,T082,T083,T084 | Real integration tests cover migrations, cross-user denial, version conflicts and partial-write recovery. |
| [ ] T087 | Implement persistent local cloud-sync queue (P1) | N | 3h | T069,T085,T082 | Explicit opt-in; queued snapshots survive reload, remain owner-scoped, and preserve unsynced work. |
| [ ] T088 | Implement sync worker/client retry policy (P1) | N | 3h | T087 | Resume while app is open and online, use bounded backoff and idempotent request identity; no continuous background guarantee when closed. |
| [ ] T089 | Implement conflict resolution UI (P1) | N | 3h | T088,T083 | Users choose keep local as copy, retain cloud, or explicitly overwrite using a fresh revision; never auto-discard artwork. |
| [ ] T090 | Test multi-device and offline cloud sync (P1) | V | 3h | T089,T086 | Two sessions edit same revision; retries and conflicts preserve both versions; account switching isolates queues. |

## Phase 7 — Advanced illustration features (P1)

**Exit gate:** Layers, brush tools and drawing assistance cover a practical illustration workflow beyond the MVP.

| Task | Work item | Type | Est. | After | Acceptance criterion |
|---|---|---|---:|---|---|
| [ ] T091 | Implement layer blend modes | N | 3h | T047,T042 | Normal, Multiply, Screen and Overlay match reference alpha/compositing fixtures. |
| [ ] T092 | Implement layer groups/folder model | N | 3h | T010,T036 | Nested structure preserves order; prevent cycles and invalid moves; serialized representation validated. |
| [ ] T093 | Implement group compositing and layer-tree UI | N | 3h | T092,T091 | Expand/collapse, group opacity/visibility and compositing semantics work; history integrated. |
| [ ] T094 | Implement raster layer masks | N | 3h | T040,T091,T043 | Mask edits change visibility non-destructively; disable/re-enable and serialization round-trip. |
| [ ] T095 | Implement clipping masks | N | 3h | T094,T093 | Clipped layer is bounded by base alpha under documented ordering rules; reference fixtures pass. |
| [ ] T096 | Extend project archive for groups, masks and blends | N | 3h | T065,T093,T094,T095 | All advanced layer properties and pixels round-trip; incompatible versions reject or migrate clearly. |
| [ ] T097 | Import custom brush-tip textures | N | 3h | T026,T033,T060 | Valid grayscale/alpha tip images bounded in size; preset can save/reload tip reference. |
| [ ] T098 | Implement textured stamps and tip rotation | N | 3h | T097,T028 | Rust or TS path applies mask and rotation consistently; deterministic fixture compares strokes. |
| [ ] T099 | Implement tilt-dependent brush behavior | N | 3h | T098,T019,T025 | Supported tablet tilt changes stamp orientation/shape; missing tilt has stable default. |
| [ ] T100 | Implement magic wand and selection tolerance | N | 3h | T054,T051 | Contiguous and configured tolerance selection tested against color/alpha boundaries. |
| [ ] T101 | Implement selection add/subtract/intersect/invert | N | 2h | T054,T056 | Mask algebra produces expected results; selection state visible in editor. |
| [ ] T102 | Add symmetry ruler | N | 3h | T011,T041 | Mirrored stroke uses correct document coordinates; axis editable and guides are not exported. |
| [ ] T103 | Add reference image panel and navigator | N | 3h | T060,T017 | Reference images are independent of artwork; navigator reflects viewport and supports pan. |
| [ ] T104 | Add configurable shortcuts and workspace layout | N | 3h | T018,T017 | Conflict detection, reset and persistent panel layout work; keyboard accessible controls preserved. |
| [ ] T105 | Implement layer/selection transform refinements | N | 3h | T059,T093 | Numeric transform controls, aspect lock and layer transforms behave predictably; undo and save verified. |

## Phase 8 — Professional processing, interoperability and GPU optimization (P2)

**Exit gate:** Additional features are accepted only when benchmarks, reference fixtures and compatibility evidence support them. This phase contains bounded prototype slices; expand the relevant subsystem backlog after research.

| Task | Work item | Type | Est. | After | Acceptance criterion |
|---|---|---|---:|---|---|
| [ ] T106 | Evaluate GPU renderer options and target browser support | R | 3h | T047,T048 | Benchmark Canvas 2D vs WebGL2/PixiJS prototype; decide whether GPU migration is warranted. |
| [ ] T107 | Prototype GPU tile atlas and dirty texture uploads | N | 3h | T106,T040 | Visible raster tiles render with correct alpha and incremental uploads; no full texture upload per sample. |
| [ ] T108 | Integrate GPU viewport and layer compositor slice | N | 3h | T107,T091 | Basic layer composite/transform matches CPU reference; document remaining GPU parity work. |
| [ ] T109 | Handle GPU context loss and safe renderer fallback | N | 3h | T108 | CPU-authoritative tiles or validated recovery path preserve artwork; loss/recovery test passes. |
| [ ] T110 | Prototype WASM-resident buffers and batch brush samples | R | 3h | T035,T041 | Compare copies and latency to patch readback; bounded memory ownership and JS/WASM contract documented. |
| [ ] T111 | Prototype worker-based raster operations | R | 3h | T110,T071 | Benchmark one expensive operation with transfer/message costs included; cancellation and UI responsiveness measured. |
| [ ] T112 | Implement smudge brush CPU reference kernel | N | 3h | T098,T040 | Small fixtures verify sampled pigment transport and alpha; no claim of physical paint simulation. |
| [ ] T113 | Prototype wet-paint/watercolor state and mixing kernel | R | 3h | T112 | Demonstrate bounded tile-local moisture/pigment example; define quality criteria and limitations before broader implementation. |
| [ ] T114 | Prototype watercolor diffusion and tile boundary behavior | R | 3h | T113 | Controlled reference strokes show repeatable diffusion without unstable values; create follow-up production tasks. |
| [ ] T115 | Implement bounded blur and basic color-adjustment kernels | N | 3h | T040,T111 | CPU reference tests verify edge policy, alpha and cancellation; benchmark Rust vs TS if applicable. |
| [ ] T116 | Implement perspective ruler geometry prototype | N | 3h | T011,T102 | One/two-point guides and snapping produce correct reference geometry; no artwork modification by guides alone. |
| [ ] T117 | Integrate perspective snapping with drawing tools | N | 3h | T116,T026 | Enable/disable and snap tolerance work under viewport transforms; undo remains stroke-based. |
| [ ] T118 | Evaluate PSD library compatibility and fixture matrix | R | 3h | T096 | Define supported raster layers, groups, opacity, masks and blend modes; unsupported PSD features explicitly reported. |
| [ ] T119 | Implement bounded PSD raster import slice | N | 3h | T118,T066 | Supported fixtures import with correct dimensions/layers; unsupported content warns; malformed/oversized input rejected. |
| [ ] T120 | Implement bounded PSD raster export slice | N | 3h | T118,T096 | Supported layers and metadata export and reopen in independent reader; unsupported semantics documented. |
| [ ] T121 | Validate PSD round-trip and interoperability | V | 3h | T119,T120 | Compare fixture pixel data and layer tree; no promise of native CSP `.clip` or full PSD parity. |
| [ ] T122 | Benchmark large-document scaling and plan remaining optimizations | R | 3h | T048,T109,T110 | Measure representative 4K canvas/20-layer workload where hardware allows; define safe resource limits and next work. |

## Phase 9 — Release quality, security and deployment (P0 unless noted)

**Exit gate:** MVP release meets the agreed reference hardware targets, verified safety/privacy requirements and operational readiness. Run in parallel with feature development where dependencies allow.

| Task | Work item | Type | Est. | After | Acceptance criterion |
|---|---|---|---:|---|---|
| [ ] T123 | Add editor E2E regression fixtures | V | 3h | T061,T046,T073 | Playwright covers core tools, undo/redo, import/export, multiple layers/documents; repeatable screenshot/pixel assertions. |
| [ ] T124 | Test keyboard accessibility and display scaling | V | 3h | T017,T018,T063 | Named controls, focus navigation, dialogs and common desktop resolutions/scaling verified; canvas accessibility limits documented. |
| [ ] T125 | Test resource limits and malformed files | V | 3h | T046,T066,T078 | Adversarial fixtures cannot cause unbounded allocations or corrupt existing projects; failures are actionable. |
| [ ] T126 | Verify tablet latency and drawing frame-time targets | V | 3h | T023,T025,T048 | Record p95 processing/frame times and end-to-visible latency on named hardware, with methodology and limitations; open blockers for misses. |
| [ ] T127 | Verify browser compatibility and graceful degradation | V | 3h | T072,T123 | Latest two supported Chrome/Edge versions tested; unsupported APIs use fallback or clear warning; offline behavior verified. |
| [ ] T128 | Harden production secrets, TLS and security headers | N | 3h | T076,T077 | No default secrets in deployed config; HTTPS, CORS/CSP and proxy limits tested; database/object store not publicly exposed. |
| [ ] T129 | Implement API rate limiting and safe logging | N | 3h | T075,T079 | Auth/upload limits enforced; no passwords, tokens or artwork contents in logs; error IDs useful for debugging. |
| [ ] T130 | Implement health checks and basic service metrics | N | 2h | T074,T129 | Readiness reflects required dependencies; health responses expose no secrets; API errors/storage usage observable. |
| [ ] T131 | Implement backup and restore runbook | N | 3h | T081,T084,T003 | Database and object storage backup/restore tested together; version references/checksums remain consistent. |
| [ ] T132 | Add production Compose/deployment configuration | N | 3h | T128,T130,T131 | Reproducible image builds and migrations, durable volumes, least-privilege credentials and restart behavior verified. |
| [ ] T133 | Run release smoke test and write limitations | V | 3h | T006,T086,T123,T124,T125,T126,T127,T132 | Fresh deploy and manual tablet/cloud/offline smoke pass; publish supported features, known limitations, setup and backup instructions. |
| [ ] T134 | Run advanced feature regression suite (P1/P2) | V | 3h | T090,T096,T105,T121,T122 | Run applicable advanced fixtures, sync conflict tests, PSD compatibility and large-canvas benchmarks before advanced release. |

## Acceptance targets and release checklist

These are proposed targets, not measured results. Reference environment: Windows 11, supported Chrome/Edge, 16 GB RAM, integrated GPU, documented CPU/display and physical Wacom tablet; secondary XP-Pen or Huion where available.

- [ ] **MVP editor:** 2048 × 2048 canvas, 10 raster layers, pressure brushes, stabilization, layers, selections, transforms, export and 50 typical undoable operations within memory budget.
- [ ] **Responsiveness:** target p95 frame duration ≤20 ms (approximately 50 FPS or better over the measured workload), p95 pen-to-visible stroke ≤35 ms on the agreed physical setup, p95 ordinary tool switches ≤100 ms. Measure physical latency with suitable instrumentation; browser event-to-render timing alone is a proxy, not physical latency.
- [ ] **Local reliability:** stable project revision autosaved within 10 seconds of last completed edit under normal load, verified recovery from interrupted writes, backup import/export, offline reopen, bounded memory and explicit quota errors.
- [ ] **Tablet support:** Wacom pressure actually tested, secondary tablet validation recorded or outstanding; mouse works without pressure, unsupported tilt/buttons degrade gracefully.
- [ ] **Cloud MVP:** explicit authenticated upload/download, no cross-user access, versions protected from silent overwrite, storage quotas, secure configuration, verified backups. Local editing continues without an account or network.
- [ ] **Advanced release:** P1 group/mask/blend/texture and sync features pass their own gates; P2 features have evidence-based performance and compatibility criteria and separate follow-up tasks where prototypes need production expansion.

## Scope exclusions

- Animation, timeline, frame-by-frame drawing and video export.
- Real-time collaborative drawing and multiplayer editing.
- Native Clip Studio Paint `.clip` compatibility; PSD support is limited to documented interoperable features.
- Guaranteed support for every tablet/driver/browser or exact CSP brush reproduction.
- AI generation, marketplace, vector illustration engine and social/gallery features unless separately approved.

## Planning notes

- Recommended first sequence: T001 → T002 → T004/T005 → T006; then T009–T011 and T019–T023. A real tablet test is more valuable than prematurely expanding the brush engine.
- Parallel workstreams after the foundation: editor/input/brush (Phases 1–2), raster/history/tools (Phases 3–4), persistence (Phase 5), backend/cloud (Phase 6). Coordinate contracts T010, T026, T039, T043 and T062 before integration. Security/QA tasks should start early, not wait until the last phase.
- MVP release requires P0 work in Phases 0–6 and 9. P1 automatic cloud sync and advanced illustration features are later milestones. P2 GPU/WASM optimization and professional features are gated by profiling and research; do not adopt Rust or GPU complexity solely for its own sake.
- The estimates are task-level planning guesses, not a promised delivery schedule. Unavailable tablets, external dependency downloads, runtime failures, production brush polish and PSD fidelity may add significant work. Record findings and add new tasks rather than declaring partially tested features complete.
