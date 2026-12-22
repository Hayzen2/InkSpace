# F003 — Canvas Creation and Presets: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task by task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the New canvas dialog exact, safe and complete, without changing the engine architecture or the project format.

**Approach:** Move dialog state and preset storage out of `NewCanvas.vue` into tested plain modules, fix the defects there, give each creation its own cancellable request, then connect the dialog to the existing memory estimate.

**Spec:** [spec.md](spec.md) (revision 3) · **Design:** [design.md](design.md) (revision 3)

## Global constraints

- Implementation was authorized on 2026-12-22, with local commits.
- Branch `feat/003-canvas-creation-and-presets`. One logical change per commit, Conventional Commits with scope.
- Push, dispatch workflows and merge only with explicit approval (T13).
- No new dependency. No backend, PostgreSQL, Docker, CI or Rust change. No change to the project format or the `inkspace-local` database.
- F002 memory limits, estimates and protections stay. F029 capacity calibration and large-canvas benchmarks are not gates here.
- Write the failing test first for every behaviour change.
- Code comments explain why, in plain English, and never mention spec, feature, requirement or task ids.
- Playwright: at most 2 workers, fresh `npm run build` before targeted runs, nothing old on port 4173.
- Never exhaust real memory: inject a budget or a failing canvas.
- No artificial delays or timing-dependent synchronization in preset storage.
- Preserve unrelated changes and files.

**Standard checks**, run from `frontend/` before every commit:

`npm run build` · `npm test` · `npm run lint` · `npm run format:check`

## Gates

| Gate | When | Needs |
|---|---|---|
| G1 Start | Before T01 | Passed 2026-12-22 |
| G2 Local | End of T12 | Every local check passes; evidence logged |
| G3 Publish | T13 | User approves pushing and dispatching the full-stack run |
| G4 Complete | T13 | Branch CI and full-stack run pass on the verified commit |
| G5 Merge | T13 | User approves; CI passes on the final branch commit |

## Review focus

Situations the requirements imply but are easy to miss:

1. Typing more decimals than the field displays (T07).
2. Editing one side after switching between physical units (T03).
3. Changing DPI twice while a physical unit is shown, starting from px (T03).
4. The dialog closes during its 140 ms animation while creation finishes (T09).
5. A newer open request starts between the engine swap and the interface update (T06).
6. An interrupted move of earlier presets, followed by a normal start (T04).
7. A preview raster created while the dialog is open must not start a redraw loop (T05).
8. Refusal text long enough to wrap on a 360 px screen (T09, T10).

## Dependencies

```mermaid
flowchart TD
  T01["T01 Baseline"] --> T02["T02 Conversion, validation, catalog"]
  T02 --> T04["T04 Preset storage"]
  T01 --> T05["T05 Editor hooks"]
  T02 --> T03["T03 Dialog state"]
  T05 --> T06["T06 Request ownership"]
  T03 --> T07["T07 Dialog: size, DPI, preview, errors"]
  T04 --> T08["T08 Dialog: preset management"]
  T07 --> T08
  T06 --> T09["T09 Creation, cancel, failure, memory"]
  T08 --> T09
  T09 --> T10["T10 Browser coverage"]
  T10 --> T11["T11 Visual baselines and docs"]
  T11 --> T12["T12 Local verification"]
  T12 --> T13["T13 CI, completion, merge"]
```

T02 and T05 are independent, and so are T03 and T04.

---

## T01 — Branch and baseline

- **Objective:** Record a trustworthy starting point.
- **Dependencies:** G1.
- **Expected changes:** `specs/003-canvas-creation-and-presets/verification-log.md` (new).

**Steps**

1. Check `git status`; leave unrelated changes alone. Create the branch from current `main`.
2. Run the standard checks, `tests/canvas.spec.ts` on three browsers and the full Chromium suite.
3. Log the commit hash, environment and results. Add an empty evidence table for all acceptance criteria.

**Validation:** Audit reference: 298 unit tests and 24 canvas tests pass at `44f945b`. Investigate any difference first.

**Acceptance criteria:** AC-27 (baseline half).

**Checklist**
- [ ] Branch created, unrelated work untouched
- [ ] Results and hash logged
- [ ] Commit: `docs(docs): record canvas creation baseline`

## T02 — Conversion, validation and catalog

- **Objective:** Exact conversion, clear errors, and a catalog that is valid as offered.
- **Dependencies:** T01.
- **Expected changes:** `frontend/src/editor/canvas.ts`, `canvas.test.ts`; one step in `frontend/tests/canvas.spec.ts`.

**Steps**

1. Write failing tests for exact halves and the values 0.00000001 below and above them, for whole and fractional DPI. Expected values come from whole-number construction in the test, not from the code under test. Include 135.89 → 803 and 135.88999999 → 802 mm at 150 DPI, and 10 in at 72.05 → 721 and at 72.04999999 → 720.
2. Test every px size from 1 to 4096 through mm, cm and in and back, and physical-to-physical conversions, at whole and fractional DPI.
3. Test limits and bad values: 0, 1, 4096, 4097 px; DPI 0, 1, 2400, 2401; 8 and 9 decimals; empty, negative, `Infinity`, `1e300`, `1e-9`; the field reported for each.
4. Test the full catalog table from spec §7: ids, names, pixels, static validation, and the B4 draft note. Assert that the two removed ids are gone.
5. Implement design §5. Keep `convert` as a thin wrapper until T07 removes its last user.
6. Write out catalog ids, change four DPI values, rename B4, remove two presets.
7. Change the Long webtoon browser step as in design §13.2.

**Validation:** Standard checks; `canvas.spec.ts` on Chromium.

**Acceptance criteria:** AC-06, AC-09, AC-10, AC-11.

**Checklist**
- [ ] Tests failed first, then passed
- [ ] No rounding tolerance anywhere
- [ ] Ids equal the old ids; `validateDocument` untouched
- [ ] Commits: `fix(frontend): convert canvas sizes with exact rounding`, then `fix(frontend): make every built-in canvas preset valid`

## T03 — Dialog state module

- **Objective:** All editing rules as pure functions, with authored, displayed and raster size kept apart.
- **Dependencies:** T02.
- **Expected changes:** `frontend/src/editor/canvas-draft.ts`, `canvas-draft.test.ts` (new).

**Steps**

1. Write failing tests for the spec §8.1 examples.
2. Test 100 seeded random unit switches over every catalog preset: values and pixels unchanged.
3. Test mm → px followed by a DPI change and a ratio lock: each uses 2480 × 3508, not hidden fractions. Test that editing one side leaves the other side's value, unit and pixels unchanged, for every pair of units.
4. Test DPI changes for all four combinations of px or physical kept and shown units, and twice in a row.
5. Test orientation (matching, opposite, square), swap, and swap with lock.
6. Test the lock: 50 alternating edits keep the ratio; locking in mm then editing in px takes the raster ratio; an empty value leaves the other side alone.
7. Test `edited` for each setting. Test that settings saved while viewing any unit give the same pixels when reused: 0.3 mm at 127 DPI in inches, seeded random physical sizes for every pair of physical units, and px sizes 1 to 4096.
8. Implement design §4.

**Validation:** Standard checks.

**Acceptance criteria:** AC-08, AC-09, AC-13, AC-15, AC-30, AC-37.

**Checklist**
- [ ] No Vue or DOM import; inputs never mutated
- [ ] Commit: `feat(frontend): keep the entered canvas size exact across units`

## T04 — Preset storage

- **Objective:** Transactional preset changes, and a safe move of earlier presets.
- **Dependencies:** T01, T02 (preset type).
- **Expected changes:** `frontend/src/lib/canvas-presets.ts`, `canvas-presets.test.ts`, `preset-store.ts` (new).

**Steps**

1. Capture the exact JSON the current version writes as an inline fixture, including an oversized preset.
2. Write failing tests for the pure rules: add, rename, update, remove; every row of the conflict table; names; the 101st preset; order and id kept.
3. Test reading: unknown unit, repeated id, `v: 2`, extra fields; unreadable rows are never part of a write.
4. Test the move plan: a valid list, unreadable entries in place, truncated JSON, a non-array, no earlier data.
5. Test Recent: limit, duplicates, rename and delete follow, update does not, failing storage reported.
6. Implement the rules, then the Dexie store around them (design §6.2 to §6.4). Its behaviour is verified in browsers in T08.

**Validation:** Standard checks.

**Acceptance criteria:** AC-19, AC-21, AC-31, AC-32, AC-34.

**Checklist**
- [ ] Check and write are in one transaction; success only after commit
- [ ] The old key is never written or removed
- [ ] `inkspace-local` untouched
- [ ] Commit: `feat(frontend): store canvas presets in indexeddb transactions`

## T05 — Editor hooks

- **Objective:** The small pieces the dialog and requests need from the editor.
- **Dependencies:** T01.
- **Expected changes:** `frontend/src/editor/model.ts`, `raster.ts`, `engine.ts` and their tests.

**Steps**

1. Test `blankDocument()` with and without settings: one empty layer, exact known fields, valid.
2. Test `estimateNew`: equals the F002 "new" estimate, includes the open document, allocates nothing, does not throw when over budget.
3. Test `onCommitted`: called once, after the swap; never for failed, cancelled or superseded opens.
4. Test `onMemoryChange`: reported when bytes rise and fall, once per microtask, not after dispose; creating and releasing a preview in one step leaves the estimate equal.
5. Test that an over-budget new document is refused by the engine alone, and that a failed allocation keeps document, history and live raster count.
6. Test that a created document with each background has a fully transparent first layer.
7. Implement the hooks.

**Validation:** Standard checks, including the unchanged baseline-fixture and raster tests.

**Acceptance criteria:** AC-01, AC-17, AC-22, AC-23, AC-33.

**Checklist**
- [ ] No change to budget, formulas, probe or file validation
- [ ] Commit: `feat(frontend): expose new canvas estimate, commit and memory changes`

## T06 — Request ownership

- **Objective:** Requests that only their owner can cancel, with an exact commit boundary.
- **Dependencies:** T05.
- **Expected changes:** `frontend/src/lib/open-requests.ts`, `open-requests.test.ts`.

**Steps**

1. Write failing tests with controllable steps: cancel while waiting for idle, while saving the previous document, during a delayed engine open, and just before the swap. Each time: outcome `cancelled`, no commit, raster count restored, not busy.
2. Test `cancel()` after the swap: returns `false`, the interface commit still runs.
3. Test ownership: cancelling request A after B started changes nothing for B; cancelling during an unrelated action does nothing; cancelling twice is safe.
4. Test supersession before and in the gap after the swap: the latest request wins, and engine and interface always show the same document.
5. Test that an error after the boundary is not reported as a failed open.
6. Implement `start`, the handle and the committed mark. Keep `run` for other callers.

**Validation:** Standard checks; `engine` and `recovery` specs on Chromium.

**Acceptance criteria:** AC-03, AC-28, AC-29.

**Checklist**
- [ ] All existing request tests pass unchanged
- [ ] No shared "creating" flag
- [ ] Commit: `feat(frontend): let each open request be cancelled only by its owner`

## T07 — Dialog: size, resolution, preview and errors

- **Objective:** Put the dialog on the new state module.
- **Dependencies:** T03.
- **Expected changes:** `frontend/src/NewCanvas.vue`, `creation.css`; `canvas.ts` (old wrapper removed).

**Steps**

1. Invoke `impeccable` and read its craft reference.
2. Replace the reactive draft with `CanvasDraft`; keep markup and accessible names.
3. Add field text handling (design §4.1) for width, height and custom DPI.
4. Add the print-size line, the edited-preset name, the B4 draft note and the search result status.
5. Add `aria-invalid`, `aria-describedby` and the single message area with reserved height.
6. Add browser tests: A4 through px and back; an edit in px after mm; typing `8.12345` in inches; 0.3 mm at 127 DPI viewed in inches; print size; draft note; field error links; edited name in Recent; no canvas created while editing.

**Validation:** Standard checks; `canvas`, `dropdown` and `controls` specs on Chromium. Only `1440-new` and `390-new` may differ until T11.

**Acceptance criteria:** AC-06, AC-07, AC-08, AC-09, AC-12, AC-13, AC-15, AC-16, AC-24, AC-30.

**Checklist**
- [ ] Existing canvas tests pass with their assertions
- [ ] Preview and footer do not move
- [ ] Light and dark checked by eye
- [ ] Commit: `feat(frontend): show exact size, print size and field errors in new canvas`

## T08 — Dialog: preset management

- **Objective:** Connect the preset store and add updating.
- **Dependencies:** T04, T07.
- **Expected changes:** `frontend/src/NewCanvas.vue`, `creation.css`, `frontend/tests/presets.spec.ts` (new), `CLAUDE.md` (one table row).

**Steps**

1. Replace the inline storage code with the store. Disable preset actions while a change is pending.
2. Add "Update" and "Save as new" for edited saved presets.
3. Show refusals with the current version, storage problems, and the separate Recent message.
4. Read again on notifications from other tabs; stop on unmount.
5. Set focus after each action (design §10).
6. Add browser tests with a transaction held open by the test: two additions, two pages moving earlier presets, update against delete, rename against rename.
7. Add browser tests for an interrupted move, an aborted change, a quota error, an unavailable and a blocked database, each with creation still working.
8. Add browser tests: writes to the old key after the move change nothing; damaged earlier data is reported and kept; update then reload; oversized preset kept and adjustable; saving and reusing 0.3 mm at 127 DPI; no management on built-in presets; deleting a preset leaves its project.

**Validation:** Standard checks; `canvas` and `presets` specs on three browsers.

**Acceptance criteria:** AC-07, AC-18, AC-19, AC-20, AC-21, AC-31, AC-32, AC-34, AC-35, AC-36, AC-37.

**Checklist**
- [ ] No direct storage use left in the component
- [ ] No fixed waits in the overlap tests
- [ ] A lost write is investigated, never retried away
- [ ] Commit: `feat(frontend): update saved canvas presets and handle conflicts`

## T09 — Creation, cancel, failure and memory

- **Objective:** Clear refusals, and no trace after a failed or cancelled creation.
- **Dependencies:** T06, T08.
- **Expected changes:** `frontend/src/App.vue`, `Modal.vue`, `NewCanvas.vue`, `lib/studio.ts`, `Workspace.vue` (callback wiring).

**Steps**

1. Split `create` and `resizeCopy`; return the request handle. Check that Start drawing and resizing behave as before.
2. Emit `dismiss` from the modal; the dialog instance cancels its own handle on dismissal and on unmount.
3. Show the failure in the dialog that asked; clear it on edit or submit.
4. Show the memory refusal before submission; disable Create, keep Save preset; follow the memory counter.
5. Report a failed Recent update without affecting the created document.
6. Add browser tests:
   - Escape, Cancel and the close button during a slow save: previous project open, tabs, stored projects and Recent unchanged.
   - Cancel, open a new dialog and create: only the second project exists; no old message appears.
   - Another open request during a pending creation wins.
   - 64 MiB budget: message for a custom size and for Large square before submission, preset saving works, a smaller size enables Create.
   - The estimate changes when raster memory is released while the dialog is open.
   - `getContext` returning `null` for one size: dialog and values stay, message visible after six seconds, stored projects and tabs unchanged, another size works.
   - Failed save of the previous project stops creation; failed first save of the new project leaves it open with "Save failed".
   - Double press creates one project.

**Validation:** Standard checks; `canvas`, `engine`, `recovery` and `studio` specs on Chromium.

**Acceptance criteria:** AC-01, AC-02, AC-03, AC-04, AC-05, AC-22, AC-23, AC-24, AC-28, AC-29, AC-32, AC-33.

**Checklist**
- [ ] No memory check removed or bypassed
- [ ] The memory counter is read only by the dialog
- [ ] Commits: `fix(frontend): cancel canvas creation when its dialog closes`, then `feat(frontend): explain memory limits before creating a canvas`

## T10 — Browser coverage

- **Objective:** Close the remaining end-to-end gaps.
- **Dependencies:** T09.
- **Expected changes:** `frontend/tests/canvas.spec.ts`.

**Steps**

1. Create from a print preset and draw at once; check pixels, DPI and background.
2. Check that a project with 5000 DPI imports, and that canvas size is equal at device pixel ratio 1 and 2.
3. Go offline after loading: save a preset, create, draw.
4. Complete creation, saving and updating a preset by keyboard only.
5. Extend the eight-size layout test with the longest refusal message and the update dialog.
6. Extend the stability test with errors appearing and disappearing, and the accessibility scan to both themes and an error state.

**Validation:** `canvas`, `dropdown`, `stability`, `studio` and `foundation` specs on three browsers.

**Acceptance criteria:** AC-01, AC-14, AC-17, AC-24, AC-25, AC-26.

**Checklist**
- [ ] No fixed waits except the message-duration check
- [ ] No existing assertion weakened
- [ ] Commit: `test(frontend): cover canvas creation across browsers`

## T11 — Visual baselines and documentation

- **Objective:** Record the approved visual change and update the docs.
- **Dependencies:** T10.
- **Expected changes:** `frontend/tests/baselines/{1440-new,390-new}.png`, the same two in `linux/`, and the files in design §14.

**Steps**

1. Run the visual spec and confirm that only the two New canvas screenshots differ.
2. Review them by eye, then update those two on Windows.
3. Make the Linux pair in the Playwright image named in `ci.yml`. Reuse the image if it is present.
4. Update the flow diagram JSON and run `node docs/flows/render.mjs`; keep only the intended SVG change.
5. Update `STUDIO.md` (including where presets are stored) and the flows README.
6. Add the deferred items to F029 in `docs/tasks.md`: 5K, Long webtoon and a 600 DPI B4 manuscript. Do not mark F003 complete yet.

**Validation:** Visual spec passes on Windows and in the Linux image; `git diff --stat` lists only expected files.

**Acceptance criteria:** AC-27.

**Checklist**
- [ ] Exactly four images changed, named in the commit
- [ ] Commits: `test(frontend): update new canvas screenshots`, then `docs(docs): describe canvas creation and presets`

## T12 — Local verification

- **Objective:** Show locally that every criterion holds (G2).
- **Dependencies:** T11.
- **Expected changes:** `verification-log.md`.

**Steps**

1. Export the committed tree to an empty folder; run `npm ci` and the standard checks there.
2. Run the full Playwright suite on three browsers with 2 workers against a fresh build.
3. Check comments, leftover debug code, and the diff for unrelated files.
4. Fill in the evidence for every acceptance criterion: test name, result and commit hash. Mark anything not run as not run.
5. Stop servers and browsers, remove temporary test output and the export, report resource use.

**Validation:** All checks pass. A failure returns to the task that owns it.

**Acceptance criteria:** All.

**Checklist**
- [ ] Every criterion has evidence or an open item
- [ ] Commit: `docs(docs): record canvas creation verification`

## T13 — CI, completion and merge

- **Objective:** Confirm the exact commits in CI and finish with approval at each step.
- **Dependencies:** T12.
- **Expected changes:** `verification-log.md`, `docs/tasks.md`.

**Steps**

1. Ask for approval to push the branch and to dispatch the full-stack workflow (G3).
2. Push. Confirm that the branch CI run belongs to the pushed commit hash and passes.
3. Dispatch `ci.yml` on the branch, because the full-stack job does not run on branch pushes and the frontend image is built from the changed code. Confirm the same hash and that the job passes.
4. On a failure, read the log, fix the cause, and repeat T12 for what changed. Do not stack commits on a failing branch.
5. Log the hash, run ids, job results and test counts. Only now mark F003 complete in `docs/tasks.md`. Commit both as documentation only (G4).
6. Run `git diff --name-only <verified hash> HEAD` and confirm that only files under `specs/` and `docs/` differ. If anything else changed, repeat steps 2 to 5.
7. Push this final commit under the same approval and confirm that its own CI run passes. A commit cannot contain its own run id, so report that id in the pull request.
8. Open the pull request and ask for explicit merge approval (G5).
9. After the merge, follow the CI run on `main`, including its full-stack job, and report the merge hash and run id. If it fails, diagnose it before any other work.

**Validation:** Branch CI, full-stack run, final-commit CI and post-merge CI pass, each matched to its hash.

**Acceptance criteria:** All.

**Checklist**
- [ ] Approval obtained before the push and before the merge
- [ ] Run ids matched to commit hashes
- [ ] F003 marked complete only after step 3 passed
- [ ] Commit: `docs(docs): mark canvas creation complete`

---

## Traceability

| Requirement | Tasks | Tests |
|---|---|---|
| FR-CRE-01 | T07, T09, T10 | `canvas.spec`: preset and custom creation |
| FR-CRE-02 | T07, T09 | `canvas.spec`: empty name (existing) |
| FR-CRE-03 | T05, T09 | `model.test`, `engine.lifecycle.test`; `canvas.spec`: draw at once |
| FR-CRE-04 | T09 | `canvas.spec`: double press, disabled states |
| FR-CRE-05 | T09, T10 | `canvas.spec`: draw at once, Recent |
| FR-CRE-06 | T06, T09 | `open-requests.test`: cancel in each phase; `canvas.spec`: closing during a slow save |
| FR-CRE-07 | T09 | `canvas.spec`: failure stays visible |
| FR-CRE-08 | T05, T09 | `model.test`; existing `studio.spec` |
| FR-CRE-09 | T05, T06, T09 | `open-requests.test`: cancel after the swap; `canvas.spec`: failed first save |
| FR-CRE-10 | T06, T09 | `open-requests.test`: ownership; `canvas.spec`: second dialog |
| FR-CRE-11 | T06, T09 | `open-requests.test`: supersession; `canvas.spec`: another open wins |
| FR-PRE-01 | T02 | `canvas.test`: catalog table and ids |
| FR-PRE-02 | T02 | `canvas.test`: static validation |
| FR-PRE-03 | T02 | `canvas.test`: catalog table |
| FR-PRE-04 | T08 | `canvas.spec`: no management on built-ins |
| FR-PRE-05 | T07 | `canvas.spec`: search and count |
| FR-PRE-06 | T03, T07 | `canvas-draft.test`: edited; `canvas.spec`: Recent name |
| FR-PRE-07 | T02, T07 | `canvas.test`: B4 note; `canvas.spec`: draft note |
| FR-DIM-01 | T02 | `canvas.test`: units, whole pixels, 8 and 9 decimals |
| FR-DIM-02 | T02 | `canvas.test`: limits |
| FR-DIM-03 | T02 | `canvas.test`: halves, neighbours, fractional DPI |
| FR-DIM-04 | T03, T07 | `canvas-draft.test`: random switches; `canvas.spec`: A4 round trip |
| FR-DIM-05 | T02, T07 | `canvas.test`: formatting; `canvas.spec`: typing decimals |
| FR-DIM-06 | T02, T07 | `canvas.test`: bad values; `canvas.spec`: field errors |
| FR-DIM-07 | T03, T07 | `canvas-draft.test`: edits after mm to px; `canvas.spec`: edit in px after mm |
| FR-DIM-08 | T03, T07 | `canvas-draft.test`: one side edited, other unchanged |
| FR-DPI-01 | T02, T07 | `canvas.test`: DPI range |
| FR-DPI-02 | T03, T07 | `canvas-draft.test`: DPI changes; existing `canvas.spec` |
| FR-DPI-03 | T07 | `canvas.spec`: print size |
| FR-DPI-04 | T10 | `canvas.spec`: save, export, pixel ratio |
| FR-DPI-05 | T02, T10 | `canvas.spec`: 5000 DPI import |
| FR-ORI-01 | T03 | `canvas-draft.test`: orientation |
| FR-ORI-02 | T03, T07 | `canvas-draft.test`: square, swap |
| FR-ORI-03 | T03 | `canvas-draft.test`: lock, raster ratio |
| FR-ORI-04 | T07 | `canvas.spec`: no canvas while editing |
| FR-BG-01 | T07, T10 | existing `canvas.spec`: backgrounds |
| FR-BG-02 | T05, T10 | `engine.lifecycle.test`: empty first layer |
| FR-BG-03 | T07 | existing `canvas.spec`: preview; visual |
| FR-BG-04 | T10 | existing `canvas.spec`: PNG export |
| FR-USR-01 | T04, T08 | `canvas-presets.test`; `canvas.spec`: preset flow |
| FR-USR-02 | T04, T08 | `canvas-presets.test`: names |
| FR-USR-03 | T04, T08 | `canvas-presets.test`: update; `presets.spec`: update and reload |
| FR-USR-04 | T08, T10 | `canvas.spec`: reload, offline |
| FR-USR-05 | T04, T08 | `presets.spec`: overlapping additions, abort |
| FR-USR-06 | T04, T08 | `canvas-presets.test`: unreadable entries; `presets.spec`: kept in place |
| FR-USR-07 | T04, T08 | `presets.spec`: abort, quota, unavailable, blocked |
| FR-USR-08 | T04, T08 | `canvas-presets.test`: current-version fixture, oversized, `v: 2` |
| FR-USR-09 | T04 | `canvas-presets.test`: limit |
| FR-USR-10 | T08 | `presets.spec`: project survives preset deletion |
| FR-USR-11 | T04, T08 | `canvas-presets.test`: conflict table; `presets.spec`: stale edits |
| FR-USR-12 | T04, T08 | `presets.spec`: refresh from another tab, stale edits |
| FR-USR-13 | T04, T08, T09 | `canvas-presets.test`: failing Recent write |
| FR-USR-14 | T04, T08 | `canvas-presets.test`: move plan; `presets.spec`: concurrent and interrupted move, damaged data |
| FR-USR-15 | T04, T08 | `presets.spec`: old key ignored |
| FR-USR-16 | T03, T04, T08 | `canvas-draft.test`: save and reuse; `presets.spec`: 0.3 mm at 127 DPI |
| FR-ALC-01 | T05, T09 | `engine.lifecycle.test`: same estimate |
| FR-ALC-02 | T09 | `canvas.spec`: 64 MiB budget, Large square |
| FR-ALC-03 | T05 | `engine.lifecycle.test`: open document counted |
| FR-ALC-04 | T05, T09 | `engine.lifecycle.test`: over-budget open refused |
| FR-ALC-05 | T05, T09 | `engine.lifecycle.test`, `canvas.spec`: failed allocation |
| FR-ALC-06 | T05, T09 | `raster.test`, `engine.lifecycle.test`: memory changes; `canvas.spec`: estimate follows |
| FR-UI-01 | T07, T08, T11 | visual spec |
| FR-UI-02 | T07, T09 | `canvas.spec`: stability with errors |
| FR-UI-03 | T07 | `canvas.spec`: field errors |
| FR-UI-04 | T10 | existing `canvas.spec`: eight sizes |
| NFR-01 | T07, T08, T10 | `canvas.spec`: accessibility scan, keyboard flow |
| NFR-02 | T07, T10 | `canvas.spec`: stability |
| NFR-03 | T10 | `canvas.spec`: offline |
| NFR-04 | T02, T03, T04 | unit tests run in Node |
| NFR-05 | T01, T11, T12, T13 | full suite, CI |
