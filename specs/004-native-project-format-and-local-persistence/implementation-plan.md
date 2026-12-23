# F004 — Native Project Format and Local Persistence: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task by task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Project files and browser storage that never lose artwork silently, without changing the file format or the storage technology.

**Approach:** Check files strictly before opening them, move projects into new stores that earlier builds cannot reach, compare revisions inside every changing transaction, let the user leave when storage does not answer, and investigate the Firefox stall with stage marks.

**Spec:** [spec.md](spec.md) · **Design:** [design.md](design.md)

**Status:** Revision 2 approved on 2026-12-22, with three final safeguards (specification §12). Implemented and verified, see [verification-log.md](verification-log.md). The merge into `main` needs a separate approval.

## Global constraints

- No code and no branch before explicit authorization. Approval of these documents is not that authorization.
- One logical change per commit, Conventional Commits with scope. Push, dispatch and merge only with approval.
- No new dependency. No backend, PostgreSQL, MinIO, Rust or Docker change.
- `validateDocument`, the save queue, the memory budget and the preset database keep their behaviour.
- Write the failing test first for every behaviour change. Do not weaken existing assertions.
- Never clear, recreate or reset a database in product code.
- Comments explain why, in plain English, and never mention feature, specification, task or requirement ids.
- Playwright: at most two workers, a fresh `npm run build`, nothing old on port 4173.
- Never exhaust real memory or disk. Inject failures and small limits.
- Only `change()` in `project-database.ts` opens a read-write transaction on the project database.

**Standard checks**, from `frontend/`, before every commit: `npm run build` · `npm test` · `npm run lint` · `npm run format:check`

## Gates

| Gate | When | Needs |
|---|---|---|
| G1 Documents | Passed on 2026-12-22 | All three documents and D1 to D9 approved, including moving instead of copying |
| G2 Start | Before T01 | Separate, explicit authorization to implement |
| G3 Local | End of T12 | All local checks pass, evidence logged |
| G4 Publish | T13 | Approval to push and to run remote CI |
| G5 CI | T13 | Branch CI and full-stack run pass on the verified commit |
| G6 Complete | T13 | Verification log and backlog updated, final commit passes CI |
| G7 Merge | T13 | Separate approval |
| G8 After merge | T13 | CI on `main` passes, including the stack job |

**Mandatory:** AC-01 to AC-47. For AC-29, a bounded, recorded investigation is mandatory; finding the cause is not (D8).

**Exploratory, never a gate:** absolute startup and library times, times of large files, everything deferred to F029.

## If something changes later

| Point | Effect on the plan |
|---|---|
| Other limits (D5) | One constant in T03 |

The decisions are settled. If T05 shows that an earlier build can reach the new stores after all, stop and return to the design.

## Dependencies

```mermaid
flowchart TD
  T01["T01 Baseline"] --> T02["T02 Fixtures"] --> T03["T03 Reader"]
  T01 --> T05["T05 Database, move, fence"]
  T03 --> T04["T04 Export"]
  T03 --> T05
  T05 --> T06["T06 Save, rename, delete"] --> T07["T07 Conflicts, copies"]
  T03 --> T08["T08 Import dialog"]
  T07 --> T09["T09 No answer, states, marks"] --> T10["T10 Firefox"]
  T04 --> T11["T11 Browser coverage"]
  T08 --> T11
  T10 --> T11 --> T12["T12 Docs, local checks"] --> T13["T13 CI, merge"]
```

T05 and T06 are committed separately but must be released together: T05 alone would still allow overwriting between two new tabs.

## Review focus

Easy to miss, although the requirements imply it:

1. Two queued saves of one tab: the second must use the revision written by the first (T07).
2. A row of the old store with a known id is a late write, also when the project was deleted (T05).
3. `await` on anything but the database inside a transaction ends it early (T05, T06).
4. The revision for rename and delete comes from the screen, not from a fresh read (T06).
5. A copy that is stored after the document was closed or became suspect (T07).
6. An answer that arrives after "Storage is not responding", for a document that is no longer open (T09).
7. A resized copy has layers of another size and must not go through the file checks (T03).
8. Opening a newer database must not let Dexie add stores (T05).
9. Test bombs must be stopped by the real output, not by a declared size (T02, T03).

---

## T01 — Branch and baseline

- **Objective:** Record a trustworthy starting point.
- **Dependencies:** G2.
- **Expected changes:** `specs/004-native-project-format-and-local-persistence/verification-log.md` (new).

**Steps**

1. Check `git status` and leave unrelated changes alone. Create the branch from current `main`.
2. Run the standard checks, the full Playwright suite on three browsers, and the Rust and backend checks (Docker where the host lacks a linker).
3. Log commit hash, environment, free memory and results. Add an empty evidence table for AC-01 to AC-47.
4. Build `31e7896`, `783652d`, `c86eec7`, `0c313b9` and `dae1373` in a temporary folder outside the repository. They are used for the fence, compatibility and startup tests.

**Tests and validation:** Audit reference: 396 unit tests; 309 browser tests passed and 2 skipped. Investigate any difference first.

**Acceptance criteria:** AC-32.

**Checklist**
- [ ] Results and hash logged
- [ ] Unrelated work untouched
- [ ] Commit: `docs(docs): record project storage baseline`

## T02 — Compatibility and adversarial fixtures

- **Objective:** Have real files of every earlier format, and really broken ones, before changing the reader.
- **Dependencies:** T01.
- **Expected changes:** `frontend/src/editor/fixtures/` (new files), `frontend/src/persistence/test-support/project-samples.ts`.

**Steps**

1. Add a project in the first format (`31e7896`: no DPI, background, lock or blend) and one saved by the F003 build. Keep `baseline-v1.inkproj` unchanged. Note the source commit of each fixture beside it.
2. Add builders that alter bytes of a real archive, one for each row of design §5.1: declared size too small and too large, truncated data, offsets outside, two `project.json`, wrong checksum, encryption flag, ZIP64, unknown method, other local name, and a highly compressible entry.
3. Add builders for text and images: invalid UTF-8 and JSON, newer version, unknown fields, invalid base64, wrong signature, other dimensions, cut data, flipped bit, missing end. Add one image for each row of the second image table in design §5.1: correct chunk checksums and dimensions, wrong pixel data.
4. Write tests that open every good fixture with the present reader. They must pass before any change. Also show in a test that each broken archive really triggers the described behaviour in fflate, so that the fixtures cannot become meaningless.

**Tests and validation:** Standard checks.

**Acceptance criteria:** AC-02, AC-39, AC-40.

**Checklist**
- [ ] Fixtures come from the named builds, not from new code
- [ ] No fixture needs more than a few MiB
- [ ] The frozen validator is unchanged
- [ ] Commit: `test(frontend): add earlier and damaged project files`

## T03 — Project reader

- **Objective:** Turn untrusted files into a checked document or a clear reason, before any raster is created.
- **Dependencies:** T02.
- **Expected changes:** `persistence/project-reader.ts`, `archive-directory.ts`, `layer-image-check.ts`, `project-archive.ts`, `editor/raster/crc32.ts`, `png-density.ts`, `editor/engine/drawing-engine.ts` (size after decoding), tests beside them.

**Steps**

1. Write failing tests for the reader rows of AC-03 to AC-06, AC-39 and AC-40, for the order of checks, for cancelling, and for defaults.
2. Move the CRC-32 out of `png-density.ts` into a table-based module with a running value. The existing PNG density tests must pass unchanged.
3. Implement the directory check, then unpacking in pieces of at most 4 KiB with the real output counted (design §5.2). Limits are a parameter; the product values are defined once.
4. Implement the image check, including the size, row filters and checksum of the pixel data, and the comparison of the decoded size for opened files. Open images written by the canvas of each browser as a positive test. Resized copies keep their path.
5. Use the reader wherever `unpackDocument` is used, then remove `unpackDocument`. Keep the wording "Could not decode a raster layer".
6. Extend the engine spec with a decode that fails after the check passed, so this path stays covered.
7. Measure the time for a 32 MiB entry and for a project with several large layers in the three browsers and log it. If the page visibly stops, adjust pauses between pieces, not the limit.

**Tests and validation:** Standard checks; `engine` spec on Chromium.

**Acceptance criteria:** AC-01, AC-02, AC-03, AC-04, AC-05, AC-06, AC-10, AC-12, AC-39, AC-40.

**Checklist**
- [ ] Tests failed first
- [ ] Images with correct checksums and wrong data are refused in all three browsers
- [ ] The injected limit stops real output; no test relies on a declared size alone
- [ ] No canvas is created by the reader
- [ ] No raw parser message reaches the user
- [ ] Commit: `feat(frontend): check project files before opening them`

## T04 — Writing and exporting

- **Objective:** One packer, normal exports that can always be reopened, and an honest way out for larger projects.
- **Dependencies:** T03.
- **Expected changes:** `persistence/project-archive.ts`, `persistence/project-filename.ts` (new), `app/App.vue`, `app/use-project-actions.ts`, a confirmation using the existing dialog.

**Steps**

1. Write failing tests for limits, both filenames and the session check.
2. Replace both packers with `packProject`. Keep the call to `Blob.arrayBuffer()` in the save path, which the engine spec uses. Release text and buffers as in design §11.
3. Normal export: end the stroke, wait for idle, serialize, pack, check the limits, compare the session, download.
4. Above the limits: explain, offer the choices of FR-EXP-04, and download the emergency file only after confirmation. Mention earlier versions above 25 MiB, and possible damage.
5. Export from the library: download the stored bytes when there are any.
6. Browser tests: export during a stroke, after undo, while a save is held, transparent and multilayer; count created canvases; emergency download with an injected limit.

**Tests and validation:** Standard checks; `project-files` and `studio` on Chromium.

**Acceptance criteria:** AC-01, AC-11, AC-12, AC-13, AC-14, AC-41.

**Checklist**
- [ ] Every normal export of the tests is read again by the reader
- [ ] Save status and stored revision unchanged by any export
- [ ] A PNG is never offered as a replacement for the layers
- [ ] Commit: `feat(frontend): export only projects that can be reopened`

## T05 — Database version 2, move and fence

- **Objective:** Put projects where earlier builds cannot change them, and list them without loading files.
- **Dependencies:** T01, T03.
- **Expected changes:** `persistence/project-database.ts`, `earlier-projects.ts`, `project-storage.ts`, `services/contracts.ts`, `services/mock/projects.ts`, `features/library/use-library.ts`, `Gallery.vue`, `features/cloud/MockCloud.vue`, `app/use-documents.ts`; helpers of `canvas`, `engine` and `stack/wasm` specs.

**Steps**

1. Write the browser tests first, in `tests/project-storage.spec.ts`: the move from a stored version 1 database, including Blob records and records without preview; interruption; two tabs; no room; late write; late write after a deletion; recovery.
2. Add version 2 with `entries`, `files` and `moved`. Keep `projects` and its index. The upgrade reads nothing.
3. Add the gate around `indexedDB.open` and `change()` with the version check inside the transaction (design §7.5).
4. Implement `move`, `recover`, `list` and `read`. Move one project at a time after the entries are shown.
5. Replace every `list().find(…)` with `read(id)`. Remove `file` from local library items and add `revision`.
6. Add the notice for older tabs with *Recover as copies*, and the listing of projects that could not be moved. Take the id, and for a recovered copy the title, from the entry and never from the file (design §7.4). Test move, recovery and export with unreadable bytes.
7. Test the newer database: every changing path is refused, and version, store names and records are identical afterwards, with and without a missing store.
8. Repeat the fence test of design §7.4 with the product code and all five real builds. A small test server serves the older and the new build on one origin.
9. Change only the direct database reads in the helpers of the three existing specs.

**Tests and validation:** Standard checks; `project-storage`, `canvas`, `engine`, `studio`, `stability` on three browsers; fence runs per design §7.4.

**Acceptance criteria:** AC-14, AC-15, AC-16, AC-17, AC-24, AC-33, AC-34, AC-44, AC-46.

**Checklist**
- [ ] The upgrade reads no project; listing writes nothing
- [ ] File bytes identical before and after move and recovery, also when unreadable
- [ ] No code uses the id inside a stored file as identity
- [ ] No code deletes or recreates a database; `projects` still exists
- [ ] Preset database untouched
- [ ] Commit: `feat(frontend): move projects out of reach of earlier versions`

## T06 — Revision check for every change

- **Objective:** No save, rename or delete affects a revision that the user has not seen.
- **Dependencies:** T05.
- **Expected changes:** `persistence/project-storage.ts`, `app/use-project-actions.ts`, `features/library/use-library.ts`.

**Steps**

1. Write browser tests first and see them fail: the two-tab overwrite, the return of a deleted project, a stale delete and a stale rename.
2. Implement `save`, `rename` and `remove` with `seen`, as in design §7.6. The comparison and the change of entry and file are in one transaction.
3. Pass the revision shown on screen. After a refused delete, refresh, show the current title and date, and ask again.
4. Rename keeps unknown fields and refuses files it cannot read. Duplicate and import always create. Run the whole life of a recovered copy (AC-45) and compare the original project byte for byte.
5. Test every pair and order of save, rename and delete in two tabs. A test transaction holds the stores until both changes wait.
6. Test abort and quota errors: the previous entry and file are byte-identical. Test with a clock moved back.

**Tests and validation:** Standard checks; `project-storage` on three browsers.

**Acceptance criteria:** AC-18, AC-19, AC-20, AC-23, AC-35, AC-36, AC-45.

**Checklist**
- [ ] Tests failed first
- [ ] No timers or browser-storage locks decide the order
- [ ] No operation reads the revision just before using it
- [ ] The queue is unchanged
- [ ] Commit: `fix(frontend): refuse changes based on an outdated project`

## T07 — Conflicts, copies and queued saves

- **Objective:** The artist keeps their work and decides what happens, and queued saves cannot go to the wrong project.
- **Dependencies:** T06.
- **Expected changes:** `session/document-binding.ts` (new), `session/leave-document.ts` (new), `session/autosave.ts`, `session/studio-session.ts`, `editor/document/document-state.ts`, `editor/engine/drawing-engine.ts`, `app/dialogs/SaveConflict.vue` (new), `app/dialogs/LeaveDocument.vue` (new), `app/use-documents.ts`, `App.vue`, `Workspace.vue`.

**Steps**

1. Use the `impeccable` skill for the dialogs and the status button. Reuse `Modal` and existing styles.
2. Unit tests for each row of the table in design §7.7, with saves released in every order.
3. Unit tests for `becomeCopy`: layers, undo, raster count, session number and integrity stay; the cloud id goes.
4. Implement the binding, then the copy in the order of design §7.8: store first, change the id afterwards.
5. Test the damage warning before a snapshot, between snapshot and write, and during a write: no new save starts, a captured one finishes, the warning stays. Test closing, leaving and reopening after a refusal with saves still waiting.
6. Test: the copy fails, then succeeds; a save of the original waits while the copy is stored; the user draws meanwhile; the document closes meanwhile; it becomes suspect before, during and after the copy.
7. Implement the notice, status button and dialogs. Send every way of leaving through `leave-document.ts`.
8. Browser tests for the choices, deletion elsewhere, a failing copy, and each way of leaving.

**Tests and validation:** Standard checks; `project-storage`, `engine`, `controls` on three browsers.

**Acceptance criteria:** AC-20, AC-21, AC-22, AC-37, AC-38, AC-47.

**Checklist**
- [ ] No dialog opens while drawing
- [ ] Undo works after saving as a copy
- [ ] A suspect document starts no save in any order of events
- [ ] `refused` is never reset
- [ ] Existing session tests unchanged
- [ ] Commit: `feat(frontend): let artists resolve a project changed elsewhere`

## T08 — Import dialog

- **Objective:** Imports can be cancelled and explain themselves.
- **Dependencies:** T03.
- **Expected changes:** `app/dialogs/ImportProject.vue`, `app/use-documents.ts`, `App.vue`.

**Steps**

1. Return the `OpenRequest` from `openFile`. The dialog cancels only its own request.
2. Show progress and the error in reserved space. Clear the file field after each choice.
3. Ask before opening a file with a wrong checksum or unknown fields, and open it only as a copy. Apply both rules to stored projects too. Declining changes nothing.
4. Browser tests: cancel while reading, saving and decoding; every refusal; id already stored; the same file corrected; edit and save an imported project.

**Tests and validation:** Standard checks; `project-files`, `engine` on three browsers.

**Acceptance criteria:** AC-04, AC-05, AC-06, AC-07, AC-08, AC-09, AC-10.

**Checklist**
- [ ] No record, tab or raster remains after a cancelled import
- [ ] Commit: `feat(frontend): make project imports cancellable and explain failures`

## T09 — Unanswered storage, states and startup marks

- **Objective:** Slow, failed and silent storage is visible, and never traps the user or their work.
- **Dependencies:** T05, T07.
- **Expected changes:** `persistence/storage-errors.ts`, `library-startup-marks.ts`, `features/library/use-library.ts`, `Gallery.vue`, `session/autosave.ts`, `studio-session.ts`, `leave-document.ts`, `app/use-project-actions.ts`, `preset-store.ts` (import only).

**Steps**

1. Unit tests for error classification, including nested Dexie errors, and for the unanswered state with a controlled clock.
2. Move `hasCause` to `storage-errors.ts`. Preset tests must pass unchanged.
3. Implement design §8.2: no second write, no further snapshots, one save after the answer, leaving after a decision, late results limited to their binding, and the reload question.
4. Free the interface after 10 s for rename, delete, move and recover. Make opening a stored project cancellable.
5. Record the stages of design §9.2. Add the unknown, slow, blocked and failed library states.
6. Browser tests with held operations. Withhold the result of an open, a read, a save, a rename and a delete; then draw, export and leave to the library, a new canvas and an import. Release as success and as failure. Count the writes and compare the new document before and after.
7. Browser tests: failed open then Retry; an old result after a newer one; unavailable, quota and aborted storage, each with drawing and both exports; contents of the marks.

**Tests and validation:** Standard checks; `project-storage`, `recovery`, `stability`, `presets` on three browsers.

**Acceptance criteria:** AC-22, AC-25, AC-26, AC-27, AC-28, AC-42, AC-43.

**Checklist**
- [ ] An unanswered write is never called failed or cancelled
- [ ] The library never looks empty while its content is unknown
- [ ] No layout shift between states
- [ ] The original attempt stays alive; no automatic retry
- [ ] Commit: `feat(frontend): keep working when browser storage does not answer`

## T10 — Firefox startup investigation

- **Objective:** Find the cause, or record honestly that it was not found.
- **Dependencies:** T09.
- **Expected changes:** `frontend/tests/perf/library-startup.spec.ts` (opt-in), verification log. A product fix only if a cause is proven.

**Steps**

1. Use the `superpowers:systematic-debugging` skill.
2. Write the workload from design §9.4 with the control database. For the pre-F004 build, collect the stages from outside, as in the audit.
3. Run both builds in turn within the limits of design §9.4: at most 50 starts per build and load, without load and beside a build. Log free memory and stop below the limit.
4. Run the full Firefox suite twice per build in turn, with traces kept on failure.
5. Classify every stall with the table in design §9.2. Keep its marks, control result and trace.
6. If a cause is proven: write the failing check, make one fix, repeat the comparison. If not: log "unresolved" and the open hypotheses.

**Tests and validation:** Results and traces are stored; numbers in the log match the result files.

**Acceptance criteria:** AC-29.

**Checklist**
- [ ] No timeout, retry or assertion changed
- [ ] Feedback is not reported as a fix
- [ ] The deterministic held-storage tests of T09 pass, whatever the outcome
- [ ] Load processes stopped
- [ ] Commit: `test(frontend): measure library startup stages`

## T11 — Browser, compatibility and visual coverage

- **Objective:** Prove the whole behaviour in real browsers.
- **Dependencies:** T04, T07, T08, T10.
- **Expected changes:** `tests/project-files.spec.ts`, `tests/project-storage.spec.ts`, `tests/compat.spec.ts`, `tests/visual.spec.ts`, baselines for Windows and Linux.

**Steps**

1. Complete the round trip: transparent, several layers, every property, custom DPI; create, save, close, reopen, reload, export, import, edit.
2. Add offline runs for save, reopening from the library, import, export and conflict.
3. Extend `compat.spec.ts` with files in both directions, and run it against `c86eec7`, `0c313b9` and `dae1373`. Repeat the fence runs of T05 on the final code with all five builds.
4. Add accessibility, keyboard, 360 px and layout-shift checks for the new states, in both themes.
5. Add screenshots of the conflict dialog, the leave dialog and the slow-storage state. Make the Linux set in the CI image. Existing screenshots change only where the import limit is shown.

**Tests and validation:** Full suite on three browsers; compatibility runs.

**Acceptance criteria:** AC-01, AC-02, AC-16, AC-17, AC-30, AC-31.

**Checklist**
- [ ] At most two workers, fresh build, nothing old on port 4173
- [ ] Changed baselines named in the commit
- [ ] Combinations that cannot run, such as WebKit with `31e7896`, are logged as not run, not as passed
- [ ] Commit: `test(frontend): cover project files and storage across browsers`

## T12 — Documentation and local verification

- **Objective:** Make documents match the code and check everything the way CI does.
- **Dependencies:** T11.
- **Expected changes:** The files in design §14; verification log.

**Steps**

1. Update the diagrams' JSON and render them with `render.mjs`. Look at each picture.
2. Update README, STUDIO, REVIEW and CLAUDE. Annotate F004 and F008 in the backlog, without marking F004 complete.
3. Write the release note: old tabs must be closed or reloaded, and an earlier build does not show moved projects. Review names, comments, file sizes and folders against `CLAUDE.md`.
4. From a clean export: install, lint, format, build, unit tests. Then the full Playwright suite, Rust, `mvn -B clean verify`, the Docker stack and `tests/stack`.
5. Fill in the evidence table. Mark each criterion as passed, failed, deferred or not run.

**Tests and validation:** All standard and pre-push checks pass on one commit.

**Acceptance criteria:** AC-32.

**Checklist**
- [ ] Every criterion has evidence from the final code
- [ ] Servers, containers, temporary builds and files cleaned up; no user data or volume removed
- [ ] Commit: `docs(docs): describe project files and local storage`

## T13 — CI, completion and merge

- **Objective:** Confirm the exact commits remotely and finish with approval at each step.
- **Dependencies:** T12.
- **Expected changes:** Verification log, `docs/tasks.md`.

**Steps**

1. Ask for approval to push and to dispatch the full-stack workflow (G4).
2. Push. Match the branch run to the pushed commit. Dispatch `ci.yml` on the branch, because the stack job does not run on branch pushes.
3. On failure, read the log, fix the cause and repeat T12 for what changed.
4. Log run ids and counts. Mark F004 complete in `docs/tasks.md` only now (G5, G6). Confirm that later commits change only documents.
5. Open the pull request and ask for merge approval (G7). After the merge, follow CI on `main`, including the stack job (G8).

**Tests and validation:** Branch, stack, final and post-merge runs pass, each matched to its commit.

**Acceptance criteria:** AC-32.

**Checklist**
- [ ] Approval before push and before merge
- [ ] F004 not marked complete on local results alone
- [ ] Commit: `docs(docs): record project storage CI results`

## Traceability

| Requirements | Criteria | Tasks | Tests |
|---|---|---|---|
| FR-FMT-01, 02 | AC-01, AC-02 | T02, T03, T04, T11 | reader and archive unit tests; `project-files`; `compat` |
| FR-FMT-03, 08 | AC-02, AC-16 | T02, T03, T05, T11 | fixture tests; `project-storage`; `compat` |
| FR-FMT-04 to 06 | AC-03, AC-04 | T03, T08 | reader unit tests; `project-files` |
| FR-FMT-07, FR-OPN-01, 04, 12 | AC-05 | T03, T08 | reader unit tests, frozen validator; `project-files` |
| FR-OPN-02, 11 | AC-12, AC-39 | T02, T03, T04 | adversarial archives in unit tests |
| FR-OPN-03 | AC-05, AC-10, AC-40 | T02, T03, T08 | image check unit tests; `engine`; `project-files` |
| FR-OPN-05 | AC-06 | T03, T08 | reader unit tests; `project-files` |
| FR-OPN-06 to 09 | AC-07, AC-08, AC-09 | T08 | `open-requests` unit tests; `project-files` |
| FR-OPN-10 | AC-10 | T03, T08 | existing engine unit tests; `engine` |
| FR-EXP-01 to 03 | AC-11 | T04 | `project-files` |
| FR-EXP-04, 09 | AC-12, AC-41 | T03, T04 | archive unit tests; `project-files` |
| FR-EXP-05 to 08, 10 | AC-13, AC-14 | T04, T05 | filename unit tests; `project-files` |
| FR-STO-01 | AC-31 | T11 | `studio`; `project-storage` |
| FR-STO-02 to 06 | AC-14, AC-15, AC-16, AC-46 | T04, T05, T11 | `project-storage` with counted reads |
| FR-INT-01 to 05 | AC-18, AC-19, AC-20, AC-35 | T06, T07 | `project-storage` |
| FR-INT-06, 07, 11 | AC-20, AC-21, AC-22 | T07, T09 | autosave and document unit tests; `project-storage` |
| FR-INT-08, 10 | AC-23, AC-35, AC-36 | T06 | `project-storage` |
| FR-INT-09 | AC-32 | T01, T12, T13 | existing queue, autosave and engine tests |
| FR-INT-12 to 16 | AC-37, AC-38, AC-47 | T07 | binding and autosave unit tests; `project-storage` |
| FR-DB-01, 02, 06, 07 | AC-16, AC-17, AC-33, AC-46 | T05, T11 | `project-storage`; fence runs with real builds |
| FR-DB-03, 05 | AC-24, AC-25 | T05, T09 | `project-storage` |
| FR-DB-04 | AC-44 | T05 | `project-storage` |
| FR-DB-08 | AC-34 | T05 | `project-storage`; fence runs |
| FR-DB-10 | AC-45, AC-46 | T05, T06 | `project-storage` |
| FR-DB-09 | review | T12 | release note; fence runs show the data intact |
| FR-ERR-01 to 05 | AC-12, AC-18, AC-25, AC-26 | T03, T04, T06, T09 | error and autosave unit tests; `recovery`; `project-storage` |
| FR-ERR-06 | review | T12 | text review |
| FR-ERR-07 to 12 | AC-22, AC-27, AC-42, AC-43 | T07, T09 | autosave and leave unit tests; `project-storage` with held operations |
| FR-FFX-01 to 03 | AC-27, AC-28 | T09 | `project-storage` |
| FR-FFX-04 to 06 | AC-29 | T10 | `perf/library-startup`, verification log |
| NFR-01, NFR-03 | AC-10, AC-15 | T03, T05, T08 | engine unit tests; read counts |
| NFR-02 | review | T03, T04 | review of design §11 against the code |
| NFR-04 to 07 | AC-28, AC-30, AC-31, AC-32 | T01, T09, T11, T12, T13 | `visual`, `stability`, accessibility scan, full suite |

Names in code style without a path are browser specs in `frontend/tests/`.
