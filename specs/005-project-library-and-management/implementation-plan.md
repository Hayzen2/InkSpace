# F005 — Project Library and Management: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans or superpowers:subagent-driven-development to implement this plan task by task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A library that always shows what is stored, finds projects by name, and renames, duplicates and deletes them safely and visibly.

**Approach:** Keep the F004 storage and its revision checks. Add one byte-exact copy, one thumbnail repair, one message between tabs, a rule for answers that arrive out of order, and explicit states for each action. Move search and order into tested functions, then connect the existing interface.

**Spec:** [spec.md](spec.md) · **Design:** [design.md](design.md)

**Status:** Approved on 2026-12-26 with decisions D1 to D10 (G1). Publishing these documents was authorized separately on the same day (G2). Implemented, verified and merged into `main` on 2026-12-27, see [verification-log.md](verification-log.md). All gates are passed.

**Done differently from the plan:**

- T03 to T08 share one commit, `91c17f4`, because parts of it do not build. The plan asked for one commit for each action.
- Browser specs were written after the interface, not before it. The unit tests came first. `library-actions` and `library-tabs` were proved later with faults put in on purpose.
- T03: becoming a copy during a repair is covered by a unit test only, not by a browser test.
- T10: `earlier-builds` cannot run against `dd5e34a`, because F004 uses the current stores. It ran against `dae1373`; temporary specs ran F004 beside this version instead.
- T11: an independent review was added. Its fixes are in `4036fbc`.

## Global constraints

- Each gate below needs its own approval. Approving the documents allows neither a branch nor code.
- The implementation continues on the branch that holds the approved documents. That branch is never recreated, and its documentation commit is never dropped.
- One logical change per commit, Conventional Commits with scope. Push, dispatch and merge only with approval.
- No new dependency. No change to database version, file format, backend, Rust or Docker.
- Only `change()` in `project-database.ts` opens a read-write transaction on the project database.
- Write the failing test first for every behaviour change. Tests change only as listed in D9 and D10. Report anything else before changing it.
- No fixed waits, retries or longer time limits in new tests. Hold and release steps instead.
- Comments explain why, in plain English, and never mention feature, specification, task or requirement ids.
- Playwright: at most two workers, a fresh `npm run build`, nothing old on port 4173.
- Never exhaust real memory or disk. Inject failures and small limits.
- One heavy suite at a time. Reuse builds, Docker images and caches that are still valid. Leave other applications, files and data alone.
- UI work: use the `impeccable` skill before writing components, and keep the existing look. Do not update skills or tools.

**Standard checks**, from `frontend/`, before every commit: `npm run build` · `npm test` · `npm run lint` · `npm run format:check`. For UI changes, also the pre-commit browser tier of `CLAUDE.md`.

## Approval gates

| Gate | When | Needs |
|---|---|---|
| G1 Documents | Passed on 2026-12-26 | Specification, design and plan approved, including D10 |
| G2 Publish documents | After G1 | Separate authorization to create `feat/005-project-library-and-management` from `main`, commit only these documents, and push. CI passes on that commit |
| G3 Start | Before T01, in a separate chat | Explicit authorization to implement, on that same branch |
| G4 Publish code | T11 | Local checks pass and are logged; approval to push and to dispatch CI |
| G5 CI | T11 | Branch CI and the dispatched full-stack run pass on the commit to be merged |
| G6 Merge | T11 | Separate approval |
| G7 After merge | T11 | CI on `main` passes, including the stack job; only then is F005 marked complete |

A change to code, tests or configuration after G4 or G5 makes their evidence outdated. The checks it can affect are run again locally, and CI and the full-stack run again on the new commit.

**Mandatory:** AC-01 to AC-67. **Recorded only:** timings with 200 projects.

## Dependencies

```mermaid
flowchart TD
  T01["T01 Baseline"] --> T02["T02 Name, search, order"]
  T01 --> T04["T04 Storage operations"]
  T04 --> T03["T03 Thumbnails, repair"]
  T04 --> T05["T05 Library updates, tabs"]
  T04 --> T06["T06 Action states"]
  T02 --> T07["T07 Rename, duplicate, delete"]
  T05 --> T07
  T06 --> T07
  T03 --> T08["T08 Library interface"]
  T07 --> T08
  T08 --> T09["T09 Browser coverage"] --> T10["T10 Documentation, local checks"] --> T11["T11 Review, CI, merge"]
```

T02 and T04 are independent of each other. T03 comes after T04, because the repair needs its storage operation.

## Review focus

Easy to miss, although the requirements imply it:

1. A cancelled or stopped check that answers later must not start the next step (T06, T07).
2. A duplication is one transaction, so a second click after an unknown result would be queued. Only the lock prevents it (T06).
3. A list read that started before a deletion must not bring the card back (T05).
4. A repair must keep every field of the entry, also unknown ones, and must not run on a changed document (T03, T04).
5. The copy takes name and thumbnail from the transaction, never from the list item (T04).
6. The delete question compares the revision it shows, not a fresher one that arrived meanwhile (T07).
7. An action that ends must look at which dialog is open now (T06, T07).
8. The focus follows the project id, not the element (T08).
9. A project of an earlier version has no revision and must be moved first (T07).
10. Messages are sent after the transaction has completed, and not for refusals (T04).
11. Reading one project after the other does not protect against an own deletion that overtakes a read (T05).
12. A document can become a copy without a new engine session, so the repair must compare the binding too (T03).
13. A rename writes the thumbnail stored now, not the one it read before preparing (T04).
14. Moving an earlier project writes, although it happens before the action itself (T06).
15. Samples have the date 0. A second order by name would shuffle their page (T02).

---

## T01 — Baseline

- **Objective:** Record a trustworthy starting point.
- **Dependencies:** G3.
- **Expected files or modules:** `specs/005-project-library-and-management/verification-log.md` (new).
- **Requirements addressed:** NFR-07.

**Implementation steps**

- [x] Check `git status` and leave unrelated changes alone. Switch to the existing `feat/005-project-library-and-management` and check that it holds the approved documents and that their CI passed.
- [x] If `main` has moved since, report it and ask before bringing it in.
- [x] Run the standard checks, the full Playwright suite in three browsers, and the Rust and backend checks (in Docker where the host lacks a tool).
- [x] Log commit, environment, free memory and results, with an empty evidence table for AC-01 to AC-67.
- [x] Build `dd5e34a` in a temporary folder outside the repository, for the checks against F004.

**Tests and verification:** Reference from the F004 log: 537 unit tests; 554 browser tests passed, 2 skipped. Explain any difference first.

**Completion criteria:** results are logged. Commit: `docs(docs): record project library baseline`

## T02 — Names, search and order

- **Objective:** One tested set of rules for names and for finding projects.
- **Dependencies:** T01.
- **Expected files or modules:** `features/library/project-title.ts`, `library-view.ts`, tests beside them.
- **Requirements addressed:** FR-FND-01, 02, 04, 05; FR-REN-01, 02, 07; FR-DUP-02; NFR-02.

**Implementation steps**

- [x] Write failing tests: name cleaning (spaces, line breaks, NFC, empty, 100 and 101 characters, emoji, markup), comparison, copy names (series, copy of a copy, "Hard copy", long names cut without splitting a character), and the empty name shown as "Untitled".
- [x] Write failing tests for search and order: the G6 examples, accents, spaces only, all four orders, equal dates, equal names, ids as the last tie-breaker, "Canvas 2" and "Canvas 10" in both directions, samples by date, and the same result for every input order.
- [x] Implement both modules without Vue in the rules. Keep the chosen view as one reactive object beside them.

**Tests and verification:** Standard checks.

**Completion criteria:** the unit parts of AC-17, 18, 26 and 32 pass. Commit: `feat(frontend): add rules for finding and naming projects`

## T04 — Storage operations and messages

- **Objective:** Everything the actions need from storage, with F004 guarantees, each operation tested when it is written.
- **Dependencies:** T01.
- **Expected files or modules:** `persistence/project-storage.ts` with `__tests__/project-storage.test.ts` and simple in-memory stores in `test-support/`; `project-changes.ts`, `earlier-projects.ts`, `session/studio-session.ts`, `app/use-project-actions.ts`, `tests/library.spec.ts` (new).
- **Requirements addressed:** FR-DAT-01; FR-DUP-01, 03, 05, 07; FR-DEL-03, 04; FR-REN-04 to 06; FR-THM-05; FR-OPN-06; NFR-04; INV-1 to INV-5, INV-7 to INV-9.

**Implementation steps.** For each operation: a failing unit test for what it compares and writes, a failing browser test for the transaction where the app can reach it, then the code.

- [x] `copy(sourceId, nameFor)`: own id, revision and date; known entry fields only; same bytes; missing source; an id that exists. Connect *Duplicate* for local projects to it at once. Browser tests: copy after a save in another tab, unreadable and damaged files, full storage, independence in both directions, no cloud link, export of an untouched copy, and its first save.
- [x] `replaceThumbnail(seen, preview)`: same revision and date, unknown fields kept, refused after any change, refused for a newer database. Its browser tests come with its only caller in T03.
- [x] `entry(id)`: present, missing, damaged row.
- [x] Split `rename` into `renamedContent` and `save` with the stored thumbnail kept. A failing unit test repairs the thumbnail between the two. Present behaviour for damaged projects and unknown fields stays.
- [x] Take packing out of the write in `storeNewProject`.
- [x] Dates: a table test for `save`, `copy`, `replaceThumbnail`, move and recovery.
- [x] The channel. Announce after every committed change, and only then. Browser test: a second page counts the messages of a success and of a refusal.

**Tests and verification:** Standard checks; `library`, `project-storage`, `project-files` and `project-dialogs` in three browsers; `earlier-builds` against `dd5e34a`.

**Completion criteria:** every new operation has passing tests of its own, no read-write transaction exists outside `change()`, and AC-30, AC-31, AC-34, AC-36, AC-37, AC-60 and AC-66 pass. Commits: one for each operation, for example `feat(frontend): copy stored projects byte for byte`

## T03 — Thumbnail shape and repair

- **Objective:** Correct thumbnails, and a repair that can never touch another project.
- **Dependencies:** T04.
- **Expected files or modules:** `editor/rendering/renderer.ts` and its test, `session/thumbnail-repair.ts` and its test, `app/use-documents.ts`, `tests/library.spec.ts`.
- **Requirements addressed:** FR-THM-01, 02, 05, 07, 08; NFR-05; INV-7.

**Implementation steps**

- [x] Write failing tests for the sizes in AC-11, and keep the existing preview tests unchanged. Check hidden layers and that the raster count returns to its start, also after an error.
- [x] Implement even scaling. Look at the navigator and layer thumbnails with a tall canvas.
- [x] Write failing unit tests for the repair: good, missing, not loading, wrong shape; then, after each wait: another document, the same project opened again, left, drawn on, renamed, became a copy, refused, possibly damaged, newer database; picture fails; storing fails or is refused.
- [x] Implement it as in design §6. The check and the picture stay in one step.
- [x] Connect it after opening. Write browser tests that hold the check of the stored thumbnail: switching, drawing, leaving, becoming a copy, and opening a damaged project as a copy. Overlap a repair with a save, a rename and a deletion in both orders.
- [x] Check existing tests that open a project without a thumbnail and compare whole entries. If one meets a repair, report it before changing it.

**Tests and verification:** Standard checks; `library`, `studio`, `engine` and `project-storage` in three browsers.

**Completion criteria:** AC-11, AC-14 to AC-16 and AC-58 to AC-61 pass. Commit: `fix(frontend): keep the canvas shape in previews`, then `feat(frontend): make bad thumbnails again`

## T05 — Library updates and other tabs

- **Objective:** One list that follows every change with the least reading.
- **Dependencies:** T04.
- **Expected files or modules:** `session/project-news.ts` and its test, `session/studio-session.ts`, `features/library/use-library.ts`, `app/App.vue`, `tests/library.spec.ts`.
- **Requirements addressed:** FR-LIB-01, 04, 05, 09, 10; FR-DAT-02; FR-FND-06; FR-OPN-05; NFR-01, 03.

**Implementation steps**

- [x] Write failing unit tests for `project-news.ts`: every order of two answers, a message during a read, a list with newer news, a confirmed deletion.
- [x] Write failing browser tests for AC-05 and AC-06, with counted reads, and for AC-56 and AC-57, with one answer held in the page and every card that appears recorded.
- [x] Add `applyChange` and the rule of design §4. Let `lastStored` carry the mark, and follow it synchronously. Use a shallow list, so unchanged entries keep their object.
- [x] Listen to the channel as in design §5, and to `visibilitychange`. Tell the library whether Home or the library is shown.
- [x] Remove list reads that a known result makes unnecessary. After a late answer, read only that project.

**Tests and verification:** `library`, `project-storage` and `stability` in three browsers.

**Completion criteria:** AC-04 to AC-06, AC-55 to AC-57 and AC-67 pass, and AC-01 with 200 projects. Commit: `feat(frontend): show changes of other tabs in the library`

## T06 — States of an action

- **Objective:** Say truthfully what is happening, and make cancelling safe.
- **Dependencies:** T04.
- **Expected files or modules:** `session/project-change.ts` and its test, `session/storage-answer.ts` if the limit needs a small extension.
- **Requirements addressed:** FR-OPS-02 to 05, 07; INV-6.

**Implementation steps**

- [x] Write failing tests with a controlled clock: each state in order; a slow read stops for good; a silent earlier save; a move that is cancelled, silent, late or fails, after which the action never runs; the message of each case; slow preparing has no limit; cancelling in each state; unknown, then late success, late refusal and late failure, each reported once; a locked project refuses, another project does not.
- [x] Implement as in design §8.1.

**Tests and verification:** Standard checks.

**Completion criteria:** the unit parts of AC-22 to AC-24, AC-62 and AC-63 pass. Commit: `feat(frontend): tell apart the steps of a project change`

## T07 — Rename, duplicate and delete

- **Objective:** Connect the three actions to the states and the new storage operations.
- **Dependencies:** T02, T05, T06.
- **Expected files or modules:** `app/use-project-actions.ts`, `app/stored-projects.ts`, `features/library/ProjectInformation.vue`, `DeleteProject.vue`, `app/App.vue`, `tests/test-support/studio-actions.ts`, `tests/library.spec.ts`, and the specs named in D9.
- **Requirements addressed:** FR-OPS-01 to 07; FR-REN-02 to 06; FR-DUP-01 to 07; FR-DEL-01 to 06; FR-LIB-04.

**Implementation steps**

- [x] Load the `impeccable` skill and compare the plan for dialog and question with the existing dialogs.
- [x] Write failing tests for the defects G7, G8, G9, G10, G11 and G14, and for AC-62 to AC-65.
- [x] Rename: form, availability, states, refusal.
- [x] Duplicate: states for the copy of T04; samples and mock items with *Prepare*; copy names.
- [x] Delete: question inside the dialog, repeated question after a refusal, no browser `confirm`.
- [x] Let an action close only its own dialog. Report late results once.
- [x] Update the tests of D9: new helpers, unchanged expected texts and data. Review their diff on its own.
- [x] Give the export the same truthful messages.
- [x] Extend the overlap tests of F004 to all pairs of spec §9.

**Tests and verification:** `library`, `project-storage`, `project-files`, `project-dialogs` and `studio` in three browsers; `earlier-builds` against `dd5e34a`.

**Completion criteria:** AC-21 to AC-41 and AC-62 to AC-65 pass, except the parts about focus. Commits: one for each action, then `test(frontend): …` for overlaps

## T08 — Library interface

- **Objective:** Finish cards, thumbnails, finding, focus and opening.
- **Dependencies:** T03, T07.
- **Expected files or modules:** `features/library/Gallery.vue`, `ProjectThumbnail.vue`, `ProjectInformation.vue`, `shared/Dropdown.vue`, `app/App.vue`, `app/use-documents.ts`, `styles/app.css`, `new-canvas-dialog.css`, `tests/dropdown.spec.ts`.
- **Requirements addressed:** FR-LIB-02, 03, 06 to 09; FR-DAT-01, 03; FR-THM-03, 04, 06; FR-FND-03 to 06; FR-OPN-01 to 04, 06; FR-UX-01 to 05; NFR-02.

**Implementation steps**

- [x] Write failing tests for G4, G5, G12 and G15.
- [x] Add `ProjectThumbnail.vue` and use it in card and dialog. Move the checkerboard rule. Samples keep their look.
- [x] Connect search, order and kept view settings. Add "Modified", "Open", "Untitled", canvas size and time.
- [x] Add the short text to the dropdown, and the four orders (D10). Test that the full name of the chosen order is announced and that the toolbar keeps its size. Change only the listed texts and the two open-list screenshots.
- [x] Return the focus as in design §12. Name both navigations.
- [x] Remove the card of a project that is missing when it is opened.
- [x] Write the table of FR-DAT-01 as one browser test.

**Tests and verification:** `library`, `studio`, `stability`, `project-storage`, `project-dialogs`, `dropdown` and `canvas` in three browsers; `visual` must pass **without** new screenshots for existing names.

**Completion criteria:** AC-02, AC-03, AC-07 to AC-10, AC-12, AC-13, AC-17 to AC-20, AC-42 to AC-46 and AC-54 pass. Commits: `feat(frontend): show whole thumbnails in the library`, `feat(frontend): keep search, order and focus in the library`

## T09 — Complete browser coverage

- **Objective:** Prove the behaviour in all browsers, sizes and themes.
- **Dependencies:** T08.
- **Expected files or modules:** `tests/library.spec.ts`, `project-dialogs.spec.ts`, `visual.spec.ts`, `stability.spec.ts`, `tests/baselines/` and its `linux/` folder.
- **Requirements addressed:** FR-UX-01 to 05; NFR-01 to 07.

**Implementation steps**

- [x] Go through AC-01 to AC-67 and add what has no test yet, especially AC-10, AC-20, AC-37, AC-50, AC-51 and AC-52.
- [x] Run each state of the dialog at the sizes of AC-48 in both themes, and axe in Chromium.
- [x] Add the screenshots of D6 with fixed names, dates and pictures. Make the Linux set, also for the two open-list screenshots of D10, in the Playwright image of CI.
- [x] Record timings with 200 projects, one browser at a time.
- [x] Break each protection once on purpose (lock, `same()` in the repair, news numbers, stored thumbnail in the rename, cancel check after a move) and see its test fail.

**Tests and verification:** The full suite in three browsers.

**Completion criteria:** every criterion has a passing check in the evidence table. Commit: `test(frontend): cover the project library`

## T10 — Documentation and local checks

- **Objective:** Documents that match, and evidence for every check.
- **Dependencies:** T09.
- **Expected files or modules:** those of design §17, except `docs/tasks.md`; `verification-log.md`.
- **Requirements addressed:** NFR-07.

**Implementation steps**

- [x] Update diagrams through their JSON and `render.mjs`, and look at the result.
- [x] Update `README.md`, `STUDIO.md` and `CLAUDE.md`. Explain dates, permanent deletion, and the name inside an exported untouched copy.
- [x] From a clean export of the commit: install, lint, format, build, unit tests.
- [x] Full Playwright suite in three browsers; the Chromium suite in the CI image; `earlier-builds` and `compat` against `dd5e34a`; Rust; `mvn -B clean verify`; the Compose stack with `tests/stack`.
- [x] Stop servers, browsers and containers of this work, remove temporary builds, and log it. Volumes and projects stay.

**Tests and verification:** All of the above, logged with the commit.

**Completion criteria:** AC-53 passes locally. Commit: `docs(docs): describe the project library`

## T11 — Review, CI and merge

- **Objective:** Verified and approved integration.
- **Dependencies:** T10.
- **Expected files or modules:** `verification-log.md`; `docs/tasks.md` after G7.
- **Requirements addressed:** NFR-07.

**Implementation steps**

- [x] Review the whole difference: names, comments, file sizes, folders, unused code. Fix findings with a failing test first, then run the affected checks again and log them.
- [x] Ask for G4. Push, and dispatch the full-stack run.
- [x] Read the log of any failure before changing anything. Record run numbers and results (G5). After any further change to code, tests or configuration, go back to the local checks and G4.
- [x] Ask for G6. Merge.
- [x] Check CI on `main`, then mark F005 complete in `docs/tasks.md` (G7). That commit needs approval to push, too.

**Tests and verification:** Branch CI, the dispatched full-stack run and CI on `main`, each recorded with commit and run number.

**Completion criteria:** G7 is passed.

## Traceability

| Requirement | Acceptance criteria | Tasks | Verification |
|---|---|---|---|
| FR-LIB-01 | AC-01 | T05 | Browser |
| FR-LIB-02 | AC-02 | T08 | Browser |
| FR-LIB-03 | AC-03 | T08 | Browser |
| FR-LIB-04 | AC-04 | T05, T07 | Browser |
| FR-LIB-05 | AC-05, AC-06 | T05 | Browser |
| FR-LIB-06 | AC-07 | T08 | Browser |
| FR-LIB-07 | AC-08 | T08 | Browser |
| FR-LIB-08 | AC-09 | T08 | Browser |
| FR-LIB-09 | AC-10 | T05, T08 | Browser |
| FR-LIB-10 | AC-56, AC-57 | T05 | Browser, unit |
| FR-DAT-01 | AC-54, AC-67 | T04, T08 | Unit, browser |
| FR-DAT-02 | AC-55 | T05 | Unit, browser |
| FR-DAT-03 | AC-54 | T08 | Unit, browser |
| FR-THM-01 | AC-11 | T03 | Unit, browser |
| FR-THM-02 | AC-11 | T03 | Unit, browser |
| FR-THM-03 | AC-12 | T08 | Unit, browser |
| FR-THM-04 | AC-13 | T08 | Unit, browser |
| FR-THM-05 | AC-14, AC-15 | T03, T04 | Unit, browser |
| FR-THM-06 | AC-01 | T08 | Unit, browser |
| FR-THM-07 | AC-16, AC-61 | T03 | Unit, browser |
| FR-THM-08 | AC-58, AC-59 | T03 | Unit, browser |
| FR-FND-01 | AC-17 | T02 | Unit, browser |
| FR-FND-02 | AC-17 | T02 | Unit, browser |
| FR-FND-03 | AC-17 | T08 | Unit, browser |
| FR-FND-04 | AC-18 | T02, T08 | Unit, browser |
| FR-FND-05 | AC-18 | T02, T08 | Unit, browser |
| FR-FND-06 | AC-19 | T05, T08 | Unit, browser |
| FR-OPS-01 | AC-21 | T07 | Unit, browser |
| FR-OPS-02 | AC-22, AC-23, AC-24, AC-35, AC-62 | T06, T07 | Unit, browser |
| FR-OPS-03 | AC-22, AC-24, AC-62, AC-63 | T06, T07 | Unit, browser |
| FR-OPS-04 | AC-24, AC-62 | T06, T07 | Unit, browser |
| FR-OPS-05 | AC-24, AC-65 | T06, T07 | Unit, browser |
| FR-OPS-06 | AC-25, AC-65 | T07 | Unit, browser |
| FR-OPS-07 | AC-64 | T06, T07 | Unit, browser |
| FR-REN-01 | AC-26 | T02 | Unit, browser |
| FR-REN-02 | AC-27 | T02, T07 | Unit, browser |
| FR-REN-03 | AC-27 | T07 | Unit, browser |
| FR-REN-04 | AC-29 | T04, T07 | Unit, browser |
| FR-REN-05 | AC-28, AC-60 | T04, T07 | Unit, browser |
| FR-REN-06 | AC-29 | T04, T07 | Unit, browser |
| FR-REN-07 | AC-26 | T02 | Unit, browser |
| FR-DUP-01 | AC-30, AC-31, AC-37 | T04, T07 | Unit, browser |
| FR-DUP-02 | AC-32 | T02, T07 | Unit, browser |
| FR-DUP-03 | AC-30, AC-66 | T04, T07 | Unit, browser |
| FR-DUP-04 | AC-33 | T07 | Unit, browser |
| FR-DUP-05 | AC-34 | T04, T07 | Unit, browser |
| FR-DUP-06 | AC-35 | T07 | Unit, browser |
| FR-DUP-07 | AC-36 | T04, T07 | Unit, browser |
| FR-DEL-01 | AC-38 | T07 | Browser |
| FR-DEL-02 | AC-39 | T07 | Browser |
| FR-DEL-03 | AC-40 | T04, T07 | Browser |
| FR-DEL-04 | AC-40 | T04, T07 | Browser |
| FR-DEL-05 | AC-40 | T07 | Browser |
| FR-DEL-06 | AC-38 | T07 | Browser |
| FR-OPN-01 | AC-42 | T08 | Browser |
| FR-OPN-02 | AC-43 | T08 | Browser |
| FR-OPN-03 | AC-44 | T08 | Browser |
| FR-OPN-04 | AC-44 | T08 | Browser |
| FR-OPN-05 | AC-04 | T05 | Browser |
| FR-OPN-06 | AC-45, AC-66 | T04, T08 | Browser |
| FR-UX-01 | AC-18, AC-49 | T08, T09 | Browser, axe, screenshots |
| FR-UX-02 | AC-46 | T08, T09 | Browser, axe, screenshots |
| FR-UX-03 | AC-18, AC-47 | T08, T09 | Browser, axe, screenshots |
| FR-UX-04 | AC-48 | T08, T09 | Browser, axe, screenshots |
| FR-UX-05 | AC-12, AC-21, AC-48 | T08, T09 | Browser, axe, screenshots |
| NFR-01 | AC-01, AC-67 | T05, T09 | Counted reads and writes |
| NFR-02 | AC-10, AC-20 | T02, T08, T09 | Counted reads, unit |
| NFR-03 | AC-05, AC-06, AC-57 | T05, T09 | Counted reads |
| NFR-04 | AC-04, AC-14, AC-37 | T04, T09 | Counted work |
| NFR-05 | AC-37, AC-52, AC-61 | T03, T09 | Raster and resource counts |
| NFR-06 | AC-50 | T09 | Browser, offline |
| NFR-07 | AC-49, AC-53 | T01, T09, T10, T11 | All suites, CI |

INV-1 is checked by AC-41, INV-2 and INV-3 by AC-30 and AC-40, INV-4 by AC-40 and AC-41, INV-5 by AC-51, INV-6 by AC-22, AC-23 and AC-62, INV-7 by AC-14 and AC-58, INV-8 by AC-05 and review, and INV-9 by review and the F004 test with a clock set back.
