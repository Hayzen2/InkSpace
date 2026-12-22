# F002 — Document and Raster Rendering Engine: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give the editor one authoritative document model with an explicit lifecycle, accounted raster buffers with a memory policy, and an incremental renderer that is pixel-identical to a full redraw, without changing what users see.

**Architecture:** Split the existing `DrawingEngine` internals into DOM-free modules (`geometry`, `document`, raster accounting and estimates, render scheduling) behind the facade. Canvas 2D stays the pixel store and compositor; the Rust/WASM brush stays brush-only behind a two-phase patch contract.

**Tech Stack:** Vue 3, TypeScript, Vite, Pinia, Vitest (Node environment), Playwright (chromium, firefox, webkit; at most 2 workers), Rust + wasm-bindgen, Docker Compose for the stack test.

**Spec:** [spec.md](spec.md) (revision 4) · **Design:** [design.md](design.md) (revision 4)

**Scope adjustment (2026-12-22, spec §16):** gate G1 is removed. The 1 GiB `RASTER_BUDGET_CEILING` is an approved provisional engineering decision. G2 is narrowed to checks this machine can make safely. W3, W4, W5, the `B_max` calibration and the timing comparisons move to F029. Deferred work is marked *deferred*, never passed.

## Global constraints

- Branch `feat/002-document-raster-engine`; one logical change per commit; Conventional Commits with scope (`feat(frontend): …`, `test(frontend): …`, `test(rust): …`, `docs(docs): …`).
- No new dependencies. No backend, database, migration, Docker or CI workflow change.
- Playwright: never more than 2 workers; `npm run build` before targeted runs; no stale `vite preview` on port 4173.
- No visual baseline update. If one ever becomes necessary: approval, `impeccable`, both Windows and Linux sets.
- Comments follow `CLAUDE.md`: explain why; no spec, feature, requirement or task ids.
- `DrawingDocument` v1 stays semantically compatible in both directions (spec FR-CMP).
- Drawing works without the backend and without the WASM module.
- Load-dependent failures follow spec NFR-REL-04 (matched baseline and F002 runs; never classed pre-existing only because they don't reproduce alone); tests are never weakened.
- The capacity workload (deferred to F029) never exceeds the 1 GiB ceiling or the host safety floor (design §6.4).
- Before each commit: `npm run build`, `npm test`, `npm run lint`, `npm run format:check` in `frontend/`; the `CLAUDE.md` E2E tier when UI code changes; `cargo test` when `rust/` changes. No commit on a failing check.
- Push only when the user asks. After a push: `gh run list --limit 1`; on failure read `gh run view <id> --log-failed` before any new commit.

## Gates

| Gate | When | Decision |
|---|---|---|
| G0 | — | Passed 2026-12-21: D1–D9 approved with corrections, applied in revision 3 |
| G1 | — | Removed on 2026-12-22. `B_max` = `RASTER_BUDGET_CEILING` (1 GiB), approved as a provisional engineering decision, not a measured safe limit; calibration and device capacity measurements deferred to F029. All memory protections stay (device reduction, injected budget, steady and peak accounting, allocation probes, over-budget confirmation, disposal). |
| G2 (narrowed 2026-12-22) | in T15 | Verify on this machine: partial frames equal full frames; dirty regions reduce composited pixels; preview caching; memory accounting; allocation-failure handling; cleanup after successful, failed and cancelled operations; no leaks in the tests. On a failure, stop and return to the user. W2 timing, W3, W4 and W5 are deferred to F029 |
| G3 | after T18 | Merge only with user approval, after branch CI, the dispatched stack job and the clean-environment run are green |

## Review focus

Inputs the spec implies but no requirement names directly; each has a test in its owning task.

1. Dragging the layer-opacity slider fires dozens of property edits before a frame: one frame is scheduled and one document change per edit is emitted, never a frame per edit → T09 `fifty opacity edits before a frame schedule one frame`.
2. The autosave timer fires in the middle of a long stroke or an undo: the save is deferred, no "Save failed" appears → T11 `autosave due during a stroke waits for the stroke to end`.
6. The user closes a tab and immediately reopens it from the library while its save is still writing: the reopened project shows the latest strokes → T11 `reopening a project waits for its pending save`.
3. Chromium on a low-memory device (`deviceMemory` 2): the budget drops to 512 MiB, yet the default 1280 × 800 and single-layer A4 at 300 DPI canvases still open → T06 `low device memory still allows default canvases`.
4. A 1 × 1 canvas: footprint bounds clip to the single pixel and strokes paint it → T04 `footprint on a one-pixel document clips to that pixel`.
5. Rapid tab clicks between three projects: only the last opens, the tab strip and title match it, and no other project's status appears → T12 `rapid tab switching opens only the last project`.

---

## 1. Inventory

| Existing | Reused as |
|---|---|
| `editor/model.ts` | Format, limits, file validation; normalization added |
| `editor/engine.ts` | Facade, strokes, history (internals moved) |
| `editor/wasm-brush.ts`, `rust/ink-brush` | Brush paths (two-phase contract; Rust unchanged) |
| `editor/input.ts`, Pinia store | Unchanged |
| `lib/studio.ts`, `App.vue`, `Workspace.vue`, `Layers.vue` | Metadata, notifications, open results, memory checks, autosave isolation |
| Playwright specs, baselines, `tests/stack` | Regression net with unchanged assertions |

## 2. Dependency diagram

```mermaid
flowchart TD
  T01["T01 Baseline audit"] --> T02["T02 Perf + capacity harness, baseline numbers"]
  T01 --> T03["T03 Baseline compatibility fixtures"]
  T01 --> T04["T04 Geometry"]
  T01 --> T05["T05 Model normalization + compatibility"]
  T03 --> T05
  T04 --> T06["T06 Raster storage, estimates, injected budget"]
  T05 --> T07["T07 DocumentState"]
  T06 --> T07
  T07 --> T08["T08 Renderer"]
  T08 --> T09["T09 Facade lifecycle + notifications"]
  T09 --> T10["T10 Strokes + WASM contract"]
  T09 --> T11["T11 Vue integration"]
  T10 --> T12["T12 engine Playwright spec"]
  T11 --> T12
  T10 --> T13["T13 Stack WASM drawing test"]
  T11 --> T14["T14 Compatibility both directions"]
  T02 --> T15["T15 Performance + memory verification (narrowed G2)"]
  T12 --> T15
  T12 --> T16["T16 Full regression"]
  T13 --> T16
  T14 --> T16
  T15 --> T17["T17 Docs and diagrams"]
  T16 --> T17
  T17 --> T18["T18 Clean environment, CI, completion"]
  T18 --> G3{{"G3 merge approval"}}
```

T02 and T03 can run in parallel; T04 and T05 can run in parallel after T01. G0 passed before T01.

## 3. Tasks

### T01 — Audit the baseline and open the verification log

- [x] **Scope:** Create the branch. Run every existing check on `c86eec7` unchanged and record results. Run the full Playwright suite three times on the baseline build: these are the baseline half of the matched runs of spec NFR-REL-04, and T16 repeats the same command on the F002 build. No code change.
- **Files:** `specs/002-document-raster-engine/verification-log.md` (new)
- **Prerequisites:** none
- **Requirements:** baseline for all; NFR-REL-04
- **Acceptance criteria:** command, result and evidence for each check; per-run failure counts and signatures (spec, assertion, snapshot state) for the three full-suite runs; snapshots kept in the scratch folder and summarised in the log.
- **Tests:** existing suites
- **Verification:** `cd frontend && npm ci && npm run build && npm test && npm run lint && npm run format:check`; `npx playwright test --workers=2` ×3; `cargo test --manifest-path rust/ink-brush/Cargo.toml` (or the Docker `rust:1-bookworm` form used in F001); `gh run list --limit 1`
- **Commit:** `docs(docs): record f002 baseline`

### T02 — Performance and capacity harness; baseline numbers

- [x] **Scope:** Add `tests/perf/engine.spec.ts` with W1–W5 (spec §12.4) and the method in design §17. Long tasks and composite measures are collected separately, and busy time is their interval union. Read `inkspace:stats`/`inkspace:composite` entries when present, and record them as absent otherwise. Ignore `tests/perf/**` in `playwright.config.ts` unless `PERF=1`. W5 is the bounded capacity workload of design §6.4: representative documents, then 128 MiB steps, never above the 1 GiB ceiling, stopping at the host safety floor. It runs per browser, with the allocation and probe written inside the test page (the factory does not exist yet; the code mirrors design §6.2). It measures browser process memory with the operating system's process list from the Node side. Stroke workloads and W4 are skipped and recorded when twice their estimated raster bytes exceed half the available memory (design §17). Run W1–W4 five times on the branch build (source still identical to `c86eec7`) and W5 three times per browser. Store raw JSON under `specs/002-document-raster-engine/perf/baseline/`, and record the environment, medians, coefficients of variation, *N* per metric, and `S_browser` and `r_browser` per browser. Compute the proposed `B_max` and present it at G1 with the evidence.
- **Files:** `frontend/tests/perf/engine.spec.ts`, `frontend/tests/perf/summarize.mjs` (new), `frontend/playwright.config.ts`, `verification-log.md`, `perf/baseline/*.json`
- **Counting pass:** each stroke workload also runs once in a counting mode. An init script wraps `drawImage` into the on-screen canvas and `toDataURL`, so composited pixels and encodes are counted in the baseline build too and can be compared across builds. Timings always come from the unwrapped timing pass.
- **Interfaces:** Produces metric names used in T15: `frameMedian`, `frameP95`, `framesOver33`, `longTaskMs`, `compositeMs`, `busyUnionMs`, `strokeEndMs`, `compositeMedian`, `compositedPixels`, `encodes`, `liveRasters`, `steadyBytes`, `peakBytes`, `heapAfterGcMb`, and per W5 step `estimatedBytes`, `measuredBytes`, `ratio`, `allocOk`, `probeOk`, `crashed`, `safe`.
- **Prerequisites:** T01
- **Requirements:** NFR-PERF-03, -04, -07; NFR-MEM-04; FR-MEM-02 (capacity input, deferred to F029)
- **Acceptance criteria:** `npx playwright test --list` lists no perf test without `PERF`; with `PERF=1` W1–W5 produce numbers in all relevant browsers; W5 never requests more than 1 GiB estimated and logs each safety-floor decision; an unexpected page crash is recorded as the step's result, not as a harness error.
- **Tests:** the perf spec
- **Verification:** `cd frontend && npm run build && PERF=1 npx playwright test tests/perf --project=chromium --workers=1 -g "W[1-4]"` (×5); `PERF=1 npx playwright test tests/perf -g W5 --workers=1` with each `--project` (×3); `npx playwright test --list | grep -c perf` → 0
- **Commit:** `test(frontend): add opt-in engine performance and capacity workloads`
- **Status:** done for F002. Harness and W1/W2 baseline recorded. W3, W4 and W5 were skipped for lack of host memory and are **deferred to F029** with the `B_max` calibration (no result, not passed).

### T03 — Capture baseline compatibility fixtures

- [x] **Scope:** With the baseline build, create through the UI the project described in design §18, save it as `.inkproj`, and record composite pixel samples and per-layer decoded hashes. Freeze a copy of the baseline `validateDocument` as a test-only module.
- **Files:** `frontend/src/editor/fixtures/baseline-v1.inkproj`, `baseline-v1.pixels.json`, `baseline-validate.ts` (new); a one-off capture script recorded in the verification log (not committed as a test)
- **Prerequisites:** T01
- **Requirements:** FR-CMP-04..06 (fixtures)
- **Acceptance criteria:** fixture under 200 KiB; capture steps reproducible from the log.
- **Verification:** `cd frontend && npx vitest run src/editor` (fixture loads with the frozen validator)
- **Commit:** `test(frontend): add baseline project compatibility fixtures`

### T04 — Geometry

- [x] **Scope:** `Point`, `Rect`, `footprintBounds`, `clipRect`, `unionRect`, `isEmpty`, `clientToDocument` (design §9, §10).
- **Files:** `frontend/src/editor/geometry.ts`, `geometry.test.ts`
- **Interfaces:** Produces `footprintBounds(from: Point, to: Point, diameter: number): Rect`, `clipRect(r: Rect, width: number, height: number): Rect | null`, `unionRect(a: Rect | null, b: Rect): Rect`, `clientToDocument(client: Point, box: BoxLike, size: Size): Point | null`.
- **Prerequisites:** G0
- **Requirements:** FR-CRD-01, -03, -04, -05; FR-REN-04, -06; FR-BRU-01; NFR-MAINT-01
- **Tests:** `footprintBounds pads by half the diameter plus two` ((10,10)→(20,10), d 14 → `{x:1,y:1,width:28,height:18}`); `footprintBounds returns integer rects for fractional points`; `footprint from outside overlapping the edge clips to a non-empty rect` (centre (-5, 50), d 20, doc 100² → `{x:0,y:38,width:7,height:24}`); `footprint wholly outside clips to null`; `footprint on a one-pixel document clips to that pixel` (Review focus 4); `unionRect with null returns the other`; `clientToDocument maps zoomed and panned boxes` (box 640×400 at (100,50), doc 1280×800, client (420,250) → (640,400)); `clientToDocument returns null for zero, negative or non-finite boxes`.
- **Verification:** `cd frontend && npx vitest run src/editor/geometry.test.ts`
- **Commit:** `feat(frontend): add document geometry helpers`

### T05 — Model normalization and compatibility

- [x] **Scope:** `normalizeLayer` and `denormalizeLayer` (spec FR-CMP-02). File validation unchanged (FR-CMP-03). Tests for the three compatibility classes against the frozen baseline validator and the T03 fixture.
- **Files:** `frontend/src/editor/model.ts`, `model.test.ts`
- **Interfaces:** Produces `BlendMode`, `LayerProps`, `normalizeLayer(saved: SavedLayer): LayerProps & { id: string; png: string }`, `denormalizeLayer(layer): SavedLayer`.
- **Prerequisites:** G0, T03
- **Requirements:** FR-DOC-02, -03; FR-CMP-01..05; NFR-COMP-02
- **Tests:** `accepts every document the baseline validator accepts` (table: absent optional fields, explicit `locked:false`, each blend, empty png, long names, opacity 0 and 1); `rejects exactly what the baseline validator rejects` (table of invalid documents run through both validators); `normalizes absent lock and blend`; `omits default lock and blend on save`; `baseline fixture keeps ids, metadata and properties after normalize and denormalize`.
- **Verification:** `cd frontend && npx vitest run src/editor/model.test.ts src/editor/canvas.test.ts`
- **Commit:** `feat(frontend): normalize layer properties without changing the file format`

### T06 — Raster storage, estimates and budget

- [x] **Scope:** `raster.ts` per design §6.2–§6.5. The budget and the canvas source are injected; `RASTER_BUDGET_CEILING` (1 GiB) is the approved provisional ceiling. Tests use budgets of a few kilobytes and allocations of a few pixels. `test-support.ts` with `fakeRasterFactory`, `recordingContext`, `pixelContext`, `manualScheduler`, `deferredDecode`, `normalOver`. The real and fake factories share one counting and estimating implementation.
- **Files:** `frontend/src/editor/raster.ts`, `raster.test.ts`, `test-support.ts`
- **Interfaces:** Produces `RasterSurface`, `RasterFactory` (with `setDisplayBytes(bytes)`), `CapacityRequest`, `CapacityEstimate` (`live`, `steady`, `peak`, `budget`, `over`), `RasterAllocationError`, `RasterBudgetError`, `budgetFor(maxBytes, deviceMemoryGiB?)`, `createCanvasRasterFactory(budget)`, `RASTER_BUDGET_CEILING` (approved provisional 1 GiB).
- **Prerequisites:** T04 (the factory takes the budget as a parameter)
- **Requirements:** FR-RAS-01..06; FR-MEM-01, -02, -07; NFR-MAINT-01
- **Tests:** `counts live rasters and bytes for layer and temporary rasters`; `release is idempotent and updates accounting`; `released raster throws on use`; `fake factory fails the n-th allocation`; `estimates match the peak table for every operation` (one case per row of spec FR-MEM-01 with exact byte values, e.g. open 2 layers 1000² over current 1 layer 500² plus display: live 2,000,000 + 2×4,000,000 + 4,000,000 + 4,000,000 = 18,000,000); `estimates include live temporary and in-flight rasters` (the same open with an unreleased 1000² temporary raster adds 4,000,000); `restore peak counts a temporary raster and a decoded image`; `estimate marks over when peak exceeds the budget`; `budgetFor lowers the budget to a quarter of device memory`; `low device memory still allows default canvases` (Review focus 3: `budgetFor(B_max, 2)` = 512 MiB; open 1280×800×1 and 2480×3508×1 not over); `pixelContext composites each operation per the W3C formulas` (hand-computed pixels for source-over, multiply, screen, overlay, destination-out); `normalOver matches hand-computed fixtures`.
- **Verification:** `cd frontend && npx vitest run src/editor/raster.test.ts`
- **Commit:** `feat(frontend): add accounted raster storage with memory estimates`

### T07 — DocumentState

- [x] **Scope:** `document.ts` per design §4 and §7: all methods, `DocumentChange`, `visualVersion`, layer `version`, `updateMeta`, `checkInvariants`, `InvariantError`.
- **Files:** `frontend/src/editor/document.ts`, `document.test.ts`
- **Interfaces:** Consumes T04–T06. Produces the `DocumentState` API in design §7 exactly.
- **Prerequisites:** T05, T06
- **Requirements:** FR-DOC-01, -02, -04, -05, -06; FR-LAY-01..09; INV-01..06, -08; NFR-REL-01, -02
- **Acceptance criteria:** every test calls `checkInvariants(factory)` after the operation, including after errors.
- **Tests:** `active layer is the top layer after creation`; `setActive ignores unknown ids`; `removing the active layer selects the neighbour`; `removing the top active layer selects the one below`; `cannot remove the last layer`; `locked layers cannot be removed or replaced, except by a restore`; `updateLayer rejects non-finite opacity, wrong types and unknown blends without change`; `updateLayer clamps opacity`; `updateLayer returns null when nothing changes`; `updateMeta trims titles, rejects empty titles, sets and removes cloudId`; `rename trims to 100 characters and defaults to Layer`; `moveLayer keeps ids and order consistent`; `insertLayer refuses a 41st layer`; `markPixels with an empty rect returns null`; `layer version and visualVersion change on pixel and property changes but not on meta or active-layer changes`; `info returns plain objects without rasters`; `invariant check reports every breach`.
- **Verification:** `cd frontend && npx vitest run src/editor/document.test.ts`
- **Commit:** `feat(frontend): add validated in-memory document state`

### T08 — Renderer

- [x] **Scope:** `renderer.ts` per design §8–§9: `compositeRegion` with state isolation, `Renderer` (`attach`, `invalidate`, `flush`, `preview`, `evict`, `counters`, `dispose`), `fullFrames` and `instrument` options, preview cache with eviction.
- **Files:** `frontend/src/editor/renderer.ts`, `renderer.test.ts`
- **Interfaces:** Consumes T04, T06, T07. Produces the `Renderer` API in design §8.
- **Prerequisites:** T07
- **Requirements:** FR-REN-01, -03..12; INV-07, -12; NFR-PERF-01 (counters), -05, -06; FR-LIFE-08 (renderer part)
- **Tests:** `composites visible layers bottom to top with opacity and blend`; `skips hidden and zero-opacity layers`; `fills opaque backgrounds and only clears for transparent`; `drawImage uses identical integer source and destination rects`; `context state after compositing equals the state before` (recording context, including a pre-set transform and alpha); `partial frames equal a full composite` (pixelContext, seeded random fills and erases, all four blend modes, transparent and opaque backgrounds, random visibility and opacity, 200 iterations); `invalidations before a frame merge into one rect`; `only one frame is scheduled at a time`; `empty or outside rects schedule nothing`; `full frames mode turns every invalidation into a full one`; `attach cancels the frame and drops the previous pending rect`; `attach resizes the backing store only on size change and renders synchronously`; `flush draws pending work and cancels the frame`; `preview is reused until the layer version changes`; `document preview is reused until the visual version changes`; `evict, attach and dispose remove cache entries`; `cache never exceeds layers times two plus two entries`; `counters report frames, composited pixels and encodes`; `no performance entries are written when instrumentation is off`; `instrumentation clears its entries after 2000`; `dispose cancels the frame and clears caches`.
- **Verification:** `cd frontend && npx vitest run src/editor/renderer.test.ts`
- **Commit:** `feat(frontend): add incremental layer renderer`

### T09 — Facade lifecycle, atomic operations and notifications

- [x] **Scope:** Refactor `engine.ts` onto T05–T08 per design §5, §7, §12: state machine with the spec FR-LIFE-02 table; generation checks after every await for open and restore; synchronous release of a superseded open's rasters; `open(data, { growth, allowOverBudget })` returning `OpenResult`; renderer rollback; atomic merge; restores through a temporary raster with history entries kept until commit; `dispose`; split notifications; `meta`, `state`, `session`, `integrity`, `whenIdle`, `disposed`, `updateMeta`, `estimateOpen`, `checkCapacity`, `stats`; dev-only invariant checks; budget checks for growth; export through the factory; `inkspace:stats` marks under the flag. Constructor options `{ rasters?, scheduler?, decode?, instrument? }` for tests. History logic otherwise unchanged.
- **Files:** `frontend/src/editor/engine.ts`, `engine.lifecycle.test.ts`
- **Interfaces:** Consumes T04–T08. Produces the facade API in design §7 and §12 (`OpenResult`, `EngineState`, `SessionChange`, `onDocumentChange`, `onSessionChange`, `serialize()` without argument, `whenIdle()`, `session()`, `integrity()`, `disposed`, internal `restore(entry, from, to): Promise<boolean>`).
- **Prerequisites:** T08
- **Requirements:** FR-DOC-01, -05, -07; FR-LAY-03, -06; FR-LIFE-01..10, -03a; FR-NTF-01..03, -05; FR-RAS-03..05; FR-MEM-01, -03..05, -07; FR-REN-08..11; FR-CRD-02; INV-07..12, -14; NFR-MEM-02 (unit part)
- **Acceptance criteria:** existing `studio`, `controls`, `canvas`, `recovery` specs pass on chromium only after T11 wires Vue; T09 itself is verified by Vitest.
- **Tests:** `DrawingEngine lifecycle table` (one test per state and operation) (generated from one table mirroring spec FR-LIFE-02, asserting result, error and unchanged state for each cell); `engine without a document returns empty results and rejects mutations`; `only the newest of three overlapping opens resolves opened`; `superseded opens release their rasters and never touch state`; `failed decode keeps the previous document and releases partial rasters`; `allocation failure during open keeps the previous document`; `first open failing returns the engine to empty`; `renderer attach failure re-attaches the previous document`; `open during a stroke commits the stroke first`; `open during undo cancels the restore and keeps its history entry`; `dispose during open resolves disposed and releases everything`; `dispose during undo applies nothing`; `a superseded open's rasters are released before the newer open allocates`; `a decode that resolves after a newer open changes nothing`; `a decode that rejects after a newer open resolves superseded without throwing`; `a decode that resolves or rejects after dispose resolves disposed`; `a restore that settles after dispose or an open neither sets idle nor touches history`; `every await in open and restore is followed by a stale check` (a `deferredDecode` script settles each await in turn after a supersede, and asserts state, document, history and notification counts are unchanged); `undo prepares pixels in a temporary raster and keeps the original if decoding fails`; `undo keeps the original raster if allocating or drawing the temporary raster fails`; `history entries move only when a restore commits`; `dispose in each state leaves no live rasters or frames and later calls throw`; `merge is atomic under allocation and composite failure`; `structural edits are busy while opening, drawing or restoring`; `property edits during a stroke or undo apply without moving pixels`; `growth open and checkCapacity refuse beyond the budget before allocating`; `open over budget requires allowOverBudget`; `growth stays refused while an over-budget document is open and export is allowed`; `property, structure, meta and restore emit one document change each`; `setActive emits a session change and no document change`; `fifty opacity edits before a frame schedule one frame` (Review focus 1); `meta publishes metadata without layer data`; `serialize writes the baseline fields`; `25 opens and 10 failed opens leave live rasters equal to the layer count`; `stats reports rasters, steady and peak bytes, budget and history bytes`; `a successful open increments the document session and emits a session change`; `a renderer rollback that fails still releases the candidate rasters and keeps the authoritative document` (attaching the new document throws, re-attaching the previous one throws too: the candidate rasters are released, `document`, history and live raster count are unchanged, and the original error is reported); `cancelPendingOpen makes an in-flight open resolve superseded and releases its rasters`.
- **Verification:** `cd frontend && npx vitest run src/editor && npm run build`
- **Commit:** `refactor(frontend): run the drawing engine on an explicit lifecycle`

### T10 — Stroke regions, no-op strokes and the WASM contract

- [x] **Scope:** Per segment: `clientToDocument` (ignore `null`), `footprintBounds` → `clipRect`, brush paints the region, `markPixels`, `invalidate`, stroke union. `end()`: history and document change only if the union is not empty. `wasm-brush.ts`: two-phase contract with `BrushComputeError`/`BrushCommitError` and the `region` parameter. Engine fallback and stroke abort per design §13. `stamp()` resets its transform. Rust tests for outside and edge-overlapping footprints.
- **Files:** `frontend/src/editor/engine.ts`, `wasm-brush.ts`, `engine.strokes.test.ts`, `wasm-brush.test.ts` (new), `rust/ink-brush/src/lib.rs` (tests module only)
- **Interfaces:** `RasterBrush.paint(ctx, start, end, options, region: Rect): void`; errors as in design §13.
- **Prerequisites:** T09
- **Requirements:** FR-BRU-01..08; FR-CRD-04, -05; FR-NTF-04, -05; FR-REN-04, -07; INV-09; NFR-COMP-03; AC-44 (engine part)
- **Tests (Vitest):** `each segment paints and invalidates its clipped footprint`; `segments with footprints wholly outside paint and invalidate nothing`; `footprint overlapping the edge from outside paints inside`; `samples with an invalid canvas box are ignored`; `a stroke wholly outside records no history and no document change`; `a stroke with pixels records one history entry and one document change`; `property edits during a stroke keep the stroke on its layer`; `stamping leaves context state unchanged`; `loadWasmBrush returns null when the module is missing, not JavaScript, fails to init or lacks paint_patch`; `adapter writes nothing when the kernel throws`; `adapter reports commit errors from putImageData`; `compute failure paints the segment once with Canvas 2D` (fake raster counts writes: exactly one stamp sequence, zero putImageData); `commit failure aborts the stroke, restores the layer through a temporary raster and records no history`; `commit failure with a failed restore marks integrity suspect and never says the stroke was undone`; `drawing continues on Canvas 2D after a fallback`; `fallback emits a brush-mode session change`. **Tests (Cargo):** `segment_outside_patch_changes_nothing`; `footprint_overlapping_edge_paints_only_inside`.
- **Verification:** `cd frontend && npm test`; `cargo test --manifest-path rust/ink-brush/Cargo.toml`
- **Commits:** `feat(frontend): paint brush regions with an atomic wasm patch contract` · `test(rust): cover brush footprints at the patch edge`

### T11 — Vue integration

- [x] **Scope:** Design §12:
  - `save-queue.ts` (new, test first).
  - `studio.ts`: `doc` metadata, `session`, `documentChanged`, `sessionChanged`, a `save` isolated by session and revision through the queue, deferral while drawing or restoring, suspension while integrity is suspect, `cancelAutosave`.
  - `App.vue`: `openRequest` tokens checked after every await, `flush(id)` before loads, open results, a capacity check before resize or new-canvas preparation, the over-budget confirmation, renaming the open project through `updateMeta`, library rename and duplicate through the queue, the missing-engine message.
  - `Workspace.vue`: guarded construction, callbacks, `mode` from `brush-mode`, the integrity message, dispose.
  - `Layers.vue`: `session` instead of the local counter.

  No template or style change. Invoke `impeccable` only if a visible element must change (not expected).
- **Files:** `frontend/src/lib/save-queue.ts`, `save-queue.test.ts`, `open-requests.ts`, `open-requests.test.ts`, `autosave.ts`, `autosave.test.ts` (new), `frontend/src/lib/studio.ts`, `frontend/src/App.vue`, `frontend/src/Workspace.vue`, `frontend/src/Layers.vue`
- **Interfaces:** Consumes T09/T10 facade API.
- **Prerequisites:** T09
- **Requirements:** FR-INT-01..11; FR-LAY-03; FR-MEM-03, -04, -06; FR-NTF-02, -03; FR-LIFE-08; FR-BRU-05 (Vue part); INV-13; NFR-MEM-03; NFR-UI-01
- **Acceptance criteria:** `vue-tsc` shows `doc` has no `layers`; existing specs pass unchanged on all browsers (UI tier).
- **Tests (Vitest, `open-requests.test.ts` and `autosave.test.ts`):** the request-token logic of `App.vue` lives in `lib/open-requests.ts` and the save decision logic of `studio.ts` in `lib/autosave.ts`, both DOM-free, so these cases run with fakes:
  - `a superseded open request never commits its engine open`: each new request calls `engine.cancelPendingOpen()` first, so the older request's `engine.open` resolves `superseded`;
  - `a superseded request stays superseded when the newer request is cancelled at its confirmation` and `… when the newer request fails`: neither the older engine open nor the older request's Vue update commits;
  - `a deferred autosave keeps its document session`: a save due while drawing waits for `whenIdle()`, then writes only if the document session it was due for is still current; if another document opened while it waited, it writes nothing and leaves the new document's status alone;
  - `a deferred autosave writes the snapshot taken after waiting, under the captured project id`.
- **Tests (Vitest, `save-queue.test.ts`):** `writes for one project run one at a time in order`; `an older snapshot that reaches its turn after a newer one is skipped`; `a rejected write does not block later writes`; `flush resolves after every queued write for that id`; `writes for different projects do not wait for each other`.
- **Tests (Playwright, written here first, failing, and kept in T12's spec):** Vitest in `engine.lifecycle.test.ts` is not enough for Vue wiring.
  - `an older save finishing after a newer one leaves the newer snapshot stored`: the test delays the first IndexedDB write through an init script that delays `Blob.prototype.arrayBuffer` for packed projects. The local save reads the packed file just before it opens the IndexedDB transaction, so the delay holds the write back without the transaction expiring, which wrapping `put` itself would cause.
  - `reopening a project waits for its pending save` (Review focus 6).
  - `rapid switching between three projects opens the last one clicked`.
  - `a newer open request during the pre-switch save of an older one opens only the newer`.
  - `renaming while a save is in flight stores the new title`.
  - `a failed open writes only the pre-switch save of the current document`: IndexedDB rows compared before and after; the target row is byte for byte unchanged.
  - The tests that follow: `selecting a layer updates the panel immediately and keeps the document saved`; `autosave due during a stroke waits for the stroke to end` (Review focus 2: draw, wait past 1.2 s while holding the pointer, release; no "Save failed", then "Saved locally"); `a stale save never marks the next document saved`; `renaming the open project updates the tab and the next save`; `resize beyond the budget is refused before any change`; `over-budget import asks every time and cancel changes nothing`. Both lower the budget safely by defining `navigator.deviceMemory = 0.25` in `page.addInitScript` (budget 64 MiB), so small documents (2048 × 2048, three layers) exceed it without allocating much memory in CI. The resize test asserts the message, the unchanged size and unchanged IndexedDB contents. The import test dismisses the dialog (nothing changes, IndexedDB unchanged), imports again and accepts (the project opens, growth is then refused, export works); `engine start failure shows a message and keeps the library usable`.
- **Verification:** `cd frontend && npx vitest run src/lib/save-queue.test.ts`; `npm run build && npm test && npx playwright test tests/studio.spec.ts tests/controls.spec.ts tests/canvas.spec.ts tests/foundation.spec.ts tests/recovery.spec.ts --workers=2`, then `npx playwright test --project=chromium --workers=2`
- **Commit:** `feat(frontend): separate document and session state in the editor`

### T12 — Cross-browser engine spec

- [x] **Scope:** `tests/engine.spec.ts` (all browsers) with the T11 tests and the coverage in spec §12.3.
- **Files:** `frontend/tests/engine.spec.ts`
- **Prerequisites:** T10, T11
- **Requirements:** FR-REN-02, -05; FR-CRD-02, -05, -06; FR-BRU-05, -08; FR-LAY-04, -06; FR-LIFE-03; FR-INT-03..07, -09, -11; FR-MEM-03..06; NFR-COMP-01, -03; NFR-REL-03; NFR-UI-02; INV-10, -13
- **Acceptance criteria:** passes on chromium, firefox and webkit with 2 workers (load-dependent failures per NFR-REL-04).
- **Tests:** all T11 tests; `normal compositing matches the reference within 2 levels` (opacity 50 %, hidden top, swapped order, opaque background); `partial frames equal a full redraw` (layers in Normal, Multiply, Screen and Overlay, transparent and opaque background, overlapping strokes, erasing, opacity 30 %; whole-buffer comparison before and after a visibility toggle); `a stroke changes only the layer active at its start`; `hidden and locked layers reject strokes`; `a footprint overlapping the edge paints only inside`; `artwork survives theme, inspector, drawer, focus mode, dialogs and window resizing`; `device scale factor 2 maps the pointer and stores the same pixels`; `zooming during a stroke keeps samples under the pointer`; `fully erased transparent document exports transparent pixels`; `25 new canvases in a row leave a working canvas and no console errors`; `rapid tab switching opens only the last project` (Review focus 5); `drawing and export work offline without a backend`.
- **Verification:** `cd frontend && npm run build && npx playwright test tests/engine.spec.ts --workers=2`
- **Commit:** `test(frontend): add cross-browser engine spec`
- **Status:** spec written and passing; its one Firefox load failure was classified pre-existing in T16.

### T13 — Stack test: actual WASM drawing

- [x] **Scope:** `tests/stack/wasm.spec.ts` per design §13: footer `Rust / WASM`, wide default-brush stroke, alpha variation across interior pixels. Also `writes stay paused while integrity is suspect`, which needs real WASM: an init script makes the next `putImageData` throw and image decoding reject. The test then expects the "could not be undone" message, "Autosave paused", the IndexedDB row unchanged after 3 s and a working PNG export. A second case lets decoding succeed and expects "the stroke was undone" with the pixels restored. No test hook is added to production code. Add the inverse assertion (uniform alpha) to `engine.spec.ts` for the preview build, where WASM is absent.
- **Files:** `frontend/tests/stack/wasm.spec.ts` (new), `frontend/tests/engine.spec.ts`
- **Prerequisites:** T10
- **Requirements:** NFR-COMP-03; FR-BRU-02, -05, -06; FR-INT-07 (suspension); AC-44
- **Acceptance criteria:** passes against `docker compose up --build`; preview inverse passes on three browsers.
- **Verification:** `docker compose up --build --wait` (repo root, free `FRONTEND_PORT`), then `cd frontend && PLAYWRIGHT_BASE_URL=http://127.0.0.1:<port> npx playwright test tests/stack --project=chromium --workers=2`; `docker compose down`
- **Commit:** `test(frontend): verify drawing through the wasm brush in the stack`
- **Status:** done. The stack job of dispatched CI run 50952001457 (`7caef47`) built the WASM brush from branch source in Docker and passed `tests/stack` (4 tests); the Canvas 2D inverse passes on three browsers in the preview build. Re-verified on the final commit (verification log).

### T14 — Compatibility in both directions

- [x] **Scope:** Vitest: open the T03 fixture through the facade with fakes and compare ids, metadata and properties; F002 serialization passes the frozen baseline validator and keeps untouched layers' PNG strings byte-identical. Playwright: in `engine.spec.ts`, import `baseline-v1.inkproj` and compare composite samples with `baseline-v1.pixels.json` (±2 translucent, exact opaque). `tests/compat.spec.ts` (opt-in, `COMPAT_BASE_URL`): import an F002-saved project into a baseline build and compare its composite samples with F002's. Ignore `compat.spec.ts` unless `COMPAT_BASE_URL` is set.
- **Files:** `frontend/src/editor/engine.lifecycle.test.ts`, `frontend/tests/engine.spec.ts`, `frontend/tests/compat.spec.ts` (new), `frontend/playwright.config.ts`, `verification-log.md`
- **Prerequisites:** T03, T11
- **Requirements:** FR-CMP-01..06; NFR-COMP-02
- **Verification:** `cd frontend && npm test && npm run build && npx playwright test tests/engine.spec.ts --workers=2`; baseline: `git worktree add ../inkspace-baseline c86eec7`, then in it `npm ci && npm run build && npx vite preview --port 4174 --strictPort`; back in `frontend/`: `COMPAT_BASE_URL=http://127.0.0.1:4174 npx playwright test tests/compat.spec.ts --workers=2`; remove the worktree afterwards.
- **Commit:** `test(frontend): verify project compatibility with the baseline build`

### T15 — Performance and memory verification (gate G2)

- [x] **Scope (narrowed G2):** Run the W1 and W2 counting passes on the F002 build with flags `'1'` and `'full'`, and compare composited pixels and encodes with the baseline. Memory accounting, allocation failures, cleanup and leaks are verified by the Vitest suites (`raster`, `engine.*`) and `engine.spec.ts`. W2 timing is recorded as an observation only. W3, W4, W5, the five-run timing comparisons and the heap growth check are deferred to F029.
- **Original scope (deferred parts marked in the log):** Run the T02 harness five times on the F002 build. W3 runs with flags `'1'` and `'full'`.
  - Baseline comparisons use only the metrics both builds produce, with *N*.
  - The composite comparison uses *N_c* from the forced-full runs.
  - Record work counters, composite and long-task times separately, the busy-time union, pacing, stroke-end latency, encode counts, `stats()`, and heap growth over 25 successful and 10 failed opens and after dispose (page navigation).
  - Each result is labelled *supported comparison* or *observation* (spec NFR-PERF-08).
  - Store raw JSON under `perf/f002/`.
  - If NFR-PERF-01/02 fail or the budget blocks representative workloads, stop at G2.
- **Files:** `verification-log.md`, `perf/f002/*.json`
- **Prerequisites:** T02, T12
- **Requirements:** NFR-PERF-01..08, -03a; NFR-MEM-01, -02; FR-MEM-07
- **Acceptance criteria:** table with pass/fail per requirement, environment, and reproduction commands.
- **Verification:** `cd frontend && npm run build && PERF=1 npx playwright test tests/perf --project=chromium --workers=1` (×5)
- **Commit:** `docs(docs): record f002 performance and memory results`

### T16 — Full functional and visual regression

- [x] **Scope:** Full suite on three browsers, three times, with the same command as T01: these are the matched F002 runs. Visual spec on chromium with no baseline change. Classify every failure per spec NFR-REL-04: matched counts and signatures, a targeted `--repeat-each` reproduction on both builds (the baseline from the T14 worktree), then pre-existing, regression or unresolved. Only pre-existing failures may remain.
- **Files:** `verification-log.md`
- **Prerequisites:** T12, T13, T14
- **Requirements:** FR-INT-03; NFR-COMP-01..03; NFR-REL-03, -04; NFR-MAINT-04; NFR-UI-01..03; AC-45
- **Acceptance criteria:** all pass, or each failure classified pre-existing with matched-run evidence (none regression or unresolved); `git status` shows no baseline file changes.
- **Verification:** `cd frontend && npm run build && npm test && npm run lint && npm run format:check`; `npx playwright test --workers=2` ×3; for any failing spec: `npx playwright test <spec> --project=<browser> --repeat-each=5 --workers=2` on both builds; `cargo test --manifest-path rust/ink-brush/Cargo.toml`
- **Commit:** `docs(docs): record f002 regression results`
- **Status:** done. Matched runs pass. The Firefox "Saving…" failure seen once in T11 did not recur in matched runs or 40 repetitions on each build; it is recorded as a known unresolved intermittent test issue (spec NFR-REL-04 rule 4), not as pre-existing.

### T17 — Documentation and diagrams

- [x] **Scope:** Design §21.1 diagram updates and re-render; README source notes; `CLAUDE.md` spec table rows and commands for `engine`, `compat`, `perf`; `frontend/STUDIO.md` if it describes engine internals.
- **Files:** `docs/architecture/system.json`/`.svg` (and `render.mjs` if needed), `docs/flows/02-…`, `03-…`, `04-…` (`.json`/`.svg`), `docs/flows/README.md`, `docs/architecture/README.md`, `CLAUDE.md`, `frontend/STUDIO.md`
- **Prerequisites:** T15, T16
- **Requirements:** AC-40; D9 documentation
- **Acceptance criteria:** only implemented behaviour drawn solid; SVGs regenerated from JSON; labels fit.
- **Verification:** `node docs/architecture/render.mjs && node docs/flows/render.mjs` (repo root); inspect the SVGs.
- **Commit:** `docs(docs): update engine architecture and drawing flows`
- **Status:** done. System architecture and flows 02–04 updated and re-rendered; READMEs, `frontend/STUDIO.md` and the `CLAUDE.md` spec table and commands updated; the deferred measurements added to F029 in `docs/tasks.md`.

### T18 — Clean environment, CI and completion (gate G3)

- [x] **Scope:** Export the branch tree to an empty folder (as in F001 T23), follow only the README and run the full check set. After the user asks to push: confirm branch CI (`frontend`, `e2e`, `rust`, `backend` jobs), dispatch the `stack` job on the branch (`gh workflow run ci.yml --ref feat/002-document-raster-engine`) and confirm it, then open the PR with `gh pr create`. List every AC with evidence. Tick F002 in `docs/tasks.md` only when every AC passes.
- **Files:** `verification-log.md`, `docs/tasks.md`
- **Prerequisites:** T17
- **Requirements:** AC-41; all
- **Acceptance criteria:** clean-tree checks green; branch CI green; dispatched stack run green; AC table complete.
- **Verification:** in the exported tree: `cd frontend && npm ci && npm run build && npm test && npm run lint && npm run format:check && npx playwright test --workers=2`; `cargo test --manifest-path rust/ink-brush/Cargo.toml`; `docker compose up --build --wait` + stack specs; after push: `gh run list --limit 3`, `gh run view <id>`.
- **Commit:** `docs(docs): mark document and raster engine complete`
- **Status:** done. Clean-export checks pass; branch CI 50956366300 and the dispatched stack run 50956386521 on `e7d8e17` are green. Merge waits for G3 (user approval).

## 4. Traceability

### 4.1 Requirements → tasks → tests

| Requirement | Tasks | Verified by |
|---|---|---|
| FR-DOC-01 | T07, T09 | `document.test`, `meta publishes metadata without layer data` |
| FR-DOC-02 | T05, T07 | `baseline fixture keeps ids…`, `moveLayer keeps ids…` |
| FR-DOC-03 | T05 | `normalizes absent lock and blend` |
| FR-DOC-04 | T07, T08 | `composites visible layers bottom to top…` |
| FR-DOC-05 | T07, T09, T11 | `updateMeta trims titles…`, `renaming the open project…` |
| FR-DOC-06 | T07 | `updateLayer rejects non-finite opacity, wrong types…` |
| FR-DOC-07 | T09 | `engine without a document returns empty results…` |
| FR-LAY-01..02 | T07 | `active layer is the top layer…`, `removing the active layer selects the neighbour`, `…top active layer…` |
| FR-LAY-03 | T07, T09, T11 | `setActive ignores unknown ids`, `setActive emits a session change…`, `selecting a layer updates the panel…` |
| FR-LAY-04 | T08, T12 | `skips hidden…`, `hidden and locked layers reject strokes` |
| FR-LAY-05 | T07 | `updateLayer clamps opacity`, `…rejects non-finite opacity…` |
| FR-LAY-06 | T07, T09, T12 | `locked layers cannot be removed or replaced`, lifecycle table, E2E |
| FR-LAY-07 | T07 | `rename trims…` |
| FR-LAY-08 | T07 | `updateLayer returns null…`, `markPixels with an empty rect…` |
| FR-LAY-09 | T07 | `insertLayer refuses a 41st layer` |
| FR-LIFE-01, -02 | T09 | `DrawingEngine lifecycle table` (one test per state and operation) |
| FR-LIFE-03 | T09, T12 | `only the newest of three overlapping opens…`, `every await in open and restore is followed by a stale check`, late decode tests, `rapid tab switching…` |
| FR-LIFE-03a | T09 | `a superseded open's rasters are released before the newer open allocates` |
| FR-LIFE-04 | T09 | `failed decode…`, `allocation failure during open…`, `first open failing…` |
| FR-LIFE-05 | T09 | `renderer attach failure re-attaches…` |
| FR-LIFE-06 | T09 | `merge is atomic…` |
| FR-LIFE-07 | T09 | `undo prepares pixels in a temporary raster…`, `…if allocating or drawing the temporary raster fails`, `history entries move only when a restore commits`, `dispose during undo applies nothing` |
| FR-LIFE-08 | T08, T09, T11 | `dispose in each state…`, `dispose during open…`, renderer `dispose…` |
| FR-LIFE-09 | T09, T10 | `property edits during a stroke or undo apply…`, `structural edits are busy…`, `property edits during a stroke keep the stroke on its layer` |
| FR-LIFE-10 | T09 | all failure-path tests with invariant checks |
| FR-NTF-01..03 | T09, T11 | `property, structure, meta and restore emit one document change each`, `setActive emits a session change…`, `selecting a layer updates the panel…` |
| FR-NTF-04, -05 | T10 | `a stroke wholly outside records no history…`, `a stroke with pixels records one history entry…` |
| FR-RAS-01..03 | T06, T09 | `counts live rasters…`, `25 opens and 10 failed opens…` |
| FR-RAS-04 | T06, T09 | `fake factory fails the n-th allocation`, `allocation failure during open…` |
| FR-RAS-05 | T06, T09 | `release is idempotent…`, `merge is atomic…`, `superseded opens release…` |
| FR-RAS-06 | T06, T12 | `normalOver…`, compositing E2E |
| FR-MEM-01 | T06 | `estimates match the peak table for every operation` |
| FR-MEM-02 | T06 | `budgetFor lowers…`, `low device memory still allows default canvases`; 1 GiB ceiling approved provisionally, capacity data deferred to F029 |
| FR-MEM-03 | T09, T11, T12 | `growth open and checkCapacity refuse…`, `resize beyond the budget is refused before any change` |
| FR-MEM-04 | T09, T11, T12 | `open over budget requires allowOverBudget`, `over-budget import asks every time…` |
| FR-MEM-05 | T09 | `growth stays refused while an over-budget document is open and export is allowed` |
| FR-MEM-06 | T11, T12 | IndexedDB unchanged assertions in the budget tests |
| FR-MEM-07 | T09, T15 | `stats reports…`, perf records |
| FR-REN-01, -03 | T08, T12 | `composites visible layers…`, `skips hidden…`, `fills opaque backgrounds…` |
| FR-REN-02 | T12 | `normal compositing matches the reference within 2 levels` |
| FR-REN-04, -06 | T04, T08, T10 | `footprintBounds…`, `invalidations before a frame merge…`, `empty or outside rects…` |
| FR-REN-05 | T08, T12 | `partial frames equal a full composite` (Vitest), `partial frames equal a full redraw` (E2E) |
| FR-REN-07 | T08, T10 | `context state after compositing equals…`, `stamping leaves context state unchanged` |
| FR-REN-08, -09 | T08, T09 | `attach resizes…`, `attach cancels the frame and drops…` |
| FR-REN-10 | T08 | `flush draws pending work…` |
| FR-REN-11 | T09, T12 | `fully erased transparent document exports…` |
| FR-REN-12 | T08 | `preview is reused…`, `evict, attach and dispose…`, `cache never exceeds…` |
| FR-CRD-01, -03, -04 | T04, T10 | `clientToDocument…`, `samples with an invalid canvas box are ignored` |
| FR-CRD-02 | T09, T12 | `artwork survives theme…`, `device scale factor 2…` |
| FR-CRD-05 | T04, T10, T12 | `footprint from outside…`, Cargo edge tests, E2E edge test |
| FR-CRD-06 | T12 | `device scale factor 2 maps the pointer…` |
| FR-BRU-01 | T04, T10 | `each segment paints and invalidates its clipped footprint` |
| FR-BRU-02 | T10, T13 | Cargo suite unchanged; stack WASM test |
| FR-BRU-03 | T10 | `adapter writes nothing when the kernel throws`, `adapter reports commit errors…` |
| FR-BRU-04 | T10 | `compute failure paints the segment once…` |
| FR-BRU-05 | T10, T13 | `commit failure aborts the stroke…`, `commit failure with a failed restore marks integrity suspect…`, stack `writes stay paused while integrity is suspect` |
| FR-BRU-06 | T10, T13 | `loadWasmBrush returns null…`, preview inverse signature |
| FR-BRU-07 | T10 | `drawing continues on Canvas 2D after a fallback` |
| FR-BRU-08 | T10, T12 | `property edits during a stroke keep…`, `a stroke changes only the layer active at its start` |
| FR-INT-01, -02 | T11 | `vue-tsc`, `meta publishes metadata without layer data` |
| FR-INT-03 | T11, T16 | existing specs unchanged |
| FR-INT-04 | T12 | `artwork survives theme…` |
| FR-INT-05 | T11, T12 | `engine start failure shows a message…` |
| FR-INT-06 | T11, T12 | `rapid switching between three projects opens the last one clicked`, `a newer open request during the pre-switch save…` |
| FR-INT-07 | T11, T12 | `save-queue.test`, `autosave due during a stroke waits…`, `a stale save never marks…`, `an older save finishing after a newer one…`, `reopening a project waits…`, `renaming while a save is in flight…`, `writes stay paused…` |
| FR-INT-08 | T11, T12 | `renaming the open project updates the tab and the next save` |
| FR-INT-09 | T11, T12 | `resize beyond the budget…`, `over-budget import asks…` |
| FR-INT-10 | T11, T12 | review; `25 new canvases in a row…` |
| FR-INT-11 | T11, T12 | `a failed open writes only the pre-switch save…` |
| FR-CMP-01..03 | T05 | `accepts every document the baseline validator accepts`, `rejects exactly what…` |
| FR-CMP-04, -05 | T05, T14 | fixture tests, byte-identical untouched layers, pixel comparisons |
| FR-CMP-06 | T14 | baseline → F002 E2E, `compat.spec.ts` F002 → baseline |
| NFR-PERF-01 | T08, T15 | counters; W1/W2 `'1'` vs `'full'` composited pixels |
| NFR-PERF-02 | — | deferred to F029 (W3) |
| NFR-PERF-03, -04 | — | deferred to F029 (timing vs baseline); W1/W2 timing recorded as observations |
| NFR-PERF-05 | T08, T15 | preview reuse tests; encode counts |
| NFR-PERF-06 | T08, T09 | `no performance entries are written when instrumentation is off`, `…clears its entries after 2000` |
| NFR-PERF-07 | T02, T15 | raw JSON and environment in the log |
| NFR-PERF-03a, -08 | T02, T15 | separate long-task and composite records; results labelled supported comparison or observation (the full comparison set runs in F029) |
| NFR-MEM-01, -02 | T09, T12 | `25 opens and 10 failed opens…`, `dispose in each state…`, `25 canvases…` E2E; W4 heap check deferred to F029 |
| NFR-MEM-03 | T11 | `meta publishes metadata without layer data`, `vue-tsc` |
| NFR-MEM-04 | — | deferred to F029 (W5) |
| NFR-COMP-01 | T12, T16 | three-browser runs |
| NFR-COMP-02 | T05, T14 | compatibility tests |
| NFR-COMP-03 | T10, T13, T16 | `foundation` (no WASM), stack WASM test |
| NFR-REL-01, -02 | T07, T09 | invariant checks after every operation |
| NFR-REL-03 | T12, T16 | `drawing and export work offline…`, `foundation` |
| NFR-REL-04 | T01, T16 | matched-run tables and classification in the verification log |
| INV-13 | T11 | `save-queue.test`, ordering E2E |
| INV-14 | T09 | late-result tests |
| NFR-MAINT-01 | T04, T06–T08 | Vitest Node runs |
| NFR-MAINT-02..04 | all | `package.json` unchanged; review; lint, format, build |
| NFR-UI-01..03 | T11, T12, T16 | visual spec unchanged; `recovery`, `studio` axe and layout shift |

### 4.2 Acceptance criteria → tasks

| AC | Tasks | | AC | Tasks | | AC | Tasks |
|---|---|---|---|---|---|---|---|
| AC-01 | T11, T16 | | AC-15 | T09, T11, T12 | | AC-29 | T13 |
| AC-02 | T07 | | AC-16 | T09, T11, T12 | | AC-30 | T10, T12 |
| AC-03 | T09 | | AC-17 | T11, T12 | | AC-31 | T12 |
| AC-04 | T07, T11 | | AC-18 | T09 | | AC-32 | T11 |
| AC-05 | T07, T09 | | AC-19 | T08 | | AC-33 | T11, T12 |
| AC-06 | T09 | | AC-20 | T12 | | AC-34 | T11, T12 |
| AC-07 | T09, T12 | | AC-21 | T08, T12 | | AC-35 | T03, T05, T14 |
| AC-08 | T09 | | AC-22 | T04, T08 | | AC-36 | T08, T15 (narrowed) |
| AC-09 | T09 | | AC-23 | T08, T10 | | AC-37 | T06 (calibration in F029) |
| AC-10 | T09 | | AC-24 | T08, T09 | | AC-38 | T12 |
| AC-11 | T09, T10 | | AC-25 | T08, T15 | | AC-39 | T16 |
| AC-12 | T09, T10, T11 | | AC-26 | T04, T10, T12 | | AC-40 | T17 |
| AC-13 | T06, T09 | | AC-27 | T04, T10, T12 | | AC-41 | T18 |
| AC-14 | T06 | | AC-28 | T10, T13 | | AC-42 | T09 |
| | | | | | | AC-43 | T11, T12 |
| | | | | | | AC-44 | T10, T11, T13 |
| | | | | | | AC-45 | T01, T16 |

## 5. Test commands summary

| When | Command (from `frontend/` unless noted) |
|---|---|
| Unit, while iterating | `npx vitest run src/editor` |
| Rust | `cargo test --manifest-path rust/ink-brush/Cargo.toml` (repo root) |
| Engine E2E, iterating | `npm run build && npx playwright test tests/engine.spec.ts --project=chromium --workers=2` |
| Before a UI commit | related specs on all browsers + `npx playwright test --project=chromium --workers=2` |
| Before push | `npx playwright test --workers=2` |
| Stack | `docker compose up --build --wait`, then `PLAYWRIGHT_BASE_URL=http://127.0.0.1:<port> npx playwright test tests/stack --project=chromium --workers=2` |
| Compatibility | `COMPAT_BASE_URL=http://127.0.0.1:4174 npx playwright test tests/compat.spec.ts --workers=2` |
| Performance | `npm run build && PERF=1 npx playwright test tests/perf --project=chromium --workers=1` |
