# F002 — Verification log

Evidence for the F002 tasks, newest section last. Raw performance results live in [perf/](perf/).

## Environment

| Item | Value |
|---|---|
| Machine | Windows 11 Home 10.0.26300, 12th Gen Intel Core i7-1260P (16 logical cores), 15.6 GiB RAM |
| Memory at the start of T01 | about 1.1 GiB available (VS Code, Chrome and memory compression held most of it; commit 44.4 of 57.4 GiB). Nothing was closed: these programs are the user's. |
| Disk | 25 GiB free on C: |
| Node / npm | Node 22.23.4 |
| Playwright | 1.66.0 (chromium-1260, firefox-1586, webkit-2405) |
| Rust | `cargo` is installed, but native builds fail at the MSVC link step (`link.exe` exit 1); F001 ran Cargo tests in Docker for the same reason. Docker was not running, and starting it needs memory the machine did not have free. |
| Baseline | branch `feat/002-document-raster-engine` before any source change = `c86eec7` source |

## T01 — Baseline audit

All commands run from `frontend/` on the unchanged baseline source.

| Check | Command | Result |
|---|---|---|
| Install | `npm ci` | 218 packages; one existing deprecation warning (`lucide-vue-next`) |
| Type-check and build | `npm run build` | pass |
| Unit tests | `npm test` | 7 files, 59 tests passed |
| Lint | `npm run lint` | pass |
| Format | `npm run format:check` | pass |
| Rust | `cargo test --manifest-path rust/ink-brush/Cargo.toml` | **not run locally**: native link fails (environment, see above). Baseline evidence: the `rust` job of CI run 50732664082 on `c86eec7` passed. The Docker form runs at T10, when Rust tests are added. The failed attempt created an untracked `rust/ink-brush/Cargo.lock`, which was deleted. |
| CI | `gh run list --limit 1` | run 50732664082 on `main` (`c86eec7`): success |

### Matched full-suite runs, baseline half

Command: `npx playwright test --workers=2 --reporter=line` (125 tests, three browsers), against `vite preview` of the baseline `dist`. T16 repeats this command on the F002 build for the other half of the matched comparison.

| Run | Start (UTC) | Result | Duration | Conditions |
|---|---|---|---|---|
| 1 | 08:10 | 119 passed, **6 failed** (all Firefox) | 6.0 min | Vitest, `vue-tsc` and a scratch `vite build` ran at the same time (my T04/T05 work), adding CPU load |
| 2 | 08:16 | **125 passed** | 3.1 min | nothing else running |
| 3 | 08:22 | **125 passed** | 2.8 min | nothing else running |

Run 3 was first started at 08:20 and stopped within a minute, because the new, not yet ignored `tests/perf` folder would have been collected into it. Its partial output was discarded; the run above is the restart.

Failure signatures, run 1 (snapshots kept in the session scratch folder):

| Spec and test | Signature |
|---|---|
| `controls` interaction states light 390 | first `toBeVisible` after `goto('/')` timed out; snapshot stuck on "Opening library…" |
| `studio` draw, erase, undo, redo… | same: "Opening library…" |
| `studio` mobile drawer, theme before paint… | same: "Opening library…" |
| `foundation` dialog does not move (dark, 390) | same: "Opening library…" |
| `foundation` dialog does not move (dark, 1440) | `toBeVisible` timed out; the snapshot does not show "Opening library…" |
| `canvas` responsive canvas sheet and stable preview | test timeout of 60 s in `locator.click` |

These are the reference counts and signatures for spec NFR-REL-04. They do not classify anything by themselves.

## T04 — Geometry

`npx vitest run src/editor/geometry.test.ts`: 13 passed. While writing the tests, the plan's expected value for the footprint overlapping the left edge was corrected from width 8 to width 7 (centre −5, pad 12, so the right edge is at 7). Commit `974ed6e`.

## T05 — Model normalization and compatibility

`npx vitest run src/editor`: all pass. `validateDocument` is unchanged apart from reading the blend list from the new `BLEND_MODES` constant. A frozen copy of the baseline validator (`fixtures/baseline-validate.ts`, limits copied as literals) accepts and rejects the same 18 + 14 table cases with the same messages as the current one. The baseline writes `locked` and `blend` exactly as held in memory; F002 omits the defaults, which every version reads as the default. Commit `c5aa188`.

## T03 — Baseline compatibility fixtures

Captured on the baseline `dist` (Chromium) with a one-off Playwright script, kept in the session scratch folder as `capture-baseline.spec.ts` and not committed:

1. New canvas "Baseline fixture", 96 × 64, 300 DPI, transparent background.
2. Layer 1: two opaque default-brush strokes; hidden at the end.
3. Layer 2: two strokes; Multiply, 50 % opacity, locked.
4. Layer 3: brush opacity 40 %, two strokes crossing layer 2.
5. Export → Download .inkproj; decode each layer PNG in the page and read the on-screen canvas.

Result: `baseline-v1.inkproj` 10,579 bytes. Layers 1 and 3 have no `locked` or `blend` keys; layer 2 has `locked: true`, `blend: "multiply"`, opacity 0.5. `baseline-v1.pixels.json` holds the composite (6,144 pixels, 3,073 painted, all translucent) and each layer's decoded RGBA and SHA-256. Tests: both validators accept the file; normalize → denormalize returns the original layers. Commit `155657c`.

## T02 — Performance and capacity harness; baseline numbers

Harness: `frontend/tests/perf/engine.spec.ts` (version 1) and `summarize.mjs`. Runs only with `PERF=1`; `npx playwright test --list` shows 125 tests, none from `perf`. Raw results: [perf/baseline/](perf/baseline/), summary in `perf/baseline/summary.json`. Commands, from `frontend/` on the baseline `dist`:

- `PERF=1 PERF_RUN=<n> PERF_OUT=../specs/002-document-raster-engine/perf/baseline npx playwright test tests/perf --project=chromium --workers=1 -g "W[12] "` for n = 1…5 (run 1 ran all workloads);
- `… -g W5 --project=firefox` and `--project=webkit`, run 1;
- `node tests/perf/summarize.mjs ../specs/002-document-raster-engine/perf/baseline`.

Two harness faults were found and fixed before any recorded run:

- Synthetic events were sent to `.viewport`. `input.ts` ignores a pointer-down whose target is not the canvas, so nothing was drawn. Events now go to the canvas.
- A paint check now fails a workload whose stroke changed no pixel. It caught the first fault.

During the recorded runs, run 3's first attempt failed in W1 counting. The error was not kept, because the output filter hid it and later runs replaced `test-results`. An immediate repeat passed, and run 3 was then redone into the baseline folder. If it recurs on the F002 build, it must be investigated.

Host guard (added to the harness): a stroke workload or W4 is skipped and recorded as skipped when twice its estimated raster bytes exceed half the available memory. W5 uses the stricter floor of design §6.4.

| Workload | Result on this machine |
|---|---|
| W1 1280 × 800 × 1 | 5 runs each, timing and counting |
| W2 2560 × 1440 × 4 | 5 runs each, timing and counting |
| W3 4096² × 8 | **skipped**: needs about 1.38 GiB × 2 available, 1.67–1.75 GiB was |
| W4 open cycles | **skipped**: needs about 1.25 GiB × 2 available |
| W5 capacity | **stopped before the first step** in all three browsers: 0.85–1.65 GiB available, floor 3.90 GiB |

Baseline medians over five runs (Chromium; N = max(10 %, 2 × CV)):

| Metric | W1 | W2 |
|---|---|---|
| Frame interval median / p95 (ms) | 16.7 / 16.8 | 16.7 / 16.8 (CV of p95 0.39) |
| Frames over 33 ms | 0 | 4 (CV 0.95) |
| Long-task total (ms) | 0 | 67 (CV 0.68) |
| Stroke-end latency (ms) | 33.4 (CV 0.03) | 73.1 (CV 0.43) |
| Composited pixels per stroke (counting pass) | 614,400,000 = 600 full frames | 8,847,360,000 = 600 full frames × 4 layers |
| Encodes per stroke | 3 | 6 |
| JS heap after GC (MiB) | 3.77 | 4.26 |

The deterministic counters confirm that the baseline redraws every layer over the whole canvas on every frame. W2 timings are noisy under this memory pressure, so their thresholds N are wide (up to 190 %). A no-regression check against them is weak, and the F002 side must run under similar conditions.

### Gate G1 status

No capacity step could be measured, so the design §6.4 rule yields no value: `S_browser` = 0 for every browser because no step ran, not because a step failed.

**Update 2026-12-22:** the user removed G1 as a mandatory gate (spec §16). The 1 GiB `RASTER_BUDGET_CEILING` is an approved provisional engineering decision, not a measured safe limit. W3, W4 and W5 and the calibration are **deferred to F029**; they have no result and are not counted as passed.

## T09 — Engine lifecycle

The engine now runs on `DocumentState`, `Renderer` and the injected raster factory, with the lifecycle states `empty`, `idle`, `opening`, `drawing`, `restoring` and `disposed`. Strokes still redraw the whole canvas; stroke regions follow in T10.

`engine.lifecycle.test.ts` (33 tests, small fake rasters and a hand-settled decoder) covers:

- superseded opens: rasters released before the newer open allocates; late resolution and late rejection change nothing;
- `cancelPendingOpen`, including when the newer open then fails, and on an empty engine;
- dispose during an open (late resolve and late reject both give `disposed`) and during a restore;
- a renderer attach that fails with a working rollback, and one whose rollback also fails: candidate rasters released, document, session and notifications unchanged, engine still usable;
- restore through a temporary raster; history entry kept until commit; decode failure and allocation failure leave the layer and the entry in place; a restore overtaken by an open;
- lifecycle guards; atomic merge under allocation failure; budget refusal before allocation; exact raster counts; separate notification channels; serialize round trip.

Mutation check: removing the candidate release in the rollback path fails both rollback tests.

Checks (2026-12-21): `npm run build` passes; `npm test` 179 passed; lint and format clean. Chromium `studio`, `controls` and `canvas` specs: 21 passed. Port 4173 was held by an unrelated project's Vite server, so this build was served on 4174 and the specs ran with `PLAYWRIGHT_BASE_URL` (only the named specs, so the stack tests stayed out). The server I started was stopped afterwards.

## T10 — Stroke regions and the brush contract

Each segment paints only inside its clipped footprint (the shared `footprintBounds`, with the stamp diameter as the pad base) and the renderer redraws only that rectangle. A stroke that never touched the canvas records no undo step and no document change. The Rust adapter now has two phases: the kernel works on a copy of the region, and the single `putImageData` runs only after it returned. A compute failure paints the segment once with Canvas 2D; a commit failure (or any other brush error) aborts the stroke and restores the layer through the temporary-raster restore. "Undone" is reported only when that restore committed; otherwise integrity becomes `suspect` with the longer message. The engine gained `brushMode()` and `onNotice`.

- `engine.strokes.test.ts`: 14 tests. `wasm-brush.test.ts`: 6 tests (loader cases with an injected fetch and import, and the adapter's phases).
- Mutation checks: whole-canvas invalidation fails 2 region tests; treating a compute failure as a commit failure fails 2 fallback tests; saying "undone" after a failed restore fails the suspect test.
- Rust: two kernel tests added (segment outside the patch; footprint overlapping the patch edge). Native `cargo test` still cannot link on this machine, so `cargo test` ran in the local `rust:1-bookworm` image (the frontend Dockerfile's base) with a 1 GiB memory cap and the build output inside the container: 5 passed. The `Cargo.lock` the run created was deleted, as before.

Checks (2026-12-21): build passes; `npm test` 199 passed; lint and format clean. Chromium `studio` and `controls`: 13 passed, against this build served on port 4174 (4173 was still held by the unrelated project's server). The preview server I started was stopped.

## T11 — Vue integration

`studio.ts` keeps document metadata (`doc`, now `DocumentMeta`, with no layers) and two counters: `revision` for document changes and `session` for editing-session changes. Saves go through `lib/autosave.ts` and the per-project `lib/save-queue.ts`; open requests through `lib/open-requests.ts`. `App.vue` checks its request token after every await, flushes a project's queued writes before reading it, checks capacity before resize or new canvas, asks before over-budget opens, renames the open project through `updateMeta`, and routes library rename and duplicate through the queue. `Workspace.vue` guards engine construction, wires both notification channels and `onNotice`, follows `brush-mode`, and disposes the engine on unmount. `Layers.vue` uses `session` in place of its local counter. The engine's transitional `onChange` and `serialize(meta)` argument were removed.

Unit tests: `save-queue.test.ts` 7, `open-requests.test.ts` 9, `autosave.test.ts` 12, against the real engine with fake rasters. They include the three requested cases: a superseded request never commits, also when the newer request is cancelled at its confirmation or fails; a deferred autosave keeps its session (also when the same project is closed and reopened meanwhile); and the snapshot written after waiting carries the captured project id. Mutation checks: dropping `cancelPendingOpen` from new requests fails 2 tests. Dropping the session check after waiting, or the session check before marking saved, survived at first because the project-id or revision checks masked them. Two tests for a reopened project with the same id were added, and each mutation now fails one.

E2E (`tests/engine.spec.ts`, 10 tests, kept for T12): older save after newer; choosing the open project while another loads; rapid switching between three projects; renaming during an in-flight save; autosave due during a stroke; layer selection keeps the document saved; a failed open writes only the pre-switch save (IndexedDB compared row by row); resize refused over budget; over-budget import asked every time, cancel changes nothing, growth refused, export works; engine start failure.

- **Bug found and fixed:** clicking the already-open document while another document was loading did nothing, so the older load completed and the user's last click lost. The baseline has the same gap (it drops clicks while busy). Under latest-request-wins, that click now supersedes the pending load.
- Test-side fixes during this work: a one-pixel paint check replaced by a count of non-white pixels; the export helper now closes the import dialog first; the library check opens "Samples"; and the spec's app-loaded wait is 15 s (the samples list was still loading after 5 s while two browsers ran).

Runs (2026-12-21), all against this build served on port 4174 via `PLAYWRIGHT_BASE_URL`:

- **Two invalid runs, discarded.** The first two UI-tier runs went to port 4173, where an unrelated project's Vite server had restarted. Playwright reused it, so all 102 tests failed on that other app's page. The first of those runs had its summary hidden by a pipe. Neither run says anything about this build.
- **UI tier** (`studio`, `controls`, `canvas`, `foundation`, `recovery`; all browsers): 101 passed, 1 failed. The failure was Firefox `controls` "interaction states light 1440": "Saved locally" not visible within 5 s after opening the Red Fuji sample; the page showed "Saving…". It passed 5 of 5 on its own (5–21 s per run, so the machine was heavily loaded). Matched timing in Firefox, from clicking the sample to "Saved locally", four runs each: baseline 2301, 1182, 2444 and 1967 ms; F002 2215, 2365, 2055 and 1768 ms. That shows no slowdown and no stall. **Status: open.** It is not classified as pre-existing; the T16 matched full-suite runs will check it again.
- **`engine.spec.ts`**: Chromium 30 of 30 (3 repeats); Firefox and WebKit 20 of 20.
- **After the switch fix**: full Chromium suite 57 passed. The one failure is `tests/stack/smoke.spec.ts`, which runs only because `PLAYWRIGHT_BASE_URL` is set, and needs the Docker stack. `controls` on Firefox and WebKit: 16 passed. `npm test` 227 passed; build, lint and format clean.

## T12 — Cross-browser engine spec

`tests/engine.spec.ts` now has 25 tests: the 10 from T11 and 15 new ones.

- **Autosave status:** a stale save never marks the document saved (autosave turned off after a held save started, then a second stroke; the status stays "Unsaved" once the held write has landed); renaming the open project in the library updates its tab, the stored title and the next save.
- **Compositing and redraws:** Normal compositing of projects built from rectangles in the page (50 % opacity, translucent colour, hidden top layer, opaque background, then swapped order) matches a source-over reference within 2 levels. Partial frames equal a full redraw on a white and on a transparent background: Normal, Multiply, Screen and Overlay at 30 %, overlapping strokes on every layer, then erasing. The whole screen buffer after these partial frames must equal, byte for byte, the buffer after toggling a layer off and on (a full redraw).
- **Strokes and layers:**
  - A pen stroke changes only the layer active at its start, even when another layer is chosen while the stroke is down.
  - Hidden and locked layers reject strokes.
  - Edge footprints: pressing beside the canvas starts nothing (no history, nothing saved); a stroke dragged one CSS pixel outside the left edge paints the first columns; samples well outside the right edge paint nothing; the document size is unchanged.
  - Zooming during a stroke keeps samples under the pointer.
  - A fully erased transparent document exports a PNG with no visible pixel.
- **Artwork stability:**
  - The screen buffer is byte-identical after a theme change, closing, reopening and resizing the inspector, focus mode, an open and a closed dialog, a narrow window with the drawer, and back to a wide window.
  - At device scale factor 2, the stroke starts under the pointer and the buffer hash equals the one drawn at scale 1.
- **Documents and tabs:** 25 new canvases in a row leave a working canvas and no console errors; five rapid tab clicks open only the last project; drawing and PNG export work offline with no failed request.

Test-side corrections while writing these (no product change):

- The first edge test pressed one pixel outside the canvas. `input.ts` starts strokes only on the canvas element, so no stroke began. The test now starts on the canvas and drags out, as a user would.
- The first zoom test used a point near the centre. The canvas grows around its centre, so the two possible mappings were only 13 px apart. It now zooms three steps and ends near the corner.
- The zoom test sets smoothing to 0. With the default smoothing (28) each sample moves about 76 % of the way to the pointer, so the stroke ended short of it. Confirmed: the test passes with smoothing off.
- Keyboard tool shortcuts are ignored while a slider has focus, so the tests choose the eraser from the tool rail.

Runs (2026-12-22), this build served on dedicated port 4174 via `PLAYWRIGHT_BASE_URL`, with only this spec named. Before each run, the served page was checked to load this build's bundle.

- Chromium: 25 of 25 after the corrections above.
- All browsers: 74 passed, 1 failed.
  - **What failed:** Firefox "renaming the open project while a save is in flight". The page never left "Opening library…" within 15 s of `goto('/')`, so the test did not reach any F002 step.
  - **Repeated alone:** 5 of 5 passed.
  - **Code on that path:** F002 changes neither `lib/projects.ts` (the IndexedDB store) nor the initial library refresh.
  - **Comparison:** the baseline's matched run 1 had the same signature four times under load.
  - **Status: open.** It is classified only by the T16 matched runs. The trace and page snapshot are kept in the session scratch folder (`f002/failures/t12-all-1`).

Checks: `npm test` 227 passed; build (including `vue-tsc` over the tests), lint and format clean.

## T13 — Drawing through the WASM brush

`tests/stack/wasm.spec.ts` (3 tests, collected only with `PLAYWRIGHT_BASE_URL`) checks the footer shows `Rust / WASM`, then:

- **Grain:** a wide default-brush dab (size 80) has more than one alpha value down the middle third of its centre column, decoded from the exported layer.
- **Writes stay paused while integrity is suspect:** an init script makes the next `putImageData` throw and PNG data URLs fail to load. After a second stroke, the spec expects the "could not be undone" message, "Autosave paused" and the `Canvas 2D` footer. The IndexedDB row must be byte-identical after 3 s and the status unchanged, and PNG export must still work. The first stroke gives the layer pixels, so the restore really decodes an image; a blank layer is restored without decoding.
- **Undone:** the same write failure with decoding allowed shows "The brush failed and the stroke was undone."; the screen buffer is back within 2 levels of the state before the stroke, and drawing continues with Canvas 2D.

No test hook was added to the app.

`tests/engine.spec.ts` gained the inverse for the preview build, where no WASM ships: the footer shows `Canvas 2D`, and the same dab has the single alpha value 255 inside.

**Deviation from the plan:** the plan asked for a drag. Along a drag, about six stamps overlap each pixel at the default 100 % opacity, so the WASM alpha also saturates at 255. The first run showed this: one distinct value. A single dab stamps each pixel twice, giving 1 − (1 − grain)², so the grain stays visible. The test uses a dab.

**How it ran without the stack:**

- Building the stack with `docker compose up --build` was deferred, because the host had 1.0–1.2 GiB of memory free under compression. Building the WASM stage would also have compiled `wasm-pack` from source; the build cache has no layer for it.
- F002 changes only the Rust tests module, so the shipped brush is unchanged. The compiled brush was copied from the existing `inkspace-frontend:latest` image into the ignored `frontend/public/wasm/`. The `paint_patch` signature matches the adapter.
- The app was built and served on port 4174, and the server was checked to return the brush as JavaScript.
- Afterwards the copy was deleted and the app rebuilt. The server then answered the WASM path with the HTML fallback.

Runs (2026-12-22):

- `wasm.spec.ts`, Chromium, WASM build: 6 of 6 (`--repeat-each=2`).
- The inverse test, WASM build: fails at the footer check, as intended.
- The inverse test, preview build: Chromium, Firefox and WebKit, 3 of 3.

**Stack run (remote, 2026-12-22):** the user authorized running the stack in CI instead of locally. Dispatched run **50952001457** on `7caef47`: every job succeeded. The `stack` job built the frontend image from branch source, which compiles the brush with `wasm-pack build --release` inside Docker, started the compose stack, and ran `tests/stack` on Chromium: **4 passed** (the smoke test and the three WASM tests). This is the same evidence as the local plan: the grain test checks the Rust brush's pixel signature, not only the footer label. The Canvas 2D fallback was verified separately by the inverse test in `engine.spec.ts` on three browsers and by the fault cases above. The stack run on the final commit is under "Final verification".

## T14 — Compatibility in both directions

**Unit tests** (`engine.lifecycle.test.ts`, 3 new): the baseline fixture is opened through the engine, with the fake decoder returning the pixels the baseline build decoded from each layer image (new test helper `registerImage`).

- **Opening:** ids, metadata and layer properties are as in the file; absent lock and blend read as the defaults.
- **Saving unchanged:** `serialize()` equals the original `project.json` exactly. That includes the absent `locked` and `blend` keys and byte-identical layer PNG strings, and the frozen baseline validator accepts the result.
- **After a stroke:** only the stroked layer's image string changes.
- **Mutation check:** making `open` forget the original image string fails the last two tests.

**Browser, this build** (`engine.spec.ts`): importing `baseline-v1.inkproj` gives the composite recorded from the baseline build.

- Opaque pixels must match exactly, translucent ones within 2 levels.
- Values are compared premultiplied, because at low alpha the stored colour of a pixel can differ a lot between browsers with no visible difference.
- Passes on Chromium, Firefox and WebKit.

**Browser, the older build** (`tests/compat.spec.ts`; the config collects it only when `COMPAT_BASE_URL` is set, so the normal suite is unchanged): a project with every saved layer property (hidden; Multiply at 60 %, locked; transparent background) is imported into this build, drawn on and exported.

- The baseline build opens that file with the same composite, within 2 premultiplied levels.
- Exported again by the baseline build, every layer property is unchanged.
- **Where the baseline ran:** the `dist` built from `c86eec7` at T01, saved in the session scratch folder and served on port 4175 with `python -m http.server`. Its page was checked to load the baseline bundle (`index-By3rUPTj.js`, served as JavaScript). This replaced the plan's worktree, `npm ci` and rebuild, to save memory and disk.
- **Command:** `PLAYWRIGHT_BASE_URL=http://127.0.0.1:4174 COMPAT_BASE_URL=http://127.0.0.1:4175 npx playwright test tests/compat.spec.ts --workers=2`. Result: 3 of 3.

Checks: `npm test` 230 passed; `vue-tsc` over src and tests, lint and format clean. `npx playwright test --list`: 206 tests (compat and perf not collected).

## T16 — Full functional and visual regression

### How the runs were made

- **F002 build:** served on dedicated port 4174 with `vite preview`.
- **Baseline build:** the T01 `dist` from `c86eec7`, served on port 4175.
- **Before every run:** a script recorded free memory and checked that the served page loads the expected bundle (F002 `index-Buef-43H.js`, baseline `index-By3rUPTj.js`). It aborts on a mismatch.
- **Specs:** `PLAYWRIGHT_BASE_URL` also collects `tests/stack`, which needs Docker, so each run named the normal suite's spec files: `canvas controls dropdown foundation recovery stability studio visual`, plus `engine` on F002. Same `--workers=2 --reporter=line` as T01.
- **Results:** `test-results` was copied after every run. The logs, metadata and artifacts are in the session scratch folder (`f002/t16`).

### First F002 runs (not alternated)

- **Run 1:** 205 passed, 1 failed: Chromium `engine` "choosing the open project while another one loads…": "Saving…" never appeared.
  - Cause: a race in the test. It waited for "Saved locally" right after clicking a tab, but the old "Saved locally" stays on screen while the switch runs. Pointer input is ignored until the switch finishes, so the stroke was not drawn; the held save also went to the pre-switch save of the other project.
  - Fix: the test now waits for the tab to be pressed and the page to be no longer busy. Assertions and timeouts are unchanged; commit `7aa09d6`. The fixed test passed 9 of 9 (3 browsers × 3).
- **Runs 2 and 3**, on `7aa09d6`: 206 of 206 each.

### Discarded runs

A first alternated set served the baseline with `python -m http.server`.

- **What happened:** that server answers the WASM probe (`HEAD /wasm/ink_brush.js`) with 404, where `vite preview` answers 200 with its HTML fallback. `canvas` and `studio` reject any response of 400 or above, so the same 39 baseline tests failed in every run.
- **Why discarded:** those runs measured the server, not the baseline. They and their F002 partners are kept apart in `t16/invalid-static-server`.
- **Fix:** the baseline is now served by a small script with the same fallback, `serve-spa.py`. Both servers were checked to answer the probe identically.

### Matched runs (alternated, on 7aa09d6)

| Run | Build | Start (UTC) | Free memory | Result | Duration |
|---|---|---|---|---|---|
| B1 | baseline | 18:04 | 1.05 GiB | 125 passed | 2.9 min |
| F1 | F002 | 18:07 | 2.27 GiB | 206 passed | 5.6 min |
| B2 | baseline | 18:13 | 1.89 GiB | 125 passed | 3.0 min |
| F2 | F002 | 18:16 | 2.22 GiB | 206 passed | 5.3 min |
| B3 | baseline | 18:21 | 2.20 GiB | 124 passed, **1 failed** | 3.4 min |
| F3 | F002 | 18:25 | 1.56 GiB | 206 passed | 5.5 min |

**B3 failure:** Firefox `canvas` "keyboard, focus restoration, and accessible dialog". `toBeVisible('Red Fuji')` timed out after `goto('/')`, and the snapshot is stuck on "Opening library…".

The visual spec passed in every run on Chromium. No baseline image changed: `git diff c86eec7 -- frontend/tests/baselines` is empty.

### Classification (spec NFR-REL-04)

| Failure | Evidence | Class |
|---|---|---|
| Firefox `engine` "renaming the open project while a save is in flight" (T12): stuck on "Opening library…" after `goto('/')` | Same signature (same wait, same stuck state on the first IndexedDB read) in baseline matched run B3. Rate in alternated matched runs: baseline 1 in 3 runs, F002 0 in 3 (0 in 5 counting runs 2 and 3). F002 does not change that code path. 5 of 5 alone. | **pre-existing** |
| Chromium `engine` "choosing the open project…" (T16 run 1) | A race in the new test; fixed in `7aa09d6`; 0 failures in the 5 F002 runs since | test defect, fixed |
| Firefox `controls` "interaction states light 1440" (T11): "Saved locally" not visible 5 s after opening the Red Fuji sample; status "Saving…" | Did not recur. 0 in 3 alternated F002 runs and 0 in runs 2 and 3; 0 in the alternated baseline runs. `--repeat-each=5` alone: F002 40 of 40, baseline 40 of 40. Matched timing (T11) shows no slowdown. The baseline has not shown this exact signature, which the rule requires for *pre-existing*. | **known unresolved intermittent test issue** |

**Save lifecycle review for the Firefox failure.** The trace showed the IndexedDB `put` for the sample still pending when the 5 s wait ended. On F002, opening a sample saves through the per-project queue; the queue only orders writes to the same project, so with one project open nothing waits ahead of the write. The 1.2 s autosave timer that fires during an open joins the save already in flight instead of starting another. The status changes to "Saved locally" only when that write resolves, and the result applies because the session and revision still match. The baseline build runs the same `put` without a queue. No path was found where F002 holds the write or drops its result. The failure was not reproduced in 6 matched full-suite runs and 80 targeted repetitions. Following the user's instruction, no assertion was weakened and no delay or retry was added; it stays recorded here as a known unresolved intermittent test issue, not as pre-existing.

Other checks: `npm run build`, `npm test` (230), lint and format pass. Rust is unchanged since T10, where `cargo test` passed 5 in Docker; it was not re-run.

## Scope adjustment (2026-12-22)

The user changed the gates (spec §16):

- **G1 removed.** The 1 GiB `RASTER_BUDGET_CEILING` is an approved provisional engineering decision. All memory protections stay and are tested: the device-dependent reduction (`budgetFor`), the injected budget, steady and peak accounting, allocation probes, the over-budget confirmation and disposal.
- **G2 narrowed** to what this machine can verify safely (T15 below).
- **Deferred to F029:** W3, W4, W5, the `B_max` calibration, device capacity measurements, the W2 timing comparisons, and the timing parts of NFR-PERF-02…04.

Statuses used from here on: **verified**, **failed**, **skipped** (could not run, no result) and **deferred** (moved to F029 by the user). Skipped and deferred work is never counted as passed.

## Code review findings (final review)

The branch was reviewed for ownership, cancellation, stale opens, atomic replacement, renderer rollback, autosave, WASM compute and commit, recovery after failed writes, budget enforcement, listeners and disposal, and duplicated state.

| Finding | Fix | Evidence |
|---|---|---|
| Panels re-encoded previews mid-stroke: the session state change at the start of a stroke re-rendered the layers panel and navigator, so W1/W2 did 5 encodes per stroke instead of 3 | `0197c9b`: `engine.preview()` keeps the cached image while a stroke or undo runs; the change at the end encodes once | New unit test "are not encoded again until the stroke ends" failed before the fix; counting passes now show 3 encodes per stroke for W1 and W2 |
| "Choose a visible, unlocked layer" appeared when a stroke was refused for other reasons: an edit still finishing, or a first dab whose write failed | `b85e56f`: the message shows only when the active layer is hidden or locked | `engine.spec.ts` asserts the message for hidden and locked layers; `tests/stack/wasm.spec.ts` asserts it is absent after a brush fault |
| The budget constant's name (`RASTER_BUDGET_DEV`) implied a temporary value | `c093020`: renamed `RASTER_BUDGET_CEILING`, with a comment that it is provisional and not a measured limit | build, unit tests |
| The spec requires every cell of the state table (open, stroke, structural and property edits, metadata, active layer, undo, serialize, export, preview, pick, dispose × six states) to be tested; only some cells were | `6781e75`: one generated test per cell (67 tests). It found that `pick` returned a colour with no document and did not throw after dispose; `pick` now returns nothing with no document and throws once closed, and the picker keeps the current colour | the new `DrawingEngine lifecycle table` tests; the two `pick` cells failed before the fix |
| The perf harness compared forced full frames only for W3, which is deferred | `e770846`: every stroke workload runs with flags `'1'` and `'full'` | the counting results below |

Reviewed with no change needed: open generations and `releaseInflight` (a superseded open releases before the next allocates); renderer rollback re-attaching the previous document; merge and restore through a temporary raster; history entries moving only on commit; the two-phase brush (compute failure falls back to Canvas 2D, commit failure restores the layer, a failed restore marks integrity suspect and pauses writes); the per-project save queue and session or revision checks; budget checks before preparation; listener removal and raster release in `dispose()`. No spec or task ids appear in source comments (`grep -rnE "(FR|NFR|AC|INV)-[0-9]|\bT[0-9]{2}\b|F002" frontend/src` finds only an SVG path command in `BrushPanel.vue`).

## T15 — Performance and memory verification (narrowed G2)

Chromium, F002 build at `e770846` (bundle `index-OYEDWyN-.js`) on port 4174, one worker. Raw JSON in [perf/f002/](perf/f002/).

### Work counters (supported comparison)

| Workload | Composited px, flag `'1'` | Composited px, flag `'full'` | Partial ÷ full | Baseline composited px | Encodes per stroke F002 / baseline |
|---|---|---|---|---|---|
| W1 (1280 × 800, 1 layer) | 282,569 | 614,400,000 | 0.046 % | 614,400,000 | 3 / 3 |
| W2 (2560 × 1440, 4 layers) | 1,381,472 | 8,847,360,000 | 0.016 % | 8,847,360,000 | 3 / 6 |

The forced full frames match the baseline exactly, which confirms that the counting pass measures the same work on both builds. Pixel equality of partial and full frames is verified by the renderer property tests on a pixel-accurate fake and by the whole-canvas comparisons in `engine.spec.ts` on three browsers.

**Honest note:** one earlier counting attempt (W1, flag `'full'`) failed, and its error was not captured: only the summary line was printed, and `test-results` was overwritten by the next run. The immediate rerun passed 4 of 4, and this pass was run again on the final build with the same result. The cause of that one failure is unknown.

### Memory accounting (W2 `stats()` after the stroke)

`live` 4, `liveBytes` 58,982,400 (4 × 2560 × 1440 × 4), `steadyBytes` 73,728,000 (with the display), `peakBytes` 96,665,600, `budget` 1,073,741,824, `historyBytes` 310,806. Values match the spec FR-MEM-01 table.

### Timing (observation only; comparisons deferred to F029)

One timing run per flag on the F002 build, set against the baseline run 1. Free memory was 1.5–2.7 GiB and differed between runs, so these numbers support no claim.

| Workload, flag | Frame p50 / p95 (ms) | Frames over 33 ms | Long tasks (ms) | Composite total (ms) | Stroke end (ms) |
|---|---|---|---|---|---|
| W1 baseline | 16.7 / 16.8 | 0 | 0 | — | 33.6 |
| W1 F002 `'1'` | 16.7 / 16.7 | 0 | 0 | 26.6 | 32.8 |
| W1 F002 `'full'` | 16.7 / 16.8 | 0 | 0 | 32.9 | 33.3 |
| W2 baseline | 16.7 / 16.8 | 21 | 61 | — | 67.1 |
| W2 F002 `'1'` | 16.7 / 16.7 | 0 | 0 | 71.4 | 36.3 |
| W2 F002 `'full'` | 16.7 / 16.8 | 0 | 0 | 4,381 | 41.6 |

### Narrowed G2 checklist

| Check | Status | Evidence |
|---|---|---|
| Partial rendering equals full rendering | verified | renderer property tests (all blend modes, transparency, erasing, overlaps); `engine.spec.ts` whole-canvas comparisons on three browsers |
| Dirty regions reduce compositing work | verified | table above: 0.046 % and 0.016 % of full-frame pixels |
| Preview caching is efficient | verified | renderer cache tests; 3 encodes per stroke (baseline W2: 6) |
| Memory accounting is correct | verified | `raster.test.ts` peak table per operation; W2 `stats()` |
| Allocation failures are handled | verified | `releases decoded rasters when an allocation fails part way`, `merges atomically and keeps both layers when the result cannot be allocated`, `keeps the layer when the temporary raster cannot be allocated`, `refuses to grow past the memory budget before allocating`, `fails the n-th allocation with the memory message and changes nothing` |
| Cleanup after successful, failed and cancelled operations | verified | `releases a superseded open synchronously and never commits it`, `keeps the previous document when an open fails`, `cancelPendingOpen keeps the current document…`, `a failed renderer rollback still releases the candidate…`, `dispose is final, idempotent and silent afterwards`, `an open that is decoding when the engine is disposed resolves as disposed`; `engine.spec.ts` `25 new canvases in a row…` |
| No leaks detected by the tests | verified | `adding, duplicating and removing keep the raster count exact`; the failure-path tests assert the live raster count after each path |
| NFR-PERF-02 (W3), NFR-PERF-03/04 timing, W4 heap, W5 capacity | deferred to F029 | — |

## Acceptance criteria evidence

Statuses: **verified**, **deferred** (moved to F029 by the user), **known issue** (recorded, not passed). Unit tests are Vitest in `frontend/src`; E2E names are in `frontend/tests`.

| AC | Status | Evidence |
|---|---|---|
| AC-01 | verified | Final verification below: build, Vitest, lint, format, Rust in CI, full Playwright suite on three browsers with no assertion changes to existing specs. The Firefox "Saving…" item is a known unresolved intermittent test issue (AC-45) |
| AC-02 | verified | `rejects non-finite opacity, wrong types, unknown blends and ids without change`, `clamps opacity`, `rejects invalid documents` |
| AC-03 | verified | `refuses editing with no document and ignores harmless calls`; the empty column of the lifecycle table |
| AC-04 | verified | `trims titles, rejects empty titles, sets and removes cloudId`; E2E `renaming the open project in the library updates the tab and the next save` |
| AC-05 | verified | every engine test runs with `checkInvariants: true`; `reports every breach` |
| AC-06 | verified | `DrawingEngine lifecycle table`: 66 cells plus `open from each state` |
| AC-07 | verified | `releases a superseded open synchronously and never commits it`, `ignores a superseded open whose decode rejects late`, `a superseded open request never commits its engine open`; E2E `rapid switching between three projects…`, `rapid tab switching opens only the last project` |
| AC-08 | verified | `keeps the previous document when an open fails`, `releases decoded rasters when an allocation fails part way`, `a failed renderer attach with a working rollback shows the old document again`, `a failed renderer rollback still releases the candidate and keeps the document` |
| AC-09 | verified | `merges atomically and keeps both layers when the result cannot be allocated`, `keeps the layer and the history entry when decoding the snapshot fails`, `keeps the layer when the temporary raster cannot be allocated` |
| AC-10 | verified | `dispose is final, idempotent and silent afterwards`, `an open that is decoding when the engine is disposed resolves as disposed`, `a restore overtaken by dispose changes nothing`, renderer `cancels the frame and ignores later invalidations`; disposed column of the table |
| AC-11 | verified | `refuses structural edits during a stroke but allows property edits`, `property edits during a stroke keep the stroke on its layer`, `refuses structural edits while opening…` |
| AC-12 | verified | `reports document and session changes on separate channels`, `a stroke with pixels records one history entry and one document change`, `a stroke wholly outside records no history and no document change`; E2E `selecting a layer updates the panel immediately and keeps the document saved` |
| AC-13 | verified | `counts live rasters and bytes…`, `release is idempotent…`, `fails the n-th allocation…`, `treats a failed probe as an allocation failure…`, `adding, duplicating and removing keep the raster count exact` |
| AC-14 | verified | `matches the peak table for every operation`, `includes live temporary and in-flight rasters` |
| AC-15 | verified | `refuses to grow past the memory budget before allocating`; E2E `resize beyond the budget is refused before any change` |
| AC-16 | verified | `refuses an over-budget open unless the user accepted it`, `asks every time an existing project is over budget, and opens it when accepted`; E2E `over-budget import asks every time and cancel changes nothing` |
| AC-17 | verified | E2E `a failed open writes only the pre-switch save of the current document`, `over-budget import asks every time…` (IndexedDB compared) |
| AC-18 | verified | `stats()` fields in the W2 counting result (T15) and engine tests |
| AC-19 | verified | `composites visible layers bottom to top with opacity and blend`, `skips hidden and zero-opacity layers`, `fills opaque backgrounds and only clears for transparent` |
| AC-20 | verified | E2E `normal compositing matches the reference within 2 levels` on three browsers |
| AC-21 | verified | `equal a full composite for random edits, blends, opacity and erasing`; E2E `partial frames equal a full redraw on a … background` on three browsers |
| AC-22 | verified | `clips fractional rectangles outward…`, `schedules nothing for empty or outside rectangles…`, `schedules only one frame at a time`, `merges invalidations before a frame into one rectangle` |
| AC-23 | verified | `leaves the context state as it found it`, `stamping leaves context state unchanged` |
| AC-24 | verified | `cancels the frame and drops the previous pending rectangle`, `resizes the display only when the size changes and renders at once` |
| AC-25 | verified | `are reused until the layer version changes`, `reuse the document preview…`, `are removed by evict, attach and dispose`, `never hold more than two widths…`, `are not encoded again until the stroke ends`; 3 encodes per stroke (T15) |
| AC-26 | verified | geometry tests (`maps zoomed and panned boxes`, `returns null for zero, negative or non-finite boxes`); E2E `device scale factor 2 maps the pointer…`, `zooming during a stroke…` |
| AC-27 | verified | `clips a footprint from outside that overlaps the edge…`, `footprint overlapping the edge from outside paints inside`; Cargo edge tests (CI); E2E `a footprint overlapping the edge paints only inside` |
| AC-28 | verified | `returns null when the module is missing…`, `compute failure paints the segment once with Canvas 2D`, `commit failure aborts the stroke…`, `commit failure with a failed restore marks integrity suspect…`, `drawing continues on Canvas 2D after a fallback`; stack fault tests |
| AC-29 | verified | stack `a wide default-brush dab shows the brush grain inside it` in dispatched CI runs (T13 and final verification) |
| AC-30 | verified | E2E `a stroke changes only the layer active at its start`; `property edits during a stroke keep the stroke on its layer` |
| AC-31 | verified | E2E `artwork survives theme, inspector, drawer, focus mode, dialogs and window resizing` |
| AC-32 | verified | `info returns plain objects without rasters`; `vue-tsc` |
| AC-33 | verified | save-queue, autosave and open-request tests; E2E `an older save finishing after a newer one…`, `a stale save never marks the document saved`, `renaming the open project while a save is in flight…`, `autosave due during a stroke waits…` |
| AC-34 | verified | E2E `engine start failure shows a message and keeps the library usable`; `shows the missing-engine message instead of failing with a type error` |
| AC-35 | verified | `opens the baseline fixture with its ids…`, `saves the fixture unchanged…`; E2E `the baseline fixture project looks the same…`; `compat.spec.ts` against the baseline build (T14) |
| AC-36 | verified (narrowed) / deferred | NFR-PERF-01 on W1 and W2 and NFR-PERF-05 verified (T15); instrumentation tests `write no performance entries when instrumentation is off`, `measure each frame when on and clear their entries after 2000`. NFR-PERF-02…04 and W3 deferred to F029 |
| AC-37 | verified / deferred | cleanup and raster counts verified (T15 checklist); budget injected; `keeps the provisional ceiling at 1 GiB`, `lowers the budget to a quarter of device memory…`, `low device memory still allows default canvases`. Calibration and W4 heap check deferred to F029 |
| AC-38 | verified | E2E `drawing and export work offline without a backend`; `foundation` |
| AC-39 | verified | `visual` spec on Chromium in every run with no baseline change; `studio` and `recovery` accessibility and layout-shift checks |
| AC-40 | verified | T17 below: diagram sources updated and SVGs re-rendered |
| AC-41 | verified | final verification below: clean export of the tree, branch CI and the dispatched stack job on the final commit |
| AC-42 | verified | `ignores a superseded open whose decode rejects late`, `an open whose decode rejects after dispose resolves as disposed`, `a restore overtaken by an open changes nothing`, `a brush abort overtaken by an open reports nothing` |
| AC-43 | verified | open-request tests; E2E `choosing the open project while another one loads keeps it…`, `rapid switching between three projects…` |
| AC-44 | verified | `commit failure with a failed restore marks integrity suspect and never says the stroke was undone`, `pauses writes while the document integrity is suspect`; stack `writes stay paused while integrity is suspect`, `a failed brush write is undone when the restore succeeds` |
| AC-45 | verified, with one known issue | T16 classification: one pre-existing failure, one test defect fixed, one known unresolved intermittent test issue; no F002 regression |


## Final verification

### Local (2026-12-22, code at `068c2a0`)

| Check | Result |
|---|---|
| `npm run build` (vue-tsc and Vite) | pass, bundle `index-Bb12Ssiv.js` |
| `npm test` (Vitest) | 17 files, 298 tests passed |
| `npm run lint`, `npm run format:check` | pass |
| Full Playwright suite, Chromium, Firefox and WebKit, 2 workers, against the served final build on port 4174 (served and built bundles checked to match) | **206 passed**, 0 failed, 3.8 min; free memory 2.5 GiB at the start |
| Visual spec (Chromium) | passed in that run; no baseline file changed |
| Clean environment: `git archive HEAD` into an empty folder, then `npm ci`, build, test, lint and format there | all pass (298 tests) |
| Rust `cargo test` and the WASM build | not run locally (the native MSVC linker fails on this machine); covered by CI below |

The Firefox "Saving…" issue did not occur in this run.

### CI on the final code (`e7d8e17`, branch `feat/002-document-raster-engine`)

| Run | Event | Jobs |
|---|---|---|
| 50956366300 | push | frontend, e2e (Chromium, 74 passed), rust (`cargo test` 5 passed; `wasm-pack build --release`), backend (`mvn -B clean verify`): all success; stack skipped (runs only on `main` or dispatch) |
| 50956386521 | workflow_dispatch | frontend, e2e, rust, backend and **stack**: all success. The stack job built the images from branch source (the frontend image compiles the Rust brush to WASM), started the compose stack and ran `tests/stack` on Chromium: **4 passed** (smoke, brush grain through the Rust brush, writes paused while integrity is suspect, failed write undone) |

Earlier runs: 50951981639 (push, `7caef47`) and 50952001457 (dispatch, `7caef47`, stack 4 passed), both successful.

### Gate summary

| Gate | Status |
|---|---|
| G1 | removed by the user on 2026-12-22; 1 GiB approved as the provisional ceiling |
| G2 (narrowed) | verified (T15) |
| Deferred to F029 | W3, W4, W5, `B_max` calibration, device capacity, timing comparisons (NFR-PERF-02…04): no result, not passed |
| Known unresolved intermittent test issue | Firefox `controls` "Saving…" (T16), not seen again in matched runs, 80 repetitions or the final run |
| G3 (merge) | waiting for the user's approval; not merged |
