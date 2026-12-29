# Frontend organization: verification record

Results for the branch `refactor/frontend-organization`, compared with `main` at `adb104c`. The branch moves, renames and splits frontend code and extends the rules in `CLAUDE.md`. It is not meant to change behavior, stored data, contracts or appearance. The checks ran on 2026-12-28 and 2026-12-29: locally on Windows at `f787bfb`, the last commit that changes application code, and in CI at the commits listed below. The branch was merged on 2026-12-29 with pull request [#8](https://github.com/Hayzen2/InkSpace/pull/8).

## Local results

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

- **Tests:** both runs list the same Playwright tests, and no assertion was removed.
- **Untouched:** screenshots, `backend/`, `rust/`, packages, Docker and CI files.
- **Imports:** nothing unresolved and no cycle at runtime. The one type-only cycle, between `document-binding.ts` and `document-owner.ts`, was there before.
- **Not run:** `earlier-builds`. It checks builds with an older database, and the database did not change.

## CI results

Every run passed.

| Run | Started by | Commit | Jobs |
|---|---|---|---|
| [52470158973](https://github.com/Hayzen2/InkSpace/actions/runs/52470158973) | push to the branch | `0f7e1e0` | frontend, e2e, rust, backend |
| [52470158779](https://github.com/Hayzen2/InkSpace/actions/runs/52470158779) | hand | `0f7e1e0` | the same, and the full Docker stack |
| [52471379692](https://github.com/Hayzen2/InkSpace/actions/runs/52471379692) | push to the branch | `934c56d` | frontend, e2e, rust, backend |
| [52479535636](https://github.com/Hayzen2/InkSpace/actions/runs/52479535636) | pull request #8 | `934c56d` | frontend, e2e, rust, backend |
| [52480702831](https://github.com/Hayzen2/InkSpace/actions/runs/52480702831) | merge into `main` | `b748dc5` | the same, and the full Docker stack |

`934c56d` is the last commit of the branch. It changes only this record. The merge commit `b748dc5` has exactly the same files.

- **frontend:** lint, format, build and 830 unit tests. The bundles have the same file names as the local build.
- **e2e:** 411 Chromium tests in the Linux Playwright image, with the screenshot tests. No screenshot was changed.
- **rust:** 5 tests and the WASM build.
- **backend:** 78 unit and 27 integration tests.
- **stack:** the 7 tests in `tests/stack` against the Docker stack, which builds the WASM brush. They draw with it and check the strokes and the stored projects.

CI runs no Firefox or WebKit tests. Those results are local.

## Runs that failed first

The computer ran short of memory during the long runs. Windows reported low virtual memory three times.

- **Firefox on `main`:** 48 tests timed out. All 48 passed when repeated on the same build.
- **WebKit on the refactor:** 10 tests failed, mostly because the browser process ended. The same 10 tests, run in turns against both builds, failed on both: 2, 0 and 6 on `main`, 0, 0 and 6 on the refactor. Later, with more free memory, the full WebKit suite passed.
- **One of the 10 showed a wrong value:** "rename, then repair" in `library-actions.spec.ts`. The test gives the rename a fixed 300 ms to arrive first. When the rename is delayed on purpose, both builds fail 4 of 4 times with this value. Without the delay, both pass 20 of 20. The test could therefore fail on a very slow computer. The next section describes the correction.

## Corrected test timing

The 25 tests in which two tabs change one project at the same moment, in `library-actions.spec.ts` and `project-storage.spec.ts`, waited 300 ms for each change. They now wait until each tab has made its storage request. The assertions and the application did not change.

- Both files passed completely in the three browsers: 333 tests.
- With both changes delayed by 600 ms on purpose, all 25 tests passed in the three browsers.
- The first version of this correction did not see the requests, and its tests timed out. It was replaced before the commit.

The rest of the browser suite was not repeated locally after this change. Chromium ran again in CI.

## Bundle size

| | `main` | Refactor | Change |
|---|---|---|---|
| JavaScript | 399,009 B | 400,490 B | +0.4 % |
| JavaScript, gzip | 139,820 B | 140,284 B | +0.3 % |
| CSS | 44,863 B | 44,863 B | identical bytes |

The new code is the props and events of `SiteHeader.vue` and `StatusMessages.vue` and the setup of `use-preset-changes.ts`. Source maps show no module bundled twice.

## Independent review

A separate reviewer, who did not write the changes, read `adb104c..c8c2e93` without changing anything. The result was "pass with corrections", with no defect in the code. The reviewer did not run the tests.

| Finding | Result |
|---|---|
| The rule for test names in `CLAUDE.md` was stricter than the existing tests | corrected in `0f7e1e0` |
| `CLAUDE.md` and the codebase map did not mention the small-screen styles in `styles/` | corrected in `0f7e1e0` |
| An unexpected error in a click handler of the header or a status message now also shows the general error notice. Before, it only reached the console. | accepted, no change |
| Some rules in the split stylesheets belong to another area | accepted, see below |
| The number of assertions given here could not be reproduced | removed from this record |

The review confirmed the dependency rules, the equivalence of the extracted code, and the order of the styles.

## Remaining limitations

- **Styles:** `dialogs.css`, `base.css`, `site.css`, `library.css`, `status-messages.css` and `responsive.css` still hold a few rules that belong elsewhere. Moving them would change the order of the styles, and with it possibly the appearance.
- **Fixed waits:** a few other browser tests wait a fixed time, almost always to check that something does *not* happen. No event marks that moment.
- **Local memory:** long Firefox and WebKit runs can fail on a computer that is short of memory.
