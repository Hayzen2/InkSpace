# Codebase organization: verification record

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

## Limits

- The performance workloads were not run. The memory limit stays provisional, and calibrating it remains deferred.
- Firefox and WebKit run locally only, because CI tests Chromium.
- Real pens and tablets were not tested.
- The drawing engine (902 lines) and `tests/engine.spec.ts` (1,118 lines) are still large.
