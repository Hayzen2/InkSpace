# F007 — Canvas Navigation and Modification: Verification Log

Every result names the code it was run on. A check that did not run is listed as not run, never as passed.

## Environment

Windows 11 Home, 12th Gen Intel Core i7-1260P, 16 GB RAM, Node 22, Playwright 1.66.0 with at most two workers. Between 0.8 and 2.7 GB of memory was free during the work, because other applications were open.

The Rust tests and the WASM build run in Docker (`rust:1-bookworm`), because this machine has no MSVC libraries to link with.

## Authorization

G1 and G2 were given on 2026-12-30. G2 covers the implementation and local commits on `feat/f007-canvas-navigation-modification`. Pushing the implementation, a pull request and merging are excluded until G4 and G5.

On 2026-12-31 one performance exception was approved for C6: in Firefox, making a large canvas smaller may take longer than before. Skipping workloads was not approved, so all were measured.

G3 was accepted on 2027-01-02, with a list of final checks. G4 (push, pull request and CI) was approved for the time when these checks are complete and nothing blocks. Merging (G5) needs its own approval.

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

## T16 — Complete coverage and measurements (checkpoint C6, 2026-12-31)

### New tests

| Test | Result |
|---|---|
| `strokes, crops, resizes, property and layer changes undo in order` | Each step is compared with what the browser showed before it |
| `a layer duplicated between undo and redo loses no pixel` | |
| `outside its painted area a layer is transparent` | Seven brush tips from 1 to 300 px, at positions between pixels |
| `a canvas that would be completely outside is centred …` | Now for resize, crop, undo and redo |
| All four in three browsers | 12 passed |
| The three new specs with the Rust brush in three browsers | 318 passed. The status bar said "Rust / WASM" in all three |

Can the test of the painted area fail? With an area that was too small by 1 px on each side it still passed, because the area has a safety edge. With 3 px it failed. The source was restored afterwards.

### Every criterion has a test

Short names: `nav` = `tests/navigation.spec.ts`, `bounds` = `tests/canvas-bounds.spec.ts`, `props` = `tests/canvas-properties.spec.ts`. Unit tests are named by their file without `.test.ts`.

| Criterion | Tests |
|---|---|
| AC-01 | `view-transform`: maps to the screen and back within 0.000001 px |
| AC-02 | `nav`: elements in the sheet are where the mapping says, at pixel ratio 1, 1.5 and 2 · a colored pixel is found in the screenshot at the mapped place |
| AC-03 | `nav`: a dot is under the pointer after every kind of view change · the first press after a change uses the new view before it is painted. Both brushes |
| AC-04 | `nav`: the eyedropper reads the color under the pointer |
| AC-05 | `nav`: moving the pointer reads no layout. `drawing-engine.strokes`: takes positions from the given mapping only |
| AC-06 | `nav`: the wheel keeps the point under the pointer, also at the limits. `view-transform`: adds up 200 small zoom steps without loss |
| AC-07 | `two-finger-gesture`: a slow pinch ends where a fast one does · the point under the middle stays there · turning the fingers changes nothing |
| AC-08 | `view-transform`: zooms 10 percent for 100 px, by lines and pages, and at most by 1.25. `nav`: Ctrl and wheel zoom the canvas, not the page |
| AC-09 | `view-transform`: fits at 0, 45 and 90 degrees … · zooms in from a fit of 3 percent without a jump, and not out. `nav`: fit goes below 5 percent, and from there only zooming in works |
| AC-10 | `nav`: fit, actual size and reset |
| AC-11 | `view-transform`: turns in the shown direction in all four mirror states · 24 turns of 15 degrees and two mirrorings return the view · keeps the angle above -180 up to 180. `nav`: buttons and R turn in the shown direction · a typed angle outside the range is brought into it |
| AC-12 | `view-transform`: mirrors the screen at 30 degrees. `nav`: M and Shift+M mirror the screen at 30 degrees |
| AC-13 | `nav`: each document keeps its own view |
| AC-14 | `nav`: 200 view changes leave artwork, steps, storage and export unchanged |
| AC-15 | `nav`: resizing the window keeps the point in the middle · moving the inspector to the other side keeps strokes under the pointer |
| AC-16 | `nav`: Space, the middle button and the hand tool pan by the pointer's way · releasing Space during a pan does not end it · the middle button starts no scrolling |
| AC-17 | `nav`: the tests of *keys and focus* · buttons and R … · M and Shift+M … · Space, the middle button and view keys wait for the end of a stroke. `bounds`: Escape cancels cropping first · Crop is off for the whole canvas (Enter). `key-target`, `arrow-pan` |
| AC-18 | `nav`: *two fingers*, *panning*, a stylus ends two-finger navigation …. `bounds`: navigation works and drawing … do not · two fingers during a frame change …. `studio`: the earlier rows |
| AC-19 | `nav`: the Zoom tool zooms at the selected point |
| AC-20 | `nav`: the outline has the corners of the viewport in every view · outline and canvas change in the same frame |
| AC-21 | `nav`: selecting a point centres it, dragging moves the view, both stop at the edge · pressing inside the outline does not jump |
| AC-22 | `nav`: view changes make no preview, one stroke makes one |
| AC-23 | `nav`: arrow keys move the view · the inspector passes axe |
| AC-24 | `drawing-engine.bounds`: changes all layers, also hidden and locked ones, and keeps their properties. `bounds`: a changed size is saved, opened again and exported |
| AC-25 | `canvas-resize`: anchors all nine positions. `drawing-engine.bounds`: equals the expected picture for grown, shrunk and mixed bounds. `bounds`: every anchor keeps the artwork where it says |
| AC-26 | `canvas-resize`: growing and shrinking by the same amount cancel out. `canvas-bounds`: the reverse of the reverse is the same |
| AC-27 | `drawing-engine.bounds-failures`: leaves no trace, whichever canvas cannot be made · whichever copy fails · when a canvas lost its content; for change, undo and redo |
| AC-28 | `drawing-engine.bounds`: does nothing for unchanged bounds |
| AC-29 | `drawing-engine.bounds`: refuses invalid bounds before any work · is refused while drawing, opening and restoring |
| AC-30 | `bounds`: a changed size is saved, opened again and exported |
| AC-31 | `bounds`: the tests of *the resize dialog* · a refused resize keeps its values and works after closing a document |
| AC-32 | `bounds`: each handle crops exactly the chosen pixels in a turned and mirrored view · typing, dragging the frame and arrow keys set it · left, top, width and height can be typed at 360 px. `crop-frame`: edges stay whole, inside and at least 1 px apart |
| AC-33 | `bounds`: Crop is off for the whole canvas · Escape cancels cropping first · opening a dialog, showing another document, leaving the studio · replacing the document ends cropping |
| AC-34 | `bounds`: navigation works and drawing, eyedropper, undo and redo do not |
| AC-35 | `bounds`: says what is removed and until when it can come back · says what is added and removed · a refused crop keeps its frame |
| AC-36 | `bounds`: strokes, crops, resizes, property and layer changes undo in order. `drawing-engine.bounds`: undoes and redoes strokes, bounds and property changes in order |
| AC-37 | `drawing-engine.bounds`: a random sequence equals the reference model |
| AC-38 | `bounds`: undo and redo of a cut change no byte. `drawing-engine.bounds`: stays exact over 50 rounds. The comparison of T02 |
| AC-39 | `bounds`: a layer duplicated between undo and redo loses no pixel. `drawing-engine.bounds`: a duplicate made between undo and redo keeps all pixels |
| AC-40 | `drawing-engine.bounds`: the thirteenth step, a new step, deleting, merging and closing release cut pixels. `canvas-bounds`: keeps nothing when only growing |
| AC-41 | `drawing-engine.bounds`: the highest counted bytes are the calculated ones · the calculated bytes hold beside another document too. `memory-budget`: the rows of *memory of a change of the canvas* |
| AC-42 | `bounds`: a refused resize … works after closing a document · a refused undo says whether closing documents helps. `drawing-engine.bounds`: redo stays after a refused or failed change |
| AC-43 | `step-text`: names every kind of step. `bounds`: the history names the steps |
| AC-44 | `bounds`: the kept artwork stays in place on the screen. `view-transform`: keeps every kept pixel in place after a bounds change |
| AC-45 | `nav`: the status bar names a turned view and resets it without moving other controls |
| AC-46 | `bounds`: fits every width and passes axe (light, dark) · the resize dialog at 360 and 1280 px. `props`: works by keyboard and passes axe. `nav`: the inspector passes axe |
| AC-47, AC-48 | The measurements below |
| AC-49 | The full run below, with the test changes listed in this log |
| AC-50 | `props`: changing the DPI keeps pixels and shows the new print size · a wrong DPI is explained and Apply is off. `canvas-dimensions`: gives the print size and the error for each limit. `drawing-engine.properties`: every layer keeps its canvas, version and encoded PNG |
| AC-51 | `props`: DPI and background survive saving, reopening, duplicating and a project file · a copy saved instead of the changed project keeps DPI and background · the exported PNG holds the changed DPI |
| AC-52 | `props`: the background shows on canvas, navigator, library picture and export. `bounds`: new area shows the present background |
| AC-53 | `drawing-engine.properties`: changes DPI without a redraw, preview, encode or raster · changes the background with one redraw and one preview · does nothing for equal values, also with another letter case · is refused while drawing, opening and restoring |
| AC-54 | `drawing-engine.properties`: undo returns to a resolution outside the range of the field · title and cloud link are not touched by undo. `props`: undo and redo return both · a document with 5000 DPI keeps it … |
| AC-55 | `props`: works by keyboard and passes axe at 360 and 1280 px · Apply without a difference is off and saves nothing · a wrong DPI is explained …. `drawing-engine.properties`: one change of both values is one step |
| AC-56 | `bounds`: outside its painted area a layer is transparent, with both brushes. `document-state.painted`. `drawing-engine.bounds`: a random sequence equals the reference model, which checks the areas after every step |
| AC-57 | `drawing-engine.bounds`: growing eight layers and undoing it fits the same budget · every accepted random change can be undone at once |
| AC-58 | `drawing-engine.bounds`: a copy with pixels in the added area makes undo need more |
| AC-59 | `drawing-engine.bounds-failures`: goes back from every exchange without a new canvas · a listener that throws leaves a complete change and tells the others |
| AC-60 | `drawing-engine.bounds-failures`: work that is due sees only whole documents. `bounds`: a change during a running save is stored completely by the next one |
| AC-61 | `nav`: the tests of *with touch drawing ignored* |
| AC-62 | `two-finger-gesture`: fingers that start 0, 1 and 23 px apart … · from 3 percent … · 10,000 random gestures …. `nav`: a third finger is ignored · a cancelled finger and lost capture end the gesture · resizing the window ends the gesture · a pinch from a fitted 3 percent keeps to 5 …. `bounds`: two fingers during a frame change … |
| AC-63 | `nav`: Space and Enter press a focused button · Space held on a button … · arrow keys pan with the focus on the canvas, and stay with sliders … · the canvas can be reached with Tab and shows its focus |
| AC-64 | `crop-frame`: every point around a frame has one target · with the lock, corners keep … · the locked ratio does not drift over 100 changes. `bounds`: a frame of 1 px can be moved and enlarged with a finger |
| AC-65 | `bounds`: a canvas that would be completely outside is centred with the same zoom and angle, for resize, crop, undo and redo. `view-transform`: sees whether any part of a turned canvas is visible |
| AC-66 | `bounds`: the studio works after 1 and 25 exchanged canvases · stopping the app leaves no canvas and nothing that reacts. `renderer.display`: after 25 exchanges one canvas is left … |
| AC-67 | `tests/perf/canvas-bounds-memory.spec.ts`; results below |
| AC-68 | `memory-refusal`. `bounds`: a refused undo says whether closing documents helps |
| AC-69 | `memory-budget`: growing 8 layers from 2048 to 4096 needs 720 … · an area widened after growing counts at the next check · layers marked as a whole …. `drawing-engine.bounds`: a brush that fails while writing marks the whole layer until its pixels are back |

### Counted work (NFR-01, NFR-05, NFR-13)

Three browsers, exact:

| Action | Composited pixels | Encodes | Writes |
|---|---|---|---|
| V1 to V5 on W1, W2, WA | 0 | 0 | 0 |
| DPI, its undo and redo on W1, W2, WA | 0 | 0 | 0 |
| Background, its undo and redo on W1, W2, WA | One full redraw (layers × pixels) | 1, the picture of the navigator | 0 |

### Memory over 50 rounds of crop and undo (NFR-07, AC-67)

2560 × 1440 with 4 layers, cropped to 2048 × 1152. Measured with the final build. Raw results: `perf/rounds-final`.

| | Chromium | Firefox | WebKit |
|---|---|---|---|
| Counted bytes after opening | 74.22 MiB | 74.22 MiB | 74.22 MiB |
| After each crop, always the same value | 64.09 MiB | 64.09 MiB | 64.09 MiB |
| Highest, measured = calculated | 134.41 MiB | 134.41 MiB | 134.41 MiB |
| Memory of the browser processes, median of rounds 11–20 → last 10 | 197 → 193 MiB | 491 → 465 MiB | 1117 → 1116 MiB |
| Verdict | pass | pass | pass |

An earlier run in Firefox, before the optimizations, needed 200 rounds to judge. Its process memory rose and fell between 462 and 1,457 MiB, and was at 462 MiB after about 120 rounds. So nothing was lost there either; Firefox gives the memory of released canvases back late.

### Pictures

58 pictures are compared; 26 changed on Windows. Each was looked at beside the old one. All sizes are the same.

| Pictures | What changed |
|---|---|
| `workspace` at 360, 390, 430, 768, 1024, 1280, 1440, 1920; `1440-brushes`, `1440-colors`, `1440-layers`, `390-brushes`, `390-layers` | *Fit* no longer rounds the zoom, so the canvas has exactly 24 px around it. View controls below the navigator |
| `1440-menu`, `390-menu`, `1440-documents-menu`, `390-documents-menu` | *Crop canvas* and *Canvas properties* |
| `1440-export` | The canvas behind the dialog |
| `1440-preferences`, `390-preferences` | "Two fingers still zoom and move the canvas." |
| `390-close-unsaved`, `390-colors`, `390-documents`, `390-export`, `390-leave-unsaved`, `390-save-conflict` | The status bar lost 4 px at each side, to make room for the state of the view |

`1440-preferences` now also shows the footer of the library behind the dialog. This is not a change of this feature: the build before it shows the same footer. The stored picture was older, and the test accepts so small a difference.

23 of these pictures changed on Linux, where text looks different: not `390-close-unsaved`, `390-export` and `390-leave-unsaved`, whose change stays inside the tolerance there. They were made in the image that `ci.yml` names, from a clean copy with `npm ci` and a new build. Each was looked at.

### Speed

Old and new build in turns, one worker. The raw results are in `perf/final-before`, `final-after` and `final-pairs`. The first five rounds were noisy, because other programs left little memory. Every result there that was worse than the rule allows, or in doubt, was measured again in alternating pairs. *N* is the noise limit of the reference (NFR-04).

**Moving the view** (NFR-04, NFR-12): **met.**

| | Chromium | Firefox | WebKit |
|---|---|---|---|
| V1 and V2, median and p95, old → new | 16.7 and 16.8 → the same, W1, W2, WA | 11.1 and 11.1 → the same; 8 pairs on W1 and W2 | 8 pairs on W1 and W2. Largest change: wheel on W1, p95 25.5 → 30 ms (+18 %, *N* 49 %). Wheel on W2: 32.5 → 27.5 |
| V3, V4 and V5, highest median p95 (limit 33.4) | 16.8 | 22.2 | 29 |

- *Noisy rounds of Firefox and WebKit:* the navigator on W2 had a p95 of 44 ms in Firefox, and two fingers on W2 had 34 ms in WebKit. So V1 to V5 were repeated five times in both, on W1, W2 and WA, with enough free memory. The table shows these.
- *Single rounds:* Firefox never needed more than 22.2 ms. WebKit had one round of 145 ms (two fingers, W1), while the other four had 25 to 29.

**Changing the canvas size** (NFR-06): *Resize copy* of the old build against the resize in place, from the button to the frame after the new size is shown. The final build was measured again completely, after two optimizations (below), in five pairs for each workload and browser. Each pair ran back to back, the order changed from pair to pair, one worker, nothing beside it. The runs of WX had to wait for free memory until 2027-01-02, so one WebKit run of this build lies some hours before its partner. Raw results: `perf/size-pairs`. *Scatter* is the coefficient of variation. WL and WX are information (spec §7) and judge nothing. Undo and redo are times the change; the limit is 2.

| Workload | Browser | Old → new, median | Difference | *N* | Scatter old / new | Verdict | Undo / redo |
|---|---|---|---|---|---|---|---|
| W1 → 1024 × 640 | Chromium | 34 → 34 ms | +0 ms, +0 % | 10 % | 2 / 2 % | met | 0.66 / 0.98 |
| W1 → 1024 × 640 | Firefox | 23 → 22 ms | -1 ms, -4 % | 37 % | 19 / 2 % | met | 1.00 / 1.00 |
| W1 → 1024 × 640 | WebKit | 42 → 44 ms | +2 ms, +5 % | 21 % | 10 / 15 % | met | 1.14 / 0.91 |
| W1 → 1600 × 1000 | Chromium | 33 → 33 ms | +1 ms, +2 % | 10 % | 2 / 1 % | met | 1.00 / 1.00 |
| W1 → 1600 × 1000 | Firefox | 23 → 23 ms | 0 ms, 0 % | 42 % | 21 / 21 % | met | 0.96 / 0.96 |
| W1 → 1600 × 1000 | WebKit | 66 → 63 ms | -3 ms, -5 % | 10 % | 1 / 1 % | met | 0.78 / 0.89 |
| W2 → 2048 × 1152 | Chromium | 46 → 56 ms | +10 ms, +21 % | 33 % | 17 / 3 % | met | 1.18 / 0.90 |
| W2 → 2048 × 1152 | Firefox | 56 → 67 ms | +11 ms, +20 % | 10 % | 2 / 1 % | **over** | 0.94 / 0.82 |
| W2 → 2048 × 1152 | WebKit | 145 → 126 ms | -19 ms, -13 % | 15 % | 8 / 9 % | met | 1.70 / 1.12 |
| W2 → 3200 × 1800 | Chromium | 88 → 96 ms | +8 ms, +9 % | 10 % | 1 / 3 % | met | 0.65 / 0.95 |
| W2 → 3200 × 1800 | Firefox | 100 → 89 ms | -11 ms, -11 % | 10 % | 1 / 7 % | met | 0.72 / 1.00 |
| W2 → 3200 × 1800 | WebKit | 268 → 262 ms | -6 ms, -2 % | 10 % | 2 / 1 % | met | 0.59 / 1.21 |
| WA → 1984 × 2806 | Chromium | 201 → 138 ms | -63 ms, -32 % | 32 % | 16 / 6 % | met | 1.24 / 1.03 |
| WA → 1984 × 2806 | Firefox | 122 → 166 ms | +44 ms, +36 % | 10 % | 1 / 5 % | **over** | 1.07 / 0.87 |
| WA → 1984 × 2806 | WebKit | 607 → 301 ms | -306 ms, -50 % | 10 % | 3 / 2 % | met | 1.84 / 1.04 |
| WA → 2896 × 4096 | Chromium | 337 → 211 ms | -126 ms, -37 % | 10 % | 2 / 2 % | met | 0.74 / 1.00 |
| WA → 2896 × 4096 | Firefox | 234 → 211 ms | -23 ms, -10 % | 10 % | 4 / 3 % | met | 0.74 / 1.00 |
| WA → 2896 × 4096 | WebKit | 818 → 601 ms | -217 ms, -27 % | 14 % | 7 / 3 % | met | 0.52 / 1.30 |
| WM → 2480 × 3508 | Chromium | 200 → 160 ms | -39 ms, -20 % | 16 % | 8 / 3 % | met | 0.93 / 0.99 |
| WM → 2480 × 3508 | Firefox | 166 → 188 ms | +22 ms, +13 % | 10 % | 3 / 4 % | **over** | 0.75 / 0.83 |
| WM → 2480 × 3508 | WebKit | 448 → 434 ms | -14 ms, -3 % | 10 % | 1 / 7 % | met | 1.08 / 1.00 |
| WG → 4096 × 4096 | Chromium | 271 → 215 ms | -56 ms, -21 % | 15 % | 8 / 3 % | met | 0.54 / 0.96 |
| WG → 4096 × 4096 | Firefox | 245 → 223 ms | -22 ms, -9 % | 10 % | 0 / 7 % | met | 0.48 / 0.95 |
| WG → 4096 × 4096 | WebKit | 584 → 584 ms | 0 ms, 0 % | 10 % | 5 / 5 % | met | 0.47 / 1.09 |
| WL → 3276 × 3276 | Chromium | 236 → 217 ms | -18 ms, -8 % | 10 % | 5 / 5 % | met | 1.21 / 0.97 |
| WL → 3276 × 3276 | Firefox | 179 → 233 ms | +54 ms, +30 % | 16 % | 8 / 4 % | **over** | 1.06 / 0.95 |
| WL → 3276 × 3276 | WebKit | 1041 → 455 ms | -586 ms, -56 % | 10 % | 3 / 2 % | met | 1.82 / 1.01 |
| WX → 3276 × 3276 | Chromium | 431 → 309 ms | -122 ms, -28 % | 66 % | 33 / 6 % | met | 1.24 / 1.00 |
| WX → 3276 × 3276 | Firefox | 288 → 389 ms | +101 ms, +35 % | 10 % | 3 / 5 % | **over** | 1.04 / 0.94 |
| WX → 3276 × 3276 | WebKit | 1936 → 718 ms | -1218 ms, -63 % | 11 % | 5 / 1 % | met | 1.97 / 0.98 |

- **Undo and redo:** met everywhere.
- **The change:** met in Chromium and WebKit. **Over the limit in Firefox when a large canvas shrinks:** W2, WA and WM, by 11, 44 and 22 ms. This is the exception that was approved on 2026-12-31. WL and WX would be over it too, by 54 and 101 ms (+30 and +35 %), but they are information. Growing is faster than before in Firefox as well.
- **Chromium, W2 → 2048 × 1152** passes, but partly because the old build scatters. So 15 more pairs were taken. All 20 together: 45 → 54 ms, +20 %, *N* 26 %: met. About half of the difference comes from the way of measuring: the button is pressed inside a frame. This build shows the new size in the same frame, but the measurement starts to look in the next one. With the same end for both builds (trial, 8 rounds), it is 43 → 47 ms. The way of measuring was not changed, so that all numbers stay comparable.
- **Single values are not p95:** each run gives one time. The highest of the five runs is in the raw results; frame times while moving the view have a p95, above.

*Cause in Firefox,* from a profile that timed each canvas call (five layers, 1754 × 2480 → 1403 × 1984, medians of 6 rounds):

| | Old build | This build, before the optimizations |
|---|---|---|
| Making and filling the new layers and the display | 72 ms | 67 ms |
| Keeping the cut pixels for undo | – | 23 ms |
| Releasing the old canvases at once | – | 12 ms |
| The whole operation | 95 ms | 123 ms |

*Optimizations,* each with a test that failed first. Neither changes the result, the memory rules or the order of the steps (design §5.3):

1. Only the painted part of a layer is copied, and an empty layer not at all. The whole operation above: 123 → 106 ms.
2. When the new canvas lies inside the old one, its picture is copied from the screen instead of drawing all layers again. WebKit gains the most: WA 407 → 301 ms.

*Tried and dropped:* using the picture on the screen also when the canvas grows, and drawing only the added strips. WebKit reads the whole source for each partial copy, so WG took 709 instead of 566 ms.

*What remains* is keeping the cut pixels and releasing the old canvases, which the old build did not do. It could not undo a resize, and it left the first document open. Leaving either out would break FR-HIS-04 or FR-MEM-08.

### Memory of each change

Five runs for each workload, browser and build, apart from the runs for speed. Canvas bytes are counted in the page, from all canvases that exist, without asking the app. **Before / highest / after** the change in MiB. They are the same in every run and every browser, and equal the formula of spec §8.2. For the browsers: **peak / retained** private memory of all their processes in MiB, read about every 20 ms; medians. Raw results: `perf/size-memory`.

| Workload | Counted, old build | Counted, this build | Chromium, old · new | Firefox, old · new | WebKit, old · new |
|---|---|---|---|---|---|
| W1 → 1024 × 640 | 12 / 14 / 13 | 12 / 17 / 9 | 124 / 124 · 126 / 123 | 551 / 529 · 543 / 525 | 1099 / 1093 · 1101 / 1098 |
| W1 → 1600 × 1000 | 12 / 20 / 20 | 12 / 24 / 16 | 131 / 131 · 129 / 129 | 549 / 528 · 545 / 526 | 1097 / 1094 · 1098 / 1092 |
| W2 → 2048 × 1152 | 74 / 110 / 105 | 74 / 134 / 64 | 273 / 272 · 289 / 233 | 532 / 525 · 531 / 520 | 1133 / 1117 · 1133 / 1117 |
| W2 → 3200 × 1800 | 74 / 170 / 170 | 74 / 184 / 114 | 336 / 294 · 355 / 242 | 535 / 530 · 530 / 513 | 1145 / 1115 · 1142 / 1117 |
| WA → 1984 × 2806 | 203 / 309 / 297 | 203 / 378 / 179 | 440 / 430 · 509 / 310 | 534 / 527 · 537 / 526 | 1252 / 1163 · 1200 / 1159 |
| WA → 2896 × 4096 | 203 / 441 / 441 | 203 / 475 / 275 | 573 / 570 · 606 / 406 | 538 / 522 · 538 / 525 | 1278 / 1160 · 1212 / 1139 |
| WM → 2480 × 3508 | 170 / 303 / 303 | 170 / 365 / 199 | 428 / 427 · 495 / 329 | 542 / 528 · 537 / 524 | 1216 / 1177 · 1177 / 1140 |
| WG → 4096 × 4096 | 84 / 388 / 388 | 84 / 404 / 324 | 515 / 515 · 529 / 449 | 537 / 527 · 529 / 516 | 1194 / 1122 · 1189 / 1120 |
| WL → 3276 × 3276 | 324 / 488 / 465 | 324 / 598 / 278 | 623 / 598 · 733 / 411 | 534 / 523 · 534 / 516 | 1267 / 1218 · 1226 / 1091 |
| WX → 3276 × 3276 | 516 / 802 / 779 | 516 / 982 / 470 | 951 / 924 · 1133 / 616 | 515 / 499 · 521 / 492 | 1446 / 1213 · 1219 / 1081 |

- For a moment this build needs more than the old one, because of the cut pixels: up to 179 MiB for WX.
- Afterwards it keeps less everywhere: the old build left the first document open beside the copy.
- Firefox and WebKit keep a pool of memory of their own, so their processes hardly change.

### The memory guard

The guard was never loosened. It asks for twice the needed memory to be free, up to 3.7 GiB for WX. In the first days most runs of the large workloads were skipped. They were repeated whenever enough memory was free, the last ones on 2027-01-02. **Nothing is missing any more.** The skipped records of the first attempts are still in `perf/final-before` and `final-after`.

### Full suites

With the final build, two workers, no retries:

| Run | Result |
|---|---|
| Firefox | 502 passed, 1 skipped |
| WebKit | 502 passed, 1 skipped, in the second run. In the first, one test failed, see below |
| Chromium | 517 passed |
| The Rust brush in three browsers: `canvas-bounds`, `canvas-properties`, `navigation`, `engine`, `studio` | 411 passed. 3 failed: the test "without the WASM build …", which cannot apply here. It passes with the normal build |
| Unit tests | 992 passed |

### The failures in Firefox, looked at again

*First run (before C6):* `canvas` "the whole flow works from the keyboard" and `foundation` "readiness degraded …" failed. Only the text log is left. Later runs had overwritten the screenshots, and no traces had been recorded.

*Second run,* with traces and with the memory and disk of the machine recorded each second: 498 passed, 1 skipped, 4 failed.

*Third run,* of the final build after a restart of the computer, with two workers and the same recording: **502 passed, 1 skipped, none failed.** No test was retried, and no timeout was changed.

| Failure | Evidence | Classification |
|---|---|---|
| Second run: `controls` "interaction states light 768", `dropdown` "themed dropdown interactions 390", `controls` "interaction states dark 390". A text that follows a read or write of the database is not shown within 5 s | All between 18:12 and 18:14, when 1 to 134 MB of memory were free and up to 97,000 memory pages were moved per second. The processor was at 14 to 19 %, so everything waited for the disk. The first two started within 2 s of each other in separate browsers. One browser needed 17.5 s only to close. At night the system had 1.5 of 54 GB virtual memory left. After the restart all pass | The machine was out of memory |
| First run: the two tests above | The same signature: two neighbouring tests, a text that depends on the database, 5 s. 20 of 20 repeats and the third run pass. Nothing recorded the memory at that time | Most likely the same. Not proven, because the original evidence is gone |
| Second run: `navigation` "moving the pointer reads no layout" | It counts reads of `scrollTop` and `scrollLeft`, and the page snapshots of Playwright's trace recorder read them. 5 of 5 pass without a trace, 2 of 2 fail with one. The third run recorded traces without snapshots | Caused by the recording |

One more failure came up in Chromium while the final build was checked: `canvas-bounds` "fits every width and passes axe", about 1 in 30 runs. The studio opens the inspector when the window gets wider than 1050 px, as it always did, but shortly after the page has the new size. The test measured the viewport before that. It now waits until the inspector is there. The assertion is the same, and 80 of 80 repeats pass. **Synchronization of the test.**

In the first full WebKit run, `project-storage` "a start reads no project file and writes nothing …" showed 15 of 20 projects after 5 s. The trace shows that the projects were still being moved out of the older database, one by one. 500 MB were free and the disk was idle, but all of WebKit was slow in that quarter of an hour: other tests needed 30 to 42 s. The build of T01 and the final build need the same time for this test, 5.9 to 6.4 s, and each passes 10 of 10. The second full run passes. **Slow machine, with a test that has little time to spare.** This feature does not touch it, so the test was left as it is.

*The two skipped tests* are one test, the accessibility scan of the new canvas dialog, in Firefox and in WebKit. It runs in Chromium only, because the scan reads the same page structure in every browser. It was so before this feature.

### Compatibility

Three different things are checked. Each needs another kind of earlier build.

| Question | Test | Earlier build | Result |
|---|---|---|---|
| **Older database schema:** are projects moved out of the store that earlier versions used? | `earlier-builds` | `dae1373`, which still writes to the older store | 3 passed, one in each browser |
| **Project files:** can this build and the one before it read each other's `.inkproj` files? | `compat` | The build of T01, directly before this feature | 6 passed, two in each browser |
| **Existing documents:** does a canvas that this build resized open in the build before it, from the same database, with the same size and pixels? | A trial test of both builds on one database | The build of T01 | 3 passed, one in each browser |

*Why `earlier-builds` needs an older version:* the test creates a project with the earlier build, then expects this build to move it from the store `projects` to the store `files`. The build of T01 already writes to `files`. With it there is nothing to move, so the first step of the test finds no project in the older store and stops: 3 failed. That is not an incompatibility; the test has no meaning for that build. The plan was wrong to name it.

This feature changes neither the database version nor the project file: the bounds, the DPI and the background use fields that existed before, and no file in `persistence/` changed.

### Result

**C6 is passed, with the one performance exception that was approved on 2026-12-31.**

| Checked | Result |
|---|---|
| Criteria | All 69 (AC-01 to AC-69) have tests that pass. AC-48 is met except for the exception |
| Exception | NFR-06, first rule: a large canvas that shrinks takes longer in Firefox than *Resize copy* did. W2 +11 ms (20 %), WA +44 ms (36 %), WM +22 ms (13 %). When it was approved, WA was at +66 ms (60 %) |
| Workloads | Ten targets, three browsers, five pairs each, for speed and for memory. None is missing |
| Both brushes, three browsers | Pass |
| Regression | Full suites pass in three browsers |
| Pixels, atomic changes, going back after a failure | Byte for byte equal in the unit tests, and in the built app in three browsers |
| Counted memory and release | Equal the formulas in every run; constant over 50 rounds |
| Storage and compatibility | Pass, see above |

## T17 — Documentation and local checks (2027-01-02)

**Documents.** Updated: `codebase-map.md`, `limits-and-security.md`, flows 02 and 03 (rendered and looked at), one line of the README, the table of specs in `CLAUDE.md`, and notes in F002, F003 and F006 where F007 replaces or delivers a rule. The specification and design of F007 now describe what was built, with the approved exception at NFR-06.

**The jobs of `ci.yml`**, each from an export of `f8cee47` without any earlier build output, in containers. Only documents changed after that commit.

| Job | Result |
|---|---|
| `frontend` | `npm ci`, lint, format, build and unit tests pass. The run of the same code on Windows counted 992 tests |
| `e2e`, in the image that CI uses | 517 passed in Chromium, with the Linux screenshots |
| `rust` | 5 passed. `wasm-pack` 0.15.0 builds the module |
| `backend` | 78 unit and 27 integration tests pass with Java 25 |
| `stack` | All services healthy, readiness `UP`. 7 passed with the real Rust brush |

**Review.** This was a self-review by the author, not a second pair of eyes. The independent review came later and did find defects, see *Final verification before G4*. It covered the engine, renderer, history, crop, view and input code, names, comments and folders. No defects were found.

- There is no import cycle among 162 files. The engine imports nothing from Vue, `features/`, `session/` or `services/`.
- No id of a requirement or task is in a comment. The one hit of the search is a path in a drawing in `BrushPanel.vue`.
- No dependency was added. Backend, Rust and workflow files are unchanged.
- `drawing-engine.ts` has grown to about 1,200 lines. Splitting it would be a refactoring of its own, so it is only suggested.
- All commits have the configured author and no trailers.

**Resources.** The containers, servers and temporary builds of this work are gone, and Docker Desktop was stopped again. Two small volumes of the stack run, `inkspace-verify_pg_data` and `inkspace-verify_minio_data`, were left, because volumes are never deleted in a cleanup. They hold only test data. Images and build caches were kept.

## Final verification before G4 (2027-01-02)

Two commits came out of these checks: `ec37eb1` makes two tests stricter, and `1e5d4f2` fixes what the independent review found. All runs below use the code of `1e5d4f2`. Only documents and raw results changed after it.

### 1. The Rust brush

The three failures of T16 were one test in three browsers, "without the WASM build, a wide dab has one alpha value inside". It checks the Canvas 2D brush and demands that the status bar says "Canvas 2D", so it can only run on a build without the Rust module. Its counterpart is "a wide default-brush dab shows the brush grain inside it" in `tests/stack/wasm.spec.ts`. No assertion was changed.

| Build | Tests, three browsers | Result |
|---|---|---|
| Without the module | The fallback test, as part of the full suite | 3 passed |
| With the module | `tests/stack/wasm.spec.ts`, for the Rust brush itself | 18 passed |
| With the module | `canvas-bounds`, `canvas-properties`, `navigation`, `engine`, `studio`, `workspace`, without the fallback test | 641 passed, 1 failed |

*The one failure,* in Firefox: `engine` "drawing and export work offline without a backend". It did not fail in T16.

- *Evidence:* the trace shows that the test switched the network off 0.33 s after it had asked for the page. The Rust module was still on its way, so its request was cancelled. The app used Canvas 2D instead, and drawing, saving and the PNG download worked. Only the check that no request failed did not hold.
- *Proof:* when the module is delayed by 1.5 s, the test fails 9 of 9 times, with this version and with the version before this feature. When it waits for the module first, it passes 9 of 9 times with both. The unchanged test passes 60 of 60 repeats with the module.
- *Classification:* a race in an older test that was written for the build without the module. CI runs it only there, where nothing is left to load. It was not changed. To run this test with the module regularly, it should wait for the module before it goes offline.

### 2. The tolerance of 1 px in the crop test

It came from the test, not from the app. Playwright's mouse in Firefox and WebKit cuts positions to whole pixels of the screen: 660.57 was sent and 660 arrived. Chromium passes fractions on.

The test now reads the positions that the browser reports and demands exactly the edges that belong to them. **The tolerance is gone.** 9 of 9 runs pass in three browsers. When the app is changed to cut edges down instead of rounding them, the test fails in all three. The pixels were compared byte for byte all the time, and still are.

### 3. Speed of moving the view

The measurements of T16 were made before the fixes, and `1e5d4f2` changes the view and its keys. So they were not taken over but repeated: V1 to V5 on W1, W2 and WA, this build against the build of `0ca9fff`, five rounds in each browser. The builds took turns, and their order changed from round to round. One worker, nothing beside it. Raw results: `perf/navigation-final`.

| | Chromium | Firefox | WebKit |
|---|---|---|---|
| V1 and V2, medians, old → new | 16.7 → 16.7 | 11.1 → 11.1 | Largest change: pan on W2, 20 → 21 ms (+5 %, *N* 12 %) |
| V1 and V2, p95, old → new | 16.7 or 16.8 → the same | 11.1 → 11.1 | Largest change: pan on W2, 27 → 28 ms (+4 %, *N* 10 %) |
| V3, V4 and V5, highest median p95 (limit 33.4) | 16.8 | 22.2 | 31 |
| V3, V4 and V5, highest p95 of a single round | 16.8 | 33.3 | 32 |

**NFR-04 and NFR-12 are met,** in every single round too. While the view moves, no pixel is composited, nothing is encoded and nothing is written, in three browsers.

*Repeated rounds:* in round 5 only about 0.5 GB of memory was free. Both builds then needed about 70 ms for a frame in WebKit, and the guard skipped some of the large workloads. These rounds were repeated with more than 4 GB free. The slow ones are kept in `navigation-final/low-memory`, the records of the skipped ones beside the results. The guard was not changed.

The times for changing the canvas size (NFR-06) were not repeated: the files that do this work are the same as when they were measured.

### 4. The four additional criteria

The first draft of the specification had 65 criteria. The approval of G1 came with final clarifications, and four criteria were added for them before the approved version was committed (`0ca9fff`). None was added during the implementation.

| Criterion | Why |
|---|---|
| AC-66 | The renderer owns its canvas and exchanges it. The criterion checks that the whole app still works after 1 and 25 exchanges |
| AC-67 | Counted bytes and the memory that a browser really uses are different things, so there is a rule for each |
| AC-68 | Undo can be refused for lack of memory. The message must be right in all three cases |
| AC-69 | Painted areas that had to be widened must count at the next check of the memory |

**All 69 criteria lead to tests that pass.** The table in T16 was compared with the results below by a script: 147 of its 164 entries match test titles word for word, and none of these tests failed. The other 17 shorten or group titles, or point to measurements, and were matched by hand. AC-47, AC-48 and AC-67 are checked by measurements, and AC-49 by the full suites. AC-48 is met except for the approved exception.

### 5. Changed tests that the specification does not list

Each was compared with the version before this feature, by the author and by the independent reviewer. None checks less than before.

| Test | Change | Why |
|---|---|---|
| `session/…/workspace.test.ts` | Three more values in the expected view | The view now has an angle and two mirrorings |
| `tests/controls.spec.ts` | 14 instead of 12 menu buttons | *Canvas properties* and *Crop canvas* are new |
| `tests/workspace.spec.ts` "the values of a refused resize …" | Asks for 1400 × 1000 instead of 1200 × 800 | A resize in place needs less memory than a copy, so the old size fits now. The assertions are the same |
| `renderer.test.ts` (listed) | Setup | The renderer creates its canvas itself |
| `canvas-draft.test.ts`, `canvas-dimensions.test.ts` | Import paths | The rules moved to `shared/` |
| `open-studio.ts`, `project-session.ts` | The helpers pass on what changed in a document | Same as in the app |
| `pixel-canvas.ts` (helper) | A fully transparent pixel has no color | Like a real canvas. This makes comparisons stricter |
| `geometry.test.ts` (listed) | Tests of the removed `clientToDocument` are gone | `view-transform.test.ts` and `tests/navigation.spec.ts` check the new mapping, also turned and mirrored |

### 6. Independent review

A reviewer with no knowledge of the work read all changes from `29a165d2` to `ec4f349`, without changing anything. **Critical: none. Important: 1. Minor: 6.**

| | Finding | Result |
|---|---|---|
| I1 | Resize and crop said that undo brings pixels back for 12 steps. Deleting or merging a layer ends that, and nothing said so | Fixed in both texts and in both questions |
| M1 | Cropping and its keys stayed active behind the questions about unsaved work and large projects | Fixed: a dialog ends cropping and switches the keys off |
| M2 | Enter on the title of a panel section also cropped | Fixed |
| M3 | Before the first press, the pointer over a handle could have the wrong shape | Fixed |
| M4 | In Chromium, Escape in an edited field of the crop bar showed a technical message | Fixed |
| M5 | Alt+1 changed the zoom and Alt+Enter cropped | Fixed |
| M6 | A refused crop can advise fewer or smaller layers when closing another document would be enough | **Left, known limitation.** It needs a nearly full budget and another large document. Only the advice is wrong: nothing changes and nothing is lost |

Each fix has a test that failed first. The reviewer also noticed that the random test compared the document but not the picture on the screen. It compares both now, and passes.

No defects were found in pixels and painted areas, atomic changes and going back, undo and redo, counted memory and release, exchange of the canvas, gestures, stored projects, and boundaries between folders. There is no import cycle. The reviewer did not judge speed, GPUs, Safari and real tablets.

### 7. Impeccable doctor

- *Folder of the repository:* no findings.
- *`frontend/`:* one finding, `product-schema-legacy`. `PRODUCT.md` has no version mark and lacks the sections Positioning, Operating Context, Evidence on Hand, and Product Principles.

This has nothing to do with this feature, and the doctor says not to fill the sections by guessing. They need answers from the owner of the product, through `/impeccable init`. Nothing was changed.

### 8. Tests that failed now and then

No retry and no longer timeout was added for any of them. Details are in T16, under *The failures in Firefox, looked at again*.

| Where | Failure | What is known | What is not known |
|---|---|---|---|
| Firefox, first run | `canvas` "the whole flow works from the keyboard", `foundation` "readiness degraded …" | Most likely too little memory: same signature as the next row | Not proven. The evidence was overwritten |
| Firefox, second run | Three tests in `controls` and `dropdown` | 1 to 134 MB of memory were free, and Windows moved memory to the disk | – |
| Firefox, second run | `navigation` "moving the pointer reads no layout" | Caused by the trace recorder. It fails only with page snapshots | – |
| WebKit, first run | `project-storage` "a start reads no project file …" | The test allows 5 s and had little to spare on a slow machine. Same time before this feature. 10 of 10 repeats pass | It can fail again on a slow machine |
| Firefox with the Rust module | `engine` "… offline without a backend" | A race in the test, see 1 | – |
| Chromium, on GitHub | `navigation` "each document keeps its own view" | A race in the test, see *First runs on GitHub* | It could not be reproduced on this machine |

The local full runs after the restart of the computer, and the one below, have no failure.

### Checks of the final code

| Check | Result |
|---|---|
| Full suite, three browsers in one run, two workers, no retries | **1,536 passed, 2 skipped, none failed.** Chromium 522, Firefox 507, WebKit 507. The two skipped ones are the scan that runs in Chromium only |
| Unit tests | 993 passed |
| Job `frontend`, from a clean export in a container | Install, lint, format, build and 993 unit tests pass |
| Job `e2e`, from the same export, in the image that CI uses | 522 passed in Chromium, with the Linux screenshots. No screenshot changed |
| Job `stack`, from a clean export | All services healthy, readiness `UP`. 7 passed with the real Rust brush |

Backend, Rust and workflow files are the same as in the runs of T17.

### First runs on GitHub

The branch was pushed with `c157ca9`. Of its three runs, the full-stack run passed in all five jobs. In the other two, every job passed except `e2e`, where the same test failed both times: 521 passed, 1 failed.

- *Failure:* `navigation` "each document keeps its own view". After the way back from the library it found no matrix on the canvas.
- *Cause:* the viewport has no size while the library covers it. When the studio comes back, the browser reports the size in the next frame, and the matrix follows from it. The test read the matrix before that frame.
- *Does a user see the canvas in the wrong place?* No. A trial looked at each frame after it was painted, 15 returns in each of three browsers. Before the first frame the matrix was missing every time. In all 180 painted frames it was right.
- *Correction:* the test waits for the frame before it compares. The comparison is the same, and exact. The app was not changed.
- *Limitation:* the failure could not be made to happen here. The uncorrected test passed 180 of 180 times in the CI image, also with a busy processor.

The test passed in every local run, so this shows that a local run in the CI image does not find every race.

### Known limitations

- Firefox needs longer to make a large canvas smaller. This is the approved exception.
- M6: the advice for a refused crop.
- Undo of a resize can be refused for lack of memory (spec §8.3). The step is kept, and the message says why.
- Not tested: Safari itself, real tablets and pens, and graphics cards other than the one of this machine.
- `drawing-engine.ts` is long. Splitting it is separate work.
