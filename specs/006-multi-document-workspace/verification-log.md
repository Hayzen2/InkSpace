# F006 — Multi-Document Workspace: Verification Log

Every result names the code it was run on. A check that did not run is listed as not run, never as passed.

## Environment

Windows 11 Home, 16 GB RAM, Node 22, Playwright 1.66.0 with at most two workers. During the work, 0.4 to 1 GB of memory was free, because other applications were open.

## Authorization

G4 was given on 2026-12-27 in a separate chat: implementation and local commits on `feat/006-multi-document-workspace`. Pushing, a pull request, dispatching CI and merging were excluded.

G6 was given on 2026-12-27 with conditions: once the second review has passed and all mandatory local checks are green, the branch may be pushed and CI with the full-stack job may be dispatched. On 2026-12-28 the conditions were made exact: the six WebKit failures and both cases of the empty library must be fixed first, although `main` has the first ones too. The time limits on the slow Windows machine are accepted as long as the same tests pass on Linux with the versions of CI. The correction of design §8 (a second question waits for the first one) is approved. A pull request, the merge and the completion entry in `docs/tasks.md` were excluded.

G8 was given on 2026-12-28 with conditions: a complete Firefox run, a review of the focus correction, of the library and of the fixed waits, and all 88 criteria. It covers the pull request, the merge through it, and the completion entry once CI on `main` has passed.

## T01 — Baseline (2026-12-27, application code of `c73275d`)

The branch was clean at `43cd901` and in sync with `origin`. That commit only adds documents and Git rules to `c73275d`. Its CI run 52097458262 passed. The attribution hook was active.

| Check | Result |
|---|---|
| Type check, build, ESLint, Prettier | pass |
| `npm test` | 665 passed |
| Full Playwright suite, Chromium, Firefox and WebKit | 952 passed, 2 skipped, 24.9 min |
| Rust, backend, full stack | see the local checks below. F006 does not change this code |
| *Resize canvas* follow-up | reproduced on `c73275d` in all three browsers when the specification was written (spec §2.5). Not repeated |

The two skipped tests are the opt-in `compat` and `earlier-builds` specs. The build was kept outside the repository for the comparisons below.

## Implementation

| Part | Where |
|---|---|
| T02 several documents in the engine | `234a508` |
| T03 one budget | `ded8261` |
| T04 to T10 app, unit tests, changed browser specs | `e3c6ac2` |
| T11 new browser specs, WASM spec | `e382a97` |
| T10 screenshots | `d19c95b` (Windows), `446223a` (Linux) |

T02 is one commit instead of two, and T04 to T10 are fewer and larger than planned. Autosave, copy, repair and opening change their owner in the same files, and an app between them would close the previous document again.

The plan asked for failing tests first. The three new browser specs were written after most of the code they test. That they can fail is shown by the faults below and by the defects they found, not by a first failing run of each.

### Differences from the design

- The rule for late results is in `session/document-owner.ts`, the confirmed writes of this tab in `session/own-writes.ts`, and rename and deletion of open projects in `session/library-changes.ts`. Each can be tested without a browser.
- Previews are in `editor/rendering/document-previews.ts`, because composing them is rendering.
- The deletion does not read the entry again before it starts. Its transaction compares the revision.
- A mark on the shown document also gives a short notice, once for each change.
- Markers lie in the upper left corner of a tab instead of beside its title. On phones, the triangle would have covered the title.
- Up to 430 px, the *Studio* button shows only its icon. Otherwise the header would need another row.
- A canvas larger than the whole budget says "Choose a smaller size", because closing documents would not help.
- A second question waits for the first one. The approved design let it answer the first with *Keep drawing*. That exchange of questions was the cause of N1 below, so `design.md` §8 was changed after its approval. The specification does not say which of the two applies.
- The settings that *New canvas* kept after *Stay* are gone, because nothing leads to them any more.

### Decisions made during the work

The 22 decisions were compared with the approved requirements. The verdicts are those of the second reviewer, who read the code and ran no browser. "Permitted detail" means that the specification leaves the point open.

| Decision | Verdict |
|---|---|
| T02 as one commit | No requirement applies. **Deviates from the plan** |
| T04 to T10 in fewer, larger commits | No requirement applies. **Deviates from the plan**: harder to review and to bisect. The history was not rewritten |
| Previews in a file of their own | Conforms, FR-DRW-07 |
| Owner note and own writes in files of their own | Conforms, FR-ISO-01, FR-ISO-02 |
| Rename and deletion of open projects in a file of their own | Conforms, FR-LBR-08 to 10 and 13 to 15 |
| `DrawingEngine.updateMeta` kept | Reversed: the method is removed |
| A failed stroke whose recovery is overtaken marks its document as possibly damaged | Conforms, FR-DRW-09, INV-3 |
| The document that is left is saved after the next paint | Conforms, FR-SWI-06 |
| Switching runs beside other actions, without "Working…" | Conforms, FR-SWI-07 |
| With autosave, closing goes on saving while the user draws | Conforms, FR-CLO-02 and 05. Several waiting closes could not each be cancelled (N3, corrected) |
| A duplicate waits for running saves, but does not hold later ones back | Conforms, FR-LBR-05 |
| A question is withdrawn and asked again when its reasons change | Conforms, FR-CLO-04 and 05. That a question of another document took its place did not (N1, corrected) |
| Closing the active document waits for an opening that was chosen later | Permitted detail, FR-CLO-09. It waited without end for one that was given up (D1, corrected) |
| A copy took the id of a project that is being opened: the open document is shown | Conforms, FR-DOC-03. A test was missing and was added |
| Kept settings of *New canvas* removed | Conforms, spec §13 |
| "Reload without waiting"; *Close document* without a second question | Permitted detail, FR-CLO-04, FR-EXT-05. The text did not mention unsaved changes (N6, corrected) |
| "Closing helps" only where it makes room | Permitted detail, FR-RAM-08 |
| State of a tab as a label on a hidden element | The reviewer could not judge it from the code, FR-TAB-03. Checked afterwards in Chromium: its accessibility tree has "1 of 2, saved" as the description of the tab. Not checked in Firefox, WebKit or with a screen reader |
| A deletion reads no entry of its own before it starts | Conforms, FR-LBR-13 |
| One notice when the active document was changed elsewhere | Permitted detail, FR-EXT-03 |
| Markers in the corner of a tab | Permitted detail, FR-UX-01 |
| *Studio* as an icon up to 430 px | Permitted detail, FR-LBR-04 |

### Tests changed outside spec §17.4

| Test | Change |
|---|---|
| `canvas`: the limit follows memory | "with the open project loaded" became "1 document is open" (AC-61) |
| `recovery`: storage failure keeps artwork | The question is reached by closing, because the library no longer asks |
| `project-storage` | "Open the other version" became "Open the newer version"; the new status texts also appear where two tabs act at once; one clock step is split |
| `stack/wasm`: damaged document | Reached by closing; same new label |
| `project-change`, `open-requests`, `thumbnail-repair` (unit) | New interfaces. The cases about waiting for a save before switching are gone with that wait |
| `project-storage` (unit) | The packed file is handed over as bytes |
| `drawing-engine.*`, `saved-project-compatibility` (unit) | They ask the document, because five methods of the engine that only tests called are gone |
| `project-storage`: newer changes are saved once | The library is visited once before storage becomes silent, so that it knows the project. The case that it does not know it has a test of its own |

**Fixed waits.** The plan excludes them, but six checks of the new browser specs contain one (100 to 1500 ms). Each one shows that nothing happens: no late opening, no second save, no write, no drawing. There is no event to wait for. A wait that is too short could miss a fault, but cannot make a test fail.

### Faults put in on purpose

Each was in the code for one run of the unit tests and taken out again. One of twelve went unnoticed: **undo steps not cleared on closing**. It is described below. Each of the others made at least one test fail: no session check for a late result, no binding check after a copy, the known revision taken from an entry read, the snapshot taken at the request, the preparation place held during the write, no release on closing, one view for all documents, decisions of a reload not checked again, content not compared after a deletion, a rename adopted by a document of another version, encoded pictures kept after closing.

### Undo steps of a closed document

The first round did not notice that `history.clear()` was missing in `EngineDocument.release()`. The question was whether that call is needed, or whether the garbage collector is enough. Heap snapshots of the built app in Chromium answer it. One of two documents got eight strokes (nine with silent storage) and was closed; the number is that of PNG texts still in memory after three forced collections:

| Build | Storage | Before closing | After closing | After the answer |
|---|---|---|---|---|
| Without the call | answers | 9 | 0 | 0 |
| Without the call | silent, *Close without waiting* | 10 | **9** | 0 |
| As committed | answers | 9 | 0 | 0 |
| As committed | silent, *Close without waiting* | 10 | 0 | 0 |

So the call is needed: a write without an answer keeps its document reachable for as long as storage is silent, and all undo steps with it. The code was right, and the test was missing. Now `drawing-engine.documents` checks, on a document the test still holds, that closing and disposing give up undo and redo steps, encoded layers, previews and canvases, also when an undo step is being restored. Without the call, three of these tests fail. The limit for undo memory stays with F014, and the calibration of the budget with F029.

## First independent review

A separate agent that had not seen the work before reviewed the whole change against the review focus. It found no deadlock and no second authority for open documents. All its findings were confirmed in the code.

| Finding | State |
|---|---|
| **Critical:** *Cancel* during a reload did not stop it. The page reloaded once the save had ended, and lost what the user had given up before | fixed, unit and browser test failed first |
| **Important:** while the newer version was decoded, the document could become a copy or be renamed and was replaced anyway; *Keep drawing* did not stop it | fixed, unit and browser test failed first |
| **Important:** a late answer to a deletion closed the document in the middle of a stroke | fixed, unit test failed first |
| **Important:** closed documents kept the encoded pictures of their layers in memory, unseen by the figures | fixed, unit test failed first |
| **Important:** Linux screenshots missing | made in the CI image, `446223a` |
| Minor: waiting twice when storage turns silent during a question; a failed save of the original reported for its copy; a snapshot that cannot be taken left "Unsaved" | fixed, unit tests failed first |
| Minor M2 to M4: no look at the stored project after closing showed the neighbour; *Save locally* looked at the shown document instead of that of the dialog; focus and page changed after the user had left the studio | fixed. Browser tests were added in the second round. With the old code put back, each of them fails |
| Minor M5: downloads and renames missing in the memory figures | fixed in two steps, see N5. The counting has unit tests; the three calls that use it have none, because the figures only inform and a missing call changes nothing else |
| Minor M8: `DrawingEngine.updateMeta` is used by tests only | removed in the second round, see below |

## Second independent review

A new agent that had not seen the work reviewed the corrected code. It confirmed the fixes above, except that M5 was incomplete, and found no overwritten or resurrected project and no pixel or undo step in a wrong document. Its first verdict was **not ready**, because of N1 and N2, and its second one too, because of R1. The third one was **pass**. Two corrections came after that. The reviewer passed the one of the tabs, found the first one of the library list **not ready**, and passed the second one. All its findings were reproduced or confirmed in the code. It ran unit tests and no browser, and did not check all 88 criteria again. Before it, the author's own second look had found D1 and D2.

| Finding | Correction and test |
|---|---|
| **D1, important:** a close that waited for an opening chosen later went on waiting after that opening was cancelled, if storage never answered it. The document could then not be closed at all | Only a request that is still wanted is waited for. `open-requests` (unit), `workspace-closing` |
| **D2, important:** when a late answer to a deletion closed the last document, the studio stayed open without a document, and a neighbour was not compared with storage | Deletions close documents the same way as the user does. `workspace-storage`, two tests |
| **N1, important:** the question of an older close took the place of an open one. The dialog then named the other project, and *Discard changes* gave up the wrong document | An open question stays until it is answered, and the next one waits. `use-closing` (unit), `workspace-closing` |
| **N2, important:** "Storage is slow…" appeared or stayed for an opening that the user had left, and hid other messages | It ends with its request. `use-documents` (unit) |
| N3: of two waiting closes only the latest could be cancelled | The earlier one is offered next. `use-closing` (unit) |
| N4: a question stayed after a late deletion had closed its document; buttons of dialogs about it did nothing | The question goes away, and the dialogs say that the document was closed. `use-closing` (unit) |
| N5: the write of a rename and the pictures of a waiting download were not counted | Counted. `memory-usage` (unit) |
| N6: the dialog about a deleted project did not mention unsaved changes (FR-EXT-05) | It does. `project-storage` |
| **R1, important** (found in the re-review): a double click on *Discard changes* also answered the question about the next document, whose work was then lost | The second half of a double click is ignored, as in the deletion dialog. `workspace-closing`; without the correction the page reloaded in all three browsers |
| R2: a reload ended without a word when the document it asked about was closed otherwise | It goes on with the next one. `use-closing` (unit) |
| R3: *Keep drawing* also closed a form that was opened after the closing began, and its values were lost | Only the dialog in which the closing began is closed. `use-closing` (unit) |
| Tabs: a double click on *Close*, or holding *Delete*, also closed the next tab. Its artwork was safe, but its undo steps were lost | Both close one tab only. `workspace-closing`; without the correction two tabs closed in all three browsers |
| R4: focus could be missed for a moment beside a reload | Not changed. The reviewer agreed that it needs no correction |
| **Library, important** (found by a browser test that failed now and then, after the review): the first save was requested while the project list was read, and confirmed after it. With silent storage, the library then said "Your first canvas awaits" although a stored project was open (FR-ERR-11 of F004). The order of answers is older than F006, but only F006 lets the user reach the library without a question while storage is silent | An empty library that misses a change reads the whole list, and says "Opening library…" until then. `use-library` (unit), with the orders of events of the reviewer; `project-storage`: a project stored while the list was read is not forgotten. Without the correction it fails in all three browsers. The first attempt covered only a hidden library |
| Methods of `DrawingEngine` that only tests called | `updateMeta`, `state`, `meta`, `serialize` and `integrity` removed. Tests ask the document, or read the state through the test kit |

**Rounding in WebKit.** The comparisons of pictures allow two steps of 255 in WebKit only. The matched measurement used the build of F005, which has no switch between documents in memory, and this build: three small documents, one stroke, undo and redo. In WebKit both differ from the first picture by exactly 2. In Chromium and Firefox both are equal. With a limit of 1, three tests fail in WebKit, and all three contain an undo.

## Acceptance criteria and their tests

**U** is a unit test, **W** `workspace.spec.ts`, **C** `workspace-closing.spec.ts`, **S** `workspace-storage.spec.ts`. Other names are browser specs.

| Criterion | Tests |
|---|---|
| AC-01 | W picture, undo steps, layer and view; S copy takes the place; U engine: any order of actions |
| AC-02 | U engine: look exactly the same after many switches; W translucent strokes, twenty switches |
| AC-03 | W open project is activated from the library; S its open document is the one the library shows; U use-documents: shows the open document |
| AC-04 | U workspace: agrees with the engine (3 seeds), U engine: any order of actions (5 seeds) |
| AC-05 | S a copy takes the place of its document; U save-as-copy |
| AC-06 | W the page starts without documents |
| AC-07 | W markers name the problem and move nothing; U document-state |
| AC-08 | W the active one stays in view with ten documents |
| AC-09 | W the menu has no list for one document; W ten documents |
| AC-10 | W tabs work with the keyboard; C question asked and cancelled; C a double click or a held key closes one tab only |
| AC-11 | W picture, undo steps, layer and view; U workspace: keeps view |
| AC-12 | W tool, brush, color and panel are the same in every document |
| AC-13 | W a switch between stored documents only draws |
| AC-14 | W the latest of several quick choices; U open-requests; U open-requests: nobody waits for a request that was stopped but never ends; U use-documents |
| AC-15 | W a held opening can be cancelled by the active tab |
| AC-16 | W a held opening can be cancelled by the active tab; W a slow project can be left |
| AC-17 | W the document that is left is saved, or not with autosave off |
| AC-18 | W storage problems of one document hold up no other |
| AC-19 | W a stroke ends in its document, and a held pointer draws nothing in the next |
| AC-20 | W a switch waits for an undo step; U engine: is refused during an undo step |
| AC-21 | W a download belongs to the document and moment it was chosen for |
| AC-22 | S another tab changes, renames and deletes projects |
| AC-23 | U version-check |
| AC-24 | S another tab changes, renames and deletes; C a changed project is never overwritten by closing; U document-binding |
| AC-25 | S a copy takes the place; `project-dialogs`; `project-storage`; the text about unsaved changes of a deleted project |
| AC-26 | S stores a newer version that takes the place; S the user keeps the document while it loads; S stores a damaged version; U open-requests |
| AC-27 | S its open document is the one the library shows |
| AC-28 | U engine: keep their own layers, active layer and undo steps; W picture, undo steps |
| AC-29 | C stored documents close at once; S without an answer concerns one document |
| AC-30 | S without an answer concerns one document; U autosave, thumbnail-repair, library-changes, version-check |
| AC-31 | U save-as-copy, document-binding, thumbnail-repair; S newer version takes the place |
| AC-32 | U engine: closing drops an undo step, drops the recovery of a failed stroke; U engine: gives up everything it held, also if it stays referenced |
| AC-33 | S a download that waits holds the moment it was chosen; W a download belongs to the document |
| AC-34 | S saving goes one by one; U autosave: the write of one holds up no other |
| AC-35 | S shows for each document what became of it |
| AC-36 | S goes one by one; S is given up with a document that is closed before its turn; U autosave |
| AC-37 | U autosave: taken at its turn, once for many changes |
| AC-38 | U autosave: does not change while it is packed, never during a stroke |
| AC-39 | S goes one by one; S of a hidden page; U save-preparation, U autosave: two at a time |
| AC-40 | U save-preparation; U autosave: a failed preparation |
| AC-41 | S without an answer; `project-storage`: newer changes are saved once; U document-binding |
| AC-42 | S every document waits for a locked database |
| AC-43 | S a copy takes the place, also when another one is shown |
| AC-44 | W a hidden page saves every unsaved document; S of a hidden page, one at a time |
| AC-45 | C the browser warns only while something could be lost |
| AC-46 | C stored documents close at once |
| AC-47 | C with autosave, closes after its last stroke is stored |
| AC-48 | C without autosave, all three choices |
| AC-49 | C failed save, closing without waiting, changed project; U leave-document |
| AC-50 | C without autosave; C a question is asked again when its reason changes; U use-closing; C a question keeps its document while another one is still closing |
| AC-51 | C closing without waiting stores the started save once; S given up before its turn; C a double click gives up the changes of one document only |
| AC-52 | C stored documents close at once; C the last tab leads to the library; U workspace: closes nothing when the neighbour cannot be shown; C the neighbour of a closed document is compared with storage; C a closing that ends later leaves the page the user went to |
| AC-53 | C closing beside an opening that is held; C closing goes on after an opening without an answer was left |
| AC-54 | C reloading asks about each document; C a reload that was cancelled does not happen later; U use-closing: reloading goes on when a document is closed otherwise |
| AC-55 | U leave-document: asks again about a document that changed after its decision |
| AC-56 | U engine: any order of actions, estimates with several documents |
| AC-57 | U engine memory: is never given up because time passes |
| AC-58 | W with little memory; U engine memory: nothing is allocated, no layer can be added |
| AC-59 | W over the limit is asked about only when it is alone; U engine memory: accepted over the budget |
| AC-60 | U engine memory: never let a switch use more than was checked |
| AC-61 | W what does not fit is refused, names the way out; U memory-refusal |
| AC-62 | U engine: leaves no pixels behind; U memory-usage |
| AC-63 | U engine memory: counts each image once; U memory-usage |
| AC-64 | W fifty switches leave nothing behind, and idle documents draw nothing |
| AC-65 | U engine: drops the pending frame; W a stroke ends in its document |
| AC-66 | W a failing, silent and refused save does not hold up a resized copy; W the values of a refused resize stay |
| AC-67 | U engine: equal layer ids keep separate previews |
| AC-68 | U engine: brings the previous one back when it fails; U workspace |
| AC-69 | U engine: marks only the document whose brush failed; stack: `wasm` with two documents |
| AC-70 | W open project is activated from the library; W starts without documents |
| AC-71 | `library-actions`: copies hold the last stored version |
| AC-72 | `library`: thumbnails; U thumbnail-repair |
| AC-73 | S a rename takes its turn; U library-changes, own-writes |
| AC-74 | S a rename takes its turn; U library-changes: a save that waits behind it |
| AC-75 | U library-changes; U autosave: the last title |
| AC-76 | U library-changes, project-change; `library-actions` |
| AC-77 | S deleting an open project asks again |
| AC-78 | S deleting an open project asks again; U library-changes: which version a decision covers |
| AC-79 | U library-changes: deleting an open project, also while drawing; S a deletion that is confirmed late |
| AC-80 | `library-actions`: deleting; U library-changes, project-change |
| AC-81 | W every painted frame shows one document |
| AC-82 | W markers name the problem and move nothing; `stability` |
| AC-83 | C tabs, their list and the question fit at every width; W the way back fits into the header; W ten documents |
| AC-84 | C tabs, their list and the question are accessible |
| AC-85 | W fifty switches; W twenty openings and closings |
| AC-86 | S all documents work offline and without a server |
| AC-87 | Local checks below |
| AC-88 | Switching times below |

## Switching times

Two documents with one layer and three strokes each, switched back and forth. Median of ten switches in ms, from the click until the frame after the new tab is active, in a 1440 × 900 window. F005 is the build of T01. Information only, no limit is set.

| Browser | 1280 × 800, F005 | now | 2480 × 3508 (A4, 300 DPI), F005 | now |
|---|---|---|---|---|
| Chromium | 62 | 14 | 348 | 21 |
| Firefox | 66 | 10 | 365 | 23 |
| WebKit | 257 | 38 | 826 | 61 |

Work of one switch in every browser and both sizes:

| | File reads | Entry reads | Writes | Encodings | New canvases | Images loaded |
|---|---|---|---|---|---|---|
| F005 | 1 | 1 | 0 | 2 | 3 | 3 |
| Now | 0 | 1 | 0 | 0 | 0 | 1 (a small preview of the page, not a layer) |

The counting runs W1 and W2 of `tests/perf` (Chromium) gave the same painted pixels, composited pixels, display draws, encodings and peak bytes for a long stroke as F005. The timing comparison and W3 to W5 belong to F029 and were not run.

## T12 — Local checks (2026-12-27)

The application code is that of `e3c6ac2`; the later commits hold tests, screenshots and documents.

| Check | Code | Result |
|---|---|---|
| Type check, build, ESLint, Prettier, Vitest | `e3c6ac2`, Windows | pass, 798 unit tests |
| Full Playwright suite, Chromium, Firefox and WebKit | working tree committed as `e3c6ac2` to `d19c95b`, Windows | 1140 passed, 2 skipped (opt-in specs), 27.8 min |
| CI job *frontend*, from a clean checkout in the CI image | `d19c95b` | pass, 798 unit tests. Node 26 of the image instead of 22 |
| CI job *e2e* in `mcr.microsoft.com/playwright:v1.66.0-noble` | `d19c95b` with the Linux screenshots of `446223a` | 390 passed, 6.4 min |
| CI job *rust* in `rust:1-bookworm` | `446223a` | 5 passed, `cargo fmt --check` clean. The WASM build ran in the stack images |
| CI job *backend* in `maven:3.9.11-eclipse-temurin-25` | `446223a` | BUILD SUCCESS, unit tests and 27 integration tests |
| CI job *stack*, Compose project of its own, real WASM brush | `446223a` | 7 passed |
| `compat` against F005 | `446223a` | 6 passed in three browsers |
| `earlier-builds` against `dae1373` | `446223a` | 3 passed in three browsers |
| F005 and this build on one origin, temporary script | `446223a` | 3 passed: an outdated save is refused in both directions, and the document here keeps its work and is marked |

`earlier-builds` was first run against F005 by mistake and failed. It checks builds that write to the old store, and F005 uses the current one. The temporary script covers F005.

**Screenshots.** Only those of spec §17.4 differ, on Windows and on Linux.

**Failures on the way.** No failure is left, and none is put down to chance. Runs before the last ones failed in tests of this work: comparisons that did not allow for the rounding of WebKit, a read of a large project that took longer than its limit, two missing waits, and one test that was too long. WebKit paints the edge of a line one step (of 255) differently when it repaints a part of the canvas, and another one after an undo. This was measured without a switch, and switching itself changed no value. Only the new comparisons in WebKit allow for these two steps; the other browsers compare exactly.

**Resources.** Docker Desktop was started for these checks and stopped again. The containers, images, network and volumes made for them were removed; the list of volumes is the same as before. Temporary servers, builds and scripts were removed.

## Known limitations

- After a change of another tab, deleting the last project shows "Opening library…" until the list was read again, and only then the empty library. The app cannot know earlier that nothing is left.
- Two deliberate, quick clicks on *Close* at the same place close one tab.

## Local checks after the corrections (2026-12-28)

These replace the results above for everything the corrections touch. The code is that of `e9a0f6a`, checked before it was committed. Linux means a clean copy in `mcr.microsoft.com/playwright:v1.66.0-noble`, the image of CI, with Node 22.23.4 and Playwright 1.66.0. The earlier Linux run had used the Node 26 of the image. Windows has the same Node version. The temporary browser profiles were kept in memory, see the failed runs below.

| Check | Where | Result |
|---|---|---|
| `npm ci`, ESLint, Prettier, type check, build | Linux | pass |
| Vitest | Linux | 823 passed |
| Playwright, Chromium, with the screenshots | Linux | 400 passed, 9.0 min |
| Playwright, Firefox | Linux | 385 passed, 1 skipped, 13.1 min |
| Playwright, WebKit | Linux | 379 passed, **6 failed**, 1 skipped, 11.4 min |
| The six WebKit tests that failed on Linux | Windows | 6 passed |
| Rust, backend, `compat`, `earlier-builds`, full stack | – | not repeated locally: the corrections change neither their code nor the database. CI runs the first two and the full stack |

This was corrected afterwards, see *Final corrections*. There is no single complete WebKit run without a failure on this code. The six failing tests are `controls`, *interaction states*: on Linux, WebKit does not move the focus with Shift+Tab from *Library* to *Home*. `main` (`c840e79`) fails the same check in the same way on Linux. CI runs Chromium only.

**Failed runs.** None of them counts as passed.

| Run | Result | Explanation |
|---|---|---|
| Windows, before the correction of the library, twice | Firefox 15 and 17 failed, WebKit 24 and 3 failed | Mostly timeouts. The machine was slow for every Windows program: a plain calculation took 1.7 to 15.6 s, and 0.4 s in the container on the same processor. An empty Firefox page took up to 7 s to open. The cause of the slowness is not known. The failed tests were not all traced one by one |
| Windows, Vitest | 812 passed, 3 failed (time limit of 5 s) | The same slowness. The three tests take 1 to 1.5 s on Linux. A longer limit was tried and taken back, because the plan excludes it |
| Linux, Firefox, before the correction of the library | 381 passed, 3 failed | One was the library fault described in the second review. The other two: *Mock cloud* copy and slow storage |
| Linux, Firefox, with the first correction of the library, profiles on disk | 383 passed, 2 failed | Storage did not answer in time. A single disk write took up to 338 ms in the container, in memory 2 ms. With the profiles in memory, and nothing else changed, all tests passed |

The *Mock cloud* copy also ran out of time on `main`: 1 of 8 runs, here 2 of 8. It is examined under *Final corrections*.

## Final corrections (2026-12-28)

Code: `5a9acc7`. The checks ran in the image of CI with Node 22.23.4 and Playwright 1.66.0, as above.

### Shift+Tab in WebKit on Linux

**Cause.** A fault of WebKit, not of the test and not of F006. A click makes the clicked text the starting point for the Tab key. Going back from the text inside a button, the first control is the button itself, so the focus stays there for good. A plain page with three buttons does the same: after a click on the text, Shift+Tab stays; after a click on the padding, or without a click, it moves. Links do the same, `summary` does not. On Windows, WebKit does not focus a clicked button, so the later `focus()` of the test sets the start. The app has no links.

**Correction.** `app/shift-tab-after-click.ts` focuses the clicked button again just before Shift+Tab moves on. That makes the button the start. It does so once after a click, only for the button that has the focus, in every browser.

| Test in WebKit on Linux | Before | After |
|---|---|---|
| `controls`, *interaction states*, all six | failed | passed |
| `keyboard-focus`: pages, library filters, document tabs | 3 failed | passed |
| `keyboard-focus`: a dialog | passed | passed |
| `keyboard-focus`: a button that its click disabled | not run | passed |

CI runs Chromium only and cannot find this fault again. `CLAUDE.md` therefore names `keyboard-focus` for all browsers.

### Library called empty

**Cause.** The library only remembered an unread change while it was hidden or already empty. When the last shown project went afterwards, it was called empty, although another project had not been read, because its read was slow or had failed.

**Correction.** It now remembers every change since the list was read. When the last shown project goes and there was such a change, the whole list is read, with "Opening library…" until then. Three unit tests failed before and pass now. The reviewer also ran about 190 random orders of events against the old and the new code: only the old one was wrong.

**Found by the review.** A project that had to wait for a running list was forgotten when the list arrived. If the list was older, the earlier title could stay until the next visit. Such projects are now read after the list. One unit test failed before and passes now. No project was lost or written twice in any of these cases; all of them concern only what is shown.

### Overlapping questions

The approved rule of design §8 has two more tests. `use-closing`: an answer counts only for its own document, also when it comes twice. `workspace-closing`: *Keep drawing* for one document asks about the next one, and both keep their strokes, their tabs and what is stored. With the rule removed, three unit tests fail.

### Copies of large pictures that run out of time

The tests *can be made of Samples / Mock cloud* sometimes fail, on `main` too. The step that takes too long is the opening of the copy, which has to decode a picture of 1500 × 1001 pixels. Nothing hangs: the page shows "Working…" and always finishes. With the processor slowed down four times, opening took 2.9 s here (at most 4.3 s, with a second browser running beside it) and 2.8 s on `main` (at most 3.1 s, alone). The test allows 5 s.

Both builds were compared in the same browser, taking turns, 8 to 14 times each. Medians in ms:

| Browser | Copying, `main` | Copying, F006 | Opening, `main` | Opening, F006 |
|---|---|---|---|---|
| Chromium | 479 | 481 | 525 | 570 |
| Firefox, samples | 640 | 1102 | 592 | 644 |
| Firefox, *Mock cloud*, another run | 490 | 522 | – | – |
| WebKit | 1601 | 1721 | 1307 | 1247 |

Copying in Firefox takes either about 0.6 s or about 1.1 s in both builds, so its median jumps. Opening in Chromium and Firefox seems to be about 50 ms slower here, which does not explain a wait of 5 s. Undisturbed, the whole test took 16.7 s on `main` and 16.1 s here (medians of five).

No fault of the app was found. The failures stay listed as unresolved and intermittent. The tests and their limits are unchanged.

### Independent review

A new agent reviewed the corrections, closing and library included. Verdict **pass**, and again **pass** for the changes made after its first report. It found nothing critical or important. Of its minor findings, one was fixed (projects that wait for the list), one comment was removed, and one is a known limitation (*Opening library…* after the last deletion). Its open question, a button that its click disabled, was measured: Shift+Tab goes to the right button in all three browsers, and a test was added. It ran unit tests and no browser.

### Checks

| Check, on `5a9acc7` | Result |
|---|---|
| Lint, format, type check and build | passed |
| Unit tests | 829 passed |
| Chromium with the screenshots, 2 workers | 406 passed |
| WebKit, 2 workers | 388 passed, **3 failed**, 1 skipped |
| WebKit, complete again with 1 worker | 391 passed, 1 skipped |
| Firefox, 2 workers | 390 passed, **1 failed**, 1 skipped |
| Firefox, complete again with 1 worker | 388 passed, **3 failed**, 1 skipped |
| `compat` against the build of `main` | 6 passed in three browsers |
| `earlier-builds` against `dae1373` | 3 passed. A first attempt failed because it used port 4190, which Firefox and WebKit block |
| Rust, backend, full stack | not repeated locally, see *CI on the branch* |

There is no complete Firefox run without a failure on this code. All failures are waits that ran out. No test failed in both runs of the same browser:

| Failed test | Run | Alone afterwards, 1 worker |
|---|---|---|
| Copies of *Samples* and of *Mock cloud* | WebKit, 2 workers | 3 of 3 passed each |
| `workspace-storage`, *without an answer concerns one document only* | WebKit, 2 workers | 3 of 3 passed |
| `library-actions`, *names are cleaned, limited and shown as text* | Firefox, 2 workers | 3 of 3 passed |
| Copies of *Samples* and of *Mock cloud* | Firefox, 1 worker | not repeated after this run; see the comparison above |
| `project-files`, *a stored project with unknown information opens as a copy* | Firefox, 1 worker | 20 of 20 passed |

An earlier Chromium run, on `0557947`, had one failure: the copy of *Samples* did not open within 5 s.

The last failure in the table was new, so it was examined. The card had been clicked, but the question did not come within 5 s, and the page showed neither "Working…" nor the notice about slow storage. With events logged and one fifth of a processor, it passed 30 of 30 times here and 30 of 30 on `main`, and the app asked at most 0.5 s after every click. Reading the code showed no way for the click to be dropped here without a message. **The cause is not known.** It was seen once.

The speed of the machine changed a lot during these runs: the same test took between 2 and 17 s in one series.

## CI on the branch (2026-12-28)

Commit `7773232`. Its code is that of `5a9acc7`; only documents were added.

| Run | Started by | Jobs | Result |
|---|---|---|---|
| [52250341226](https://github.com/Hayzen2/InkSpace/actions/runs/52250341226) | push | frontend, e2e, rust, backend | passed; the stack job does not run on branch pushes |
| [52250339522](https://github.com/Hayzen2/InkSpace/actions/runs/52250339522) | by hand | the same and stack | passed |

In both runs: 829 unit tests, 406 browser tests in Chromium with the screenshots, 5 Rust tests, 78 unit and 27 integration tests of the backend. No test was repeated. CI runs neither Firefox nor WebKit.

**Rust brush.** The stack job built the WASM brush from source, started all services in Docker and passed all 7 tests in Chromium. They check that the page draws with *Rust / WASM*, that strokes in two documents of different size stay in their own, and how damaged brush memory is handled. The e2e job has no WASM build, so its drawing tests cover the Canvas 2D brush.

## Final verification before the merge (2026-12-28)

Code: `88b688f`. Clean container of the CI image, Node 22.23.4, Playwright 1.66.0, at most two workers, one suite at a time.

### Firefox

The timeouts had causes in the tests. No fault of the app was found.

| What was seen | Cause | Correction |
|---|---|---|
| Copies of *Samples* and *Mock cloud* use up 60 s, also on `main` | The helper that reads stored files sent every byte as a number of its own. In Firefox this took 9 to 18 s of about 20 s | It sends base64 now. The test compares the same bytes. Ten runs took 5 to 11 s, before 14 to 48 s in eight runs |
| `foundation`, *the dialog does not move or resize*, failed once in the first complete run | The test answered the request 22 ms before it arrived (seen in the trace), so nothing answered it. With a handler that is 300 ms late it always failed, in Chromium too | The test waits for the request. It passes with the late handler |

This replaces the explanation under *Copies of large pictures that run out of time*: opening the copy was not the slow step in these runs. The limits, the assertions and the number of attempts are unchanged.

The copy tests find real faults: a copy that keeps its cloud link, that goes on after it was cancelled, that cannot be read or that is never shown makes both fail.

The single failure of `project-files` (*unknown information opens as a copy*) did not come back. Its cause stays unknown. `docs/tasks.md` lists a stall of the first storage read in Firefox that may be the same; that is not shown.

### Shift+Tab after a click

`shift-tab-after-click.ts` is unchanged. It acts only on Shift+Tab, only once after a click, and only while the clicked button has the focus. So it takes the focus from no other control and undoes no change made by the app. A removed button never has the focus, and a disabled one cannot get it. Its two listeners live as long as the page and hold the button weakly. There is no check for a browser in it.

Two tests are new: the focus was moved after the click, and the clicked button was removed. With the call removed, all six *interaction states* and three `keyboard-focus` tests fail in WebKit. With it, both specs pass in all three browsers.

### Library

- **Unsaved drawing.** With an open drawing whose first save was not confirmed, or whose project another tab deleted, the empty library said "Your first canvas awaits". It now says "Your drawing is not saved. It is still open in the studio." Three browser tests cover a silent save, automatic saving turned off, and the deletion. They failed before.
- **Many changes of another tab.** An empty library started one list read for each, all at once: four changes, four reads. It now reads once and then once more for all of them. The unit test failed before.

Late answers, deletions and titles were checked by the reviewer with 60,000 random orders of events against the library: no deleted project came back, nothing was forgotten, and at most 11 answers were needed to come to rest.

### Fixed waits in the new tests

Five of the six are gone. The tests now wait until the timers of the page have run, the held images have loaded and the next frames are done. Each was checked with a fault put in on purpose, and each finds it.

One stays: *a slow project can be left for an open one* watches for 500 ms that nothing opens, because a stopped opening leaves nothing to wait for. **This test had been blind:** its helper let the database transaction end, so the held read always failed and the test passed even if a stale opening went on. The helper now keeps the transaction open, and the test finds that fault.

### Independent review

A new agent reviewed the corrections. Verdict **pass**, nothing critical or important. Of three minor findings, two were corrected: the message for a project deleted elsewhere, and a focus test that expected too little. The third stays: with automatic saving off, an untouched canvas also counts as not saved, which is true. The reviewer ran no browser.

### Results

| Check | Commit | Result |
|---|---|---|
| Firefox, complete | `7523e29` | 395 passed, **1 failed** (the request above), 1 skipped |
| Firefox, complete, after the correction | `88b688f` | **396 passed**, 1 skipped |
| WebKit, complete | `7523e29` | 396 passed, 1 skipped |
| Chromium with the screenshots, complete | `7523e29` | 411 passed |
| `foundation` in all three browsers | `88b688f` | passed. It is the only file changed after `7523e29` |
| Unit tests | `7523e29` | 830 passed. A run before had two failures in `workspace`, seeds 2 and 3. Their message was not kept. The seeds are fixed, and the tests passed in the next four runs, in about 1 s of the 5 s allowed |
| Lint, format, type check, build | `7523e29` | passed |
| CI: [52274471953](https://github.com/Hayzen2/InkSpace/actions/runs/52274471953), push | `88b688f` | passed: 830 unit, 411 browser, 5 Rust, 78 + 27 backend tests |
| CI with the full stack: [52274472467](https://github.com/Hayzen2/InkSpace/actions/runs/52274472467) | `88b688f` | passed: the same, and 7 of 7 against Docker with the Rust brush |

The skipped test checks accessibility with a tool that runs in Chromium only, where it passes. `compat` and `earlier-builds` were not repeated: reading, writing and the database are the same as in their last run.

**Acceptance criteria.** AC-01 to AC-88 are met by the tests listed above, on this code. AC-88 only asks that the times are recorded. The exceptions accepted earlier stay: time limits on the slow Windows machine.

## Follow-up of *Resize canvas* (F007)

AC-66 passed in all three browsers: with a failing, a silent and a refused save, no question appears and the resized copy opens. After a refusal for memory, the form keeps its values. It passed again on `88b688f`. The removal of the note under F007 in the backlog was approved on 2026-12-28, and only the note was removed.

## Merge (2026-12-28)

| Step | Result |
|---|---|
| Pull request [#7](https://github.com/Hayzen2/InkSpace/pull/7), head `52af84f` | Runs [52277014326](https://github.com/Hayzen2/InkSpace/actions/runs/52277014326) and [52277065293](https://github.com/Hayzen2/InkSpace/actions/runs/52277065293) passed. The stack job does not run for pull requests |
| Merge commit `e1362f7` | Same content as `52af84f`. `main` had not changed since the branch was made |
| CI on `main`: [52278183301](https://github.com/Hayzen2/InkSpace/actions/runs/52278183301) | All five jobs passed: 830 unit, 411 browser, 5 Rust, 78 + 27 backend tests, and 7 of 7 against Docker with the Rust brush |

F006 is complete. The branch is kept.

## Open

Not run, and not claimed as passed: the timing comparison and the workloads W3 to W5 (F029). Deferred: a limit for undo memory (F014), calibration of the budget and suspending documents (F029).
