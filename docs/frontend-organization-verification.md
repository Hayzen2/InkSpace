# Frontend organization: verification record

Results for the branch `refactor/frontend-organization`, compared with `main` at `adb104c`. The branch moves, renames and splits frontend code and extends the rules in `CLAUDE.md`. It is not meant to change behavior, stored data, contracts or appearance. All checks ran locally on Windows on 2026-12-28 and 2026-12-29, at code commit `f787bfb`. CI has not run yet.

## Results

| Check | `main` | Refactor |
|---|---|---|
| Type check, ESLint, Prettier, production build | passed | passed |
| Vitest | 54 files, 830 tests passed | the same |
| Playwright, Chromium, with the screenshot tests | 411 passed | 411 passed |
| Playwright, Firefox | 396 passed, 1 skipped, after a repeat | 396 passed, 1 skipped |
| Playwright, WebKit | 396 passed, 1 skipped | 396 passed, 1 skipped, in a second run |
| Project files between both builds, `compat`, three browsers | – | 12 passed, 6 in each direction |
| Rust tests and format, tests in a Linux container | – | 5 passed |
| Backend, Java 25 container | – | 78 unit and 27 integration tests passed |
| Docker stack with the Rust / WASM brush | – | started healthy, 7 passed |

- **Tests:** both runs list the same Playwright tests, and the number of assertions is unchanged (3,363).
- **Untouched:** screenshots, `backend/`, `rust/`, packages, Docker and CI files.
- **Imports:** nothing unresolved and no cycle at runtime. The one type-only cycle, between `document-binding.ts` and `document-owner.ts`, was there before.
- **Not run:** `earlier-builds`. It checks builds with an older database, and the database did not change.

## Runs that failed first

The computer ran short of memory during the long runs. Windows reported low virtual memory three times.

- **Firefox on `main`:** 48 tests timed out. All 48 passed when repeated on the same build.
- **WebKit on the refactor:** 10 tests failed, mostly because the browser process ended. The same 10 tests, run in turns against both builds, failed on both: 2, 0 and 6 on `main`, 0, 0 and 6 on the refactor. Later, with more free memory, the full WebKit suite passed.
- **One of the 10 showed a wrong value:** "rename, then repair" in `library-actions.spec.ts`. The test gives the rename a fixed 300 ms to arrive first. When the rename is delayed on purpose, both builds fail 4 of 4 times with this value. Without the delay, both pass 20 of 20. The test can therefore fail on a very slow computer.

## Bundle size

| | `main` | Refactor | Change |
|---|---|---|---|
| JavaScript | 399,009 B | 400,490 B | +0.4 % |
| JavaScript, gzip | 139,820 B | 140,284 B | +0.3 % |
| CSS | 44,863 B | 44,863 B | identical bytes |

The new code is the props and events of `SiteHeader.vue` and `StatusMessages.vue` and the setup of `use-preset-changes.ts`. Source maps show no module bundled twice.

## Review

The complete difference was read again after the last code commit. The commits that move files change only imports, two names and one fixture path. No defect was found in the code. Two inaccurate sentences in `CLAUDE.md` and `frontend/REVIEW.md` were corrected.
