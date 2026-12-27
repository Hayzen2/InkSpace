# F005 — Project Library and Management: Verification Log

> **Commit hashes:** this log keeps the hashes that its tests and CI runs used. Some of these commits were rewritten later to change their messages only. [The commit history map](../../docs/commit-history-map.md) lists the current hash of each one.

Every result names the commit it was run on. A check that did not run is listed as not run, never as passed.

## Environment

Windows 11, 16 GB RAM, Node 22, Playwright 1.66.0. Playwright always with at most two workers. The host has no MSVC linker and no Java 25, so the Rust and backend checks run in Docker.

## T01 — Baseline (2026-12-26, `0606913`)

The application code is that of `dd5e34a`; `0606913` adds documents only, and its CI run 51922066607 passed. `main` has not moved since. About 1 GB of memory was free, because other applications were open.

| Check | Result |
|---|---|
| `npm run build`, `npm run lint`, `npm run format:check` | pass |
| `npm test` | 33 files, 537 tests passed |
| Full Playwright suite, Chromium, Firefox and WebKit | 553 passed, 2 skipped, 1 failed, 22.5 min |
| `cargo test`, `mvn -B clean verify` | not run for the baseline: F005 does not touch this code, and Docker was not running. See T10 |

**The failure:** `presets.spec.ts`, "a blocked database does not stop creation", on Firefox. The start page did not show its list within 5 s, before the test had done anything of its own. This looks like the Firefox startup stall that F001 and F004 recorded and could not explain. The test then passed 10 of 10 times by itself. Unit tests ran beside this suite and little memory was free, which may have contributed.

The reference of F004 is 554 passed and 2 skipped, so this failure is the only difference.

The production build of this commit was kept in a temporary folder for the checks against F004.

## T02 to T09 — Implementation (2026-12-27)

| Task | Commit |
|---|---|
| T02 names, search, order | `6d2a58b` |
| T03 shape of previews | `2a47929` |
| T03 repair, T05 order of answers, T06 steps of a change | `05b9e43` |
| T03 to T08 storage, tabs, actions, library, dialog; tests of D9 and D10 | `91c17f4` |
| T09 browser specs and Windows screenshots | `8240b2d`, `dc19dfd` (Linux screenshots, one test fix) |
| T10 documents and diagrams | `8cd22a8` |

The plan asked for one commit for each action. `91c17f4` holds them together, because the storage interface and the only code that uses it replaced each other, and parts of it do not build. The three commits before it were type-checked and unit-tested on their own.

Rules, storage, repair, order of answers and steps were written with unit tests that failed first. The browser specs were written after the interface. `library.spec.ts` was run against the F004 build first: 15 of its tests failed there and 3 passed before the run was cut off. `library-actions.spec.ts` and `library-tabs.spec.ts` were **not** run against F004; they were tested later with faults put in on purpose (see the independent review).

### Tests changed outside D9 and D10

`project-storage`: "Delete / Rename asks again about a project that another tab moved and changed" opens the dialog before the other tab changes the project. Tabs now tell each other, so a dialog opened afterwards is already up to date and nothing has to be asked. The assertions are the same.

### Defects found on the way

| Defect | Found by | State |
|---|---|---|
| No checkerboard behind transparent artwork, because another style won | `library`: frames of one size | fixed in `91c17f4` |
| The list of a dropdown was measured before it was visible, so its width would jump on the next scroll | review of the screenshot | measurement removed; long names use two lines |

### Protections removed on purpose

Each of these was removed for one run of the unit tests, and each made at least one fail: the lock, the check for a cancelled step, the end of a cancelled change, the number of an answer, the number of a list, the stored thumbnail in a rename, the revision in a repair, and in the repair the second check, the change counter, the binding and the session. The last two were caught only after a test for each was added.

### 200 projects (recorded, no limit set)

Chromium, median of 6, two rounds, in ms, until the result is on the page.

| Build | Show list | Search | Rename | Duplicate |
|---|---|---|---|---|
| F004 | 39, 39 | 11, 11 | 55, 54 | 55, 55 |
| F005 | 50, 42 | 12, 12 | 63, 62 | 42, 49 |

These are differences on one machine, not a calibration. F029 stays open.

## T10 — Local verification (2026-12-27)

| Check | Commit | Result |
|---|---|---|
| Clean export: `npm ci`, lint, format, build, unit tests | `8cd22a8` | pass; 40 files, 665 tests |
| Full Playwright suite, three browsers, Windows | app code of `8cd22a8` | 921 passed, 2 skipped, 4 failed, 24.4 min. See below |
| Chromium suite in `mcr.microsoft.com/playwright:v1.66.0-noble` | `8cd22a8` | 315 passed, 2 failed, 5.0 min. See below |
| `earlier-builds` against `dae1373`, three browsers | `8cd22a8` | 3 passed |
| `compat` against the F004 build, both directions, three browsers | `8cd22a8` | 6 passed |
| F004 and F005 open at the same time, three browsers (temporary script) | `8cd22a8` | 3 passed |
| `cargo test` in `rust:1-bookworm` | `8cd22a8` | 5 passed |
| `mvn -B clean verify` in `maven:3.9.11-eclipse-temurin-25` | `8cd22a8` | BUILD SUCCESS; 78 unit and 27 integration tests. An earlier try stopped at an incomplete download, before the integration tests |
| Compose stack in its own project, then `tests/stack`, Chromium | `dc19dfd` | stack healthy; 6 passed |
| **Repeated on the final code:** full Playwright suite, three browsers, Windows | `dc19dfd` | **925 passed, 2 skipped, 0 failed**, 25.3 min |
| **Repeated on the final code:** Chromium suite in the Playwright image of CI | `dc19dfd` | **317 passed, 0 failed**, 5.6 min |

The 2 skipped tests were skipped in the baseline, too. Containers, images, networks and volumes made for these checks were removed; volumes and images that existed before are untouched. Docker Desktop was started for them and stopped again.

**The 4 failures on Windows** were two new tests, each on two browsers. One read a notice while it still said "Working…", one drew before the canvas was visible. Both now wait for the state itself. With the other tests that had the same weakness, they then passed 60 of 60 repeated runs on the three browsers.

**The 2 failures on Linux** were one mistake in a new helper. The way into the library lists the projects twice, and the second time could move the earlier project before the test did. The start page lists them once (measured: 2 tries against 1). Repeating did not show the failure again: the old helper passed 80 of 80. The fix therefore rests on the measured cause, not on a failure that disappeared.

`earlier-builds` cannot run against `dd5e34a` as planned. It checks builds that write to the old store, and F004 uses the current ones. The temporary script covers F004: its outdated save is refused, its copy appears here, and it opens a copy made here.

For a short time during development, up to four Playwright workers ran at once, by mistake. All results in this table come from runs with at most two.

## Final review

By the author, over the whole difference. Besides the two defects above, it found nothing that had to be fixed.

## Independent review (2026-12-27, `0606913..be533fd`)

A separate reviewer, another AI agent without the author's context, read the whole difference and ran small tests against fake storage. It started no browser. It found no fault in transactions, revision checks, byte-exact copies, thumbnail repair, cancelled moves or the release of resources. `CLAUDE.md` only gained rows in its table of specs; no rule was weakened.

| Finding | Test that failed before the fix | State |
|---|---|---|
| An older message showed in the dialog of another project, and hid the state of a retry | `library-actions`: a message is not taken for the result of something else | fixed |
| A project that could not be moved and was saved again by an old tab was deleted without a new question. Not new in F005 | `library-actions`: a project an earlier version saved again… (three tests) | fixed |
| A project deleted while the library tried to move it showed up again until the next list | `library-actions`: a project deleted while the library tries to move it stays away | fixed |
| After an overtaken visit and a list that could not be read, messages of other tabs were ignored until the next good visit | `library-tabs`: a list that could not be read does not stop the library from following | fixed |
| A document tab kept the old name, or stayed for a project that is gone | `library-tabs`: document tabs follow a project… | fixed |
| The second half of a double click confirmed the deletion of a newer version (suspected by the reviewer, confirmed by the test) | `library-actions`: is not confirmed by the second half of a double click | fixed |
| The comment of the save queue claimed more than is true | – | fixed |
| A late result can expire unseen in 4.5 s while another question is open. Those questions do show it | – | left as it is |
| The browser does not warn when the page is left while a duplicate is being stored. Rename and delete never warned either | – | left as it is; the copy is complete or absent |

All fixes are in `4036fbc`.

### Existing test outside D9 and D10

The reviewer and the author compared "asks again about a project that another tab moved and changed" with its earlier version. It still checks that the export holds the bytes stored before, that the question or refusal names the change, and that entries and files are the same afterwards. Only the moment of opening the dialog changed.

### Faults put in on purpose, against the two specs that never ran on F004

Each fault was put into a copy of the app, built, and run against all 84 tests of `library-actions` and `library-tabs` on Chromium. The build without a fault passed 84 of 84.

| Fault | Tests that failed |
|---|---|
| No lock after an unknown result | locks the project…; moving a project… |
| Closing the dialog does not stop the action, or it goes on and stores later | end with the dialog only…; can be made of Samples / Mock cloud… |
| A silent check, or a silent wait for an earlier save, goes on later | that only read end after 10 s…; does not start while an earlier save… |
| Earlier saves are not waited for | does not start while an earlier save… |
| A copy differs in one byte, or takes the date of the original | hold the same bytes…; of projects that cannot be opened normally… |
| Rename stores the picture it read earlier | keep a picture that was repaired… |
| Save, or delete, ignores the revision | nothing brings the project back; asks again about a newer version |
| A late result does not wait, or an ended action closes any dialog | waits for other dialogs…; leaves a dialog alone… |
| The tab of a deleted project stays | closes the document tab… |
| An overtaken answer, or an overtaken list, is used | never brings back a deleted project; shows the newer state… |
| Copies, or deletions, are not announced | a change in another tab appears… |
| Refused saves, or refused deletions, are announced | a refused change is not announced |
| A message during a read, or during an action, is dropped | loses no message…; a message while an action prepares its file… |
| A hidden library reads; nothing is read when it is seen again; a message reads the whole list | a hidden page and the studio read nothing…; a change in another tab… |

At first, three faults were not caught as they should be: refused saves that are announced, a silent rename that goes on, and reads of a hidden library. The first two showed tests that were too weak, which are now stricter. The third was a fault that a second check in the app made harmless; with both checks gone it is caught.

Limits of this evidence: Chromium only, one fault at a time. When a silent wait for an earlier save goes on, the rename is not caught by a test, because the revision check refuses it anyway.

### Checks repeated on the code of `4036fbc`

| Check | Result |
|---|---|
| lint, format, build, unit tests | pass; 40 files, 665 tests |
| Full Playwright suite, three browsers, Windows | **952 passed, 2 skipped, 0 failed**, 25.4 min |
| `earlier-builds` against `dae1373`, three browsers | 3 passed. Earlier tries failed on Firefox and WebKit because the test server used port 4190, which browsers block |

`compat` and the side by side run with F004 were not repeated here, but before the merge (see below). Rust, backend, stack and the Linux image ran in the remote CI instead of locally.

## Remote verification (2026-12-27, `4036fbc`)

| Run | Started by | Jobs | Result |
|---|---|---|---|
| 52072527570 | push | frontend, e2e, rust, backend (stack runs only on `main` or when started by hand) | **success** |
| 52072526383 | started by hand | frontend, e2e, rust, backend, stack | **success** |

Counts, the same in both runs: 665 unit tests, 326 Chromium tests in the Playwright image, 5 Rust tests, 78 unit and 27 integration tests of the backend. The stack job passed its 6 tests. No job was repeated and no run gave a warning.

## Compatibility before the merge (2026-12-27, build of `4036fbc`)

Three browsers, two workers, with real builds of F004 (`dd5e34a`) and of the version before it (`dae1373`). **30 passed, 0 failed.** This Windows machine has no WASM brush, so these builds drew with the Canvas 2D brush.

| Check | Result |
|---|---|
| `compat` against F004, both directions | 6 passed |
| `earlier-builds` against `dae1373` | 3 passed |
| Temporary spec, builds on one origin with shared storage: 7 tests | 21 passed |

What the 7 tests of the temporary spec check. It is not part of the repository.

- Both versions edit one project: the later save is refused and kept as a copy, in both directions.
- A project F004 changed is deleted here only after a new question. The save of the F004 tab is then refused, and the project stays deleted.
- A project F004 changed is not renamed here.
- F004 neither deletes nor renames a version of this build it has not seen.
- A project the version before F004 saved again before it was moved is deleted only after a new question. The move keeps its newest bytes and date.
- A project F004 moved and renamed first is deleted here only after a new question.
- F004 and this version move five projects at once: each is moved once, with identical bytes.

## Merge and completion (2026-12-27)

[Pull request #6](https://github.com/Hayzen2/InkSpace/pull/6) was merged as `6eb0bce`. `main` had not moved, so the merge holds exactly the content of the branch head `89cafd2`. After `4036fbc`, only documents changed.

| Run | Commit | Started by | Jobs | Result |
|---|---|---|---|---|
| 52073255679 | `89cafd2` | push | frontend, e2e, rust, backend | **success** |
| 52081091102 | `89cafd2` | pull request | frontend, e2e, rust, backend | **success** |
| 52081758094 | `6eb0bce` | push to `main` | frontend, e2e, rust, backend, stack | **success**, first attempt |

Counts on `main`: 665 unit tests, 326 Chromium tests in the Playwright image, 5 Rust tests, 78 unit and 27 integration tests of the backend, 6 tests against the stack.

**Status: complete.** All 67 acceptance criteria pass. The commit that adds this section changes only documents; its own CI run cannot be named here.

## Remaining limitations

- Deleting is permanent. There is no trash.
- An exported copy that was never saved holds the name of the original inside the file.
- Thumbnails that F004 stored with a wrong shape are made again only when their project is opened.
- Tabs of F004 send no messages. Their changes show up when the library becomes visible again.
- The Firefox startup stall of the baseline is still unexplained. It did not occur in the three full runs of this feature.
- A late result can expire after 4.5 s while another question is open, and leaving the page while a duplicate is being stored gives no warning (see the independent review).
- Performance and memory limits are not calibrated (F029).

## Evidence by acceptance criterion

`library`, `library-actions`, `library-tabs` and the other names without an ending are browser specs. Names ending in `.test` are unit tests. "Existing" means that the test was there before this feature.

| Criterion | Evidence | Result |
|---|---|---|
| AC-01 | `library`: of 200 projects is read once…; `library-tabs`: projects of an earlier version… | pass |
| AC-02 | `library`: shows name, source, date, size…; `project-title.test`: a project without a name | pass |
| AC-03 | existing `project-storage` (storage problems), `stability`, `recovery`, `visual` slow-storage | pass |
| AC-04 | `library-tabs`: a new, a saved and an imported project need no new list | pass |
| AC-05 | `library-tabs`: a change in another tab appears after reading just that project | pass |
| AC-06 | `library-tabs`: a hidden page and the studio read nothing…; without messages between tabs… | pass |
| AC-07 | `library`: shows … which projects are open; `library-actions`: closes the document tab… | pass |
| AC-08 | `library`: offers samples and mock cloud projects no renaming and no deletion; `library-view.test`: filters by source | pass |
| AC-09 | `library`: keeps filter, search, order and view… | pass |
| AC-10 | `library`: of 200 projects…; stays on a card that another tab moves | pass |
| AC-11 | `geometry.test`: preview sizes; `renderer.test`: leaves hidden layers out | pass |
| AC-12 | `library`: show the whole artwork…; screenshots `library-projects` | pass |
| AC-13 | `library`: show the whole artwork, or a placeholder… | pass |
| AC-14 | `library`: are made again on opening…; `project-storage.test`: changes only the picture and keeps fields it does not know | pass |
| AC-15 | `library-actions`: pairs with a repair; `library`: that cannot be stored disturb nothing | pass |
| AC-16 | `thumbnail-repair.test`: live rasters unchanged, nothing after a stroke; existing `drawing-engine.strokes.test`: previews during a stroke | pass |
| AC-17 | `project-title.test`: compares without case…; `library`: find names… | pass |
| AC-18 | `library-view.test`; `library`: the four orders are named in full… (accessible name read in Chromium only); `dropdown` | pass |
| AC-19 | `library-tabs`: a search also applies to what other tabs change | pass |
| AC-20 | `library`: of 200 projects is read once; finding, sorting and changing the view read nothing | pass |
| AC-21 | `library-actions`: are named without moving the dialog… (five states) | pass |
| AC-22 | `library-actions`: that only read end after 10 s…; `project-storage`: a large project…, a sample may take long…; `project-change.test` | pass |
| AC-23 | `library-actions`: end with the dialog only while nothing is stored; can be made of…, or cancelled | pass |
| AC-24 | `library-actions`: locks the project, and is stored and reported once; can still turn out as a failure | pass |
| AC-25 | `library-actions`: an action that ends leaves a dialog alone that was opened since | pass |
| AC-26 | `library-actions`: are cleaned, limited and shown as text; `project-title.test` | pass |
| AC-27 | `library-actions`: are cleaned, limited and shown as text | pass |
| AC-28 | `library-actions`: reach the card, the document tab, the entry and the file; existing `engine`: renaming the open project in the library | pass |
| AC-29 | `library-actions`: do not change on an older version or a damaged project | pass |
| AC-30 | `library-actions`: hold the same bytes and live on their own | pass |
| AC-31 | `library-actions`: are made of what is stored, not of what the library shows | pass |
| AC-32 | `project-title.test`; `library-actions`: continue the series of names | pass |
| AC-33 | `library-actions`: hold the last stored version after leaving without saving | pass |
| AC-34 | `library-actions`: of projects that cannot be opened normally keep every byte | pass |
| AC-35 | `library-actions`: can be made of Samples / Mock cloud, or cancelled… | pass |
| AC-36 | `library-actions`: are not made without room, and the original stays | pass |
| AC-37 | `library-actions`: hold the same bytes… (one entry read, one write, nothing else); `library-tabs`: projects of an earlier version… | pass |
| AC-38 | `library-actions`: asks with the name, and does nothing without a clear yes | pass |
| AC-39 | `library-actions`: asks again about a newer version, and then deletes it; a project an earlier version saved again…; is not confirmed by the second half of a double click | pass |
| AC-40 | `library-actions`: closes the document tab, and nothing brings the project back; `project-storage`; `earlier-builds` | pass |
| AC-41 | `project-storage`: 9 overlapping pairs; `library-actions`: the 16 pairs with a duplicate or a repair | pass |
| AC-42 | existing `engine`: rapid switching, over-budget import, failed open; `library`: uses the last of several clicked projects; `project-storage`: cancelled switch | pass |
| AC-43 | `library`: a project that is gone says so and removes its card | pass |
| AC-44 | existing `engine`: documents and tabs; `project-storage`: leaving a refused document asks first | pass |
| AC-45 | `library`: each operation gives a new date… (an export leaves the database identical); existing `project-files`: a stored project that cannot be opened keeps its bytes | pass |
| AC-46 | `library`: the focus (three tests); `project-dialogs` | pass |
| AC-47 | `library`: … fit and are accessible, light and dark, with best-practice rules; `project-dialogs` (Chromium) | pass |
| AC-48 | `library`: … fit and are accessible, at five widths; `library-actions`: the dialog keeps its size; `stability` | pass |
| AC-49 | `visual` and `dropdown`: only `drop-1280` and `drop-390` changed, six files added for each system | pass |
| AC-50 | `library`: everything in the library works offline and without the server | pass |
| AC-51 | `project-storage`: a newer database is never changed; `library-actions`: … not changed by a copy or a repaired picture | pass |
| AC-52 | `library`: leaving again and again leaves no listeners or object addresses behind | pass |
| AC-53 | the tables of T10 | pass |
| AC-54 | `library`: each operation gives a new date or keeps the old one | pass |
| AC-55 | `library-actions`: on a card change only after a change was stored | pass |
| AC-56 | `library-tabs`: never brings back a deleted project; shows the newer state of a renamed project (single read and list each); `project-news.test` | pass |
| AC-57 | `library-tabs`: loses no message that arrives meanwhile (both reads); a message during a running action, or while it prepares its file, is not lost | pass |
| AC-58 | `library`: are not repaired when…; drawing or renaming during the check…; `thumbnail-repair.test`: nothing is stored when… (13 cases). Becoming a copy is covered by the unit test only | pass |
| AC-59 | `library`: of a project that opens only as a copy stay as they are; `thumbnail-repair.test`: it may be damaged, not opened as this project | pass |
| AC-60 | `library-actions`: keep a picture that was repaired while the file was prepared; `project-storage.test` | pass |
| AC-61 | `thumbnail-repair.test`: live rasters, only logs a failure; `library`: that cannot be stored disturb nothing | pass |
| AC-62 | `library-actions`: moving a project of an earlier version (four tests); `project-change.test` | pass |
| AC-63 | `library-actions`: an action does not start while an earlier save has no answer | pass |
| AC-64 | `library-actions`: is found out by reloading, and nothing is repeated (for deleting) | pass |
| AC-65 | `library-actions`: waits for other dialogs and leaves other work alone | pass |
| AC-66 | `library-actions`: hold the same bytes and live on their own | pass |
| AC-67 | `library-tabs`: projects of an earlier version are shown first and then moved one by one, once | pass |
