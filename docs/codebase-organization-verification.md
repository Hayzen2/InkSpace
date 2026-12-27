# Codebase organization: verification record

> **Commit hashes:** this log keeps the hashes that its tests and CI runs used. Some of these commits were rewritten later to change their messages only. [The commit history map](commit-history-map.md) lists the current hash of each one.

Results for the branch `refactor/codebase-organization`, compared with `main` at `0c313b9`. The branch moves, renames and splits code. It is not meant to change behavior, stored data, contracts or appearance.

## Results

Code commit: `a18efbc05695590e6edfbb0b21b0d4271d7adbcf`, 2026-12-22.

| Check | Result |
|---|---|
| Branch CI, push run `51024293715` | success |
| Full-stack CI, dispatched run `51024292678` | success |
| Frontend, in both runs | 25 files, 396 tests passed |
| Chromium on Linux, in both runs | 109 passed, including the 8 screenshot tests |
| Rust, in both runs | 5 passed, WASM built |
| Backend, in both runs | 78 unit and 27 integration tests passed |
| Docker stack, dispatched run | started healthy, 4 passed |
| Playwright, local Windows, three browsers, at `490432e` | 309 passed, 2 skipped (the accessibility scan runs on Chromium only) |

The two earlier runs on `490432e`, push `51022593026` and dispatched `51022628565`, also passed. `a18efbc` adds only comments to it.

- **Screenshots:** the folder `frontend/tests/baselines`, including the Linux set, is identical to `main` (Git tree `09430060`, Linux `fd9572d9`).
- **Tests:** no test title was removed, and the number of assertions is unchanged.

## Project files and older builds

`tests/compat.spec.ts` saves a project in one build and opens it in another. Each direction ran in Chromium, Firefox and WebKit, 12 passed in total.

| Older build | Refactor → older | Older → refactor |
|---|---|---|
| `c86eec7`, before the raster engine | 3 passed | 3 passed |
| `0c313b9`, `main` | 3 passed | 3 passed |

## Bundle size

| | `0c313b9` | Refactor | Change |
|---|---|---|---|
| JavaScript | 325,949 B | 332,241 B | +1.9 % |
| Brotli | 100,545 B | 102,994 B | +2.4 % |

Source maps show no module bundled twice and no new package. About 3.9 kB comes from app code: 42 modules became 76, and each new component adds its own props, events and setup code. The rest is small wrapper code and Vue functions that the new components use.

## One failed CI run

Push run `51025156143`, on the documentation commit `7b6de39`, failed one Chromium test: "stable editor frames with motion enabled" in `tests/recovery.spec.ts`. It measured a layout shift of 0.00002 and expects 0. The other 108 tests passed.

- **Cause:** a race in the test. It starts measuring when the text "Saved locally" is in the page, which can be just before the browser paints it. The text is wider than "Saving…", so painting it counts as a tiny shift.
- **Not caused by the reorganization:** when measuring starts before that paint, `0c313b9` and this branch both fail 8 of 8 times with the same value. When it starts two frames later, neither fails. The F001 verification log records the same failure.
- **Fix:** commit `4bb3b59` waits two animation frames before measuring. The second frame starts after the text is painted. Every assertion is unchanged, including the shift of exactly 0, and nothing in the app changed.

| Check of the fix | Result |
|---|---|
| Measuring forced to start before the paint, old test | failed 10 of 10, shift 0.0000198 |
| The same with the fix | passed 10 of 10 |
| A real layout shift added while measuring, with the fix | caught 10 of 10 |
| The fixed test repeated | Chromium 30, Firefox 5 and WebKit 5, all passed |
| `recovery`, `visual` and `stability` specs | 26 passed; `visual` runs on Chromium only |
| Branch CI on `4bb3b59`, push run `51029068365` | success, Chromium 109 passed |

The full-stack result for `a18efbc` still applies, because later commits change only this test and documentation.

## Limits

- The performance workloads were not run. The memory limit stays provisional, and calibrating it remains deferred.
- Firefox and WebKit run locally only, because CI tests Chromium.
- Real pens and tablets were not tested.
- The drawing engine (902 lines) and `tests/engine.spec.ts` (1,118 lines) are still large.
