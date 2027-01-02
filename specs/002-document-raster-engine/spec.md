# F002 — Document and Raster Rendering Engine: Specification

| Field | Value |
|---|---|
| Feature | F002 — Document and Raster Rendering Engine (original F003 Document Engine, original F004 Raster Rendering Engine) |
| Backlog source | [`docs/tasks.md`](../../docs/tasks.md) |
| Companion documents | [design.md](design.md) · [implementation-plan.md](implementation-plan.md) |
| Suggested branch | `feat/002-document-raster-engine` |
| Status | Revision 4: implemented. Architecture and D1–D9 approved on 2026-12-21; the scope adjustments of 2026-12-22 (§16) replace gate G1 with an approved provisional 1 GiB ceiling and limit the mandatory performance verification to workloads this machine supports. Hardware-intensive measurements move to F029. Requirement status is in §14 and in the evidence table of [verification-log.md](verification-log.md). |
| Audit date | 2026-12-21, against `main` at `c86eec7` (F001 merge, CI run 50732664082 green) |

Status markers: **Existing (verified)** — present and exercised by a passing check; **Existing (unverified)** — present, no check exercises it; **Partial** — present but incomplete or fragile; **Mocked** — simulated in the UI only; **Missing**; **Proposed** — added or changed by F002.

---

## 1. Feature overview

F002 turns the starter's single `DrawingEngine` class into a dependable browser-side drawing foundation with three parts:

1. **Document engine.** One authoritative in-memory document (metadata plus an ordered list of raster layers), an explicit lifecycle state model, validated mutations and invariants that always hold.
2. **Raster storage.** One Canvas 2D buffer per layer, with allocation checks, steady-state and peak memory estimates, a budget, and release.
3. **Rendering engine.** A compositor that draws visible layers over the background, redraws only the changed region during drawing, schedules at most one frame at a time, and produces exactly the pixels a full redraw would.

The Vue editor keeps its look and behaviour and keeps calling the `DrawingEngine` facade. Vue receives metadata and notifications, never pixel buffers. F002 adds no new tool. Visible changes are limited to messages for failures that today crash, corrupt state or exhaust memory silently, and a confirmation before opening a project that exceeds the memory budget.

## 2. Motivation and objectives

The audit (§4) shows the starter works because its paths are short, not because its state is defined: document state lives in three places, every frame recomposites every layer at full size, mutations are unvalidated, async undo races with layer edits, nothing releases canvases, memory is unbounded, previews re-encode on every change, and no engine code is unit-testable.

- **O1.** One authoritative source of document and raster state with tested invariants.
- **O2.** Separate document state, editing-session state and UI state, and separate their notifications.
- **O3.** An explicit lifecycle in which no failed, cancelled or stale operation can corrupt or replace the current document.
- **O4.** Incremental rendering that is pixel-identical to a full redraw.
- **O5.** Honest memory accounting: estimates for steady state and peaks, a budget for growth, a safe policy for oversized projects.
- **O6.** A coordinate model that keeps document pixels independent of zoom, pan, container size and device pixel ratio.
- **O7.** An atomic WASM patch contract with a Canvas 2D fallback that never paints twice or leaves partial pixels.
- **O8.** Semantic compatibility with every project the baseline can open and save.
- **O9.** Performance measured against the baseline with machine-independent work counters as well as timings.

## 3. Baseline and F001 status

- F001 is complete: `docs/tasks.md` marks it `[x]`, all 25 F001 tasks are checked, the verification log records the merge gate, and `c86eec7` passed CI.
- `npm test` on `c86eec7`: 7 files, 59 tests passed (local run during this audit).
- F001 did not change `frontend/src/editor/`, `rust/` or the drawing flows. The F002 baseline is `c86eec7`.
- Known pre-existing instability: under load, Firefox sometimes stalls on the first IndexedDB read ("Opening library…" for more than 5 s). It reproduces before F001 and is an F004 follow-up. F002 does not change IndexedDB access; see NFR-REL-04.

## 4. Current implementation audit

### 4.1 Document model (`frontend/src/editor/model.ts`)

| Item | Status |
|---|---|
| `DrawingDocument` v1 (`id`, `cloudId?`, `title`, `width`, `height`, `dpi?`, `background?`, `layers[]` with `png` data URLs, `locked?`, `blend?`) | Existing (verified) |
| `validateDocument`: version 1, string id/title, integer size 1–4096, 1–40 layers, unique layer ids, string names, boolean `visible`, numeric opacity 0–1, optional boolean `locked`, blend in four values, `png` empty or PNG data URL, background `#rrggbb`/`transparent`, DPI finite > 0 | Existing (verified only for version, size, DPI, background) |
| Defaults for missing `dpi` (96) and `background` (`#ffffff`), applied in `engine.open()` and written on save | Existing (unverified) |
| Runtime API inputs (`setOpacity(NaN)`) not validated: `Math.min(1, NaN)` stores `NaN` | Partial |
| Opening the current project's title after a library rename: `doc.value.title` keeps the old title and the next autosave writes it back | Partial (metadata not authoritative) |

### 4.2 Engine (`frontend/src/editor/engine.ts`, 530 lines)

| Item | Status |
|---|---|
| One `HTMLCanvasElement` per layer at document size | Existing (verified) |
| Open decodes all layers into new canvases before swapping | Existing (unverified as a failure path); no protection against a second concurrent open |
| Active layer: top after open and after remove | Existing (verified) |
| Layer operations: add, remove, visibility, opacity, rename, lock, blend, reorder, duplicate, merge | Existing (verified in part). Lock and blend belong to F013/F015 but must be preserved |
| Lock: strokes and merge rejected in the engine; delete disabled only in `Layers.vue` | Partial |
| Strokes: smoothing, Canvas 2D stamps or WASM segments; stroke layer pinned at `begin` | Existing (verified / unverified) |
| Display backing store = document size; CSS zoom and translate pan | Existing (verified; E2E tests read display pixels at document coordinates) |
| One pending `requestAnimationFrame`; each frame clears and recomposites every visible layer at full size | Partial: no dirty regions |
| History: 12 strokes of before/after PNG data URLs; `undo/redo` decode a PNG; on decode failure the popped entry is lost | Existing (verified) / Partial. Out of scope (F014) except atomicity |
| Busy flag covers undo/redo only; add/remove/reorder/merge run during the await | Partial |
| Undo pops the history entry before decoding and draws the decoded image straight onto the layer | Partial: a failed decode loses the entry |
| Merge replaces the lower canvas without releasing the old one | Partial |
| Dispose, frame cancellation, raster release, memory estimate or budget | Missing (4096² × 40 layers ≈ 2.5 GiB of raster memory) |
| Allocation failure detection beyond `getContext` returning `null` | Missing |
| WASM exception during a stroke propagates to the pointer handler | Missing handling |
| `preview()` encodes a data URL on every call; called per layer per revision and for the navigator and autosave | Partial |
| Engine with no document: `width`/`height` default 1280 × 800, `layers` empty, several methods assume a layer exists | Partial |
| Unit tests | Missing |

### 4.3 Rust/WASM brush

| Item | Status |
|---|---|
| `paint_patch` edits a bounded RGBA patch (straight alpha, source-over and erase), 3 Cargo tests | Existing (verified) |
| Adapter: `getImageData` → `paint_patch` → `putImageData`; only when hardness 100 and spacing 18 | Existing (verified in Docker by F001: footer label only) |
| Startup fallback when the module is missing | Existing (verified by `foundation` spec) |
| Actual drawing through WASM verified by a test | Missing: the stack smoke test checks the label, not pixels |
| Per segment: GPU→CPU readback, JS→WASM copy, WASM→JS copy, upload | Existing; optimization is F010/F029 |

### 4.4 Vue integration

| Item | Status |
|---|---|
| `engine`, `doc` shallow refs; `revision` counter; Pinia holds tool and brush settings | Existing (verified) |
| One engine created in `Workspace.vue` `onMounted`, reused for all documents; `Workspace` stays mounted (`v-show`) | Existing (verified) |
| `doc` retains the opened `DrawingDocument` including every layer PNG | Partial |
| `Layers.vue` uses a local `selection` counter to refresh after `setActive`, because the engine has no session notification | Partial |
| Every engine change calls `changed()` (revision, dirty, autosave); there is no separate channel | Partial |
| `run()` ignores any action started while another runs, so rapid tab clicks open the *first* project clicked, not the last | Partial |
| Saves run through one shared promise chain, but nothing ties a save to the document session it came from, and loading a project does not wait for its pending write | Partial |
| Library "Rename" writes storage directly; for the open project the engine keeps the old title | Partial |
| Engine creation failure: later `engine.value!` throws `TypeError` | Missing |
| Tabs reopen from IndexedDB on switch (one live document); resize canvas copies anchored top-left | Existing (verified). F006/F007 scope |

### 4.5 Persistence

`.inkproj` ZIP with `project.json`; IndexedDB `inkspace-local` v1; autosave 1.2 s after a change; `serialize()` refuses during strokes. Existing (verified). F004/F008 scope.

### 4.6 Summary

| Area | Implemented | Partial | Mocked | Missing |
|---|---|---|---|---|
| Document model | v1 format, file validation, defaults | runtime validation, authoritative metadata | — | no-document state |
| Lifecycle | — | undo busy flag | — | state model, generations, dispose |
| Layers | ordered list, properties, operations | engine-side delete lock | — | — |
| Raster | canvas per layer | — | — | accounting, budget, failure detection, release |
| Rendering | full composite per frame | — | — | dirty regions |
| Coordinates | rect-based pointer mapping | — | — | defined model, invalid geometry handling |
| WASM | brush patch, startup fallback | — | — | atomic patch contract, mid-stroke fallback, pixel-level stack test |
| Vue | facade, shallow refs | `doc` duplication, single notification channel | — | engine failure state |

No engine part is mocked.

## 5. Scope

### 5.1 In scope

Document state, lifecycle state model, mutation contracts, notifications; raster storage and memory policy; region compositing and scheduling; coordinate functions; brush dirty regions and the WASM atomic patch contract; Vue integration of metadata, session notifications, open results, autosave isolation and memory confirmations; compatibility tests; unit, Playwright, stack and performance tests; documentation and diagrams.

### 5.2 Out of scope (preserve existing behaviour)

| Feature | What stays as is |
|---|---|
| F003 | New-canvas dialog and presets (F002 only adds a memory check before the canvas is created) |
| F004 | `DrawingDocument` v1, ZIP layout, IndexedDB schema, Firefox stall investigation |
| F006 | One live document; tab switching through IndexedDB |
| F007 | Zoom, pan, fit, pinch, resize-canvas behaviour (F002 adds only the memory check before preparation) |
| F008 | Autosave timer, triggers and statuses (F002 only guards which document a save result applies to) |
| F009 | Pointer handling, palm rejection, pen cancellation, touch delay |
| F010 | Brush algorithm, `paint_patch` signature, WASM selection rule, copy strategy |
| F011 | Tool presets and brush settings |
| F013 | No new layer operations or thumbnail redesign |
| F014 | 12-stroke PNG history and its clearing rules (F002 only makes restore atomic) |
| F015 | Existing Multiply, Screen and Overlay keep working; nothing new |
| F016 | None |
| F029 | No tiles, workers, OffscreenCanvas rendering, WebGL or WASM compositing |

No backend, database, migration, MinIO or API change.

## 6. User stories

- **US-01.** As an artist, I want strokes to appear immediately and only on the layer I selected.
- **US-02.** As an artist on a large multi-layer canvas, I want drawing to stay responsive.
- **US-03.** As an artist, I want layer visibility, lock, order, opacity and blend changes to update the picture correctly and never lose pixels.
- **US-04.** As an artist, I want zooming, resizing the window, switching theme or moving to a high-DPI screen to never change my artwork.
- **US-05.** As an artist with a transparent canvas, I want erased areas to be transparent in the exported PNG.
- **US-06.** As an artist on a device with limited memory, I want a clear message before an operation that is likely to exhaust memory, and I want my saved projects to stay intact if anything fails.
- **US-07.** As an artist with a large existing project, I want to still be able to open and export it, after being told about the risk.
- **US-08.** As an artist, I want drawing to keep working if the WASM brush is missing or fails, without doubled or damaged strokes.
- **US-09.** As an artist switching projects quickly, I want the project I chose last to be the one that opens, and no other project's state to leak into it.
- **US-10.** As an artist working offline, I want drawing, layers, saving and export to work.
- **US-11.** As a developer, I want document, raster and rendering logic covered by fast unit tests.

## 7. Functional requirements

### 7.1 Document model (FR-DOC)

- **FR-DOC-01.** The engine holds zero or one open document: metadata (`id`, `cloudId?`, `title`, `width`, `height`, `dpi`, `background`) and an ordered layer list. It is the only source of document state; Vue receives read-only copies.
- **FR-DOC-02.** Document and layer ids are strings that never change while open, survive save and reopen, and are unique within the document. New layers get `crypto.randomUUID()`.
- **FR-DOC-03.** Opening applies defaults: `dpi` 96, `background` `#ffffff`, `locked` false, `blend` `source-over` when absent.
- **FR-DOC-04.** Layer order is bottom-to-top (index 0 drawn first). The Layers panel keeps listing top first.
- **FR-DOC-05.** Title and `cloudId` change only through the engine (`updateMeta`). A title must be a string; it is trimmed, and an empty result is rejected. `cloudId` is a string or removed. A successful change is a document change (FR-NTF-02).
- **FR-DOC-06.** Engine API inputs are validated at runtime: non-finite numbers, wrong types, unknown blend modes and unknown layer ids are rejected with an error and no state change.
- **FR-DOC-07.** Before the first open, and after a first open fails, the engine has no document (state `empty`): `list()` returns `[]`, `meta()` and `preview()` return `undefined`, `canUndo()`/`canRedo()` return false, `stats()` reports zero layers, and mutations throw "No document is open".

### 7.2 Layers (FR-LAY)

- **FR-LAY-01.** The active layer is editing-session state: not saved, not a document change, the top layer after open, always an existing layer.
- **FR-LAY-02.** Removing the active layer selects the layer now at the same index, or the one below if the top was removed (approved D6).
- **FR-LAY-03.** `setActive` with an unknown id is ignored and returns false; a successful change emits a session notification (FR-NTF-03) so the Layers panel updates immediately.
- **FR-LAY-04.** Hidden layers are skipped by compositing, export and document previews, reject strokes, and keep their pixels.
- **FR-LAY-05.** Opacity is a finite number clamped to [0, 1], applied at compositing time; stored pixels never change.
- **FR-LAY-06.** A locked layer rejects strokes, merge (as either layer) and removal in the engine. Visibility, opacity, name, blend and order may still change.
- **FR-LAY-07.** Rename trims to at most 100 characters; empty becomes `Layer`.
- **FR-LAY-08.** Each successful mutation yields a change descriptor (`pixels`, `layer`, `structure`, `meta`) with the affected layer and, for pixels, the affected rectangle. A mutation that changes nothing yields no descriptor and no notification.
- **FR-LAY-09.** Add and duplicate are rejected at 40 layers with "Maximum 40 layers".

### 7.3 Lifecycle and concurrency (FR-LIFE)

- **FR-LIFE-01.** The engine is always in exactly one state: `empty` (no document, nothing running), `idle` (document open, nothing running), `opening` (an open is decoding; the previous document, if any, stays current and displayed), `drawing` (a stroke is in progress), `restoring` (undo or redo is decoding) or `disposed` (terminal). The open document is tracked separately from the state, so `opening` may have a current document or none.
- **FR-LIFE-02.** Allowed operations per state:

| Operation | empty | idle | opening | drawing | restoring | disposed |
|---|---|---|---|---|---|---|
| `open` | start | start | supersede | commit stroke, then start | cancel restore, then start | throw |
| Stroke `begin` | reject | start | reject | ignore (one stroke) | reject | throw |
| Structural edit (add, remove, duplicate, reorder, merge) | throw | run | busy | busy | busy | throw |
| Property edit (visibility, opacity, name, blend, lock) | throw | run | busy | run | run | throw |
| `updateMeta` | throw | run | busy | run | run | throw |
| `setActive` | ignore | run | busy | run (stroke stays pinned) | run | throw |
| `undo` / `redo` | no-op | start | no-op | no-op | no-op | throw |
| `serialize` | throw | run | run (current document) | busy | busy | throw |
| `exportPNG`, `preview`, `pick` | none | run | run (current document) | run | run | throw |
| `dispose` | run | run | run | run | run | no-op |

  "busy" means the call throws "Wait for the current edit to finish" with no state change. "Cancel restore" means the restore applies nothing and its history entry stays where it was; if the open then fails, the user can undo again. `App.vue` waits for the engine to be idle before its pre-switch save, so in normal use an open never meets a restore.
- **FR-LIFE-03.** Opens are latest-request-wins. Every asynchronous operation (open, undo, redo, the restore after a failed brush write) and `dispose` increments a generation number when it starts. The operation captures its generation and checks it, and checks for disposal, **after every await**: image decodes, waits and nested calls. If the generation has moved on, the operation:
  - releases what it allocated,
  - resolves `superseded` or `disposed` (open) or `false` (restore), even when the awaited promise rejected,
  - and never changes the state (it never sets `idle`), the current document, its pixels, properties or metadata, the history, the display or the notifications.

  Only the operation that owns the current generation may change those. Only the newest open can resolve `opened`.
- **FR-LIFE-03a.** The call that supersedes or disposes an open releases that open's rasters synchronously, before it allocates anything itself. So at most one open's in-flight rasters exist at any time, and superseded opens cannot pile up memory while their decodes finish.
- **FR-LIFE-04.** Open is atomic: validate → memory check (FR-MEM-03/04) → allocate and decode every layer → build the new document → attach the renderer → swap → release the previous document's rasters. Any failure before the swap leaves the previous document current and displayed and releases all allocations of the attempt; the error propagates to the caller.
- **FR-LIFE-05.** If attaching the renderer to the new document fails, the engine re-attaches the previous document (or clears the display if there was none), releases the new rasters and reports the error.
- **FR-LIFE-06.** Merge is atomic: the result raster is allocated and composited first; only then are the lower layer's raster replaced and the upper layer removed in one synchronous step. On failure nothing changes and the result raster is released. History is cleared only after success.
- **FR-LIFE-07.** Restores (undo, redo, and the restore after a failed brush write) are atomic:
  1. The history entry stays on its stack; it is only read.
  2. The PNG is decoded, then drawn into a new temporary raster from the factory. The layer's raster is not touched.
  3. Commit, in one synchronous step: the temporary raster replaces the layer's raster, the old raster is released, and the entry moves to the other stack.

  If decoding fails, or allocating or drawing the temporary raster fails, the temporary raster is released, the original raster and both stacks stay unchanged, and the error is reported. A restore whose generation changed applies nothing (FR-LIFE-03). The temporary raster and the decoded image count towards the operation's peak (FR-MEM-01).
- **FR-LIFE-08.** `dispose()` works in every state and is idempotent: it increments the generation, cancels any scheduled frame, ends any stroke without history, releases the current document, any in-progress open's rasters and any temporary rasters, clears caches and callbacks, and moves to `disposed`. Pending async work resolves `disposed`. `Workspace.vue` calls it on unmount.
- **FR-LIFE-09.** Property edits during `drawing` and `restoring` apply immediately and never redirect pixels (a stroke keeps its pinned layer; a restore keeps its target layer). During `opening`, all document mutations are busy, because the current document is about to be replaced and edits after the pre-open save would be lost.
- **FR-LIFE-10.** No failed, cancelled, superseded or stale operation may replace the current document, change its pixels or properties, or leave allocations behind.

### 7.4 Notifications (FR-NTF)

- **FR-NTF-01.** The engine separates three outputs: document changes (`onDocumentChange`), session changes (`onSessionChange`) and render invalidation (internal to the engine; never reaches Vue).
- **FR-NTF-02.** A document change is emitted exactly once per committed mutation: a stroke that changed pixels (at `end`), a property edit, a structural edit, a completed undo or redo, a metadata update. It is not emitted for opens (the caller sets the saved/unsaved status, as today), for session changes or per pointer sample.
- **FR-NTF-03.** A session change is emitted for active-layer changes, engine state changes visible to the UI (busy/idle), history availability changes, brush mode changes (WASM → Canvas 2D), integrity changes (FR-BRU-05) and the start of a new document session. It never marks the document unsaved or starts autosave.
- **FR-NTF-04.** During a stroke, samples only invalidate render regions. At `end`, a stroke whose clipped regions were all empty records no history entry and emits no document change. (A stroke that touched the document but changed no pixel value, such as erasing empty pixels, still counts as a change; detecting that would need a full readback.)
- **FR-NTF-05.** A completed stroke with pixels records one history entry and emits one document change, which drives `revision`, the unsaved status and the autosave timer.

### 7.5 Raster storage (FR-RAS)

- **FR-RAS-01.** Each layer owns exactly one raster of `width × height` RGBA pixels, initialised transparent.
- **FR-RAS-02.** A raster exposes its context, size, estimated bytes (`width × height × 4`) and `release()`; release frees the backing store (canvas resized to 0 × 0), is idempotent, and later use throws.
- **FR-RAS-03.** All engine rasters — layers, merge results, export canvases and preview canvases — are created through one factory that counts live rasters and estimated bytes.
- **FR-RAS-04.** Allocation failure (no context, wrong size, or a failed one-pixel write/read probe) throws "Not enough memory for this canvas. Close other tabs or use fewer or smaller layers." and changes nothing.
- **FR-RAS-05.** Rasters that leave the document (removed layer, merge-replaced raster, previous document, failed or superseded open, finished export or preview) are released immediately.
- **FR-RAS-06.** Pixels are stored in the browser's Canvas 2D representation; code treats `getImageData` values as straight RGBA.

### 7.6 Memory policy (FR-MEM)

- **FR-MEM-01.** The engine computes *estimated raster bytes*, which count only pixel buffers (4 bytes per pixel) and are not a measurement of browser memory:
  - *Steady state* of a document: (layers + 1 display) × `width × height × 4`.
  - *Live* bytes: the estimated bytes of every raster alive when the check runs: the current document's layers, the display, and any temporary or in-flight raster (an export canvas, a preview canvas, a merge result, a restore's temporary raster, a superseded open's rasters not yet released).
  - *Peak* of an operation: live bytes plus what the operation adds at its worst moment, per the table below (b = bytes of one raster of the relevant document). Using live bytes instead of the current document's steady state keeps overlapping and temporary work inside the estimate.

| Operation | Estimated peak |
|---|---|
| Open or replace (library, import, tab switch) | live + layers_new × b_new + b_new (display resize) + b_new (one decoded image) |
| New canvas | live + steady(new) + b_new |
| Resize canvas | live + b_cur (one encode readback during preparation) + steady(new) + b_new |
| Add or duplicate layer | live + b |
| Merge down | live + b |
| Undo, redo, restore after a failed brush write | live + b (temporary raster) + b (decoded image) |
| Export PNG | live + b (export canvas) |

  Layers are decoded one at a time, so one decoded image is counted. A superseded open is released before the new open allocates (FR-LIFE-03a), so live bytes include it only if a check runs before that release.

- **FR-MEM-02.** The budget *B* is `min(B_max, navigator.deviceMemory × 1 GiB ÷ 4)` where `deviceMemory` exists, else `B_max`.
  - `navigator.deviceMemory` is a rough indicator of installed memory: Chromium rounds it and caps it at 8. It says nothing about the memory free at run time. It can only lower *B*, never raise it.
  - `B_max` is 1 GiB (`RASTER_BUDGET_CEILING`). This is an **approved provisional engineering decision** (2026-12-22), not a measured limit that is safe in every browser. Calibrating it from capacity measurements on real devices is deferred to F029 (§16).
  - The budget is injected into the raster factory, never read from a global. Tests use small budgets and small allocations to exercise accounting, allocation failures, disposal and enforcement, so no test depends on the production value.
  - No limit is inferred from a capacity step that did not run. A skipped step is recorded as skipped, separately from a failed one.
  - No minimum clamp applies.
- **FR-MEM-03.** Growth operations (new canvas, resize canvas, add, duplicate, merge) are checked against *B* before any preparation — for resize, before the current layers are serialized; for new canvas, before the blank document is built. If the peak exceeds *B*, the operation is refused with "This needs about X MiB of canvas memory, more than the Y MiB this browser allows Inkspace. Use fewer or smaller layers." and nothing changes. *(Since F007, resizing happens in place: the check comes before anything is allocated, and nothing is serialized.)*
- **FR-MEM-04.** Opening an existing project (library, import, tab switch, recovery) whose peak exceeds *B* asks for confirmation: "This project needs about X MiB of canvas memory, more than the Y MiB limit. Opening it may make this tab slow or close it. Your saved copy is not changed. Open anyway?" Cancel leaves everything unchanged. Confirm opens it with every other protection active (atomic open, allocation probe, generation checks). The question is asked on every such open; there is no stored bypass.
- **FR-MEM-05.** While an over-budget document is open, growth operations stay subject to FR-MEM-03 (they will be refused). Export is always allowed so the artwork can be rescued; it fails with the allocation message if the browser cannot provide the export canvas.
- **FR-MEM-06.** No failed or refused open, resize or growth operation modifies stored project data. The engine never writes storage. The only write an open request may cause is the pre-switch save of the current document (FR-INT-11).
- **FR-MEM-07.** `stats()` reports live rasters, estimated steady bytes, the peak of the last operation, the budget and the history's encoded size (sum of the PNG data URL lengths held for undo). Documentation states that actual memory also includes GPU copies, browser overhead, the JavaScript heap and decoded images, and that a browser may terminate a tab before any check can react.

### 7.7 Rendering (FR-REN)

- **FR-REN-01.** The display shows the background (opaque colour, or transparent with the existing CSS checkerboard behind the canvas), then each visible layer from index 0 with its opacity and blend mode.
- **FR-REN-02.** Normal compositing matches the Porter-Duff source-over result for straight alpha within ±2 per channel in all three browsers (§12 fixtures).
- **FR-REN-03.** Layers with `visible: false` or opacity 0 are not drawn; the result equals drawing them.
- **FR-REN-04.** Each pixel change from a stroke invalidates its rectangle. Property, structural, restore and open changes invalidate the whole document; metadata changes invalidate nothing. Rectangles are integer-aligned (floor of the minimum, ceil of the maximum) and clipped to the document before use; invalidations before a frame merge into one bounding rectangle.
- **FR-REN-05.** At most one frame is scheduled. A frame redraws only the pending rectangle. **The display after any sequence of partial frames equals, pixel for pixel, a full redraw of the same document state**, for every blend mode, transparent and opaque backgrounds, erasing, overlapping strokes, hidden layers and every opacity. Pixels outside the rectangle are not touched.
- **FR-REN-06.** An empty or fully outside rectangle schedules nothing.
- **FR-REN-07.** Compositing and brush code isolate context state: each sets every state it relies on (transform, `globalAlpha`, `globalCompositeOperation`, `fillStyle`, `imageSmoothingEnabled` where relevant) inside `save()`/`restore()`, so the context state after an operation equals the state before it.
- **FR-REN-08.** The display backing store is resized only when document dimensions change, and the full redraw happens in the same task (no blank frame).
- **FR-REN-09.** Attaching a new document cancels the scheduled frame and discards the pending rectangle of the previous document before rendering.
- **FR-REN-10.** The colour picker flushes pending invalidations synchronously before reading.
- **FR-REN-11.** Export and document previews use the same compositing function at full document size, independent of pending invalidations.
- **FR-REN-12.** Preview cache: one entry per (layer id or document, width). A layer entry is reused while the layer's version is unchanged; the document entry while the document's visual version is unchanged. Entries are replaced on version change and evicted when their layer is removed, when the document is replaced, and on dispose. The cache never holds more than (layers × 2 + 2) entries.

### 7.8 Coordinates (FR-CRD)

- **FR-CRD-01.** Document coordinates are float pixels from the document's top-left; pixel (i, j) covers [i, i+1) × [j, j+1).
- **FR-CRD-02.** The display backing store is always `width × height`. Zoom, pan, container size, device pixel ratio and theme change only CSS presentation, never the backing store or layer pixels. *(Since F007, a change of the canvas size puts a prepared display canvas in place of the old one. Switching documents still resizes it.)*
- **FR-CRD-03.** Pointer positions are converted by one function, `clientToDocument`, using the canvas's current bounding box. Results may lie outside the document. *(Since F007, the engine gets this function from the page, which uses the inverse of the view matrix instead of the bounding box.)*
- **FR-CRD-04.** If the bounding box has zero or non-finite width or height (studio hidden, canvas detached), the sample is ignored: `begin` returns false without a message and `move` skips the sample. *(Since F007, a hidden studio has no view matrix, with the same result.)*
- **FR-CRD-05.** Paint bounds come from the brush footprint (centre ± radius plus antialiasing pad), not the centreline. A segment whose centreline is outside the document but whose footprint overlaps it paints the overlapping pixels; a footprint wholly outside changes nothing and invalidates nothing.
- **FR-CRD-06.** At device pixel ratio 2, a click at the canvas's visual centre paints the document's centre pixel, and display pixels read at document coordinates equal those at ratio 1.

### 7.9 Brush integration (FR-BRU)

- **FR-BRU-01.** Both brush paths use one shared bounds function, and the engine passes the clipped region to the brush.
- **FR-BRU-02.** The WASM selection rule (hardness 100, spacing 18) and `paint_patch` are unchanged.
- **FR-BRU-03.** WASM patch updates have two phases. *Compute*: read the region with `getImageData` and run `paint_patch` on that copy; the layer is not modified. *Commit*: write the copy back with one `putImageData` at the same region. Nothing else writes to the layer for that segment.
- **FR-BRU-04.** A compute failure leaves the layer unchanged; the engine logs one warning, disables WASM for the session, paints the same segment once with Canvas 2D, and emits a session change so the footer shows `Canvas 2D`.
- **FR-BRU-05.** A commit failure aborts the stroke. WASM is disabled, no history entry is recorded, and the layer is restored from the stroke's start snapshot through the atomic restore of FR-LIFE-07 (state `restoring`).
  - If the restore commits, the message is "The brush failed and the stroke was undone."
  - If the restore fails, the layer is left as it is and the engine marks the document's integrity as `suspect` (a session change). While it is suspect, nothing writes this document to storage: no autosave and no pre-switch save. The last good saved copy stays as it was. The message is "The brush failed and the stroke could not be undone. Autosave is paused so your saved copy stays as it was. Export a PNG or download the project to keep what is on screen." Export and project download stay available. The suspension ends when another document opens or the page reloads.
  - The engine never reports that a stroke was undone unless the restore committed.
- **FR-BRU-06.** If WASM fails to load or initialise, Canvas 2D is used from the start (existing).
- **FR-BRU-07.** After a fallback, later segments and strokes use Canvas 2D for the rest of the session.
- **FR-BRU-08.** A stroke modifies only the layer active at `begin`, whatever happens to the active layer, visibility or lock during the stroke.

### 7.10 Vue integration (FR-INT)

- **FR-INT-01.** Reactive state holds only metadata: document metadata, layer property lists, flags, `revision` (document changes) and `session` (session changes). No canvas, context, `ImageData` or layer PNG of the open document is stored in Vue refs, Pinia or component state.
- **FR-INT-02.** `lib/studio.ts` `doc` holds document metadata published by the engine after a successful open and after `updateMeta`.
- **FR-INT-03.** Existing workflows (draw, erase, picker, layers, undo/redo, new canvas, resize canvas, open, import, export, local save, recovery, tab switching) behave as before, verified by existing Playwright specs without assertion changes.
- **FR-INT-04.** Canvas content survives theme changes, inspector toggle and drag, viewport and window resizing, mobile drawer, focus mode and dialogs.
- **FR-INT-05.** If the engine cannot start, the studio shows "This browser could not start the drawing canvas." through the existing notice, the library stays usable, and opening a document shows the same message instead of throwing a `TypeError`.
- **FR-INT-06.** Open requests in `App.vue` are latest-request-wins too. Each open request (library open, import, tab switch, new canvas, resize canvas, recovery) takes a request token and supersedes any earlier open request, even one still running. After every await (waiting for the engine to be idle, the pre-switch save, the IndexedDB load, the file read, `engine.open`) the request checks that its token is still the latest and that the engine is not disposed. If either check fails, it stops without changing `doc`, tabs, page, status or fit, and starts no further storage write. `App.vue` updates `doc`, tabs, status and fit only when `open` resolves `opened` for the latest request. Non-open actions (delete, duplicate, upload) keep today's rule: they are ignored while another action runs.
- **FR-INT-07.** Autosave isolation and ordering:
  - *Snapshot identity.* A save captures, synchronously with its snapshot, the project id, the document session (a number the engine increments on each successful open, so closing and reopening a project starts a new session), the revision and a global sequence number.
  - *Write order.* Writes for the same project id pass through one per-project queue, one at a time. When a write's turn comes, it is skipped if a snapshot with a higher sequence number for that project has already been written or is queued behind it. An older snapshot therefore never overwrites a newer one.
  - *Loading.* Loading a project from storage first waits for that project's queued writes.
  - *Status.* `dirty` and the status change only if the save's session and revision are still current. A save started for one document can never mark another document saved.
  - *Timer.* A pending autosave timer is cleared when a new document session starts.
  - *Deferral.* A save that comes due while the engine is drawing or restoring waits until the engine is idle, instead of failing.
  - *Other writes.* Library rename and duplicate of a project that is not open use the same per-project queue.
  - *Suspension.* No save writes while the document's integrity is `suspect` (FR-BRU-05); the status shows "Autosave paused".
- **FR-INT-08.** Renaming the open project in the library goes through `updateMeta`, so the open document, its tab and its next autosave use the new title.
- **FR-INT-09.** Resize canvas and new canvas call the engine's capacity check before preparing anything (FR-MEM-03); opens use the confirmation of FR-MEM-04 through the existing `confirm()` pattern.
- **FR-INT-10.** Event listeners added by the engine or its Vue integration are removed on unmount; none are added per frame or per revision.
- **FR-INT-11.** Pre-switch saves are kept apart from unintended writes. An open request may write exactly one thing to storage: the pre-switch save of the current document, under its own id, holding its current state. That write is legitimate even if the open then fails. A failed, cancelled, refused or superseded open writes nothing else: the target project's record and every other record stay byte for byte as they were. Tests compare IndexedDB before and after, and accept only that one write.

### 7.11 Persistence compatibility (FR-CMP)

- **FR-CMP-01.** *Supported unchanged:* every document the baseline `validateDocument` accepts, including absent `dpi`, `background`, `locked`, `blend`, `cloudId`; explicit `locked: false`; any of the four blend modes; empty `png` (blank layer); layer PNGs whose size differs from the document (drawn at the top-left, as resize canvas relies on); names of any length; any opacity in [0, 1].
- **FR-CMP-02.** *Normalized:* absent `dpi`/`background` are written as 96/`#ffffff` on the next save (as the baseline already does); explicit `locked: false` and `blend: 'source-over'` are omitted on save; unknown extra fields are dropped on save (as the baseline already does). Normalization never changes how the document looks.
- **FR-CMP-03.** *Rejected:* exactly what the baseline rejects. F002 adds no new rejection for files. (Non-finite numbers cannot occur in JSON; the new non-finite checks apply to runtime API inputs only.)
- **FR-CMP-04.** Round trips preserve document and layer ids, metadata, layer properties, layer order and pixel content. Layers whose pixels did not change keep their original PNG data URL byte for byte (existing snapshot reuse). Changed layers are compared by decoded pixels.
- **FR-CMP-05.** Compatibility is semantic: equal ids, metadata, properties and decoded pixels (exact for opaque pixels; ±2 per channel for translucent pixels, which pass through premultiplied storage). Byte-identical JSON key order or PNG encoding across browsers is not required.
- **FR-CMP-06.** Compatibility is tested in both directions with real projects: a project saved by the baseline build opens and renders identically in F002, and a project saved by F002 opens and renders identically in the baseline build.

## 8. Non-functional requirements

### Performance (NFR-PERF)

Workloads W1–W5 (§12.4); method in design §17. After the scope adjustment of 2026-12-22 (§16), the mandatory F002 verification uses W1 and W2 and the unit tests; requirements that need W3–W5, or timing comparisons that this machine cannot make reliably, are **deferred to F029** and marked so below. A deferred requirement is not reported as passed. *N* is the noise threshold of a metric: the larger of 10 % and twice the coefficient of variation of that metric across five runs of the reference side of the comparison. For baseline comparisons the reference is the baseline build. For composite timing, which the baseline cannot measure, it is the forced-full runs of the F002 build (*N_c*).

- **NFR-PERF-01.** *(Mandatory on W1 and W2; the W3 run is deferred to F029.)* Rendering work: for W1, W2 and (in F029) W3, composited pixels per stroke (sum over frames of region area × drawn layers) with incremental rendering shall be lower than with forced full frames in the same build, and lower than the baseline build. This counter is deterministic and is counted the same way on both builds (design §17).
- **NFR-PERF-02.** *(Deferred to F029.)* Execution time: for W3, the median per-frame composite time with incremental rendering shall be lower than with forced full frames in the same build by more than *N_c*.
- **NFR-PERF-03.** *(Deferred to F029: the W2 timings on this machine are too noisy for a meaningful threshold, and W3 cannot run.)* No regression, using only metrics both builds produce: for W1–W3, the p95 frame interval, frames over 33 ms, total long-task duration during the stroke and stroke-end latency shall not exceed the baseline by more than *N*. Improvement in frame interval is reported but not required, because frames cannot beat the display refresh rate.
- **NFR-PERF-03a.** Long-task and composite durations are recorded separately. Because a composite usually runs inside a long task, main-thread busy time is reported as the length of the union of their intervals, never as their sum. It is informational: the baseline has no composite measure.
- **NFR-PERF-04.** *(Deferred to F029, for the same reason.)* Stroke-end latency (pointer up → next painted frame) shall not exceed the baseline by more than *N* (its PNG history encode is F014's).
- **NFR-PERF-05.** One stroke on W2 performs at most one layer thumbnail encode and one document preview encode; the following autosave reuses the cached document preview.
- **NFR-PERF-06.** Instrumentation is off unless `localStorage['inkspace:perf']` is `'1'` (incremental) or `'full'` (forced full frames). The flag is read once per engine. When off, the engine records nothing and the cost is one boolean check per frame. When on, it emits at most one measure per frame and one stats mark per open, structural change, stroke end and preview encode, and clears its own entries after 2,000.
- **NFR-PERF-07.** Baseline measurements are reproducible: the verification log records the baseline commit, build command, harness version, browser version, machine, OS, power settings and device scale factor, and the raw JSON results are kept beside the log.
- **NFR-PERF-08.** A performance improvement is claimed only from a supported comparison: incremental versus forced-full rendering in the same build, or a metric both builds produce, measured as above and beyond its noise threshold. Anything else is reported as an observation, not as an improvement.

### Memory (NFR-MEM)

- **NFR-MEM-01.** `stats()` values are recorded for W1 and W2; W3–W5 are deferred to F029.
- **NFR-MEM-02.** Cleanup: after successful, failed (corrupt image, allocation failure, renderer failure), superseded and cancelled opens, restores and `dispose()`, live rasters equal the open document's layers (zero after dispose) and no frame is scheduled. This is mandatory and verified with exact raster counts in the unit tests and with 25 consecutive new canvases in the browser. The browser-heap check of W4 (in Chromium the JavaScript heap after garbage collection grows by no more than one document's serialized size between cycle 5 and cycle 35) is deferred to F029.
- **NFR-MEM-03.** No layer PNG of the open document is retained in Vue state.
- **NFR-MEM-04.** *(Deferred to F029, together with the calibration of `B_max`.)* The capacity measurement (plan T02) uses bounded, representative workloads. It never tries to exhaust the browser or the host. It stops at the 1 GiB evaluation ceiling, or earlier if the host's available memory would fall below a safety floor. Per browser and step it records the estimated raster bytes, allocation and probe results, and the measured memory growth of the browser processes. From these it derives the ratio of measured to estimated bytes and the largest step that stayed within the safety margin (design §6.4).

### Compatibility (NFR-COMP)

- **NFR-COMP-01.** Supported browsers: current Chromium, Firefox and WebKit as run by Playwright. Only Canvas 2D, `requestAnimationFrame`, `ResizeObserver`, `crypto.randomUUID`, `getBoundingClientRect`, `performance` user timing and `confirm()` are required; `getCoalescedEvents` and `navigator.deviceMemory` stay feature-detected.
- **NFR-COMP-02.** FR-CMP-01…06 hold.
- **NFR-COMP-03.** The app works with and without the WASM module (`npm run dev` without `wasm-pack`, `vite preview`, the Docker image), and the Docker image draws through WASM.

### Reliability (NFR-REL)

- **NFR-REL-01.** Invariants (§9) are checked after every mutation in unit tests and development builds, not in production.
- **NFR-REL-02.** No error leaves a partially applied mutation (FR-LIFE-10).
- **NFR-REL-03.** Drawing, layers, local save and export work with every network request failing and no backend.
- **NFR-REL-04.** Load-dependent failures (the known Firefox stall shows as "Opening library…" or a wait for "Saved locally" right after an open). A failure may be an F002 regression even if it only occurs under full-suite load, so it is classified from evidence:
  1. Every failure is recorded with its error-context snapshot, trace and the run's command.
  2. Matched runs: the same full-suite command runs the same number of times on the baseline build and on the F002 build, on the same machine, in alternation. The verification log keeps failure counts and signatures for both.
  3. Targeted reproduction under load: the failing spec runs with `--repeat-each` on both builds, alongside the rest of the suite where possible, and alone.
  4. Classification: *pre-existing* only if the baseline shows the same signature (same assertion, same stuck state) at a comparable rate in the matched runs. *F002 regression* if F002 fails more often or with a new signature, whether or not it reproduces alone. *Unresolved* otherwise, which must be investigated. If, after a reasonable investigation (code review of the path, matched runs, targeted repeats on both builds), it neither reproduces nor shows a cause, and every required check passes, it is recorded as a *known unresolved intermittent test issue* with its evidence. That does not block completion, and it is never called pre-existing or fixed.

  A failure is never classed as pre-existing only because it does not reproduce in isolation. No timeout, retry or assertion is changed.

### Maintainability (NFR-MAINT)

- **NFR-MAINT-01.** Geometry, document state, raster accounting, memory estimates and render scheduling are testable in Vitest's Node environment.
- **NFR-MAINT-02.** No new runtime or dev dependency.
- **NFR-MAINT-03.** Comments follow `CLAUDE.md` (no spec, feature, requirement or task ids).
- **NFR-MAINT-04.** Lint, format, type-check and build pass; no check is weakened.

### Visual and accessibility (NFR-UI)

- **NFR-UI-01.** No visual baseline changes. Notices use the existing notice element; confirmations use the browser `confirm()` dialog already used for deletion.
- **NFR-UI-02.** No new layout shift, flicker or canvas reset.
- **NFR-UI-03.** Dark and light modes, responsive layouts and accessibility checks stay green.

## 9. Invariants

- **INV-01.** 1 ≤ layers ≤ 40 whenever a document is open.
- **INV-02.** Layer ids are unique non-empty strings.
- **INV-03.** The active layer id refers to a layer of the open document.
- **INV-04.** Every layer raster is live and `width × height`.
- **INV-05.** Opacity finite in [0, 1]; `visible`, `locked` boolean; blend one of four values.
- **INV-06.** `width`, `height` integers in [1, 4096]; background `transparent` or `#rrggbb`; `dpi` finite > 0; title a string.
- **INV-07.** The display backing store is `width × height` of the open document.
- **INV-08.** Live rasters = layers of the open document + the rasters of at most one in-flight open + the rasters of the one synchronous operation running (merge, export, preview, restore commit).
- **INV-09.** A stroke in progress refers to an existing layer, which receives all its pixels.
- **INV-10.** Zoom, pan, container size, device pixel ratio and theme have no effect on document state or pixels.
- **INV-11.** In `disposed`, no raster is live and no frame is scheduled.
- **INV-12.** The pending render rectangle always belongs to the attached document.
- **INV-13.** For each project id, storage writes happen in increasing sequence order. A stored snapshot is never replaced by an older one.
- **INV-14.** Only the operation owning the current generation changes engine state, document, history or display.

## 10. Edge cases and failure scenarios

| # | Case | Required behaviour | Requirement |
|---|---|---|---|
| E01 | Invalid dimensions (0, negative, fractional, `NaN`, > 4096) | Rejected; previous document kept | FR-CMP-03, FR-LIFE-04 |
| E02 | Growth past the budget (new canvas, resize, add, duplicate, merge) | Refused before preparation; nothing changes | FR-MEM-03 |
| E03 | Existing project over budget | Confirmation; cancel changes nothing; confirm opens with protections; export allowed | FR-MEM-04, FR-MEM-05 |
| E04 | Allocation failure during open, add, duplicate, merge, export | Message; nothing changes; partial rasters released | FR-RAS-04, FR-LIFE-04/06 |
| E05 | Transparent pixels over transparent background; erasing on opaque background | Checkerboard / background colour shows; export alpha correct | FR-REN-01 |
| E06 | Hidden or locked active layer | Stroke rejected with "Choose a visible, unlocked layer" | FR-LAY-04/06 |
| E07 | Active id missing | Repaired; unknown `setActive` ignored | FR-LAY-01..03 |
| E08 | Footprint overlapping an edge from outside; segment wholly outside | Overlap painted; nothing otherwise | FR-CRD-05 |
| E09 | Two opens in quick succession (tab clicks) | Latest wins; earlier releases; Vue unchanged by the stale one | FR-LIFE-03, FR-INT-06 |
| E10 | Structural edit during undo, open or stroke | Busy message | FR-LIFE-02 |
| E11 | Property edit during stroke or undo | Applied; pixels stay on the pinned layer | FR-LIFE-09, FR-BRU-08 |
| E12 | Open during stroke or undo | Stroke committed / restore awaited, then open | FR-LIFE-02 |
| E13 | Dispose during open or undo | Async work releases and resolves `disposed`; nothing drawn | FR-LIFE-08 |
| E14 | Renderer attach fails during replacement | Previous document re-attached | FR-LIFE-05 |
| E15 | Corrupt layer PNG on open or in history | Open: previous kept. Undo: layer unchanged, entry kept | FR-LIFE-04/07 |
| E16 | Autosave timer pending when another document opens | Timer cleared; stale results do not touch the new document's status | FR-INT-07 |
| E17 | Zero-sized or detached canvas box | Samples ignored | FR-CRD-04 |
| E18 | High-DPI ratio 2 | Correct mapping; same pixels | FR-CRD-06 |
| E19 | Container resizing, drawer, inspector drag | No pixel change | FR-CRD-02, FR-INT-04 |
| E20 | WASM missing; compute exception; commit exception | Canvas 2D from start; segment painted once; stroke undone | FR-BRU-04..06 |
| E21 | No-op stroke (wholly outside) | No history, no autosave | FR-NTF-04 |
| E22 | Canvas 2D unavailable | Message; library usable | FR-INT-05 |
| E23 | Tab hidden during a stroke | Pending rectangle drawn when frames resume | FR-REN-05 |
| E24 | Repeated create/dispose and failed opens | No leaked rasters or frames | NFR-MEM-02 |
| E25 | Renaming the open project in the library | Open document and autosave use the new title | FR-INT-08 |
| E26 | An older save finishes after a newer save of the same project starts | Newer snapshot stays stored; older one skipped | FR-INT-07, INV-13 |
| E27 | Closing and reopening a project while its save is pending | Load waits for the write; the reopened document is the saved state | FR-INT-07 |
| E28 | Renaming while a save is in flight | Both writes keep order; the stored title is the new one | FR-INT-07/08 |
| E29 | Brush write fails and the restore fails too | Integrity `suspect`; no storage writes; accurate message; export allowed | FR-BRU-05, FR-INT-07 |
| E30 | Decode resolves or rejects after dispose or a newer open | No state, history or Vue change; no error surfaced; allocations released | FR-LIFE-03, FR-INT-06 |
| E31 | Newer open request while the pre-switch save or IndexedDB load of an older one is pending | Older request stops after its await; only the newer opens | FR-INT-06 |
| E32 | Open fails after the pre-switch save | Only the current document's own record was written | FR-INT-11 |

## 11. Browser compatibility

Chromium, Firefox and WebKit through Playwright (visual tests chromium only). Accounted differences: premultiplied internal storage (fixtures use alpha ≥ 0.25 and ±2 tolerance); WebKit's maximum canvas area equals 4096 × 4096 (existing limit); `getCoalescedEvents` and `navigator.deviceMemory` are optional; CDP memory metrics only in Chromium; mobile Safari enforces a total canvas memory limit that desktop WebKit in Playwright does not reproduce, so the budget cannot be verified there (documented limitation).

## 12. Testing requirements (summary)

Full matrix: design §20 and plan §4.

### 12.1 Unit (Vitest, Node)

Geometry; compatibility classes; raster accounting and memory estimates including live and in-flight bytes; document mutations and invariants; lifecycle table (every state × operation); generations checked after every await, supersede and dispose during async work, delayed resolutions and rejections after dispose or a newer open; atomic open, merge and restore through temporary rasters; notification channels; renderer plan, state isolation, scheduling, pending cleanup and preview eviction; partial-equals-full on a pixel-accurate fake context for all blend modes; WASM load, compute and commit failures, including a failed restore; the per-project save queue.

### 12.2 Rust (Cargo)

No source change. Tests: segment wholly outside the patch leaves it unchanged; footprint overlapping the patch edge from outside paints only inside.

### 12.3 Playwright

Existing specs unchanged. New `engine` spec (all browsers): compositing fixtures; partial frames equal a full redraw (whole-canvas comparison after forcing a full redraw by toggling a layer off and on) for Normal, Multiply, Screen, Overlay, transparency, erasing, overlapping strokes and opacity; active-layer isolation; hidden/locked; edge footprints; pixel stability across theme, inspector, drawer, focus mode, dialogs and window resizing; device scale factor 2; zoom during a stroke; 25 new canvases; rapid tab switching (the last project clicked opens); open requests superseded during their save or load; save ordering, reopen with a pending save, rename while saving; only the pre-switch write after a failed open; offline drawing and export; transparent export; engine start failure; memory refusal and confirmation. New stack spec (Docker): actual WASM drawing. Compatibility check in both directions against a baseline build.

### 12.4 Performance workloads (opt-in, chromium)

| Id | Canvas | Layers | Workload |
|---|---|---|---|
| W1 | 1280 × 800 | 1 | scripted 600-sample stroke, round brush 14 px |
| W2 | 2560 × 1440 | 4 | same stroke on the top layer; three full layers below |
| W3 | 4096 × 4096 | 8 | same stroke; 30 opacity changes *(deferred to F029)* |
| W4 | 1280 × 800 → 4096 × 4096 | 1–4 | 25 new-canvas/open cycles, 10 failed opens, dispose by reload *(deferred to F029)* |
| W5 | representative documents | — | bounded capacity steps (design §6.4): 1280 × 800 × 4, 2560 × 1440 × 8, 4096² × 4, 4096² × 8, 4096² × 12, then 2048² rasters in 128 MiB steps up to the 1 GiB ceiling; stops early at the host safety floor *(deferred to F029)* |

Every stroke workload runs with `inkspace:perf` `'1'` (incremental) and `'full'` (forced full frames), in a timing pass and a counting pass.

## 13. Dependencies

F001 (CI, Playwright configuration, baselines, stack job). Existing modules listed in §4. Later features build on F002: F004 (format over the document model), F006 (several document states), F007 (coordinate function, display strategy), F010 (brush contract and regions), F013/F014 (change descriptors, layer versions), F029 (raster interface).

## 14. Acceptance criteria

| AC | Criterion | Requirements |
|---|---|---|
| AC-01 | Existing Vitest, Cargo, lint, format, build checks pass; existing Playwright specs pass on three browsers without assertion changes (Firefox per NFR-REL-04) | FR-INT-03, NFR-MAINT-04 |
| AC-02 | Runtime API inputs (non-finite numbers, wrong types, unknown ids or blends) are rejected with state unchanged | FR-DOC-06, FR-LAY-05 |
| AC-03 | The engine before any open behaves per FR-DOC-07 | FR-DOC-07 |
| AC-04 | Metadata changes pass through `updateMeta`; renaming the open project updates the document, tab and next save | FR-DOC-05, FR-INT-08 |
| AC-05 | Invariants INV-01…12 hold after every mutation and every failure path in unit tests | §9, NFR-REL-01/02 |
| AC-06 | Every cell of the FR-LIFE-02 table is covered by a unit test | FR-LIFE-01/02 |
| AC-07 | Concurrent opens: only the newest resolves `opened`; earlier ones release their rasters synchronously when superseded; Vue ignores them (unit and Playwright) | FR-LIFE-03, FR-LIFE-03a, FR-INT-06 |
| AC-08 | Failed opens (corrupt PNG, allocation failure, renderer attach failure) leave the previous document, display and live raster count unchanged | FR-LIFE-04/05/10 |
| AC-09 | Merge and restores are atomic under allocation, decode and drawing failures: the original raster is preserved, the temporary raster released, and history entries stay until commit | FR-LIFE-06/07 |
| AC-10 | Dispose in each state releases everything; pending work resolves `disposed`; later calls throw | FR-LIFE-08, INV-11 |
| AC-11 | Property edits during stroke and undo apply without redirecting pixels; all mutations during open are busy | FR-LIFE-09, FR-BRU-08 |
| AC-12 | Document and session notifications fire per FR-NTF; selecting a layer updates the panel immediately without marking unsaved; strokes notify Vue once at the end; no-op strokes record nothing | FR-NTF-01..05, FR-LAY-03, FR-INT-01 |
| AC-13 | Raster factory counts all rasters, releases on every exit path, and detects allocation failure | FR-RAS-01..05 |
| AC-14 | Peak estimates match the FR-MEM-01 table for each operation, including live temporary and in-flight rasters (unit) | FR-MEM-01 |
| AC-15 | Growth operations over budget are refused before preparation, including resize (no serialization happens) | FR-MEM-03, FR-INT-09 |
| AC-16 | Over-budget open asks every time; cancel changes nothing; confirm opens; export works; growth refused | FR-MEM-04/05 |
| AC-17 | No refused or failed operation changes stored projects; after a failed open, the only write is the pre-switch save of the current document (IndexedDB compared before and after in Playwright) | FR-MEM-06, FR-INT-11 |
| AC-18 | `stats()` reports the FR-MEM-07 fields | FR-MEM-07 |
| AC-19 | Compositing-plan tests: order, skipping, opacity, blend, background | FR-REN-01/03 |
| AC-20 | Normal compositing fixtures within ±2 on three browsers | FR-REN-02 |
| AC-21 | Partial rendering equals full redraw: unit property tests on a pixel-accurate fake (all blend modes, transparency, erasing, overlaps, properties) and Playwright whole-canvas comparison on three browsers | FR-REN-05 |
| AC-22 | Rectangles are integer-aligned and clipped; empty rectangles schedule nothing; one frame at most | FR-REN-04/06 |
| AC-23 | Context state is identical before and after compositing and stamping | FR-REN-07 |
| AC-24 | Attaching a new document discards the previous pending rectangle and frame; backing store resized only on size change, without a blank frame | FR-REN-08/09, INV-12 |
| AC-25 | Preview cache reuses, replaces and evicts per FR-REN-12; encode counts per NFR-PERF-05 | FR-REN-12, NFR-PERF-05 |
| AC-26 | Coordinate conversion, invalid geometry and DPR 2 behave per FR-CRD | FR-CRD-01..06 |
| AC-27 | Edge footprints paint only inside (Vitest, Cargo, Playwright) | FR-CRD-05 |
| AC-28 | WASM: load failure, compute failure (segment painted once, no duplicate), commit failure (stroke undone, no history), commit failure with a failed restore (integrity suspect, no writes, accurate message), continued drawing after fallback, footer label | FR-BRU-03..07 |
| AC-29 | The Docker stack draws through WASM (pixel signature of the Rust brush) | NFR-COMP-03 |
| AC-30 | A stroke changes only the layer active at its start | FR-BRU-08 |
| AC-31 | Pixels unchanged across theme, inspector, drawer, focus mode, dialogs, window resize | FR-INT-04, INV-10 |
| AC-32 | `doc` and other reactive state contain no pixel data | FR-INT-01/02, NFR-MEM-03 |
| AC-33 | Autosave isolation and ordering: stale save results never change the current status; an older save never overwrites a newer one; loads wait for pending writes; rename while saving keeps the new title; deferred saves run when idle; timers cleared on a new session | FR-INT-07, INV-13 |
| AC-34 | Engine start failure shows the message; library usable | FR-INT-05 |
| AC-35 | Compatibility both directions: baseline project → F002 and F002 project → baseline, with ids, metadata, properties and pixels preserved; unchanged layers byte-identical | FR-CMP-01..06 |
| AC-36 | Performance: NFR-PERF-01 on W1 and W2 and NFR-PERF-05, from supported comparisons only; long-task and composite time recorded separately; instrumentation bounded and off by default. NFR-PERF-02…04 and the W3 part of NFR-PERF-01 are deferred to F029 | NFR-PERF |
| AC-37 | Memory cleanup per NFR-MEM-02 (raster counts); budget configurable and injected, with the approved provisional 1 GiB ceiling lowered on low-memory devices. Capacity calibration and the W4 heap check are deferred to F029 | NFR-MEM-02, FR-MEM-02 |
| AC-38 | Offline drawing, layers, save and export work | NFR-REL-03 |
| AC-39 | No visual baseline change; layout-shift and accessibility checks pass | NFR-UI |
| AC-40 | Diagrams updated per design §21 | documentation |
| AC-41 | Clean-environment verification, CI on the branch, and the manually dispatched stack job are green before merge | all |
| AC-42 | Every await in engine operations is followed by a generation and disposal check; delayed resolutions and rejections after dispose or a newer open change nothing (unit) | FR-LIFE-03, INV-14 |
| AC-43 | `App.vue` open requests are latest-request-wins across save, load, confirmation and open (Playwright) | FR-INT-06 |
| AC-44 | A failed restore after a failed brush write suspends writes and shows the accurate message; no "undone" message without a committed restore | FR-BRU-05, FR-INT-07 |
| AC-45 | Load-dependent failures classified per NFR-REL-04 from matched runs, with evidence; none is an F002 regression | NFR-REL-04 |

## 15. Success criteria

- No visible change for users except the new failure messages and the over-budget confirmation, and measurably less rendering work on large documents.
- One owner for document state, enforced by a tested lifecycle and invariants.
- Later features build on the document, raster and renderer modules without reworking the Vue integration.
- Every requirement traces to a task and a test (plan §4).

## 16. Approved scope adjustments (2026-12-22)

The user approved these changes after the implementation was complete. The machine available for verification has 15.6 GiB of RAM but usually only 1–2 GiB free, which is not enough for safe large-canvas capacity measurements.

1. **Gate G1 removed.** The raster budget ceiling is 1 GiB, as an approved provisional engineering decision, not a measured universally safe limit. Everything else in the memory policy stays mandatory: the device-dependent reduction, the injected configurable budget, steady and peak accounting, allocation probes and failure handling, the confirmation before over-budget opens, and raster release on every path.
2. **G2 narrowed.** F002 must verify that partial rendering equals full rendering, that redrawing only dirty regions reduces compositing work (W1 and W2 counters against forced full frames), preview caching and encode counts, memory accounting, allocation failure handling, and cleanup after successful, failed and cancelled operations, with no leak the tests can detect.
3. **Deferred to F029** (not passed, not failed): W3 runs, the W4 browser-heap check, the W5 capacity measurement and the calibration of `B_max` from it, the composite-time comparison (NFR-PERF-02), and the timing no-regression comparisons against the baseline (NFR-PERF-03, -04). They are run earlier if resources allow, but they are not required for F002.
4. **NFR-REL-04** gains the *known unresolved intermittent test issue* outcome for a failure that cannot be reproduced or explained after a reasonable investigation.

