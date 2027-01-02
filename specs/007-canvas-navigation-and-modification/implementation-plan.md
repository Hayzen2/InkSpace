# F007 — Canvas Navigation and Modification: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task by task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Artists zoom, pan, rotate and mirror the view exactly under the pointer, and resize or crop the open document in place with exact undo, and change its DPI and background.

**Approach:** Keep the document-sized Canvas 2D display. One view for each document gives one CSS matrix, and its inverse maps every pointer. Resizing, cropping, undo and redo share one engine transaction that prepares everything, exchanges references, and keeps only the painted pixels it cuts. DPI and background are steps of the same history without pixels.

**Tech stack:** Vue 3, TypeScript, Canvas 2D, `DOMMatrix`, Vitest, Playwright. No new dependency.

**Spec:** [spec.md](spec.md) · **Design:** [design.md](design.md)

**Status:** Approved (G1) and authorized for implementation (G2) on 2026-12-30. T01 to T17 are done, with results in `verification-log.md`. G3 was accepted on 2027-01-02. In T18 the review is done and G4 is approved. Merging needs G5.

## Global constraints

- Each gate below needs its own approval. These documents are pushed to `feat/f007-canvas-navigation-modification` with G2. Implementation commits stay local until G4.
- No change to file format, database, backend, Rust or Docker. No new dependency. No WebGL, tiles, viewport-sized renderer, image scaling, masks or selections.
- `editor/` imports nothing from Vue, `features/`, `session/` or `services/`. Rules are tested without a browser.
- Write the failing test first. Existing tests change only as listed in spec §11.2; report anything else before changing it.
- No fixed waits, retries or longer time limits in new tests.
- Comments explain why, in plain English, and never name features, specifications, tasks or requirement ids.
- One logical change per commit, Conventional Commits with scope, no AI attribution. Every commit builds and passes the standard checks.
- Playwright: at most two workers, a fresh `npm run build`, nothing old on port 4173. Performance runs use one worker and nothing else beside them.
- Never exhaust real memory. The memory guard of the performance harness stays on. A skipped workload is written down as skipped with its reason, never as passed.
- A refused operation is never compared with a successful one. Correctness, targets and information stay apart in every report (spec §7).
- UI work: use the `impeccable` skill before writing components, and keep the existing look.
- Results, measurements and differences from the design go into `verification-log.md` in this folder.

**Standard checks**, from `frontend/`, before every commit: `npm run build` · `npm test` · `npm run lint` · `npm run format:check`. Expected: all exit with 0. For UI changes, also the pre-commit browser tier of `CLAUDE.md`.

## Approval gates and checkpoints

| Gate | When | Needs |
|---|---|---|
| G1 Documents | **Approved on 2026-12-30** | All three documents, E9 to E14, Q5 and the final clarifications K1 to K6 (spec §13) |
| G2 Start | **Approved on 2026-12-30** | Separate authorization to implement. It includes pushing these documents, but no code |
| G3 Local | After T17 | All tasks done, all local checks logged |
| G4 Publish | After G3 | Authorization to push the implementation and run CI |
| G5 Merge | After CI | Separate approval |

| Checkpoint | After | Go | Stop |
|---|---|---|---|
| **C1** Keeping pixels | T02 | A candidate passes every "must" of design §6.2, and the choice is argued | None passes: T09, T12, T14 and T15 wait. You get the results and alternatives |
| **C2** Mapping | T04 | AC-01 to AC-05 pass in three browsers, no artwork test changed | Any dot beside the pointer: nothing is built on top until it is solved |
| **C3** Navigation | T08 | NFR-01 exactly; NFR-04 and NFR-12 on W1, W2 and WA; AC-61 to AC-63 | A target missed after the step in T08: results and options come to you |
| **C4** Engine | T12 | AC-24 to AC-29, AC-36 to AC-42, AC-56 to AC-60, AC-69 and the counted bytes of AC-67 pass at unit level; every injected failure returns without allocating; 0 differing bytes in three browsers with the final copying rules | One byte differs, one failure leaves a trace, or the renderer cannot give the guarantee: no interface work, and alternatives come to you |
| **C5** Interface | T15 | AC-31 to AC-35, AC-44, AC-46, AC-55, AC-62, AC-64 to AC-66, AC-68 pass | Fix before T16 |
| **C6** Complete | T16 | Every acceptance criterion has a passing named test. NFR-06 and NFR-13 met. The list of skipped workloads is empty, **or you approve it item by item** | Report what is missing |

At every checkpoint: write the result into the log, commit, and go on only with "go".

## Dependencies

```mermaid
flowchart LR
  T01[T01 Baseline] --> T02[T02 Keeping pixels C1]
  T01 --> T03[T03 View rules]
  T03 --> T04[T04 Matrix, sheet, mapping C2]
  T04 --> T05[T05 Keys, wheel, focus]
  T05 --> T06[T06 Two fingers]
  T06 --> T07[T07 View controls]
  T07 --> T08[T08 Navigator, speed C3]
  T02 --> T09[T09 Bounds, painted areas, memory]
  T04 --> T10[T10 Prepared display]
  T01 --> T11[T11 History, DPI, background in the engine]
  T09 --> T12[T12 Bounds transaction and undo C4]
  T10 --> T12
  T11 --> T12
  T11 --> T13[T13 Canvas properties dialog]
  T12 --> T14[T14 Resize dialog]
  T13 --> T14
  T08 --> T15[T15 Crop C5]
  T14 --> T15
  T15 --> T16[T16 Complete coverage C6]
  T16 --> T17[T17 Documentation, local checks]
  T17 --> T18[T18 Review, CI, merge]
```

A stop at C1 does not hold up navigation (T03 to T08), the prepared display (T10), or DPI and background (T11, T13). A stop at C3 does not hold up the engine.

## Review focus

Situations that the documents imply and that are easy to miss. Each has a named test in the task given.

1. **Inspector moved to the other side during use:** the viewport moves without changing its size. The next stroke must be under the pointer (T04, `moving the inspector to the other side keeps strokes under the pointer`).
2. **A layer duplicated after painting in new area, then undo of the resize with little memory:** refused, nothing lost, works later (T12, `a copy with pixels in the added area makes undo need more`), and the message is honest if nothing can be closed (T14, `a refused undo says whether closing documents helps`).
3. **Autosave timer due right after a crop, and a crop while an earlier save is written:** the stored file has one size and matching layers (T14, `a crop during a running save is stored completely by the next one`).
4. **Undo back to a DPI that the dialog would not accept:** 5000 DPI must return (T11, `undo returns to a resolution outside the range of the field`).
5. **Another tab changes the project while cropping:** *Open the newer version* replaces the document and must end cropping (T15, `replacing the document ends cropping`).

---

## T01 — Baseline

- **Objective and scope:** Known starting point, and the numbers that NFR-04 and NFR-06 are compared with.
- **Dependencies:** G2.
- **Files:** `frontend/tests/perf/navigation.spec.ts` (new), `frontend/tests/perf/summarize.mjs`, `specs/007-canvas-navigation-and-modification/verification-log.md` (new), `perf/baseline/` in this folder (new).
- **Requirements:** NFR-04, NFR-05, NFR-06, NFR-09.

**Approach:** The workloads run against the unchanged application, through its interface, so the same file measures old and new builds. Method, sizes and comparisons are those of design §11.1. Here: `V1` (hand tool, 300 moves), `V2` (wheel, 300 events of 10 px in and out), `B1` (*Resize copy* to each size of the table; the old build always anchors top left), and undo of one stroke, reported alone. Reuse `importWorkload`, `counters`, `guardHost` and `record` of `engine.spec.ts`; move them to `frontend/tests/perf/workloads.ts` instead of copying them.

- [x] Check branch, clean tree and distance to `main`. Record free memory, disk space and used ports.
- [x] Run all suites once and log counts: `npm test`; `npx playwright test --workers=2`; `cargo test --manifest-path rust/ink-brush/Cargo.toml`.
- [x] Write the workloads with the quiet start and the warm-up pass. Prove the quiet start: 0 encodes, previews and writes during V1 and V2.
- [x] Give `summarize.mjs` the allowance for slow frames of NFR-04, with a unit check: reference 0 and 3 frames pass, 4 fail.
- [x] Check that each target size of the table can be entered and is not refused; a refused one is taken out and logged. Run five times for each browser: `PERF=1 PERF_RUN=<1-5> PERF_OUT=../specs/007-canvas-navigation-and-modification/perf/baseline npx playwright test tests/perf/navigation.spec.ts --workers=1`. Expected: W1, W2 and WA run; the others run or are recorded as skipped with the memory they would need.
- [x] Write median, p95, spread and *N* for each value into the log.
- [x] Go through spec §11.2 in the code. Report every difference.
- [x] Keep this build outside the repository for T08 and T16.
- [x] Commit: `test(frontend): measure navigation and resizing`

**Acceptance:** baseline complete for W1, W2 and WA in three browsers, skipped workloads listed, list of tests confirmed.

## T02 — How cut pixels are kept (checkpoint C1)

- **Objective and scope:** Choose the storage by measurement. No application code changes.
- **Dependencies:** T01.
- **Files:** `frontend/tests/perf/cut-pixels.spec.ts` (new, opt-in), `perf/cut-pixels/` in this folder.
- **Requirements:** FR-MEM-08; NFR-03, NFR-06, NFR-07; D2.

- [x] Write the comparison of design §6.2 for `canvas`, `imageData`, `bitmap` and `png`, with the same strips for all: exact rounds (1, 12, 50) with all 256 opacities and seeded colors at 401 × 303 and 64 × 1; calculated and counted bytes; take, restore and whole operation; longest block; 1,920 small canvases made and released.
- [x] Add real brush pixels: open a transparent document with one layer in the app, draw with hard, soft, low-opacity and eraser strokes, and use the canvas on screen as the source. Once with the Canvas 2D brush, once with the Rust brush (build as in `docs/development.md`). Log which brush the status bar names.
- [x] Measure the memory of the browser processes before, during, after, and after release, with `browserProcessBytes` of the harness. Keep it in its own column, apart from calculated bytes. Then run 50 rounds, log both figures for each round, and apply the rule of NFR-07. Report memory that the browser keeps for reuse; it is no reason to reject a candidate.
- [x] Prove that the comparison can fail: change one byte of a restored strip and see 1 difference; skip one release and see the counted bytes stay up and the 50 rounds fail.
- [x] Run five times for each browser, headless, and Chromium also with `--headed`: `PERF=1 PERF_RUN=<1-5> npx playwright test tests/perf/cut-pixels.spec.ts --workers=1`. Log the renderer the browser reports; without a report, write "unknown".
- [x] Fill in the table of design §6.2: verified values, spread, what was not run.
- [x] Apply the rule of design §6.2. Write the comparison and the choice into the log and into design §6.
- [x] Commit: `test(frontend): compare ways to keep cut pixels`

**Acceptance:** C1 is "go" with an argued choice, or work on T09, T12, T14 and T15 stops and you have the results.

## T03 — Rules of the view

- **Objective and scope:** All mathematics of design §3 as pure functions.
- **Dependencies:** T01.
- **Files:** `frontend/src/editor/viewport/view-transform.ts` (new) and `__tests__/view-transform.test.ts`; `frontend/src/editor/test-support/fake-dom-matrix.ts` (new).
- **Requirements:** FR-VIEW-02 to 08, 11, 12; NFR-02.

**Produces:**

```ts
export const MIN_ZOOM = 5, MAX_ZOOM = 600
export interface ViewState { zoom: number; x: number; y: number; rotation: number; mirrorX: boolean; mirrorY: boolean }
export type Matrix = readonly [a: number, b: number, c: number, d: number, e: number, f: number]
export function viewMatrix(view: ViewState, canvas: Size, viewport: Size): Matrix
export function invert(matrix: Matrix): Matrix                       // new DOMMatrix(matrix).inverse()
export function mapPoint(matrix: Matrix, point: Point): Point
// `at` is a point on the screen, relative to the viewport centre. Each returns a new view.
export function zoomAt(view: ViewState, factor: number, at: Point): ViewState
export function zoomTo(view: ViewState, percent: number, at: Point): ViewState
export function turnAt(view: ViewState, degrees: number, at: Point): ViewState
export function mirrorAt(view: ViewState, axis: 'x' | 'y', at: Point): ViewState
export function centreOn(view: ViewState, canvas: Size, point: Point): ViewState
export function fitView(view: ViewState, canvas: Size, viewport: Size): ViewState
export function afterBounds(view: ViewState, canvas: Size, bounds: Rect): ViewState
export function isCanvasVisible(view: ViewState, canvas: Size, viewport: Size): boolean
export function visibleCorners(inverse: Matrix, viewport: Size): [Point, Point, Point, Point]
export function shownAngle(view: ViewState): number                  // as seen on the screen
export function wheelFactor(event: { deltaY: number; deltaMode: number; ctrlKey: boolean }, viewportHeight: number): number
```

- [x] Write the failing tests, with a seeded generator (`editor/test-support/seeded-random.ts`) and 1,000 views:
  - `maps to the screen and back within 0.000001 px`
  - `keeps the point under the pointer when zooming, turning and mirroring`
  - `ends exactly at 5 and 600 percent` — `zoomAt({zoom: 599}, 2, …).zoom === 600`
  - `adds up 200 small zoom steps without loss` — `1.001` two hundred times, then back: within 1e-6 px
  - `turns in the shown direction in all four mirror states`
  - `24 turns of 15 degrees and two mirrorings return the view`
  - `keeps the angle above -180 up to 180` — 270 → −90, −180 → 180
  - `fits at 0, 45 and 90 degrees, never above 100 percent, below 5 percent when needed`
  - `zooms in from a fit of 3 percent without a jump, and not out` — 3 × 1.1 = 3.3; at 5.2 and × 0.8 → 5
  - `keeps every kept pixel in place after a bounds change`
  - `sees whether any part of a turned canvas is visible` — also corners that overlap only as boxes
  - `zooms 10 percent for 100 px, by lines and pages, and at most by 1.25`
- [x] Run `npx vitest run src/editor/viewport`. Expected: fails, module missing.
- [x] Implement by the formulas of design §3.3 to §3.5. Run again. Expected: all pass.
- [x] Commit: `feat(frontend): add the mathematics of a rotated and mirrored view`

**Acceptance:** AC-01; unit parts of AC-06, 08, 09, 11, 12, 44, 65.

## T04 — One matrix for canvas and pointer (checkpoint C2)

- **Objective and scope:** Canvas, brushes and eyedropper use the view matrix. Turning and mirroring come with their keys here, because the mapping cannot be proven without them. Their buttons follow in T07. The sheet of design §3.1 comes here too.
- **Dependencies:** T03.
- **Files:** create `frontend/src/features/studio/composables/use-canvas-view.ts`, `frontend/tests/navigation.spec.ts`; modify `use-canvas-input.ts`, `use-keyboard-shortcuts.ts`, `StudioWorkspace.vue`, `styles/studio.css`, `features/library/styles/library.css` (checkerboard size), `start-engine.ts`, `session/documents/workspace-document.ts`, `editor/engine/drawing-engine.ts`, `editor/geometry.ts`, `editor/test-support/engine-test-kit.ts`, tests of spec §11.2.
- **Requirements:** FR-VIEW-01, 02, 09, 10, 12; FR-MAP-01 to 06; NFR-01, NFR-02.

**Consumes:** T03. **Produces:**

```ts
// workspace-document.ts
export interface DocumentView extends ViewState { fitted: boolean }
// drawing-engine.ts: required in EngineOptions
toDocument: (client: { clientX: number; clientY: number }) => Point | null
// use-canvas-view.ts
export function useCanvasView(viewport: Ref<HTMLElement | undefined>): {
  matrix: ComputedRef<Matrix | null>; inverse: ComputedRef<Matrix | null>; size: Ref<Size>
  locate(): void                                       // reads the viewport position once, inside its border
  toScreen(client): Point                              // relative to the viewport centre
  toDocument(client): Point | null
  change(next: (view: ViewState, canvas: Size) => ViewState): void
  fit(): void
  turn(degrees: number): void                          // around the viewport centre, as seen on the screen
  mirror(axis: 'x' | 'y'): void
}
```

- [x] Write the failing engine test `takes positions from the given mapping only` (its canvas throws on `getBoundingClientRect`).
- [x] Write the failing browser tests, which set the view with zoom, the hand tool and the keys `R`, `Shift+R`, `M` and `Shift+M`: `a dot is under the pointer after every kind of view change`, `elements in the sheet are where the mapping says, at pixel ratio 1, 1.5 and 2` (marker elements, 0.05 px), `a colored pixel is found in the screenshot at the mapped place`, `a border around the viewport does not shift strokes` (the test adds one of 3 px), `the eyedropper reads the color under the pointer`, `moving the inspector to the other side keeps strokes under the pointer`, `moving the pointer reads no layout`.
- [x] Implement design §3.6 and §3.7. Remove `clientToDocument`. Put the canvas into the sheet, which carries matrix, outline, cursor and the name "Artwork". Vue still makes the canvas until T10. Replace the centring grid. Divide outline and checkerboard by the scale. Add the four keys.
- [x] Run standard checks, then `npx playwright test tests/navigation.spec.ts tests/engine.spec.ts tests/studio.spec.ts tests/recovery.spec.ts tests/workspace.spec.ts --workers=2`. Expected: all pass in three browsers.
- [x] Run `npx playwright test tests/visual.spec.ts --project=chromium --workers=2`. Expected: equal. If an image differs only by how the browser scales, report it with the images before updating.
- [x] Run the dot tests once with the Rust brush (build as in `docs/development.md`).
- [x] Commit: `feat(frontend): turn and mirror the view with one matrix`

**Acceptance:** AC-02 to AC-05, AC-13, AC-15. **C2.**

## T05 — Wheel, panning, keys and focus

- **Objective and scope:** Zoom at the pointer, Space, middle button, arrow keys, focus of the viewport. No change to two fingers yet.
- **Dependencies:** T04.
- **Files:** modify `use-canvas-input.ts`, `use-keyboard-shortcuts.ts`, `StudioWorkspace.vue`, `styles/studio.css`, `tests/navigation.spec.ts`; create `features/studio/composables/__tests__/use-keyboard-shortcuts.test.ts`.
- **Requirements:** FR-INP-01 to 03, 05, 06, 11; FR-VIEW-03.

**Consumes:** `zoomAt`, `wheelFactor`, `useCanvasView`. **Produces:** `useCanvasInput(...)` with `spaceHeld: Ref<boolean>` and `panBy(share: Point)`; `keyTarget(target: EventTarget | null): 'canvas' | 'control' | 'text'`, the three groups of rows of spec §6.2.

- [x] Write the failing unit test `sorts every kind of focused element` for `keyTarget`: viewport, body, button, tab, checkbox, radio button, slider, text, number, color, dropdown, list, crop frame.
- [x] Write the failing browser tests:
  - `the wheel keeps the point under the pointer, also at the limits`; `Ctrl and wheel zoom the canvas, not the page`; `the Zoom tool zooms at the selected point`
  - `Space, the middle button and the hand tool pan by the pointer's way`; `releasing Space during a pan does not end it`; `the middle button starts no scrolling`
  - `Space and Enter press a focused button`, after a click and after Tab alike; `Space held on a button and a drag on the canvas pans and does not press it`; `Space types in a text field`
  - `arrow keys pan with the focus on the canvas, and stay with sliders, tabs, radio buttons and the inspector edge`
  - `the canvas can be reached with Tab and shows its focus`; `choosing a tool keeps the focus on its button`
  - one test for every other row of spec §6.3 that needs no two fingers and no cropping
- [x] Run them on Chromium. Expected: they fail for the missing behaviour.
- [x] Implement design §4.1. Keep `finish()` as the one way to end everything on blur, dialogs, switching and size changes.
- [x] Run standard checks and `npx playwright test tests/navigation.spec.ts tests/recovery.spec.ts tests/studio.spec.ts tests/keyboard-focus.spec.ts tests/engine.spec.ts --workers=2`. Expected: all pass in three browsers, `keyboard-focus` without changes.
- [x] Commit: `feat(frontend): zoom at the pointer and pan with Space or the middle button`

**Acceptance:** AC-06, 08, 16, 19, 63; parts of AC-17 and AC-18.

## T06 — Two fingers

- **Objective and scope:** Exact pinch, its limits, and touch navigation while touch drawing is ignored.
- **Dependencies:** T05.
- **Files:** create `features/studio/domain/two-finger-gesture.ts` and `domain/__tests__/two-finger-gesture.test.ts`; modify `use-canvas-input.ts`, `app/dialogs/Preferences.vue` (one sentence below the setting: "Two fingers still zoom and move the canvas."), `tests/navigation.spec.ts`.
- **Requirements:** FR-INP-04, 07 to 10; FR-INP-06.

**Produces:** a gesture value `'idle' | 'waiting' | 'resting' | 'stroke' | 'pan' | 'two' | 'done'`, and:

```ts
// two-finger-gesture.ts: points relative to the viewport centre
export const SMALLEST_DISTANCE = 24
// `lowest` is the lower limit of the zoom: 5, or less while a gesture that began lower has not reached 5.
export interface TwoFingerStart { view: ViewState; middle: Point; distance: number; lowest: number }
export function startTwoFingers(view: ViewState, fingers: readonly [Point, Point]): TwoFingerStart
// Use the returned start for the next move.
export function moveTwoFingers(start: TwoFingerStart, fingers: readonly [Point, Point]): { view: ViewState; start: TwoFingerStart }
```

- [x] Write the failing unit tests: `a slow pinch ends where a fast one does`; `the point under the middle stays there`, at 5 and 600 percent too; `fingers that start 0, 1 and 23 px apart give finite views and no jump`; `coming back from beyond a limit changes the zoom again where it was reached`; `turning the fingers changes nothing`; `from 3 percent, opening to 4 and closing returns to 3 and not lower`; `from 3 percent, opening to 5 or 8 and closing stops at 5`, with no step larger than the fingers' change; `a new gesture after that starts with the limit of 5`; `10,000 random gestures never give a value that is not finite or outside the limits`.
- [x] Write the failing browser tests: `the remaining finger does nothing after a pinch`; `a third finger is ignored`; `a cancelled finger and lost capture end the gesture`; `resizing the window ends the gesture`; `the wheel during a pinch continues from the new view`; `with touch drawing ignored, one finger never draws or picks`, `… two fingers zoom and move`, `… one finger pans with the hand tool and zooms with the Zoom tool as with the setting off`, `a pinch from a fitted 3 percent keeps to 5 once it was there`, `… the stylus draws and touches during its stroke do nothing`; `no gesture leaves a stroke or an undo step`.
- [x] Implement design §4.1.
- [x] Run standard checks and `tests/navigation.spec.ts`, `tests/recovery.spec.ts`, `tests/studio.spec.ts` in three browsers. Expected: all pass.
- [x] Commit: `feat(frontend): zoom exactly between two fingers, also when touch drawing is ignored`

**Acceptance:** AC-07, AC-61, AC-62 without cropping; AC-18 except cropping.

## T07 — View controls, actual size and reset

- **Objective and scope:** Commands, keys and controls for the whole view.
- **Dependencies:** T06.
- **Files:** create `features/studio/components/ViewControls.vue`; modify `Inspector.vue`, `StudioWorkspace.vue`, `use-canvas-view.ts`, `use-keyboard-shortcuts.ts`, `styles/studio.css`, `app/dialogs/KeyboardShortcuts.vue`, `tests/navigation.spec.ts`.
- **Requirements:** FR-VIEW-04 to 08; FR-NAV-05; FR-UX-01 to 04; FR-INP-05.

**Produces:** `useCanvasView` also returns `actualSize()`, `setAngle(degrees)`, `reset()`.

- [x] Invoke `impeccable` for the row of controls and the status text.
- [x] Write the failing tests: `fit, actual size and reset`; `buttons and R turn in the shown direction, also when mirrored`; `M and Shift+M mirror the screen at 30 degrees`; `a typed angle outside the range is brought into it`; `the status bar names a turned view and resets it without moving other controls`; `view controls are off during a stroke`; `200 view changes leave artwork, steps, storage and export unchanged` (counts composites, encodes, pixel reads and writes).
- [x] Implement. Names: *Fit canvas*, *Actual size*, *Rotate left*, *Angle*, *Rotate right*, *Mirror horizontally*, *Mirror vertically*, *Reset view*.
- [x] Run standard checks, `tests/navigation.spec.ts`, `tests/controls.spec.ts` in three browsers, and the full suite on Chromium. Expected: all pass; visual differences only in inspector, status bar and shortcuts.
- [x] Commit: `feat(frontend): add controls for the canvas view`

**Acceptance:** AC-09 to AC-12, AC-14, AC-17 (except `C`), AC-45.

## T08 — Navigator and speed of navigation (checkpoint C3)

- **Objective and scope:** Interactive navigator, and proof that navigation costs nothing in the engine.
- **Dependencies:** T07.
- **Files:** create `features/studio/components/CanvasNavigator.vue`; modify `Inspector.vue`, `styles/studio.css`, `tests/navigation.spec.ts`, `tests/perf/navigation.spec.ts`.
- **Requirements:** FR-NAV-01 to 05; NFR-01, 04, 05, 12.

**Consumes:** `visibleCorners`, `centreOn`, `useCanvasView`.

- [x] Write the failing tests: `the outline has the corners of the viewport in every view`; `outline and canvas change in the same frame`; `selecting a point centres it, dragging moves the view, both stop at the edge`; `pressing inside the outline does not jump`; `arrow keys move the view`; `view changes make no preview, one stroke makes one`; axe on the inspector.
- [x] Implement design §4.2 with the existing `engine.preview()`.
- [x] Add the workloads `V3` (the path of V1 at 30° and mirrored), `V4` (dragging in the navigator), `V5` (two fingers, 300 moves) and strokes at 30° to the performance file.
- [x] Measure five runs in each browser against the build of T01, in turns, on the same day. Compare V1 and V2 by NFR-04, V3 to V5 by NFR-12, and stroke counters by NFR-05. Report V3 beside V1 as information. Measure V2 also without the styles that depend on zoom.
- [x] Only if NFR-04 or NFR-12 is missed: try `will-change: transform` on the sheet during a gesture, measure again with memory, and keep it only if it brings the workload under the limit.
- [x] Commit: `feat(frontend): navigate with the navigator`

**Acceptance:** AC-20 to AC-23, AC-47. **C3.**

## T09 — Rules for bounds, painted areas, cut pixels and memory

- **Objective and scope:** Everything the engine needs, tested alone.
- **Dependencies:** C1 "go".
- **Files:** create `editor/document/canvas-bounds.ts`, `editor/raster/cut-pixels.ts` and their tests; modify `editor/document/document-state.ts` (painted area), `editor/engine/document-conversion.ts`, `editor/raster/memory-budget.ts`, `raster-factory.ts` if C1 chose another way than canvas copies, `editor/test-support/pixel-canvas.ts` if a call is missing.
- **Requirements:** FR-BND-02, 04, 05, 11; FR-HIS-05; FR-MEM-01, 02, 06, 07; NFR-07.

**Produces:** `CutPixels`, `cutPixels` and the request kind `bounds` of design §5.2, `Layer.painted`, and:

```ts
// canvas-bounds.ts
export function assertBounds(canvas: Size, bounds: Rect): void      // throws 'Canvas dimensions exceed the supported limit' or 'The new canvas must overlap the artwork'
export function isSameCanvas(canvas: Size, bounds: Rect): boolean
export function keptArea(canvas: Size, bounds: Rect): Rect
export function cutStrips(canvas: Size, bounds: Rect): Rect[]       // at most four, never overlapping
export function reversed(canvas: Size, bounds: Rect): Rect
export function movedArea(painted: Rect | null, canvas: Size, bounds: Rect): Rect | null
export function cutBytes(layers: readonly { painted: Rect | null }[], canvas: Size, bounds: Rect): number
```

- [x] Write the failing tests for bounds: `strips and kept area cover the canvas exactly once` (seeded, all kinds of overlap); `the reverse of the reverse is the same`; `refuses fractions, 0, 4097 and areas beside the canvas`; `keeps nothing when only growing`.
- [x] Write the failing tests for painted areas: one for each row of the table in design §5.5 that belongs to `DocumentState`; `without a stated area the whole canvas counts`, for `replaceRaster` and `insertLayer`; `never reads pixels` (the fake throws on `getImageData`).
- [x] Write the failing tests for strips: `restores strips at their place in every layer`; `copies nothing outside the painted area`; `releases everything when the n-th strip fails`.
- [x] Write the failing tests for memory, with the values of spec §8 in MiB: `growing 8 layers from 2048 to 4096 needs 720, and so does its undo`; `with 8 layers painted in the added area, undo needs 1104`; `a mixed change of 12 layers, 4096 × 2048 to 2048 × 4096, needs 1024` and 13 are refused; `cropping A4 fits 14 layers and not 15`, `4096 × 4096 fits 7 and not 8`; `growing A4 to 4096 × 4096 fits 9 and not 10`; `undo of a crop beside a larger document needs more than the crop`; `existing steps and other documents count`; `an area widened after growing counts at the next check`: undo of 8 layers needs 1104 instead of 720 and is refused at 1024; `layers marked as a whole before growing need 720 both ways`; `layers marked as a whole before a crop count every cut pixel`.
- [x] Run `npx vitest run src/editor`. Expected: the new tests fail.
- [x] Implement. The request kind `resize` stays until T14 removes the copy that uses it.
- [x] Run the standard checks. Expected: all pass.
- [x] Commit: `feat(frontend): add rules for changing the canvas bounds`

**Acceptance:** AC-69; unit parts of AC-25, 29, 40, 41, 56, 57.

## T10 — The renderer owns and prepares its display

- **Objective and scope:** The renderer makes its canvas itself inside a stable container. It can draw a complete second one, put it in place, and go back without memory. No feature exchanges yet.
- **Dependencies:** T04.
- **Files:** modify `editor/rendering/renderer.ts`, `editor/raster/raster-factory.ts` (`handOver`), `editor/engine/drawing-engine.ts` (takes the container; eyedropper asks the renderer), `features/studio/start-engine.ts`, `StudioWorkspace.vue` (empty sheet), `editor/test-support/engine-test-kit.ts` and `pixel-canvas.ts` (a fake container), tests beside them.
- **Requirements:** FR-BND-16, 18; FR-MEM-05.

**Produces:** `DisplayContainer`, `prepare` and `swap` of design §5.2, `RasterSurface.handOver(): { canvas; ctx }`.

- [x] Write the failing unit tests for ownership: `makes one canvas in its container`; `without a 2D context starting fails and leaves the container empty`; `disposing removes and frees the canvas`; `a second engine in the same container after disposing works, and the first one does nothing any more`.
- [x] Give the canvas to the renderer. Run the standard checks and the full suite on Chromium, with unchanged tests. Commit: `refactor(frontend): let the renderer own its display canvas`
- [x] Write the failing unit tests for exchanging: `prepares without touching the canvas on screen`; `the prepared picture equals a full drawing`; `swapping and going back allocates nothing and shows the earlier canvas`; `a waiting redraw is dropped by the swap`; `the prepared display is counted until it is shown or released, never twice`; `keeps the checkerboard`; `after 25 exchanges one canvas is left, all others have no pixels, and switching, closing and opening documents draw on the present one`; `the eyedropper reads the present canvas`.
- [x] Run the exchange in a throwaway page with recorded frames, in three browsers, and log that no empty frame appears. This shows only what browsers do. It is **not** the proof for the app: that is AC-66 in T14, when something exchanges.
- [x] Implement. Do not change `attach`.
- [x] **If** the exchange cannot keep the guarantee of design §5.3 without larger changes to the renderer, stop here and present limits and alternatives.
- [x] Run the standard checks, `tests/engine.spec.ts` and `tests/workspace.spec.ts` in three browsers. Expected: all pass.
- [x] Commit: `feat(frontend): prepare a display before it is shown`

**Acceptance:** display parts of AC-27, AC-41, AC-59, AC-66 at unit level.

## T11 — History of several kinds; DPI and background in the engine

- **Objective and scope:** `changeProperties` with undo and redo. The simplest new kind of step comes first, so that the history is proven before pixels depend on it.
- **Dependencies:** T01.
- **Files:** rename `editor/engine/stroke-history.ts` to `edit-history.ts` (class `EditHistory`); modify `drawing-engine.ts`, `engine-document.ts`, `editor/document/document-state.ts`; `features/studio/components/Inspector.vue` (uses `steps()`); create `editor/engine/__tests__/edit-history.test.ts`, `drawing-engine.properties.test.ts`.
- **Requirements:** FR-PRP-04, 05, 08, 09; FR-HIS-01 to 03, 07, 10 to 12; NFR-13.

**Produces:** `changeProperties` of design §5.2, and `steps(): ({ kind: 'stroke'; layer?: string } | { kind: 'resize' | 'crop'; to: Size } | { kind: 'properties'; dpi?: number; background?: Background })[]`, replacing `strokes()`.

- [x] Commit the rename alone, with unchanged behaviour: `refactor(frontend): let the edit history hold several kinds of steps`
- [x] Write the failing tests:
  - `changes DPI without a redraw, preview, encode or raster`; `changes the background with one redraw and one preview`
  - `every layer keeps its canvas, version and encoded PNG`
  - `does nothing for equal values, also with another letter case`
  - `one change of both values is one step`
  - `undo returns to a resolution outside the range of the field` — 5000 → 300 → undo → 5000
  - `strokes and property changes are undone in order`; `the thirteenth step of any kind removes the oldest`; `a new step removes redo`
  - `layer changes between steps follow the table`, one case for each row of FR-HIS-07 without bounds
  - `is refused while drawing, opening and restoring`; `refuses invalid values and changes nothing`
  - `a listener that throws leaves a complete change and tells the others`
- [x] Run `npx vitest run src/editor/engine`. Expected: the new tests fail.
- [x] Implement design §5.4 for strokes and properties, and §5.6.
- [x] Run the standard checks. Expected: all pass.
- [x] Commit: `feat(frontend): change DPI and background with undo`

**Acceptance:** AC-53, AC-54; unit parts of AC-36, AC-50, AC-52.

## T12 — Bounds transaction and undo in the engine (checkpoint C4)

- **Objective and scope:** `changeBounds` with undo and redo. No interface.
- **Dependencies:** T09, T10, T11.
- **Files:** create `editor/engine/bounds-change.ts`, `editor/engine/__tests__/drawing-engine.bounds.test.ts`, `drawing-engine.bounds-failures.test.ts`, `editor/test-support/reference-document.ts`; modify `drawing-engine.ts`, `edit-history.ts`, `engine-document.ts`, `document-state.ts`.
- **Requirements:** FR-BND-01 to 09, 16, 17; FR-HIS-01 to 09, 12; FR-MEM-01 to 08; NFR-03, NFR-07.

**Consumes:** T09, T10, T11. **Produces:** `changeBounds`, `estimateBounds`, `prepareBounds`, `replaceCanvas` and the `bounds` change of design §5.2.

- [x] Write the failing tests for the result: `changes all layers, also hidden and locked ones, and keeps their properties`; `equals the expected picture for grown, shrunk and mixed bounds`; `does nothing for unchanged bounds`; `is refused while drawing, opening and restoring`; `draws the whole canvas once for each bounds change`; `stays exact over 50 rounds`.
- [x] Write the failing tests for failures (design §11). Each runs for the change, its undo and its redo, compares everything named in AC-27, and checks that going back allocated nothing:
  - `a failure at every allocation and copy leaves no trace` — repeats with `failAllocation(n)` and a failing copy *n* = 1, 2, … until it succeeds
  - `a failure while drawing the prepared display leaves no trace`
  - `a failure in each action of the commit goes back` — exchange, `replaceCanvas`, move in the history
  - `a listener that throws leaves a complete change and tells the others`
  - `a save, preview, export or memory report that is due sees only whole documents`
- [x] Write the failing tests for memory: `the highest counted bytes are the calculated ones`, for crop, growth, mixed, undo and redo, alone and beside another document; `growing eight layers and undoing it fits the same budget`; `a copy with pixels in the added area makes undo need more`: refused with its step kept, successful after closing another document, and redo returns the pixels; `new steps after a refused undo leave it in its place`; `a brush that fails while writing marks the whole layer until its pixels are back`; `every accepted random change can be undone at once`.
- [x] Write the failing tests for history: `undoes and redoes strokes, bounds and property changes in order`; `a duplicate made between undo and redo keeps all pixels`; `the thirteenth step, a new step, deleting, merging and closing release cut pixels`; `redo stays after a refused or failed change`.
- [x] Write the reference model of design §5.4 and the test `a random sequence equals the reference model`: 200 seeded sequences of 40 operations of all kinds, layer operations included. After each: pixels, size, DPI, background, order, steps, and transparent pixels outside each painted area.
- [x] Run `npx vitest run src/editor/engine`. Expected: the new tests fail.
- [x] Implement in the order of design §5.3. Extend the leak check by the kept rasters.
- [x] Bring the chosen way in `tests/perf/cut-pixels.spec.ts` in line with the final order of copying, and run it again in three browsers. Expected: 0 differing bytes after 1, 12 and 50 rounds. The test through the interface follows in T14.
- [x] Put one fault in on purpose for each: skip a release, swap two strips, leave out the way back of the display, make a painted area one pixel too small, keep the area small for an operation without a region. Expected: a test fails each time. Take them out and log it.
- [x] Commit: `feat(frontend): resize and crop the open document with undo`

**Acceptance:** unit parts of AC-24 to AC-29, AC-36 to AC-42, AC-56 to AC-60, AC-67 and AC-69. **C4.** Review the size of `drawing-engine.ts`; if the order of steps is hard to follow there, propose a split before T14.

## T13 — Canvas properties dialog

- **Objective and scope:** DPI and background through the interface, kept by files and exports.
- **Dependencies:** T11.
- **Files:** move `features/canvas-creation/domain/canvas-dimensions.ts` and its test to `shared/`; create `shared/ResolutionField.vue`, `shared/BackgroundField.vue`, `features/studio/components/CanvasPropertiesForm.vue`, `frontend/tests/canvas-properties.spec.ts`; modify `NewCanvasDialog.vue`, `use-canvas-form.ts`, `app/App.vue`, `app/dialogs/StudioMenu.vue`, `Inspector.vue` (history texts), `docs/codebase-map.md`.
- **Requirements:** FR-PRP-01 to 09; FR-HIS-10; FR-UX-03, 04.

**Produces:** `printSizeText(size: Size, dpi: number): string` and `dpiError(dpi: number): string` in `shared/canvas-dimensions.ts`, used by both dialogs; the form emits `submit: [{ dpi?: number; background?: Background }]`.

- [x] Move the rules and take out the two fields, with unchanged behaviour. Run `tests/canvas.spec.ts` and `tests/presets.spec.ts` in three browsers without changing them. Commit: `refactor(frontend): share the resolution and background fields`
- [x] Invoke `impeccable` for the dialog.
- [x] Write the failing unit test `gives the print size and the error for each limit` — 2480 × 3508 at 300 → "209.97 × 297.01 mm"; 1 and 2400 pass; 0, 0.5, 2401, empty and nine decimals fail.
- [x] Write the failing browser tests:
  - `changing the DPI keeps pixels and shows the new print size`; `a wrong DPI is explained and Apply is off`; `a document with 5000 DPI keeps it when only the background changes`
  - `the background shows on canvas, navigator, library picture and export` for white → transparent → `#336699`, with every layer byte for byte unchanged
  - `DPI and background survive saving, reopening, duplicating, saving as a copy and a project file`
  - `the exported PNG holds the changed DPI` for 72, 72.05, 300 and 2400, read from `pHYs`; expected 2835, 2837, 11811 and 94488
  - `undo and redo return both`; `Apply without a difference is off and saves nothing`; `a DPI change makes no picture and encodes nothing, also in the next save`
  - keyboard, axe, widths from 360 px
- [x] Implement design §5.6.
- [x] Run standard checks; `tests/canvas-properties.spec.ts`, `tests/canvas.spec.ts`, `tests/project-files.spec.ts`, `tests/library.spec.ts` and `tests/controls.spec.ts` in three browsers; full suite on Chromium. Expected: all pass.
- [x] Commit: `feat(frontend): change DPI and background of the open canvas`

**Acceptance:** AC-50 to AC-52, AC-55; AC-43 for properties. New area with the changed background (AC-52) follows in T14.

## T14 — Resize dialog

- **Objective and scope:** Resize in place through the dialog. The copy goes away.
- **Dependencies:** C4, T13.
- **Files:** create `features/studio/domain/canvas-resize.ts` and test, `frontend/tests/canvas-bounds.spec.ts`; modify `ResizeCanvasForm.vue`, `Inspector.vue` (history panel), `app/App.vue`, `app/composables/use-documents.ts`, `session/studio-session.ts`, `session/documents/workspace-document.ts`, `features/studio/start-engine.ts`, `editor/engine/drawing-engine.ts` (layers of another size), tests of spec §11.2.
- **Requirements:** FR-BND-01, 09 to 15, 18; FR-HIS-10, 12; FR-VIEW-11; FR-MEM-03, 04.

**Consumes:** `changeBounds`, `afterBounds`. **Produces:**

```ts
// canvas-resize.ts
export type Anchor = { x: 0 | 1 | 2; y: 0 | 1 | 2 }                 // start, centre, end
export function anchoredBounds(canvas: Size, next: Size, anchor: Anchor): Rect
export function lockedSize(ratio: Size, changed: 'width' | 'height', value: number): Size
export function sideChanges(canvas: Size, bounds: Rect): { left: number; top: number; right: number; bottom: number }  // negative: cut
// studio-session.ts
export function documentChanged(change: DocumentChange, editor: EngineDocument): void
```

- [x] Invoke `impeccable` for the dialog.
- [x] Write the failing unit tests: `anchors all nine positions` with differences of ±1, ±2, ±3; `growing and shrinking by the same amount cancel out`; `the locked ratio does not drift over 100 changes`; `the other side is at least 1`; `a bounds change moves the view of its document only`.
- [x] Write the failing browser tests in `canvas-bounds.spec.ts`: anchors with real pixels; lock, sizes, texts, errors, keyboard, axe; `undo and redo of a cut change no byte` for opaque, translucent and transparent layers after 1, 12 and 50 rounds; `the kept artwork stays in place on the screen`; `a canvas that would be completely outside is centred with the same zoom and angle`; `new area shows the present background`; `the studio works after 1 and 25 exchanged canvases`, with all situations of AC-66: switching, reopening, library, stopping and starting the app; `a crop during a running save is stored completely by the next one`; save, close and open again; exported size and unchanged DPI; print size in the dialog; history texts; refusal with a small budget; `a refused undo says whether closing documents helps`, for all three cases of FR-MEM-04, with the step still there.
- [x] Implement. Remove `openResizedCopy`, the request kind `resize` and the acceptance of layers of another size when opening. Change the tests of spec §11.2.
- [x] Run standard checks; `npx playwright test tests/canvas-bounds.spec.ts tests/engine.spec.ts tests/workspace.spec.ts tests/workspace-storage.spec.ts tests/project-files.spec.ts tests/project-storage.spec.ts --workers=2`; full suite on Chromium. Expected: all pass.
- [x] Commit: `feat(frontend): resize the open canvas in place`

**Acceptance:** AC-24 to AC-26, 30, 31, 38, 43, 44 and 65 for resizing; AC-42 and AC-60 in the browser; AC-52, AC-66 and AC-68 complete.

## T15 — Crop mode (checkpoint C5)

- **Objective and scope:** Frame, handles, bar and all ways to end.
- **Dependencies:** T08, T14.
- **Files:** create `features/studio/domain/crop-frame.ts` and test, `composables/use-crop.ts`, `components/CropOverlay.vue`, `components/CropBar.vue`; modify `StudioWorkspace.vue`, `use-canvas-input.ts`, `use-keyboard-shortcuts.ts`, `app/App.vue`, `app/dialogs/StudioMenu.vue`, `app/dialogs/KeyboardShortcuts.vue`, `styles/studio.css`, `tests/canvas-bounds.spec.ts`.
- **Requirements:** FR-CRP-01 to 10; FR-INP-06, 10; FR-UX-01 to 04; FR-VIEW-11.

**Produces:**

```ts
// crop-frame.ts
export type Handle = 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'nw'
export function dragHandle(start: Rect, handle: Handle, to: Point, canvas: Size, ratio: Size | null): Rect
// The frame corners and the press, on the screen. Null: outside.
export function targetAt(corners: readonly [Point, Point, Point, Point], press: Point, pointer: 'touch' | 'mouse' | 'pen'): Handle | 'move' | null
export function arrowStep(key: 'left' | 'right' | 'up' | 'down', inverse: Matrix): Point
export function moveFrame(start: Rect, by: Point, canvas: Size): Rect
export function typedFrame(frame: Rect, field: 'x' | 'y' | 'width' | 'height', value: number, canvas: Size, ratio: Size | null): Rect
// use-crop.ts
export function useCrop(view: ReturnType<typeof useCanvasView>): { frame: Ref<Rect | null>; start(): void; confirm(): void; cancel(): void }
```

- [x] Invoke `impeccable` for overlay and bar.
- [x] Write the failing unit tests: `edges stay whole, inside and at least 1 px apart` (seeded, all handles, with and without ratio); `a handle dragged past the other side stops`; `moving stops at the edge without changing the size`; `with the lock, corners keep the opposite corner and sides grow evenly from the middle`, also at the edge of the canvas and for 1 px; `the locked ratio does not drift over 100 changes`: each size equals the one from a single change, and the side that follows is within half a pixel of the original ratio unless it would be under 1 px, for 3 : 2, 1601 × 997 and 4096 × 1; `every point around a frame has one target` (sides of 0, 40, 87, 88, 131, 132 and 600 px, turned and mirrored, both reaches); `arrow keys follow the screen in turned and mirrored views`, at exactly 45° too.
- [x] Write the failing browser tests: `each handle crops exactly the chosen pixels in a turned and mirrored view`; `typing and arrow keys set the frame`; `left, top, width and height can be typed at 360 px`; `a frame of 1 px can be moved and enlarged with a finger`; `two fingers during a frame change keep the frame and move the view`; `navigation works and drawing, eyedropper, undo and redo do not`; `Crop is off for the whole canvas`; `Escape cancels cropping first`; one test for each reason of FR-CRP-06, with `replacing the document ends cropping`; `a refused crop keeps its frame`; the rows of spec §6.3 about cropping; axe; widths from 360 to 1920 px.
- [x] Implement design §5.8. Check the bar at 360 px in all three browsers; if it does not fit, use the second row described there.
- [x] Run standard checks; `tests/canvas-bounds.spec.ts` and `tests/navigation.spec.ts` in three browsers; full suite on Chromium. Expected: all pass.
- [x] Commit: `feat(frontend): crop the canvas`

**Acceptance:** AC-17, AC-18 complete; AC-32 to AC-35; AC-44, AC-46, AC-62, AC-64, AC-65. **C5.**

## T16 — Complete coverage and measurements (checkpoint C6)

- **Objective and scope:** Every criterion has a named test; speed and memory are measured on the finished feature.
- **Dependencies:** T15.
- **Files:** `tests/navigation.spec.ts`, `tests/canvas-bounds.spec.ts`, `tests/canvas-properties.spec.ts`, `tests/visual.spec.ts`, `tests/baselines/` and `linux/`, `tests/perf/navigation.spec.ts`, `verification-log.md`.
- **Requirements:** all; NFR-04 to 09, 11 to 13.

- [x] Make a table of AC-01 to AC-69 with test names in the log. Close every gap.
- [x] Browser test `strokes, crops, resizes, property and layer changes undo in order` with real pixels (AC-36, AC-39). It compares each step with what the browser held before that step, so the PNG limit of WebKit for strokes stays apart (NFR-03).
- [x] Browser test `outside its painted area a layer is transparent` with real strokes of both brushes (AC-56).
- [x] Run the three new specs with the Rust brush, in three browsers.
- [x] Measure five runs each against the build of T01: all comparisons of design §11.1 on W1, W2, WA, WM and WG, and WL and WX if the guard allows. Record counted bytes before, at the highest point and after; the encoding of the next save on its own; the level of process memory as information. Judge by NFR-04, 06, 07, 12 and 13 only.
- [x] Run 50 rounds of crop and undo through the app in each browser and apply the rule of NFR-07 (AC-67).
- [x] If the guard skips a workload, record it as skipped, with the memory it needs and what it would have shown. Never switch the guard off. At C6, list each gap and ask for its approval, or for a repeat with other programs closed. Do not close them yourself.
- [x] Update the visual baselines, Windows locally and Linux in the image named in `ci.yml`. List each changed image. Look at each one.
- [x] Run the full suite in three browsers: `npx playwright test --workers=2`. Then the opt-in runs `compat` and `earlier-builds` against the build of T01. Expected: all pass.
- [x] Commit: `test(frontend): cover navigation and canvas changes`

**Acceptance:** AC-01 to AC-69. **C6.**

## T17 — Documentation and local checks

- **Objective and scope:** Documents match the code, and everything CI runs has passed locally.
- **Dependencies:** C6.
- **Files:** those of design §12, `verification-log.md`.
- **Requirements:** NFR-09, NFR-10.

- [x] Update texts and diagrams; render them with `render.mjs` and look at them.
- [x] Note in the F002, F003 and F006 specifications, next to the rules of spec §11.1, that F007 replaces or delivers them. Not earlier, because until then the old rules describe the app.
- [x] Review names, comments, file sizes, folders and imports against `CLAUDE.md`. Search comments for ids: `grep -rnE "(FR|NFR|AC)-[0-9]|\bT[0-9]{2}\b|F007" frontend/src`. Expected: no hit in a comment.
- [x] Run every job of `ci.yml` from a clean state, one after the other, including the full stack with the real Rust brush.
- [x] Stop what this work started, remove its temporary builds, keep volumes and useful caches. Record resources.
- [x] Commit: `docs(docs): describe canvas navigation, resizing and cropping`

**Acceptance:** AC-49. **G3.**

## T18 — Review, CI and merge

- **Objective and scope:** Reviewed, checked by CI, merged and recorded.
- **Dependencies:** G3, then G4 and G5 one by one.
- **Files:** `verification-log.md`, `docs/tasks.md`, this plan.
- **Requirements:** NFR-09.

- [x] Review the whole change against the review focus. Fix confirmed findings with a failing test first.
- [ ] After G4: check authors and trailers, push, open a pull request if authorized, dispatch CI with the full-stack job and read the results.
- [ ] After G5: merge, check CI on `main`, then mark F007 complete in `docs/tasks.md`.

**Acceptance:** CI passes on the merged commit, including the stack job.

## Traceability

T16 completes the browser coverage of every row. A row groups related requirements, and each task named covers a part of it.

| Requirement | Acceptance criteria | Tasks |
|---|---|---|
| FR-VIEW-01, 09 | AC-13 | T04 |
| FR-VIEW-02, 03 | AC-06 | T03, T05 |
| FR-VIEW-04, 05, 08 | AC-09, AC-10 | T03, T07 |
| FR-VIEW-06, 07 | AC-11, AC-12 | T03, T04, T07 |
| FR-VIEW-10 | AC-14 | T04, T07 |
| FR-VIEW-11 | AC-44, AC-65 | T03, T14, T15 |
| FR-VIEW-12 | AC-15 | T03, T04 |
| FR-MAP-01 to 06 | AC-01 to AC-05, AC-15 | T03, T04 |
| FR-INP-01 | AC-06, AC-08 | T03, T05 |
| FR-INP-02 | AC-19 | T05 |
| FR-INP-03 | AC-16 | T05 |
| FR-INP-04 | AC-07 | T06 |
| FR-INP-05, 06 | AC-17, AC-18, AC-63 | T05, T06, T07, T15 |
| FR-INP-07, 08, 10 | AC-62 | T06, T15 |
| FR-INP-09 | AC-61 | T06 |
| FR-INP-11 | AC-63 | T05 |
| FR-NAV-01 to 04 | AC-20 to AC-23 | T08 |
| FR-NAV-05 | AC-23 | T07, T08 |
| FR-BND-01, 03 | AC-24 | T12, T14 |
| FR-BND-02, 08 | AC-29 | T09, T12 |
| FR-BND-04, 05, 11 | AC-25, AC-26 | T09, T12, T14 |
| FR-BND-06, 07 | AC-27, AC-28, AC-60 | T12 |
| FR-BND-09 | AC-30 | T12, T14 |
| FR-BND-10, 12, 13, 15 | AC-31 | T14 |
| FR-BND-14 | AC-31, AC-35 | T14 |
| FR-BND-16, 17 | AC-27, AC-59, AC-60 | T10, T12 |
| FR-BND-18 | AC-66 | T10, T14 |
| FR-CRP-01 to 08 | AC-32 to AC-35 | T15 |
| FR-CRP-09, 10 | AC-64 | T15 |
| FR-PRP-01, 02 | AC-50, AC-55 | T13 |
| FR-PRP-03, 04 | AC-50, AC-53, AC-54 | T11, T13 |
| FR-PRP-05, 06 | AC-52 | T11, T13, T14 |
| FR-PRP-07 | AC-51 | T13 |
| FR-PRP-08, 09 | AC-53 | T11 |
| FR-HIS-01, 04 | AC-36 to AC-38 | T11, T12, T16 |
| FR-HIS-02, 03, 05, 08 | AC-37, AC-40, AC-57 | T09, T11, T12 |
| FR-HIS-06, 07 | AC-37, AC-39, AC-58 | T11, T12, T16 |
| FR-HIS-09, 12 | AC-42, AC-58, AC-68 | T11, T12, T14 |
| FR-HIS-10 | AC-43 | T11, T13, T14 |
| FR-HIS-11 | AC-54 | T11 |
| FR-MEM-01, 02 | AC-41, AC-42 | T09, T12 |
| FR-MEM-03, 04 | AC-42, AC-58, AC-68 | T09, T12, T14 |
| FR-MEM-05 | AC-27, AC-66 | T10, T12, T14 |
| FR-MEM-06 | AC-56, AC-69 | T09, T12, T16 |
| FR-MEM-07 | AC-57, AC-69 | T09, T12 |
| FR-MEM-08 | AC-67 | T02, T12, T16 |
| FR-UX-01, 03, 04 | AC-23, AC-46, AC-55 | T07, T08, T13, T15 |
| FR-UX-02 | AC-45 | T07 |
| NFR-01 | AC-05, AC-14, AC-22 | T04, T07, T08 |
| NFR-02 | AC-01 to AC-03 | T03, T04 |
| NFR-03 | AC-38 | T02, T12, T16 |
| NFR-04, 05, 12 | AC-22, AC-47 | T01, T08, T16 |
| NFR-06, 07 | AC-41, AC-48, AC-67 | T01, T02, T09, T12, T16 |
| NFR-08 to 11 | AC-49 | all, T17 |
| NFR-13 | AC-53 | T11, T13, T16 |
