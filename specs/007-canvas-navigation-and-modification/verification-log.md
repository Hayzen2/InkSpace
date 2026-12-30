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
| WA-V1 | chromium | 4 | 16.7 (0 %, *N* 10 %) | 16.7 (0.3 %, *N* 10 %) | 0 |
| WA-V1 | firefox | 5 | 11.1 (0 %, *N* 10 %) | 11.1 (0 %, *N* 10 %) | 0 |
| WA-V1 | webkit | 5 | 16 (8.3 %, *N* 16.6 %) | 18 (25 %, *N* 50.1 %) | 0 |
| WA-V2 | chromium | 4 | 16.7 (0 %, *N* 10 %) | 16.7 (0.3 %, *N* 10 %) | 0 |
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
| WA-B1-1984x2806 | chromium | 4 | 260 (30.1 %, *N* 60.2 %) | 82.3 | 209 |
| WA-B1-1984x2806 | firefox | 0, skipped | – | – | – |
| WA-B1-1984x2806 | webkit | 5 | 839 (16.4 %, *N* 32.8 %) | 389 | 986 |
| WA-B1-2896x4096 | chromium | 2 | 454 (14.2 %, *N* 28.4 %) | 136 | 415 |
| WA-B1-2896x4096 | firefox | 0, skipped | – | – | – |
| WA-B1-2896x4096 | webkit | 1 | 1154 (0 %, *N* 10 %) | 780 | 2079 |
| WA-stroke-undo | chromium | 5 | 68.1 (14.2 %, *N* 28.5 %) | 62.3 | – |
| WA-stroke-undo | firefox | 5 | 76 (25 %, *N* 50 %) | 75 | – |
| WA-stroke-undo | webkit | 5 | 132 (10.8 %, *N* 21.7 %) | 74 | – |
| WG-B1-4096x4096 | chromium | 1 | 270 (0 %, *N* 10 %) | 118 | 374 |
| WG-B1-4096x4096 | firefox | 0, skipped | – | – | – |
| WG-B1-4096x4096 | webkit | 2 | 616 (5.7 %, *N* 11.5 %) | 506 | 2107 |
| WM-B1-2480x3508 | chromium | 3 | 238 (30.2 %, *N* 60.4 %) | 98.1 | 212 |
| WM-B1-2480x3508 | firefox | 0, skipped | – | – | – |
| WM-B1-2480x3508 | webkit | 4 | 618 (32.2 %, *N* 64.5 %) | 437 | 1074 |

All target sizes of design §11.1 can be entered and none is refused.

**Skipped by the memory guard**, which asks for four times the estimated size of the documents as free memory. Between 0.7 and 2.7 GB was free, and it changed from minute to minute:

- WL and WX in every run and browser. WX would need about 3.7 GiB free, WL 2.5 GiB.
- Both WA resizes and WG and WM in Firefox, and some runs of WA, WM and WG in Chromium and WebKit. The column "Runs" shows what is there.
- The WA resizes are needed for NFR-06. They are measured again together with the new build in T08 and T16.

### Rust

`cargo test` does not run natively here. It runs in Docker, see T02.
