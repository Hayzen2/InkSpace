# F006 — Multi-Document Workspace: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans or superpowers:subagent-driven-development to implement this plan task by task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every tab is a real, independent document that keeps its artwork, undo steps, view and storage state until the user closes it.

**Approach:** Keep one engine, one display canvas and one budget. Move everything that belongs to a document out of the engine and the studio session into one object per document. Give saves, renames and deletions of a project one order, and limit how much is packed at a time. Then connect opening, switching, closing, library and tabs to one list of open documents.

**Spec:** [spec.md](spec.md) · **Design:** [design.md](design.md)

**Status:** Approved on 2026-12-27 with decisions D1 to D13 and E1 to E6 and the clarifications in spec §17.3 (G1). Publishing these documents was authorized separately on the same day (G2). Implementation was authorized separately on the same day (G4) in a separate chat, without publishing. Results are in [verification-log.md](verification-log.md). Merged into `main` and completed on 2026-12-28 (G9).

## Global constraints

- Each gate below needs its own approval. Approving the documents allows neither a branch nor code.
- The implementation continues on the branch that holds the approved documents. That branch is never recreated, and its documentation commit is never dropped.
- One logical change per commit, Conventional Commits with scope. Every commit builds and passes the standard checks. Push, dispatch and merge only with approval.
- No new dependency. No change to database, file format, backend, Rust or Docker.
- Write the failing test first for every behaviour change. Tests and screenshots change only as listed in spec §17.4. Report anything else before changing it.
- No fixed waits, retries or longer time limits in new tests. Hold and release steps instead.
- Only `session/workspace.ts` adds and removes open documents. Session, binding and revision checks are never removed because a document has objects of its own. `editor/` imports nothing from Vue, `features/`, `session/` or `services/`.
- Comments explain why, in plain English, and never mention feature, specification, task or requirement ids.
- Playwright: at most two workers, a fresh `npm run build`, nothing old on port 4173.
- Never exhaust real memory or disk. Inject failures and small budgets. Do not run the workloads that belong to F029.
- One heavy suite at a time. Reuse valid builds, images and caches. Use ports of its own for extra servers. Leave other applications, volumes, files and data alone.
- UI work: use the `impeccable` skill before writing components, and keep the existing look.

**Standard checks**, from `frontend/`, before every commit: `npm run build` · `npm test` · `npm run lint` · `npm run format:check`. For UI changes, also the pre-commit browser tier of `CLAUDE.md`.

## Approval gates

| Gate | When | Needs |
|---|---|---|
| G1 Documents | Passed on 2026-12-27 | Specification, design and plan approved, including D1 to D13, E1 to E6 and spec §17.3 |
| G2 Publish documents | Authorized on 2026-12-27 | Separate authorization to create `feat/006-multi-document-workspace` from `main` at `c73275d`, commit only these documents and the F029 entry in `docs/tasks.md`, and push |
| G3 Documentation CI | After G2 | CI passes on that commit |
| G4 Start | Authorized on 2026-12-27 | Explicit authorization to implement on that same branch |
| G5 Local | Reached on 2026-12-27 | All tasks done, all local checks pass and are logged |
| G6 Publish code | Authorized with conditions on 2026-12-27, made exact on 2026-12-28 | Authorization to push and to dispatch CI. A pull request is not included |
| G7 Branch CI | Passed on 2026-12-28 for `88b688f` | CI and the dispatched full-stack run pass on the commit to be merged |
| G8 Merge | Merged on 2026-12-28, [#7](https://github.com/Hayzen2/InkSpace/pull/7) | Separate approval |
| G9 After merge | Passed on 2026-12-28 for `e1362f7` | CI on `main` passes, including the stack job. Only then is F006 marked complete |

A change to code, tests or configuration after G5 or G7 makes their evidence outdated. The checks it can affect are run again, and CI runs again on the new commit.

**Mandatory:** AC-01 to AC-88. AC-88 only requires that the timings are recorded.

## Dependencies

```mermaid
flowchart LR
  T01[T01 Baseline] --> T02[T02 Documents in the engine]
  T02 --> T03[T03 Shared budget]
  T02 --> T04[T04 Workspace and identity]
  T04 --> T05[T05 Save order and preparation]
  T03 --> T06[T06 Opening and switching]
  T05 --> T06
  T06 --> T07[T07 Changes made elsewhere]
  T07 --> T08[T08 Closing]
  T08 --> T09[T09 Library]
  T08 --> T10[T10 Tabs]
  T09 --> T11[T11 Browser coverage]
  T10 --> T11
  T11 --> T12[T12 Documentation, local checks]
  T12 --> T13[T13 Review, CI, merge]
```

T02 to T05 do not change what the user sees: until T06, the app closes the previous document right after opening the next.

## Review focus

1. **Late results.** Every operation of FR-ISO-02 compares its identities after every `await`. No place asks for "the active document" after waiting.
2. **Known revision.** Only a confirmed own write changes it. No message, entry read or foreign rename does.
3. **Old title.** No snapshot exists before its turn, and rename and deletion take turns.
4. **Undo steps.** Search for every place that releases or clears a document: only closing and the confirmed newer version are left.
5. **Release.** Every raster, preparation place and turn is given back: success, failure, refusal, replacement, close.
6. **Closing.** Nothing is released before the answer, decisions are checked again, and texts say only what is known.
7. **One authority.** Tabs, library and engine follow `workspace.ts`.
8. **Clarifications.** Check every row of spec §17.3 in the code.
9. **Weaker tests.** Compare every changed assertion with spec §17.4.

## T01 — Baseline

- **Objective:** Known starting point, and a confirmed list of tests that change.
- **Dependencies:** G4.
- **Expected files or modules:** `specs/006-multi-document-workspace/verification-log.md` (new).
- **Requirements addressed:** NFR-06, NFR-07, NFR-08.

**Implementation steps**

- [x] Check branch, documentation commit, clean tree and its distance to `main`. Do not recreate the branch.
- [x] Record free memory, disk space, running containers and used ports. Keep a build of `c73275d` outside the repository for T12.
- [x] Run all suites once: unit, browser (three browsers), Rust. Backend and full stack are unchanged; note the last CI run instead.
- [x] Record the counts and times of a switch for 1280 × 800 and A4, 300 DPI, in three browsers.
- [x] Reproduce the *Resize canvas* follow-up of spec §2.5 and log it.
- [x] Go through the list of spec §17.4 in the code. Report every difference before T02.

**Verification steps:** all suites pass; results are in the log.

**Completion criteria:** baseline logged, list confirmed or its changes approved.

## T02 — Several documents in the engine

- **Objective:** The engine holds independent documents and shows one of them.
- **Dependencies:** T01.
- **Expected files or modules:** `editor/engine/engine-document.ts` (new), `drawing-engine.ts`, `editor/rendering/renderer.ts`, `preview-cache.ts`, `session/studio-session.ts`, `app/use-documents.ts`, `features/studio/start-engine.ts`, unit tests beside them, `editor/test-support/`.
- **Requirements addressed:** FR-DOC-02; FR-STA-01, 04; FR-SWI-01, 02, 05; FR-HIS-01 to 05; FR-RAM-02, 10, 11; FR-DRW-01 to 09; NFR-01 to 04; INV-2, INV-4 to INV-6.

**Implementation steps**

- [x] Failing tests with two and three documents: independent layers, active layer, undo, redo and integrity; equal pixels after switching; equal layer ids with separate previews; showing without decode, encode, raster or repeated preview.
- [x] Failing tests for overlaps: showing during a stroke, a held undo and a pending frame; a failing `attach`; a failing brush in one document; undo and stroke recovery that end after their document was closed.
- [x] Failing tests for closing: active, inactive, last, neighbour that cannot be shown; display bytes and size 0 without a document.
- [x] Move document state, history, integrity, previews and serialization into `EngineDocument`. Then add `show` and `close`, and let events carry their document.
- [x] Extend the consistency check to all documents. Add the seeded random sequence.
- [x] Let the app close the previous document after opening, so that behaviour stays the same.

**Verification steps:** standard checks; `engine` and `studio` in Chromium.

**Completion criteria:** unit parts of AC-02, 14, 19, 20, 28, 32, 56, 57, 62, 64, 65 and 67 to 69 pass; all browser specs pass unchanged. Commits: `refactor(frontend): give each document its own editor state`, `feat(frontend): hold several documents in the drawing engine`

## T03 — One budget for all documents

- **Objective:** Estimates, checks and refusals are right for the whole workspace.
- **Dependencies:** T02.
- **Expected files or modules:** `editor/raster/memory-budget.ts`, `raster-factory.ts`, `engine-document.ts`, `stroke-history.ts`, `drawing-engine.ts`, unit tests.
- **Requirements addressed:** FR-RAM-01, 03 to 07, 11 to 13; NFR-06; INV-5.

**Implementation steps**

- [x] Failing table tests for estimates with several documents, the display reserve, pending openings and temporary rasters.
- [x] Failing tests for refusals before allocation: opening, new canvas, resize, layer, duplicate, merge. Everything stays as it was, and repeated attempts add nothing.
- [x] Failing tests for the exception: only alone, and nothing further while over the budget. A confirmed opening with a failing allocation leaves nothing behind.
- [x] Failing tests for the figures beside rasters: known example, redo included, shared images counted once.
- [x] Implement reserve, estimates and figures. The budget stays injected.

**Verification steps:** standard checks; `engine` in three browsers.

**Completion criteria:** unit parts of AC-56, 58 to 61 and 63 pass. Commit: `feat(frontend): share one canvas memory budget between documents`

## T04 — Workspace and identity

- **Objective:** One list of open documents, storage state that belongs to each of them, and results that cannot reach the wrong one.
- **Dependencies:** T02.
- **Expected files or modules:** `session/workspace.ts`, `workspace-document.ts` (new), `studio-session.ts`, `autosave.ts`, `document-binding.ts`, `save-as-copy.ts`, `thumbnail-repair.ts`, their tests, `session/test-support/`.
- **Requirements addressed:** FR-DOC-01, 02, 04; FR-STA-01; FR-ISO-01 to 05; FR-SAV-01 to 03, 11; FR-LBR-06; NFR-04, NFR-09; INV-1, INV-2, INV-8, INV-9.

**Implementation steps**

- [x] Failing tests for the list: add, order, activate, neighbour, replace in place, remove, search by project, one entry per project. The rules of design §3.3 after every step.
- [x] Failing table test for identity: save, copy, repair, timer and entry read, each held across close, close and reopen, copy, and replacement. Success, refusal and failure.
- [x] Failing tests with two documents and a held storage: results, failures, refusals and missing answers stay with their document.
- [x] Create autosaver, copier and repair per session. Add the owner note, and keep every existing session, binding and revision check.
- [x] Derive what components read (`documentMeta`, `dirty`, `saveStatus`, `binding`) from the active document.

**Verification steps:** standard checks; `project-storage`, `project-dialogs`, `library` in Chromium.

**Completion criteria:** unit parts of AC-04, 05, 30, 31, 34 to 36 and 72 pass; browser specs pass unchanged. Commit: `refactor(frontend): keep saving state with each open document`

## T05 — Save order and preparation

- **Objective:** One order for all writes of a project, snapshots without an outdated state, and a limited number of preparations.
- **Dependencies:** T04.
- **Expected files or modules:** `session/save-preparation.ts` (new), `save-queue.ts`, `autosave.ts`, `save-as-copy.ts`, `persistence/project-storage.ts`, `app/use-export.ts`, tests.
- **Requirements addressed:** FR-SAV-04 to 10; FR-RAM-13; INV-1, INV-10.

**Implementation steps**

- [x] Failing tests for places: limit one and two, order, failure, cancellation, never held during a write.
- [x] Failing tests for turns: a change that is not a save waits and is never skipped; a failure does not stop the next; a missing answer keeps the turn.
- [x] Failing tests for late snapshots: many changes and one snapshot, no copy while waiting, last state and title, unchanged afterwards, never during a stroke or undo, always from the document of the request, and none after its session or binding changed.
- [x] Change the autosaver to requests. Move reading the archive's bytes into the preparation. Send copies and downloads through it. A download is captured at the moment of the choice, before it waits.
- [x] Keep the tests about older snapshots and results from F002 and F004. They must pass without a weaker assertion.

**Verification steps:** standard checks; `project-storage`, `project-files`, `engine` in three browsers.

**Completion criteria:** unit parts of AC-37 to 41 pass; browser specs pass unchanged. Commit: `feat(frontend): prepare one save at a time`

## T06 — Opening and switching

- **Objective:** Opening adds a document, and switching shows it exactly as it was left.
- **Dependencies:** T03, T05.
- **Expected files or modules:** `app/use-documents.ts`, `App.vue`, `use-export.ts`, `session/open-document.ts`, `open-requests.ts`, `features/studio/Workspace.vue`, `canvas-input.ts`, `tool-settings-store.ts`, `Inspector.vue`, `ResizeCanvasForm.vue`, `features/canvas-creation/NewCanvasDialog.vue`, `tests/workspace.spec.ts` (new), `canvas`, `engine`, `project-storage` specs.
- **Requirements addressed:** FR-DOC-03 to 07; FR-TAB-01; FR-STA-02 to 04; FR-SWI-01 to 08; FR-ISO-06; FR-SAV-12; FR-RAM-04 to 06, 08, 09; FR-DRW-02, 04, 06; FR-UX-03; NFR-01; INV-4, INV-6.

**Implementation steps**

- [x] Failing browser tests: undo, view, active layer and exact pixels; counts of a switch; quick choices; a held and a failing opening; a switch during a stroke with the pointer still down; storage full, silent and conflicting; autosave off; several unsaved documents when the page is hidden.
- [x] Failing browser tests with a small budget: refusal in studio, library and dialogs, closing one, trying again; the question when alone.
- [x] Move zoom and position to the document. Fit once. Release captured pointers.
- [x] Remove "save and ask" from opening. Request the save after the switch.
- [x] Bind exports to their session.
- [x] Write the refusal text and the way to the tabs. Check *Resize canvas* against AC-66.
- [x] Look for a remaining way to the settings that *New canvas* keeps after *Stay*. Remove the code only if there is none.
- [x] Change the tests listed in spec §17.4 for `canvas` and `engine`, and the read count.

**Verification steps:** standard checks; `workspace`, `canvas`, `engine`, `studio`, `recovery`, `project-files` in three browsers; full suite in Chromium.

**Completion criteria:** AC-01 to 03, 05, 06, 11 to 21, 33, 43, 44, 58 to 61, 65, 66 and 81 pass. Commit: `feat(frontend): switch between open documents without reloading`

## T07 — Changes made elsewhere

- **Objective:** An open document notices what happened to its project and keeps everything until the user decides.
- **Dependencies:** T06.
- **Expected files or modules:** `session/stored-version.ts` (new), `workspace-document.ts`, `document-binding.ts`, `app/use-documents.ts`, `app/dialogs/SaveConflict.vue`, tests, `tests/workspace-storage.spec.ts` (new), `library-tabs`, `project-storage`, `project-dialogs` specs.
- **Requirements addressed:** FR-EXT-01 to 07; FR-HIS-02, 04; FR-RAM-07; INV-3, INV-6, INV-7, INV-9.

**Implementation steps**

- [x] Failing table tests: same, newer, gone, no answer × saved, unsaved, own write waiting or running, closed, reopened, copied meanwhile. The known revision never changes.
- [x] Failing browser tests with a second page: rename, change and delete, for active and inactive documents, with undo and redo steps. Then save, autosave and close against the newer and the deleted project.
- [x] Failing browser tests for *Open the newer version*: decline, hold, cancel, damaged file, budget, stroke during loading, success.
- [x] Implement the check, the marks and the replacement. Remove every automatic reload and removal of a tab.
- [x] Use the `impeccable` skill for text and layout of the dialog.
- [x] Change the tests listed in spec §17.4 for deleted and renamed projects.

**Verification steps:** standard checks; `workspace-storage`, `library-tabs`, `project-storage`, `project-dialogs` in three browsers.

**Completion criteria:** AC-22 to 27 and 31 pass. Commit: `feat(frontend): keep open documents when their project changes elsewhere`

## T08 — Closing and reloading

- **Objective:** Closing one document never loses work silently and never touches another.
- **Dependencies:** T07.
- **Expected files or modules:** `app/use-closing.ts` (replaces `use-leaving.ts`), `App.vue`, `app/dialogs/LeaveDocument.vue`, `SaveConflict.vue`, `session/leave-document.ts`, `workspace-document.ts`, `studio-session.ts`, `tests/workspace-closing.spec.ts` (new), `project-storage`, `project-dialogs`, `visual` specs.
- **Requirements addressed:** FR-CLO-01 to 13; FR-SAV-13; FR-ISO-03 to 05; FR-RAM-10; FR-TAB-07; INV-3.

**Implementation steps**

- [x] Failing unit tests for "safe to close", and for the closing loop: each reason and choice, late answer, change during the question, second close, dropped request, started write. Possible damage together with each other reason.
- [x] Failing unit tests for reload: order, noted decisions, change of an earlier document, cancelling at each place, a save that is already confirmed.
- [x] Failing browser tests: safe, autosave on and off, active and inactive, each reason, neighbour, last document, held opening, close and reopen while an old save ends, three documents on reload, the browser's warning.
- [x] Implement closing, the neighbour rule, reload and the warning with the one shared rule.
- [x] Extend the existing questions. Use the `impeccable` skill for text and layout.
- [x] Change the tests listed in spec §17.4 for `project-storage` and `project-dialogs`.

**Verification steps:** standard checks; `workspace-closing`, `workspace`, `project-storage`, `project-dialogs`, `controls` in three browsers; full suite in Chromium.

**Completion criteria:** AC-29, 30, 45 to 55 and 62 pass. Commit: `feat(frontend): close open documents one at a time`

## T09 — Library with open documents

- **Objective:** Library and open documents agree, renaming and deleting are safe, and the way back is one click.
- **Dependencies:** T08.
- **Expected files or modules:** `App.vue`, `app/use-project-actions.ts`, `session/project-change.ts`, `features/library/DeleteProject.vue`, `ProjectInformation.vue`, `Gallery.vue`, tests, `tests/workspace-storage.spec.ts`, `library`, `library-actions` specs.
- **Requirements addressed:** FR-LBR-01 to 16; FR-SAV-04; INV-1, INV-3, INV-7, INV-9.

**Implementation steps**

- [x] Failing unit tests for rename: saved, unsaved, marked, closed, reopened, copied and replaced document; success, refusal, failure, cancelling, late answer. Own lineage: one save, several, and a foreign change at each place of the chain.
- [x] Failing browser tests for rename while a save is requested, preparing and writing. Read the stored title after every write. With autosave on, off, and with a failing next save.
- [x] Failing unit and browser tests for delete: change of revision or content before the start, during the deletion and before a late answer; own save of the confirmed and of other content; own save after a foreign change; neighbour that cannot be shown; other documents; double click; later saves.
- [x] Failing browser tests for library and back, duplicate and export of other content.
- [x] Remove the question on the way to the library. Add *Studio* to the header, and check it at 360 px.
- [x] Run rename and delete in the project's turn, and adopt or close as designed.
- [x] Change the tests listed in spec §17.4 for `library` and `library-actions`.

**Verification steps:** standard checks; `library`, `library-actions`, `library-tabs`, `workspace-storage`, `stability` in three browsers.

**Completion criteria:** AC-04, 17, 30 and 70 to 80 pass. Commits: `feat(frontend): return from the library to open documents`, `feat(frontend): rename and delete open projects safely`

## T10 — Document tabs

- **Objective:** Tabs show state, work by keyboard, and stay usable when there are many.
- **Dependencies:** T08.
- **Expected files or modules:** `features/studio/DocumentTabs.vue` (new), `Workspace.vue`, `app/dialogs/StudioMenu.vue`, `styles/studio.css`, `tests/workspace.spec.ts`, `controls`, `visual`, baselines.
- **Requirements addressed:** FR-TAB-01 to 07; FR-UX-01 to 05.

**Implementation steps**

- [x] Load the `impeccable` skill and review the tab strip with ten documents at 360, 390, 768, 1024 and 1440 px in both themes.
- [x] Failing browser tests for markers and their texts, keyboard, focus after closing, tab in view after resizing, menu list, unchanged boxes.
- [x] Move the strip into its component. Add markers, keyboard, `ResizeObserver` and menu entries.
- [x] Run the accessibility scan. Make the changed and new screenshots of spec §17.4 for Windows, and for Linux in the CI image.

**Verification steps:** standard checks; `workspace`, `controls`, `stability` in three browsers; `visual` in Chromium. All screenshots not listed are identical.

**Completion criteria:** AC-07 to 10, 35 and 82 to 84 pass. Commits: `feat(frontend): show the state of open documents in their tabs`, `test(frontend): update document screenshots`

## T11 — Complete browser coverage

- **Objective:** Every criterion has a test that can fail.
- **Dependencies:** T09, T10.
- **Expected files or modules:** `tests/workspace.spec.ts`, `tests/workspace-closing.spec.ts`, `tests/workspace-storage.spec.ts`, `tests/stack/wasm.spec.ts`, `tests/test-support/`.
- **Requirements addressed:** all; mainly NFR-01 to 06 and INV-1 to INV-10.

**Implementation steps**

- [x] Compare the AC list with the tests and add what is missing: 50 switches, 20 openings and closings, idle time, listeners, six documents with held packing, a blocked database, offline, API failures.
- [x] WASM with two documents of different size in the stack specs. Canvas 2D stays in the normal run.
- [x] Put one fault at a time into the code, see the right test fail, and take it out again: no session check in a save, no binding check after a copy, known revision taken from a message, snapshot at the request, place held during the write, missing release, view not restored, shared previews, decisions of a reload not checked again, content not compared before deleting.
- [x] Record switching times again, next to those of T01.

**Verification steps:** standard checks; full suite in three browsers; opt-in `tests/perf` with one worker, without the F029 workloads.

**Completion criteria:** AC-01 to AC-86 and AC-88 pass, each with a named test in the log. Commit: `test(frontend): cover several open documents`

## T12 — Documentation and local checks

- **Objective:** Documents match the code, and everything CI runs has passed locally.
- **Dependencies:** T11.
- **Expected files or modules:** files in design §17 except `docs/tasks.md`, `verification-log.md`.
- **Requirements addressed:** NFR-06, NFR-07, NFR-09.

**Implementation steps**

- [x] Update texts and diagrams. Render them with `render.mjs` and look at each one.
- [x] Review names, comments, file sizes, folders and imports against `CLAUDE.md`. Search comments for ids.
- [x] Run every job of `ci.yml` from a clean state, one after the other: frontend, browser suite in three browsers, Rust, backend, full stack with the real WASM brush.
- [x] Run `earlier-builds` and `compat` against the build of T01.
- [x] Stop only what this work started. Remove its temporary builds. Keep volumes, images and useful caches. Record resources.

**Verification steps:** all suites pass on the final commit; log complete.

**Completion criteria:** AC-87 passes locally, G5 is reached. Commit: `docs(docs): describe the multi-document workspace`

## T13 — Review, CI and merge

- **Objective:** Reviewed, checked by CI, merged and recorded.
- **Dependencies:** T12, and G6 to G9 one by one.
- **Expected files or modules:** `verification-log.md`, `docs/tasks.md`, this plan.
- **Requirements addressed:** NFR-07.

**Implementation steps**

- [x] Review the whole change against the review focus. Fix confirmed findings with a failing test first.
- [x] After G6: push, dispatch CI with the full-stack job, and read the results.
- [x] Open a pull request, with separate authorization.
- [x] After G7 and G8: merge. Check CI on `main`.
- [x] After G9: mark F006 complete in `docs/tasks.md` and publish with separate approval.
- [x] Report the result of AC-66 and ask whether the *Resize canvas* note under F007 may be removed. Without a passed test and an approval, it stays.

**Verification steps:** CI on the merged commit, including the stack job.

**Completion criteria:** G9 is reached.

## Traceability

T11 completes the browser coverage of every row, and T13 covers all of them in review and CI.

| Requirement | Acceptance criteria | Tasks | Verification |
|---|---|---|---|
| FR-DOC-01 | AC-04 | T04 | Unit, browser |
| FR-DOC-02 | AC-05 | T02, T04 | Unit, browser |
| FR-DOC-03 | AC-03 | T06 | Unit, browser |
| FR-DOC-04 | AC-04 | T04, T06 | Unit, browser |
| FR-DOC-05 | AC-01 | T06 | Unit, browser |
| FR-DOC-06 | AC-01 | T06 | Unit, browser |
| FR-DOC-07 | AC-06 | T06 | Unit, browser |
| FR-TAB-01 | AC-05 | T06, T10 | Browser, axe |
| FR-TAB-02 | AC-07, AC-35 | T10 | Browser, axe |
| FR-TAB-03 | AC-07, AC-08 | T10 | Browser, axe |
| FR-TAB-04 | AC-08 | T10 | Browser, axe |
| FR-TAB-05 | AC-09 | T10 | Browser, axe |
| FR-TAB-06 | AC-10 | T10 | Browser, axe |
| FR-TAB-07 | AC-10 | T08, T10 | Browser, axe |
| FR-STA-01 | AC-01 | T02, T04 | Unit, browser |
| FR-STA-02 | AC-11 | T06 | Unit, browser |
| FR-STA-03 | AC-12 | T06 | Unit, browser |
| FR-STA-04 | AC-02, AC-13 | T02, T06 | Unit, browser |
| FR-SWI-01 | AC-19, AC-20 | T02, T06 | Unit, browser |
| FR-SWI-02 | AC-13, AC-60 | T02, T06 | Unit, browser |
| FR-SWI-03 | AC-14 | T06 | Unit, browser |
| FR-SWI-04 | AC-15 | T06 | Unit, browser |
| FR-SWI-05 | AC-16, AC-68 | T02, T06 | Unit, browser |
| FR-SWI-06 | AC-17 | T06 | Unit, browser |
| FR-SWI-07 | AC-18, AC-66 | T06 | Unit, browser |
| FR-SWI-08 | AC-21 | T06 | Unit, browser |
| FR-EXT-01 | AC-22, AC-23 | T07 | Unit, browser with a second tab |
| FR-EXT-02 | AC-23 | T07 | Unit, browser with a second tab |
| FR-EXT-03 | AC-22 | T07 | Unit, browser with a second tab |
| FR-EXT-04 | AC-24 | T07 | Unit, browser with a second tab |
| FR-EXT-05 | AC-25 | T07 | Unit, browser with a second tab |
| FR-EXT-06 | AC-26 | T07 | Unit, browser with a second tab |
| FR-EXT-07 | AC-27 | T07 | Unit, browser with a second tab |
| FR-HIS-01 | AC-28 | T02 | Unit, browser |
| FR-HIS-02 | AC-05, AC-22, AC-28 | T02, T07 | Unit, browser |
| FR-HIS-03 | AC-28 | T02 | Unit, browser |
| FR-HIS-04 | AC-26, AC-29 | T02, T07 | Unit, browser |
| FR-HIS-05 | AC-20 | T02 | Unit, browser |
| FR-ISO-01 | AC-30 | T04 | Unit table, browser |
| FR-ISO-02 | AC-23, AC-30, AC-31, AC-32 | T04 | Unit table, browser |
| FR-ISO-03 | AC-30, AC-76 | T04, T08 | Unit table, browser |
| FR-ISO-04 | AC-18, AC-30 | T04, T08 | Unit table, browser |
| FR-ISO-05 | AC-31, AC-36 | T04, T08 | Unit table, browser |
| FR-ISO-06 | AC-33 | T06 | Unit table, browser |
| FR-SAV-01 | AC-34, AC-35 | T04 | Unit, browser |
| FR-SAV-02 | AC-34, AC-36 | T04 | Unit, browser |
| FR-SAV-03 | AC-34, AC-35 | T04 | Unit, browser |
| FR-SAV-04 | AC-41, AC-74 | T05, T09 | Unit, browser |
| FR-SAV-05 | AC-37 | T05 | Unit, browser |
| FR-SAV-06 | AC-36, AC-38 | T05 | Unit, browser |
| FR-SAV-07 | AC-33, AC-39 | T05 | Unit, browser |
| FR-SAV-08 | AC-40 | T05 | Unit, browser |
| FR-SAV-09 | AC-41 | T05 | Unit, browser |
| FR-SAV-10 | AC-42 | T05 | Unit, browser |
| FR-SAV-11 | AC-05, AC-31, AC-43 | T04 | Unit, browser |
| FR-SAV-12 | AC-44 | T06 | Unit, browser |
| FR-SAV-13 | AC-45 | T08 | Unit, browser |
| FR-CLO-01 | AC-46 | T08 | Unit, browser |
| FR-CLO-02 | AC-47 | T08 | Unit, browser |
| FR-CLO-03 | AC-48 | T08 | Unit, browser |
| FR-CLO-04 | AC-49 | T08 | Unit, browser |
| FR-CLO-05 | AC-50 | T08 | Unit, browser |
| FR-CLO-06 | AC-51 | T08 | Unit, browser |
| FR-CLO-07 | AC-52 | T08 | Unit, browser |
| FR-CLO-08 | AC-52 | T08 | Unit, browser |
| FR-CLO-09 | AC-53 | T08 | Unit, browser |
| FR-CLO-10 | AC-51, AC-72 | T08 | Unit, browser |
| FR-CLO-11 | AC-54 | T08 | Unit, browser |
| FR-CLO-12 | AC-55 | T08 | Unit, browser |
| FR-CLO-13 | AC-54 | T08 | Unit, browser |
| FR-RAM-01 | AC-56 | T03 | Unit, browser with small budget |
| FR-RAM-02 | AC-02, AC-57 | T02 | Unit, browser with small budget |
| FR-RAM-03 | AC-56, AC-60 | T03 | Unit, browser with small budget |
| FR-RAM-04 | AC-58 | T03, T06 | Unit, browser with small budget |
| FR-RAM-05 | AC-58, AC-59 | T03, T06 | Unit, browser with small budget |
| FR-RAM-06 | AC-59 | T03, T06 | Unit, browser with small budget |
| FR-RAM-07 | AC-26 | T03, T07 | Unit, browser with small budget |
| FR-RAM-08 | AC-58, AC-61, AC-66 | T06 | Unit, browser with small budget |
| FR-RAM-09 | AC-61 | T06 | Unit, browser with small budget |
| FR-RAM-10 | AC-62, AC-85 | T02, T08 | Unit, browser with small budget |
| FR-RAM-11 | AC-14, AC-58, AC-59 | T02, T03 | Unit, browser with small budget |
| FR-RAM-12 | AC-63 | T03 | Unit, browser with small budget |
| FR-RAM-13 | AC-39, AC-63 | T03, T05 | Unit, browser with small budget |
| FR-DRW-01 | AC-64 | T02 | Unit, browser |
| FR-DRW-02 | AC-65 | T02, T06 | Unit, browser |
| FR-DRW-03 | AC-19, AC-20, AC-32 | T02 | Unit, browser |
| FR-DRW-04 | AC-19 | T02, T06 | Unit, browser |
| FR-DRW-05 | AC-64 | T02 | Unit, browser |
| FR-DRW-06 | AC-65 | T02, T06 | Unit, browser |
| FR-DRW-07 | AC-67 | T02 | Unit, browser |
| FR-DRW-08 | AC-68 | T02 | Unit, browser |
| FR-DRW-09 | AC-69 | T02 | Unit, browser, WASM in full stack |
| FR-LBR-01 | AC-04 | T09 | Unit, browser |
| FR-LBR-02 | AC-03, AC-27 | T09 | Unit, browser |
| FR-LBR-03 | AC-17, AC-70 | T09 | Unit, browser |
| FR-LBR-04 | AC-70 | T09 | Unit, browser |
| FR-LBR-05 | AC-71 | T09 | Unit, browser |
| FR-LBR-06 | AC-72 | T04, T09 | Unit, browser |
| FR-LBR-07 | AC-73, AC-74 | T09 | Unit, browser |
| FR-LBR-08 | AC-73, AC-75 | T09 | Unit, browser |
| FR-LBR-09 | AC-76 | T09 | Unit, browser |
| FR-LBR-10 | AC-76 | T09 | Unit, browser |
| FR-LBR-11 | AC-75 | T09 | Unit, browser |
| FR-LBR-12 | AC-77 | T09 | Unit, browser |
| FR-LBR-13 | AC-78 | T09 | Unit, browser |
| FR-LBR-14 | AC-79 | T09 | Unit, browser |
| FR-LBR-15 | AC-80 | T09 | Unit, browser |
| FR-LBR-16 | AC-80 | T09 | Unit, browser |
| FR-UX-01 | AC-82 | T10 | Browser, axe, screenshots |
| FR-UX-02 | AC-07 | T10 | Browser, axe, screenshots |
| FR-UX-03 | AC-81 | T06, T10 | Browser, axe, screenshots |
| FR-UX-04 | AC-83 | T10 | Browser, axe, screenshots |
| FR-UX-05 | AC-07, AC-10, AC-84 | T10 | Browser, axe, screenshots |
| NFR-01 | AC-13 | T02, T06, T11 | Unit, counted in browser |
| NFR-02 | AC-85 | T02, T11 | Unit, counted in browser |
| NFR-03 | AC-85 | T02, T11 | Unit, counted in browser |
| NFR-04 | AC-64 | T02, T04, T11 | Unit, counted in browser |
| NFR-05 | AC-86 | T11 | Browser, offline |
| NFR-06 | AC-87 | T01, T03, T11, T12 | Review, all suites |
| NFR-07 | AC-87 | T01, T12, T13 | All suites, CI |
| NFR-08 | AC-88 | T01 | Recorded times |
| NFR-09 | AC-87 | T04, T12 | Lint, review |
| INV-1 | AC-31, AC-34, AC-36 | T04, T05, T09, T11 | Unit, browser |
| INV-2 | AC-01, AC-14, AC-30, AC-34 | T02, T04, T11 | Unit, browser |
| INV-3 | AC-22, AC-49, AC-54 | T07, T08, T09, T11 | Unit, browser |
| INV-4 | AC-81 | T02, T06, T11 | Unit, browser |
| INV-5 | AC-56, AC-62 | T02, T03, T11 | Unit, browser |
| INV-6 | AC-02, AC-22 | T02, T06, T07, T11 | Unit, browser |
| INV-7 | AC-24, AC-80 | T07, T09, T11 | Unit, browser |
| INV-8 | AC-04 | T04, T11 | Unit, browser |
| INV-9 | AC-24, AC-73 | T04, T07, T09, T11 | Unit, browser |
| INV-10 | AC-39 | T05, T11 | Unit, browser |
