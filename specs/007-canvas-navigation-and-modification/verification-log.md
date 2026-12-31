# F007 — Canvas Navigation and Modification: Verification Log

Every result names the code it was run on. A check that did not run is listed as not run, never as passed.

## Environment

Windows 11 Home, 12th Gen Intel Core i7-1260P, 16 GB RAM, Node 22, Playwright 1.66.0 with at most two workers. Between 0.8 and 2.7 GB of memory was free during the work, because other applications were open.

The Rust tests and the WASM build run in Docker (`rust:1-bookworm`), because this machine has no MSVC libraries to link with.

## Authorization

G1 and G2 were given on 2026-12-30. G2 covers the implementation and local commits on `feat/f007-canvas-navigation-modification`. Pushing the implementation, a pull request and merging are excluded until G4 and G5.

## T01 — Baseline (2026-12-30, application code of `0ca9fff`, the same as `main`)

The branch was clean and one commit ahead of `main`. That commit adds only the documents of this feature.

| Check | Result |
|---|---|
| Type check, build, ESLint, Prettier | pass |
| `npm test` | 830 passed in 54 files |
| Full Playwright suite, Chromium, Firefox and WebKit | 1,202 passed, 2 skipped, **1 failed**, 32.4 min |

The two skipped tests are the opt-in `compat` and `earlier-builds` specs.

**The failure** is `workspace-closing.spec.ts` "a changed project is never overwritten by closing" in Firefox: after *Save as a copy*, the tab of the document was still there after 5 s. It failed on unchanged code. The same test then passed 26 times on the same build, 10 of them while unit tests ran beside it. So it failed once in 27 runs. The cause is not proven. Unit tests, type checks and formatting had run beside the suite, which makes load the likely one. The test was not changed.

### Tests that may change (spec §11.2)

Every entry was found in the code as described. One test is missing from the list:

| Test | Why it has to change | What changes |
|---|---|---|
| `session/documents/__tests__/workspace.test.ts` "keeps view, title and unsaved state of each document" | It compares the complete view of a new document. The approved view also has `rotation`, `mirrorX` and `mirrorY` | The three start values are added to the expected value. The comparison stays exact |

### Navigation and resizing of the build before this feature

Five runs in each browser, one worker, nothing else running that was started for this work. Raw results are in `perf/baseline/`. The columns give the median, the coefficient of variation and the tolerance *N*, which is the larger of 10 % and twice that variation.

The quiet start works: during V1 and V2, 0 composited pixels, 0 encodes, 0 pixel reads and 0 writes were counted on W1, W2 and WA in all three browsers.

**Interval between frames, in ms** (V1 pans, V2 zooms with the wheel, 300 events each):

| Workload | Browser | Runs | Median | p95 | Frames over 33.4 ms |
|---|---|---|---|---|---|
| W1-V1 | chromium | 5 | 16.7 (0 %, *N* 10 %) | 16.8 (0.3 %, *N* 10 %) | 0 |
| W1-V1 | firefox | 5 | 11.1 (0 %, *N* 10 %) | 11.1 (0 %, *N* 10 %) | 0 |
| W1-V1 | webkit | 5 | 21 (5.5 %, *N* 11.1 %) | 28 (7.6 %, *N* 15.2 %) | 2 |
| W1-V2 | chromium | 5 | 16.7 (0 %, *N* 10 %) | 16.8 (0.3 %, *N* 10 %) | 0 |
| W1-V2 | firefox | 5 | 11.1 (0 %, *N* 10 %) | 11.1 (0 %, *N* 10 %) | 0 |
| W1-V2 | webkit | 5 | 16 (2.8 %, *N* 10 %) | 17 (155 %, *N* 310 %) | 0 |
| W2-V1 | chromium | 5 | 16.7 (0 %, *N* 10 %) | 16.8 (0.3 %, *N* 10 %) | 0 |
| W2-V1 | firefox | 5 | 11.1 (0 %, *N* 10 %) | 11.1 (0 %, *N* 10 %) | 0 |
| W2-V1 | webkit | 5 | 21 (11.6 %, *N* 23.3 %) | 30 (19.8 %, *N* 39.5 %) | 5 |
| W2-V2 | chromium | 5 | 16.7 (0 %, *N* 10 %) | 16.7 (0 %, *N* 10 %) | 0 |
| W2-V2 | firefox | 5 | 11.1 (0 %, *N* 10 %) | 11.1 (0 %, *N* 10 %) | 0 |
| W2-V2 | webkit | 5 | 16 (2.8 %, *N* 10 %) | 18 (13.4 %, *N* 26.8 %) | 0 |
| WA-V1 | chromium | 5 | 16.7 (0 %, *N* 10 %) | 16.7 (0.3 %, *N* 10 %) | 0 |
| WA-V1 | firefox | 5 | 11.1 (0 %, *N* 10 %) | 11.1 (0 %, *N* 10 %) | 0 |
| WA-V1 | webkit | 5 | 16 (8.3 %, *N* 16.6 %) | 18 (25 %, *N* 50.1 %) | 0 |
| WA-V2 | chromium | 5 | 16.7 (0 %, *N* 10 %) | 16.7 (0.3 %, *N* 10 %) | 0 |
| WA-V2 | firefox | 5 | 11.1 (0 %, *N* 10 %) | 11.1 (0 %, *N* 10 %) | 0 |
| WA-V2 | webkit | 5 | 17 (19.7 %, *N* 39.4 %) | 26 (28 %, *N* 56 %) | 0 |

**From pressing the button to the first frame with the result, in ms** (B1 is *Resize copy*, encode is the save that follows):

| Workload | Browser | Runs | Operation | Longest gap | Encode |
|---|---|---|---|---|---|
| W1-B1-1024x640 | chromium | 5 | 33.2 (2.6 %, *N* 10 %) | 17.3 | 1.6 |
| W1-B1-1024x640 | firefox | 5 | 27 (25.7 %, *N* 51.4 %) | 22 | 1 |
| W1-B1-1024x640 | webkit | 5 | 54 (21 %, *N* 42.1 %) | 39 | 3 |
| W1-B1-1600x1000 | chromium | 5 | 33.6 (7.8 %, *N* 15.7 %) | 17.3 | 1.6 |
| W1-B1-1600x1000 | firefox | 5 | 33 (45.1 %, *N* 90.2 %) | 26 | 1 |
| W1-B1-1600x1000 | webkit | 5 | 79 (12.5 %, *N* 25 %) | 72 | 3 |
| W1-stroke-undo | chromium | 5 | 34.2 (1.8 %, *N* 10 %) | 17.1 | – |
| W1-stroke-undo | firefox | 5 | 21 (5.8 %, *N* 11.7 %) | 12 | – |
| W1-stroke-undo | webkit | 5 | 38 (13.9 %, *N* 27.9 %) | 21 | – |
| W2-B1-2048x1152 | chromium | 5 | 49.5 (62.9 %, *N* 126 %) | 43 | 62.6 |
| W2-B1-2048x1152 | firefox | 5 | 67 (15.2 %, *N* 30.4 %) | 41 | 85 |
| W2-B1-2048x1152 | webkit | 5 | 168 (12.9 %, *N* 25.7 %) | 100 | 258 |
| W2-B1-3200x1800 | chromium | 5 | 108 (26.1 %, *N* 52.3 %) | 60.7 | 136 |
| W2-B1-3200x1800 | firefox | 5 | 145 (42.7 %, *N* 85.4 %) | 102 | 166 |
| W2-B1-3200x1800 | webkit | 5 | 293 (52.7 %, *N* 105 %) | 220 | 627 |
| W2-stroke-undo | chromium | 5 | 33.2 (9.8 %, *N* 19.7 %) | 28.2 | – |
| W2-stroke-undo | firefox | 5 | 28 (33.6 %, *N* 67.2 %) | 27 | – |
| W2-stroke-undo | webkit | 5 | 63 (30.5 %, *N* 61 %) | 34 | – |
| WA-B1-1984x2806 | chromium | 5 | 276 (25.9 %, *N* 51.9 %) | 76 | 208 |
| WA-B1-1984x2806 | firefox | 5 | 134 (4.3 %, *N* 10 %) | 73 | 234 |
| WA-B1-1984x2806 | webkit | 5 | 839 (16.4 %, *N* 32.8 %) | 389 | 986 |
| WA-B1-2896x4096 | chromium | 5 | 409 (19.1 %, *N* 38.1 %) | 126 | 342 |
| WA-B1-2896x4096 | firefox | 0, skipped | – | – | – |
| WA-B1-2896x4096 | webkit | 1 | 1154 (0 %, *N* 10 %) | 780 | 2079 |
| WA-stroke-undo | chromium | 5 | 68.1 (14.2 %, *N* 28.5 %) | 62.3 | – |
| WA-stroke-undo | firefox | 5 | 76 (25 %, *N* 50 %) | 75 | – |
| WA-stroke-undo | webkit | 5 | 132 (10.8 %, *N* 21.7 %) | 74 | – |
| WG-B1-4096x4096 | chromium | 5 | 284 (9 %, *N* 17.9 %) | 128 | 368 |
| WG-B1-4096x4096 | firefox | 0, skipped | – | – | – |
| WG-B1-4096x4096 | webkit | 2 | 616 (5.7 %, *N* 11.5 %) | 506 | 2107 |
| WM-B1-2480x3508 | chromium | 5 | 196 (27.9 %, *N* 55.8 %) | 82.3 | 193 |
| WM-B1-2480x3508 | firefox | 5 | 168 (3.4 %, *N* 10 %) | 105 | 234 |
| WM-B1-2480x3508 | webkit | 4 | 618 (32.2 %, *N* 64.5 %) | 437 | 1074 |

All target sizes of design §11.1 can be entered and none is refused.

**Skipped by the memory guard**, which asks for four times the estimated size of the documents as free memory. Between 0.7 and 2.7 GB was free, and it changed from minute to minute:

- WL and WX in every run and browser. WX would need about 3.7 GiB free, WL 2.5 GiB.
- WA to 2896 × 4096 and WG in Firefox, four of five runs of the same WA resize in WebKit, three of WG and one of WM in WebKit.
- The first round missed more. Those runs were repeated later the same night, when more memory was free. The tables show the complete set.
- The WA resizes are needed for NFR-06. They are measured again together with the new build in T16.

### Rust

`cargo test` does not run natively here, because this machine has no MSVC linker. In Docker (`rust:1-bookworm`, sources mounted read-only and copied): 5 passed.

## T02 — How cut pixels are kept (checkpoint C1, 2026-12-31)

`tests/perf/cut-pixels.spec.ts`, five runs for each browser, headless, and for Chromium also with a window. One worker, nothing else running that was started for this work. Raw results are in `perf/cut-pixels/`. The application was not changed.

**Renderers the browsers report:** Chromium headless "SwiftShader", which is software; Chromium with a window "Intel Iris Xe, Direct3D11"; Firefox "Intel HD Graphics, or similar"; WebKit "Apple GPU", which cannot be true on this machine and says nothing.

### Exactness

The largest number of differing bytes after 1, 12 and 50 rounds of cutting and restoring, over all runs. All 256 opacities occurred.

| Source | Browser | Canvas copy | `ImageData` | `ImageBitmap` | PNG |
|---|---|---|---|---|---|
| Seeded colors | Chromium, headless and window | 0 | 0 | 0 | 0 |
| | Firefox | 0 | 0 | 0 | 0 |
| | WebKit | 0 | 0 | 0 | **59,599** |
| Strokes of the Canvas 2D brush | Chromium (both), Firefox | 0 | 0 | 0 | 0 |
| | WebKit | 0 | 0 | 0 | **8,205** |
| Strokes of the Rust brush (one run) | Chromium headless, Firefox | 0 | 0 | 0 | 0 |
| | WebKit | 0 | 0 | 0 | **8,205** |

PNG misses a "must" and is out.

### Time

Median of five runs in ms, with the coefficient of variation. *n* is given where the memory guard skipped runs.

| Workload | Browser | Canvas: crop / undo | `ImageData`: crop / undo | `ImageBitmap`: crop / undo | PNG: crop / undo |
|---|---|---|---|---|---|
| W1 | Chromium | 34 (2 %) / 34 (17 %) | 34 (22 %) / 34 (1 %) | 34 (1 %) / 34 (1 %) | 50 (12 %) / 33 (1 %) |
| | Chromium, window | 92 (18 %) / 66 (13 %) | 79 (26 %) / 66 (15 %) | 62 (18 %) / 77 (21 %) | 145 (27 %) / 63 (26 %) |
| | Firefox | 22 (19 %) / 32 (20 %) | 54 (17 %) / 23 (19 %) | 33 (39 %) / 33 (25 %) | 66 (19 %) / 34 (14 %) |
| | WebKit | 73 (13 %) / 83 (11 %) | 67 (4 %) / 71 (8 %) | 74 (7 %) / 78 (10 %) | 167 (9 %) / 235 (2 %) |
| W2 | Chromium | 70 (16 %) / 71 (8 %) | 83 (10 %) / 73 (4 %) | 72 (12 %) / 76 (11 %) | 167 (12 %) / 75 (18 %) |
| | Chromium, window | 194 (19 %) / 200 (15 %) | 177 (17 %) / 189 (16 %) | 169 (31 %) / 211 (22 %) | 333 (22 %) / 178 (22 %) |
| | Firefox | 89 (13 %) / 90 (18 %) | 166 (17 %) / 89 (25 %) | 157 (15 %) / 121 (16 %) | 199 (15 %) / 111 (17 %) |
| | WebKit | 194 (14 %) / 208 (7 %) | 187 (11 %) / 184 (10 %) | 186 (9 %) / 184 (8 %) | 516 (8 %) / 403 (6 %) |
| WA | Chromium | 195 (11 %) / 210 (10 %) | 226 (12 %) / 198 (10 %) | 193 (14 %) / 202 (11 %) | 425 (9 %) / 182 (10 %) |
| | Firefox, *n* = 2 | 222 (0 %) / 237 (12 %) | 411 (5 %) / 223 (15 %) | 397 (5 %) / 339 (5 %) | 399 (8 %) / 261 (15 %) |
| | WebKit, *n* = 3 | 408 (5 %) / 454 (12 %) | 395 (9 %) / 383 (11 %) | 407 (11 %) / 443 (9 %) | 1164 (18 %) / 678 (17 %) |
| WL | Chromium, *n* = 3 | 285 (10 %) / 316 (13 %) | 317 (16 %) / 302 (11 %) | 271 (15 %) / 294 (14 %) | 551 (9 %) / 262 (11 %) |
| | WebKit, *n* = 1 | 619 / 689 | 590 / 619 | 667 / 629 | 1695 / 989 |

The longest block of the page is nearly the whole operation for every candidate, and for canvas copies never longer than for PNG by more than *N*.

Skipped by the memory guard in every run: WL in Firefox and in Chromium with a window. WA with a window has one to three runs and is not in the table.

### Memory

Kept bytes equal the calculated ones for the three remaining candidates, and after each round the counted bytes are what they were before. The measured private memory of the browser processes, in MB, for a crop of W2 (median of five runs, each in a browser of its own):

| Browser | Before | Canvas: kept / released | `ImageData`: kept / released | `ImageBitmap`: kept / released |
|---|---|---|---|---|
| Chromium | 149 | 170 / 149 | 170 / 170 | 169 / 149 |
| Chromium, window | 313 to 502 | 376 / 376 | 573 / 573 | 473 / 473 |
| Firefox | 482 | 480 / 479 | 502 / 502 | 706 / 481 |
| WebKit | 1066 | 1063 / 1060 | 1077 / 1074 | 1062 / 1059 |

Over 50 rounds, growth stays bounded by the rule of NFR-07 in all 60 measurements. One run of `ImageData` in Firefox needed 200 rounds to show it. For PNG, only the first run was made for memory, because it was out already.

1,920 strips of 64 × 1 px, five runs each: all exact, none failed. They take 106 ms in Chromium, 121 ms in Firefox and 760 ms in WebKit, and between 11 and 26 KiB of process memory each. In Chromium with a window they take 4.4 s, 2.3 ms for each canvas. That is the read of one pixel by which the app finds canvases without memory. One change needs at most four strips for each painted layer, so 16 canvases for 4 layers.

### What the first attempt found

With a window, on the real graphics card, Chromium did not give back released canvases that had never been read. The private memory grew by about 118 MB for each round, up to 6.7 GB before it fell. The comparison made its canvases without the check of one pixel that `raster-factory.ts` does for every canvas. With this check, memory stays bounded. So:

- the comparison now makes its canvases as the app does;
- strips and prepared displays must come from the raster factory, and its check must stay;
- the comparison stops by itself after a growth of 1 GiB.

In one browser shared with the other tests, `ImageData` still grew by over 1 GiB in 36 rounds and was stopped by this limit. In a browser of its own it did not. Canvas copies stayed bounded in both.

### Proof that the comparison can fail

One changed byte is reported as 1 difference. One skipped release keeps the counted bytes up, and the 50 rounds fail.

### Choice

**C1 is "go" with canvas copies (B).** PNG is out. Neither remaining candidate is at least 20 % and more than *N* better in two browsers, in the whole operation or in memory while steps are kept:

- `ImageData` is slower in Firefox (166 against 89 ms on W2) and gives memory back only when it is collected.
- `ImageBitmap` is slower in Firefox, holds 225 MB more there while a step is kept, and would put a wait into the middle of the transaction.

Canvas copies need no new code for counting or releasing.

## T03 — Mathematics of the view (2026-12-31)

`editor/viewport/view-transform.ts` with unit tests against an independent calculation. They run in Node with a stand-in for `DOMMatrix`. The browser tests of T04 use the real one.

## T04 — One matrix for canvas and pointer (checkpoint C2, 2026-12-31)

| Check | Result |
|---|---|
| Type check, build, ESLint, Prettier | pass |
| `npm test` | 879 passed in 59 files |
| `navigation`, `engine`, `studio`, `recovery`, `workspace` in Chromium, Firefox and WebKit | 228 passed |
| Dot, eyedropper, border and inspector tests with the Rust brush in three browsers | 15 passed. The status bar said "Rust / WASM" in each |
| `visual` on Chromium | 8 of the workspace pictures differ, see below |

**The tests can fail.** With the mapping shifted by one pixel on purpose, 8 of the 12 tests in `navigation.spec.ts` fail. Against the build from before this feature all 12 fail, but mostly because it has no sheet element, so that alone proves little.

**First run of the new tests:** three failed in every browser, and all three because of the tests: the helper looked for *Import project* on a page that calls it *Open file*, one test used a wrong button name, and the screenshot test also counted the red pixel in the thumbnails. The application was not changed for them.

**Pictures.** The eight workspace layouts from 360 to 1920 px differ only in the size of the canvas, by up to 6 px. *Fit* rounded the zoom to a whole percent before, for example 54 % instead of 53.6 %, which left 21 px instead of 24. FR-VIEW-02 and FR-VIEW-04 ask for the exact value. Nothing around the canvas moved. The stored pictures are updated in T16, together with those of the navigator and the status bar. Until then `visual` fails for these layouts.

**Decisions**

- The line around the canvas is a shadow of 1 px divided by the scale. Browsers round the width of an outline up to a whole pixel, which would be 6 px at 600 %.
- `workspace.test.ts` expects the three new start values of a view (reported in T01).

**C2 is passed:** drawing, eyedropper and picture use one matrix, and a dot lies under the pointer within 0.3 px in every tested view, with both brushes, in three browsers.

## T05 — Wheel, panning, keys and focus (2026-12-31)

| Check | Result |
|---|---|
| New browser tests before the change | 12 of 15 failed for the missing behaviour. The three others describe what must stay |
| Type check, build, ESLint, Prettier | pass |
| `npm test` | 882 passed in 61 files |
| `navigation`, `recovery`, `studio`, `keyboard-focus`, `engine` in three browsers | 206 passed, 1 failed in Firefox, see below |
| `navigation` in three browsers after the correction | 81 passed |
| Full suite on Chromium, for T04 and T05 | 430 passed, 8 failed: the workspace pictures explained in T04 |

T04 was committed before its full run on Chromium. This run includes it.

**The failure in Firefox was a measuring error.** The point under the pointer was off by 0.107 px, with 0.1 allowed. The helper put an element at a fractional position, and browsers round such positions to 1/60 or 1/64 px of the document. At 600 % this was measured as up to 0.050 px (Firefox) and 0.094 px (Chromium, WebKit) per direction. The helper now uses elements at whole positions, which are exact. The limit became stricter, 0.05 px as AC-06 says, and the test now includes the 200 small steps.

**Decision:** `keyTarget` has a file of its own in `domain/` instead of being exported by the composable, so its test needs no browser or session.

## T06 — Two fingers (2026-12-31)

| Check | Result |
|---|---|
| New browser tests before the change | 8 of 13 failed. Three of the eight only because browsers write a matrix with six digits, so the comparison was too strict. It now uses four decimals. The unit tests check the exact numbers, for example that a slow pinch ends where a fast one does |
| `npm test`, type check, build, ESLint, Prettier | pass, 882 tests |
| `navigation`, `recovery`, `studio` in three browsers | 141 passed. The test that starts at 3 % failed because its window was too low and gave 2.1 %. With a height of 307 px it passes in all three |
| Full suite on Chromium | 443 passed, 8 failed: the layouts explained in T04. At 1440 and 390 px the picture of the preferences now differs too, because of the new sentence |

## T09 — Rules for bounds, painted areas, cut pixels and memory (2026-12-31)

Done before T07 and T08 because it depends only on C1 and changes nothing on the screen. `npm test`: 886 passed in 62 files. Type check, ESLint and Prettier pass. Each new test file failed before its code existed. The memory values of spec §8 are tested in MiB, at the last size that fits and the first that does not.

**Decision:** `restore` of the cut pixels has no position argument. The strips know their place in the canvas from before the cut, and undo always restores that canvas.

## T07 — View controls, actual size and reset (2026-12-31)

| Check | Result |
|---|---|
| New browser tests before the change | failed for the missing controls |
| `npm test`, type check, build, ESLint, Prettier | pass, 888 tests |
| `navigation`, `controls` in three browsers | 168 passed |
| Full suite on Chromium | 449 passed, 10 failed, all of them pictures: the 8 layouts from before, and now the status bar in *several documents* and *stored project states* at 390 px |
| Looked at in both themes and at 1440, 390 and 360 px | Controls are 44 px high on small screens. Nothing scrolls sideways |

**The status bar on small screens lost its side padding of 4 px.** At 360 px the button for a turned view needed 7 px more than were free, and it would have pushed the save status aside, which FR-UX-02 forbids. The buttons bring their own space. Only this row of the pictures changed.

## T08 — Navigator, and the speed of moving the view (checkpoint C3, 2026-12-31)

| Check | Result |
|---|---|
| New browser tests before the change | failed for the missing navigator |
| `npm test`, type check, build, ESLint, Prettier | pass |
| `navigation` in three browsers | 168 passed |
| Full suite on Chromium, together with the first step of T10 | 456 passed, 11 failed: the 10 pictures from before, and *engine start failure*, see T10 |
| axe on inspector and status bar, light and dark | no violations |

**Found by the tests.** In Firefox and WebKit a view that was held beside its middle stopped short of the edge of the picture. The pointer was limited before the distance to the middle was added. Now only the middle is limited.

**The test "moving the pointer reads no layout"** allows one inverse matrix for each change of the view while the inspector is open, because the outline needs it, and none while it is closed.

**Accessibility:** the row that selects the panels is now called "Panels". Without a name, axe reported two navigation landmarks that cannot be told apart.

### Measurements

Old and new build in turns on the same day, one worker, five rounds. Median of the rounds, in ms. The old build cannot do V3 to V5.

| | Chromium: median / p95 | Firefox | WebKit |
|---|---|---|---|
| V1 pan, W1, old → new | 16.7 / 16.8 → 16.7 / 16.8 | 11.1 / 11.1 → 11.1 / 11.1 | 17 / 27 → 17 / 26 |
| V1 pan, W2 | 16.7 / 16.7 → 16.7 / 16.7 | 11.1 / 11.1 → 11.1 / 11.1 | 18 / 27 → 18 / 27 |
| V1 pan, WA | 16.7 / 16.7 → 16.7 / 16.8 | 11.1 / 11.1 → 11.1 / 11.1 | 16 / 16 → 16 / 16 |
| V2 wheel, W1 | 16.7 / 16.7 → 16.7 / 16.8 | 11.1 / 11.1 → 11.1 / 11.1 | 21 / 27 → 21 / 30, see below |
| V2 wheel, W2 | 16.7 / 16.7 → 16.7 / 16.7 | 11.1 / 11.1 → 11.1 / 11.1 | 21 / 30 → 22 / 31 |
| V2 wheel, WA | 16.7 / 16.8 → 16.7 / 16.7 | 11.1 / 11.1 → 11.1 / 11.1 | 16 / 25 → 16 / 24 |
| V3 turned and mirrored, p95 on W1 / W2 / WA | 16.8 / 16.7 / 16.8 | 22.2 / 22.2 / 22.2 | 16 / 17 / 24 |
| V4 navigator, p95 | 16.7 / 16.8 / 16.7 | 22.2 / 22.2 / 22.2 | 17 / 25 / 27 |
| V5 two fingers, p95 | 16.7 / 16.7 / 16.7 | 11.1 / 11.1 / 11.1 | 24 / 25 / 17 |

NFR-12 (p95 at most 33.4 ms) is met everywhere, also in every single round. `will-change` was not needed. NFR-04 is met; for the wheel in WebKit this needs an explanation.

**The wheel in WebKit.** The first five rounds showed 16 → 25 to 32 ms.

- *The workload was unfair.* Ten steps in and ten out do not cancel out in the old build (1.1 × 0.9), so its canvas shrank to 166 px and there was little to draw. The new build zoomed by 1 % for each step, because it follows the reported distance. Now both are fitted again after 20 steps and take the same factors.
- *On nearly the same path* W1 gave p95 26 → 30 (+15 %) and W2 28 → 31 (+11 %, *N* 13 %).
- *On exactly the same path,* five rounds: W1 27 → 30 (+11.1 %, *N* 10 %), W2 30 → 31. Five more rounds on W1: 30 → 29. All ten rounds: 28 → 29.5 (+5 %, *N* 16 %).
- *Causes that were ruled out:* the line around the canvas (left out, with a fixed width, or drawn as an area behind the canvas: no difference), `will-change` (none), our own code (0.02 → 0.04 ms for each step), the place of the pointer (none).
- Frames take 21 ms in both builds. About one in twenty takes 31 ms, and the p95 falls just on that edge. T16 measures again with the corrected path.

**Rounds that do not count.** With less than about 0.5 GB of free memory Windows starts paging, and both builds need 70 to 120 ms for each frame. This happened to WebKit in rounds 1 and 5, which were repeated. The script now waits for 1.5 GB. The guard skipped W2 or WA in Chromium and Firefox in up to two rounds of V1 and V3 to V5, so these have three or four rounds. T16 completes them.

**Counted work.** While navigating: no composited pixel, no encode, no write in V1 to V5, in three browsers (NFR-01, NFR-05).

| Stroke | Old build | New build, fitted | New build, turned by 30° | Both at exactly 100 % |
|---|---|---|---|---|
| W1 | 282,569 px, 3 encodes | 282,610 to 282,650, 3 | 282,605 or 282,606, 3 | **282,569, 3** |
| W2 | 1,381,472 px, 3 encodes | 1,381,652 to 1,381,816, 3 | 1,381,704 to 1,381,816, 3 | **1,381,472, 3** |

The fitted view differs by up to 0.03 % because *Fit* no longer rounds the zoom, so the same stroke lands a fraction of a pixel beside. In a window that shows both builds at 100 %, the work is identical in all browsers. That is what NFR-05 asks for.

The stroke workloads never worked in WebKit, with the old build either: the press came before the import had ended. They now wait for it.

**C3 is passed.**

## T10, first step — The renderer owns its canvas (2026-12-31)

`npm test`: 893 passed. The full run on Chromium above includes this step and found one real difference: *engine start failure shows a message* simulates the failure for canvases inside the viewport, but the renderer asked for its context before it put the canvas there. It now puts the canvas in first and takes it out again if it cannot draw on it. The test did not change.

`renderer.test.ts` and `engine-test-kit.ts` give the renderer a container instead of a canvas. The checks of the existing tests are the same.

## T10, second step — Preparing and exchanging the display (2026-12-31)

| Check | Result |
|---|---|
| New unit tests before the change | 8 for the exchange and 1 for handing over failed, because the functions did not exist |
| `npm test`, type check, build, ESLint, Prettier | pass, 902 tests |
| `engine` and `workspace` in three browsers | 168 passed |

**Empty frames.** A throwaway page exchanged a canvas about every 25 ms for 6 seconds while the browser recorded what it showed. Every recorded frame was searched for the color behind the canvas. The same page with deliberate gaps shows that the search finds them.

| Browser | Exchanges | Recorded frames | Empty frames | With gaps on purpose |
|---|---|---|---|---|
| Chromium | 247 | 175 | 0 | 9 of 174 |
| Firefox | 247 | 174 | 0 | 19 of 173 |
| WebKit | 195 | 176 | 0 | 18 of 174 |

This shows what browsers do, not that the app is right. The proof for the app follows in T14.

`attach` did not change. The guarantee of design §5.3 needed no larger change to the renderer: exchanging and going back only move canvases and references.

## T11 — DPI and background as steps of the history (2026-12-31)

The rename to `EditHistory` is a commit of its own; the 166 tests of the engine passed unchanged.

| Check | Result |
|---|---|
| New unit tests before the change | 20 failed because the functions did not exist |
| `npm test`, type check, build, ESLint, Prettier | pass, 924 tests |
| `studio`, `engine` on Chromium | 32 passed |
| Full suite on Chromium | 457 passed, 10 failed: only the known pictures of `visual.spec.ts` (8 layouts, *stored project states 390*, *several documents 390*), which get new baselines with T16 |

The history panel says "Last 12 steps" and names each step. The tests of strokes and undo now expect steps with a kind, as listed in spec §11.2.

Each stroke step remembers the painted area from before the stroke. Undo gives it back, and redo adds the area of the stroke, so a later crop keeps only what was painted.

## T12 — Resize and crop in the engine, checkpoint C4 (2026-12-31)

| Check | Result |
|---|---|
| New unit tests before the change | 37 of 39 failed |
| `npm test`, type check, build, ESLint, Prettier | pass, 963 tests |
| Random sequences against the reference model | 200 sequences of 40 operations: no difference in pixels, size, DPI, background, order, steps or painted areas |
| Cut pixels in real browsers, in the final order of copying | Chromium, Firefox and WebKit: 0 differing bytes after 1, 12 and 50 rounds, also with real strokes; a changed byte and a missing release are found |
| `engine`, `studio`, `workspace`, `workspace-storage` on Chromium | 80 passed |

A failure was forced at every canvas and every copy, while the prepared display was drawn, and in each of the three exchanges, for the change, its undo and its redo. Each time the document, its history, the counted bytes and the number of canvases were the ones from before, and going back made no canvas.

Faults put in on purpose, each taken out again:

| Fault | Tests that failed |
|---|---|
| A step that goes away keeps its cut pixels | 25 |
| Two strips swapped | 7 |
| No way back for the display | 3 |
| Painted area one pixel too small | 1 (random sequence) |
| Painted area stays small for an operation without a region | 1 |
| Undo forgets what was painted since | 2 |

Decisions:

- The history getter keeps the name `entries`, so `drawing-engine.documents.test.ts` stays as it is.
- Undo and redo of a bounds step are checked only for their own need. The step was accepted together with its undo.
- After undo or redo of a bounds step, a painted area is the area from before joined with what was painted since. It can be too large, never too small.
- The check does not subtract steps that the new step pushes out. It can refuse slightly too early, never too late.

Size of `drawing-engine.ts`: 1003 → 1195 lines. The order prepare → exchange → release is in `bounds-change.ts` (107 lines) and can be read there without the engine. The engine holds the check, the step and the message to listeners. So no split is needed before T14; dividing the engine by topic can be its own change later.

**C4 passed.**

## T13 — Canvas properties dialog (2026-12-31)

First step, a commit of its own: the size rules and the two fields moved to `shared/` with unchanged behaviour. `canvas` and `presets` pass unchanged in three browsers (130 passed, 2 skipped as before). They found one mistake in the new field first: *Custom* was read as a number, so *Create* was off.

| Check | Result |
|---|---|
| New browser tests before the change | 12 of 12 failed |
| `npm test`, type check, build, ESLint, Prettier | pass, 965 tests |
| `canvas-properties` in three browsers | 39 passed |
| `canvas`, `project-files`, `library`, `controls` in Firefox and WebKit | pass, after the change of `controls.spec.ts` below |
| Full suite on Chromium | 469 passed, 11 failed: the 10 known pictures, and *several documents 1440*, which shows the open studio menu with its new entry. New baselines come with T16 |
| Look of the dialog at 1280, 390 and 360 px, light and dark | At 360 px the background names overlapped. The test now checks that no button cuts its text, and the styles are corrected |

Decisions and deviations:

- `controls.spec.ts` counts the entries of the studio menu. *Canvas properties* makes 13 of 12. The test is not in the list of spec §11.2; it was reported before it was changed, and only the number changed.
- `shared/canvas-dimensions.ts` needs the largest side of a canvas from `editor/`. The codebase map said that `shared/` imports from no other area. It now allows types and limits of `editor/`, instead of a second copy of the limit.
- The pictures of the navigator and the library are JPEG when the background is opaque, so their colour may differ by 1 of 255. The canvas and the exported PNG are compared exactly.
- A minimum of 44 px for controls holds up to 720 px and on touch screens, as in the rest of the app.

## T14 — Resize dialog (2026-12-31)

| Check | Result |
|---|---|
| New unit tests before the change | Anchors, ratio, refusal texts, view and memory of a document failed; the functions did not exist |
| `npm test`, type check, build, ESLint, Prettier | pass, 975 tests |
| `canvas-bounds`, `engine`, `workspace`, `workspace-storage`, `project-files`, `project-storage`, `controls` in Firefox and WebKit | 316 tests pass, after the change of `workspace.spec.ts` below |
| Full suite on Chromium | All pass but the 11 pictures that wait for new baselines (T16) |
| Undo and redo of a cut in the browser | 0 differing bytes after 1, 12 and 50 rounds in three browsers, for opaque, translucent and transparent pixels |
| 25 exchanged canvases, with switching, reopening, library and restart | Always one canvas in the page, and drawing, eyedropper and zoom work on it |
| Stopping the app | No canvas in the page, all canvases have size 0, and later input causes no error |
| Look of the dialog at 1280, 390 and 360 px, light and dark | As designed |

The commit was built once more from the staged files alone; its bundle has the same names, which hold a hash of the content, as the one that was tested.

Changes of tests beyond the exact words of spec §11.2, each reported before it was made:

- `workspace.spec.ts` "the values of a refused resize stay in the form": resizing in place needs less memory than the earlier copy, so 1200 × 800 now fits and nothing is refused. The test asks for 1400 × 1000. What it checks is unchanged.
- `session/test-support/project-session.ts` and `app/test-support/open-studio.ts` pass the change on, as the app does. No test in them changed.

Decision: `move-through-history.ts` is at the root of the studio feature. It connects the engine, the session and the texts of the steps, and is used by the buttons and the keys.

## T15 — Crop mode (checkpoint C5, 2026-12-31)

| Check | Result |
|---|---|
| New unit tests before the change | The file with its 14 tests failed, because the module did not exist |
| `npm test`, type check, build, ESLint, Prettier | pass, 989 tests |
| Crop tests of `canvas-bounds` in three browsers | 54 passed (18 each) |
| `canvas-bounds`, `navigation`, `controls`, `studio`, `keyboard-focus` in Firefox and WebKit | 219 passed, 1 failed: *interaction states dark 390* waited more than 5 s for the home page in Firefox. Repeated 8 times: 8 passed |
| Full suite on Chromium | 503 passed, 11 failed: the pictures that wait for new baselines (T16) |
| Look at 1920, 1280, 1024, 768, 390 and 360 px, light and dark, also turned | As designed, after the hint was moved (below) |

What the browser tests and the look found, each fixed with a test that failed first:

- WebKit ignored the focus on the frame after *Crop canvas* was chosen in the menu, so arrow keys and Enter did nothing. It accepts the focus only once the page is laid out without the dialog.
- The hint covered the bottom handle of a fitted canvas on large windows. It is now one line below the canvas.
- The fields had 11 px text on phones. iOS zooms into fields with less than 16 px. They have 16 px now, and four digits still fit at 360 px in three browsers. A real iPhone was not tested.

Decisions and deviations:

- **Small frames:** spec §6.4 moves the corner handles outward when a side is shorter than 88 px. The handles of the longer sides move with them, because on a thin, long frame they would otherwise cover the middle and the frame could not be moved.
- **Typed values** change the frame while typing. A value out of range is limited at once.
- **The hint** lies over the lower edge of the viewport and not in the status bar, as design §5.8 has it. The status bar has no room for it at 360 px.
- **A newer version** replaces an open document only through the conflict dialog, so the test for this reason of FR-CRP-06 goes that way. The frame stays while another tab only stores something.
- **Fields on phones** are 30 px high with a letter of 14 px above. Both together are one label of 44 px that takes the touch.
- `controls.spec.ts` counts the entries of the studio menu: 14 now, with *Crop canvas*. The test is not in the list of spec §11.2; the change was reported, and only the number changed.
- The helper that sends touches moved from `navigation.spec.ts` to `tests/test-support/touches.ts`, because two specs use it.
- Firefox and WebKit report the mouse in whole pixels of the screen. A dragged edge can therefore be one document pixel beside the aim of the test. The test allows this for the dragged edge only, and compares the crop exactly with the frame that is shown.

**C5 passed.**
