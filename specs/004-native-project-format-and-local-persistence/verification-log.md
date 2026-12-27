# F004 — Native Project Format and Local Persistence: Verification Log

> **Commit hashes:** this log keeps the hashes that its tests and CI runs used. Some of these commits were rewritten later to change their messages only. [The commit history map](../../docs/commit-history-map.md) lists the current hash of each one.

Every result names the commit it was run on. A check that did not run is listed as not run, never as passed.

## Environment

Windows 11, 16 logical processors, 16 GB RAM, Node 22.23.4, Playwright 1.66.0, Dexie 4, fflate 0.8. Playwright always with at most two workers. The host has no MSVC linker and no Java 25, so the Rust and backend checks run in Docker.

## T01 — Baseline (2026-12-22, `890099d`)

Application code is that of `dae1373`; the commits after it change only documents. About 1.1 GB of memory was free at the start.

| Check | Result |
|---|---|
| `npm run build`, `npm run lint`, `npm run format:check` | pass |
| `npm test` | 25 files, 396 tests passed |
| Full Playwright suite, Chromium, Firefox and WebKit | 309 passed, 2 skipped, 10.0 min |
| `cargo test` in `rust:1-bookworm` | 5 passed |
| `mvn -B clean verify` in `maven:3.9.11-eclipse-temurin-25` | BUILD SUCCESS; 78 unit and 27 integration tests |

This equals the audit reference.

Production builds of `31e7896`, `783652d`, `c86eec7`, `0c313b9` and `dae1373` were made in a temporary folder outside the repository, with the dependencies installed for the current build.

## T03 to T09 — Implementation

| Task | Commit |
|---|---|
| T02 fixtures | `ef3da9a` |
| T03, T07 parts of the engine and document | `de7c4d5` |
| T03 to T09 reader, export, database, revisions, sessions, dialogs, library | `19b5311`, `ff1180d` |
| T10 workload | `bef15b4` |
| T11 browser specs and screenshots | `ea0d4d8` |
| Fixes from the final review | `a1c70a5` |
| Two more browser checks | `62d94a6` |
| Fixes before completion | `f3230bd`, `161d964` |

T03 to T09 are one commit, because the old and the new storage interface replaced each other at once and parts of it would not build.

New screenshots, for Windows and Linux: `save-conflict`, `leave-unsaved` and `slow-storage` at 1440 and 390 px. No existing screenshot changed.

## T10 — Firefox startup (2026-12-22)

**Result: not reproduced, cause unresolved.** No product change is claimed as a fix, and no timeout, retry or assertion was changed.

### Starts

`tests/perf/library-startup.spec.ts` on Firefox, one worker, a new browser context for each start. Two rounds of 25 starts for each build and load, in turn. "Build" means type checks and Vite builds running in a loop beside it. Free memory was never below 1.9 GiB. The F004 build has the code of `ff1180d`. Values are median / maximum in milliseconds, one per round.

| Build | Load | Starts | Until requested | Open | Read | Until shown | Control database | Over 5 s |
|---|---|---|---|---|---|---|---|---|
| F004 | none | 50 | 242 / 623, 237 / 549 | 63 / 130, 61 / 92 | 6 / 56, 6 / 66 | 476 / 1049, 443 / 989 | 72 / 109, 71 / 88 | 0 |
| `dae1373` | none | 50 | 230 / 513, 232 / 507 | 68 / 95, 58 / 84 | not recorded | 438 / 882, 442 / 892 | 69 / 84, 71 / 111 | 0 |
| F004 | build | 50 | 288 / 729, 286 / 678 | 68 / 149, 47 / 111 | 8 / 75, 7 / 61 | 578 / 1215, 555 / 1167 | 81 / 94, 74 / 87 | 0 |
| `dae1373` | build | 50 | 381 / 757, 271 / 625 | 84 / 325, 58 / 97 | not recorded | 748 / 1422, 515 / 1067 | 84 / 115, 74 / 91 | 0 |

"Until requested" and "until shown" count from the navigation, the other columns from the stage before. The read stage of `dae1373` is missing, because that build reads through an index and the workload watched only the store. The workload was corrected and checked on Chromium. The Firefox runs were not repeated, because the limit of 50 starts was used up.

### Full Firefox suite

Two workers, in turn, traces kept on failure.

| Round | F004 build (`ea0d4d8`) | `dae1373` with its own specs |
|---|---|---|
| 1 | 169 passed, 1 skipped, 7.7 min | 100 passed, 1 skipped, 4.3 min |
| 2 | 169 passed, 1 skipped, 7.5 min | 100 passed, 1 skipped, 4.4 min |

No test failed, so there is no stall to classify and no trace to keep.

### Open hypotheses

- The storage of the whole browser is slow for a moment when many new profiles write at once. The recorded failures came in clusters within single runs, which fits, but proves nothing.
- Little free memory. These runs always had at least 1.9 GiB, so they say nothing about less.

If it returns, the last startup mark and the control database tell these kinds apart (design §9.2). The app now explains slow storage after 4 s and shows the list by itself. That is feedback, not a fix.

## Final review (2026-12-23)

One fresh reviewer read `dae1373..ea0d4d8`: no critical, three important and six minor findings. Seven were fixed in `a1c70a5`, and each new test was seen failing first. The check of two overlapping deletes was only made stricter.

| Finding | Check |
|---|---|
| Delete and rename of a project that could not be moved used a revision the user never saw, if another tab had moved it meanwhile | `project-storage`: Delete / Rename asks again about a project that another tab moved and changed |
| Such a project could not be exported | the same tests |
| Needless data after the last image row made the check slow | `project-reader.test`: much data after the last row is refused |
| The library did not say that projects were still missing once one was visible, and could call an unknown list empty | `project-storage`: a move that stops half way…; local projects that are still unknown… |
| A copy confirmed late left a wrong conflict dialog open | `project-storage`: a copy that storage confirms late… |
| Closing a document by keeping a copy left its tab | `project-storage`: closing a document by keeping a copy closes its tab |
| The check of two overlapping deletes could not fail | it now expects "There was nothing left to delete" |

The other two minor findings were fixed before completion, see T13.

## T12 — Local verification (2026-12-23)

These checks ran on `a1c70a5`. `62d94a6` after it changes one browser spec only. T13 lists the later fixes and their checks.

| Check | Commit | Result |
|---|---|---|
| Clean export: `npm ci`, lint, format, build, unit tests | `a1c70a5` | pass; 33 files, 537 tests |
| Full Playwright suite, Chromium, Firefox and WebKit | `a1c70a5` | 536 passed, 2 skipped, 15.2 min |
| Two added or extended tests of `project-storage`, three browsers | `62d94a6` | pass; the new one 15 of 15 when repeated |
| `cargo test` in `rust:1-bookworm` | `a1c70a5` | 5 passed |
| `mvn -B clean verify` in `maven:3.9.11-eclipse-temurin-25` | `a1c70a5` | BUILD SUCCESS; 78 unit and 27 integration tests |
| Real earlier builds on one origin (`earlier-builds`) | `a1c70a5` code | 14 passed, 1 skipped (WebKit with `31e7896`) |
| Files in both directions (`compat`), three browsers | `a1c70a5` code | 6 passed against each of `c86eec7`, `0c313b9` and `dae1373` |
| Compose stack in its own project, then `tests/stack`, Chromium | `62d94a6` | stack healthy; 6 passed |
| Chromium suite in `mcr.microsoft.com/playwright:v1.66.0-noble`, as in CI | `62d94a6` | lint, format and build pass; 537 unit tests; 187 browser tests passed, including the Linux screenshots |

The first backend attempt ended before any test, because a download from Maven Central was cut off. The run above is the second one.

The two skipped tests are the accessibility scan on Firefox and WebKit, which runs on Chromium only.

Checked by reading: the texts of all messages (FR-ERR-06), the release note in `README.md` (FR-DB-09), and the use of memory against design §11 (NFR-02).

**Not run:** WebKit with the real build `31e7896`. That build stores Blobs, which WebKit refuses to store in a test profile.

## T13 — Completion (2026-12-23)

### Remaining issues

| Issue | Verdict | Outcome |
|---|---|---|
| Duplicating or exporting a large project from the library could fail after 10 s, with a message that the result was unknown | Regression: the time limit is new, and it also counted unpacking and checking the file | Fixed in `161d964`. The limit covers only the storage read, and its message says that nothing was done |
| "Changes not saved" could appear after a slow switch between documents was cancelled | Defect | Fixed in `161d964`. A cancelled switch asks nothing. The status still says that saving failed, and really leaving still asks |
| *Stay* lost the settings entered in *New canvas* | Regression | Fixed in `f3230bd`. *Stay* still returns to the document, and the settings are there when *New canvas* opens next. Dismissing *New canvas* itself discards them, as before |

The five new browser tests were each seen failing first for the expected reason.

### Accepted limitations

- *Resize canvas* also loses its two size values on *Stay*. This is recorded for F007 in `docs/tasks.md`.
- When a duplicate is written, the 10 s before the message also count packing. The work continues, and its result appears by itself.
- WebKit was not tested with the real build `31e7896`, for the reason given in T12.
- The cause of the Firefox startup stall is still unknown. It did not occur in the T10 measurements, and nothing here claims to fix it.
- Everything deferred to F029 stays deferred.

### Local checks of `161d964`

| Check | Result |
|---|---|
| Lint, format, build, unit tests | pass; 537 tests |
| Full Playwright suite, Chromium, Firefox and WebKit | 554 passed, 2 skipped, 17.2 min |
| `earlier-builds` with `dae1373`, three browsers | 3 passed |
| `compat` with `dae1373`, three browsers | 6 passed |

The fixes do not touch the database, the file format or the move of earlier projects, so the other earlier builds, Rust and the backend were not repeated locally.

### CI on `161d964`

Both runs checked out `161d964c132f08028faa21f94e7cf95209556d25`. No test failed or needed a retry.

| Job | Branch push, run [51210675037](https://github.com/Hayzen2/InkSpace/actions/runs/51210675037) | Full stack, run [51210723069](https://github.com/Hayzen2/InkSpace/actions/runs/51210723069) |
|---|---|---|
| `frontend` | pass; 537 unit tests | pass; 537 unit tests |
| `e2e` (Chromium, Linux screenshots) | pass; 192 passed | pass; 192 passed |
| `rust` | pass; 5 tests | pass; 5 tests |
| `backend` | pass; 78 unit and 27 integration tests | pass; 78 unit and 27 integration tests |
| `stack` | does not run on branch pushes | pass; 6 passed |

Commits after `161d964` change only documents.

**Status: complete.** All mandatory checks pass on `161d964`. The merge into `main` still needs approval.

## Evidence by acceptance criterion

Unit tests are in `frontend/src`, browser specs in `frontend/tests`. Browser specs ran on Chromium, Firefox and WebKit unless the row says otherwise.

| Criterion | Evidence | Result |
|---|---|---|
| AC-01 | `project-files`: every property and untouched layer survives saving, reloading, exporting and importing; `project-reader.test`: reads back exactly what was packed | pass |
| AC-02 | `project-files`: the stored file of an earlier version opens (three files); `compat` in both directions against `c86eec7`, `0c313b9` and `dae1373` | pass |
| AC-03 | `project-reader.test`: reports a newer version even when other fields changed; `project-files`: a stored project that cannot be opened keeps its bytes; a refused file… changes nothing | pass |
| AC-04 | `project-files`: opens as a copy only after a question; a stored project with unknown information opens as a copy | pass |
| AC-05 | `project-reader.test`: refused documents, each without a technical message, before any image is read; `drawing-engine.opening.test`: rejects an invalid project before allocating anything | pass |
| AC-06 | `project-reader.test`: a wrong checksum alone is a concern, with another fault it is refused; `project-files`: a damaged file opens as a copy only after a question | pass |
| AC-07 | `project-files`: importing a project that is already stored keeps both | pass |
| AC-08 | `project-files`: closing the dialog while a file is decoded; a refused file… changes nothing; `open-requests.test`: cancelled at each waiting point; `project-reader.test`: stops at each check | pass |
| AC-09 | `project-files`: a refused file shows its reason, changes nothing, and the corrected file opens | pass |
| AC-10 | `engine`: over-budget import asks every time; `drawing-engine.opening.test`: keeps the previous document when an open fails; refuses an image that decodes to another size | pass |
| AC-11 | `project-files`: an export holds the active stroke and unsaved changes, and leaves the status alone | pass |
| AC-12 | `project-reader.test`: accepts a project exactly at both limits (small injected limits); `project-files`: a project over the limits is neither stored nor exported as a normal file (size simulated) | pass |
| AC-13 | `project-filename.test`; `project-files`: files get a safe name, and large ones mention earlier versions; a damaged file opens as a copy | pass |
| AC-14 | `project-files`: a stored project that cannot be opened keeps its bytes and exports them; `project-storage`: exports of projects that are not moved | pass |
| AC-15 | `project-storage`: a start reads no project file and writes nothing; opening, switching and uploading read one each (20 projects) | pass |
| AC-16 | `project-storage`: are moved with identical bytes and open, also without a preview or unreadable (Blob records are skipped on WebKit, which cannot store them in a test profile) | pass |
| AC-17 | `earlier-builds` with the real builds of all five commits. WebKit with `31e7896` **not run**: that build stores Blobs, which WebKit refuses in a test profile | pass, as in the matrix of design §7.4 |
| AC-18 | `project-storage`: an aborted save keeps the last version and never reports success | pass |
| AC-19 | `project-storage`: the second of two saves is refused (with a clock moved back); different projects in two tabs are both stored | pass |
| AC-20 | `project-storage`: a project deleted elsewhere stays deleted; `document-binding.test`: a deleted project does not come back | pass |
| AC-21 | `project-storage`: the second of two saves…; the other version can be opened instead; a failed copy changes nothing; a copy that storage confirms late; `save-as-copy.test` | pass |
| AC-22 | `project-storage`: leaving a refused document asks first, on every way out; reloading asks first while a write has no answer; closing a document by keeping a copy; `leave-document.test`; a cancelled switch asks nothing when the save fails later; `canvas`: staying in an unsaved document keeps the entered settings | pass |
| AC-23 | `project-storage`: overlapping changes; Rename asks again about a project that another tab moved and changed; `project-files`: renaming keeps the information | pass |
| AC-24 | `project-storage`: a blocked upgrade asks to close other tabs and then goes on | pass |
| AC-25 | `project-storage`: without storage the user can draw and export, and Retry works; an aborted save…; `recovery`: storage failure keeps artwork available; `storage-errors.test` | pass |
| AC-26 | The states are asserted across `project-storage`, `project-files` and `recovery`; "Autosave paused" in `stack/wasm` | pass |
| AC-27 | `project-storage`: slow storage is explained…; without storage… Retry works; a move that stops half way…; local projects that are still unknown are not called empty | pass |
| AC-28 | `project-storage`: exact list of marks after a slow and a failed start. The names are fixed text; normal starts are recorded by `perf/library-startup` | pass |
| AC-29 | T10 below: 200 starts and four full suite runs in turn, no stall, cause unresolved | pass |
| AC-30 | `project-dialogs`: every new dialog at 360 and 1440 px in both themes, by keyboard; the notice about an older tab moves nothing; `visual`; `stability`. The accessibility scan runs on Chromium only | pass |
| AC-31 | `project-storage`: everything local works offline once the app is loaded | pass |
| AC-32 | T12 and T13 above | pass, locally and in CI |
| AC-33 | `project-storage`: an interrupted move…; two tabs moving at once…; an empty second run in "a start reads no project file and writes nothing" | pass |
| AC-34 | `project-storage`: a late save of an earlier version is announced, never applied, and recovered once, also for a deleted project; `earlier-builds` | pass |
| AC-35 | `project-storage`: nine pairs of overlapping save, rename and delete | pass |
| AC-36 | `project-storage`: overlapping changes with delete second; Delete asks again about a project that another tab moved and changed | pass |
| AC-37 | `document-binding.test`: a refusal drops every save still waiting; opening again revives none; a late answer does not touch the next document | pass |
| AC-38 | `stack/wasm`: a document that was changed elsewhere and is damaged offers no copy (Chromium, real brush); `save-as-copy.test`: a warning that appears while the copy is stored survives | pass |
| AC-39 | `archive-directory.test`: stops within one input piece; `project-reader.test`: one that … is refused; without a project or with two | pass |
| AC-40 | `project-reader.test`: every broken image is refused; `project-files`: layer images that a browser would show incompletely are refused | pass |
| AC-41 | `project-files`: a project over the limits is neither stored nor exported as a normal file; `project-dialogs` | pass |
| AC-42 | `project-storage`: a save without an answer holds nothing up…; newer changes are saved once; `leave-document.test`; `document-binding.test` | pass |
| AC-43 | `project-storage`: opening, renaming and deleting without an answer free the interface; a move that stops half way; reading without an answer says that nothing was done; a large project may take long to check and is still duplicated | pass |
| AC-44 | `project-storage`: a newer database is never changed, also without a store this build expects | pass |
| AC-45 | `project-storage`: a recovered copy lives under its own identity; a late save…, for the deleted original | pass |
| AC-46 | `project-storage`: are moved with identical bytes… also unreadable; a late save… with unreadable bytes | pass |
| AC-47 | `document-binding.test`: stops new saves but lets a captured snapshot finish; a save that waited while its document closed…; `stack/wasm`: leaving a damaged document asks and writes nothing | pass |
