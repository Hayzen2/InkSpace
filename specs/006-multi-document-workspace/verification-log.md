# F006 — Multi-Document Workspace: Verification Log

Every result names the code it was run on. A check that did not run is listed as not run, never as passed.

## Environment

Windows 11 Home, 16 GB RAM, Node 22, Playwright 1.66.0 with at most two workers. During the work, 0.4 to 1 GB of memory was free, because other applications were open.

## Authorization

G4 was given on 2026-12-27 in a separate chat: implementation and local commits on `feat/006-multi-document-workspace`. Pushing, a pull request, dispatching CI and merging were excluded.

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
- The settings that *New canvas* kept after *Stay* are gone, because nothing leads to them any more.

### Tests changed outside spec §17.4

| Test | Change |
|---|---|
| `canvas`: the limit follows memory | "with the open project loaded" became "1 document is open" (AC-61) |
| `recovery`: storage failure keeps artwork | The question is reached by closing, because the library no longer asks |
| `project-storage` | "Open the other version" became "Open the newer version"; the new status texts also appear where two tabs act at once; one clock step is split |
| `stack/wasm`: damaged document | Reached by closing; same new label |
| `project-change`, `open-requests`, `thumbnail-repair` (unit) | New interfaces. The cases about waiting for a save before switching are gone with that wait |
| `project-storage` (unit) | The packed file is handed over as bytes |

### Faults put in on purpose

Each was in the code for one run of the unit tests and taken out again. Every one made at least one test fail: no session check for a late result, no binding check after a copy, the known revision taken from an entry read, the snapshot taken at the request, the preparation place held during the write, no release on closing, one view for all documents, decisions of a reload not checked again, content not compared after a deletion, a rename adopted by a document of another version, encoded pictures kept after closing.

## Independent review

A separate agent that had not seen the work before reviewed the whole change against the review focus. It found no deadlock and no second authority for open documents. All its findings were confirmed in the code.

| Finding | State |
|---|---|
| **Critical:** *Cancel* during a reload did not stop it. The page reloaded once the save had ended, and lost what the user had given up before | fixed, unit and browser test failed first |
| **Important:** while the newer version was decoded, the document could become a copy or be renamed and was replaced anyway; *Keep drawing* did not stop it | fixed, unit and browser test failed first |
| **Important:** a late answer to a deletion closed the document in the middle of a stroke | fixed, unit test failed first |
| **Important:** closed documents kept the encoded pictures of their layers in memory, unseen by the figures | fixed, unit test failed first |
| **Important:** Linux screenshots missing | made in the CI image, `446223a` |
| Minor: waiting twice when storage turns silent during a question; a failed save of the original reported for its copy; a snapshot that cannot be taken left "Unsaved" | fixed, unit tests failed first |
| Minor: no look at the stored project after closing showed the neighbour; *Save locally* looked at the shown document instead of that of the dialog; focus moved after the user had left the studio; downloads and renames missing in the memory figures | fixed, without a test of their own |
| Minor: `DrawingEngine.updateMeta` is used by tests only | kept, it is part of the tested state table |

## Acceptance criteria and their tests

**U** is a unit test, **W** `workspace.spec.ts`, **C** `workspace-closing.spec.ts`, **S** `workspace-storage.spec.ts`. Other names are browser specs.

| Criterion | Tests |
|---|---|
| AC-01 | W picture, undo steps, layer and view; S copy takes the place; U engine: any order of actions |
| AC-02 | U engine: look exactly the same after many switches; W translucent strokes, twenty switches |
| AC-03 | W open project is activated from the library; S its open document is the one the library shows |
| AC-04 | U workspace: agrees with the engine (3 seeds), U engine: any order of actions (5 seeds) |
| AC-05 | S a copy takes the place of its document; U save-as-copy |
| AC-06 | W the page starts without documents |
| AC-07 | W markers name the problem and move nothing; U document-state |
| AC-08 | W the active one stays in view with ten documents |
| AC-09 | W the menu has no list for one document; W ten documents |
| AC-10 | W tabs work with the keyboard; C question asked and cancelled |
| AC-11 | W picture, undo steps, layer and view; U workspace: keeps view |
| AC-12 | W tool, brush, color and panel are the same in every document |
| AC-13 | W a switch between stored documents only draws |
| AC-14 | W the latest of several quick choices; U open-requests |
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
| AC-25 | S a copy takes the place; `project-dialogs`; `project-storage` |
| AC-26 | S stores a newer version that takes the place; S the user keeps the document while it loads; S stores a damaged version; U open-requests |
| AC-27 | S its open document is the one the library shows |
| AC-28 | U engine: keep their own layers, active layer and undo steps; W picture, undo steps |
| AC-29 | C stored documents close at once; S without an answer concerns one document |
| AC-30 | S without an answer concerns one document; U autosave, thumbnail-repair, library-changes, version-check |
| AC-31 | U save-as-copy, document-binding, thumbnail-repair; S newer version takes the place |
| AC-32 | U engine: closing drops an undo step, drops the recovery of a failed stroke |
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
| AC-50 | C without autosave; C a question is asked again when its reason changes |
| AC-51 | C closing without waiting stores the started save once; S given up before its turn |
| AC-52 | C stored documents close at once; C the last tab leads to the library; U workspace: closes nothing when the neighbour cannot be shown |
| AC-53 | C closing beside an opening that is held |
| AC-54 | C reloading asks about each document; C a reload that was cancelled does not happen later |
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
| AC-79 | U library-changes: deleting an open project, also while drawing |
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

## Follow-up of *Resize canvas* (F007)

AC-66 passed in all three browsers: with a failing, a silent and a refused save, no question appears and the resized copy opens. After a refusal for memory, the form keeps its values. The note in the backlog stays until its removal is approved.

## Open

G6 to G9: push, CI with the full-stack job, merge, and the completion entry in `docs/tasks.md`. Each needs its own authorization.
