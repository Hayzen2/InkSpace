# F003 — Canvas Creation and Presets: Verification Log

> **Commit hashes:** this log keeps the hashes that its tests and CI runs used. Some of these commits were rewritten later to change their messages only. [The commit history map](../../docs/commit-history-map.md) lists the current hash of each one.

Every result names the commit it was run on. A check that did not run is listed as not run, never as passed.

## Environment

Windows 11, Node 22.23.4, Playwright 1.66.0, Vite 8.4.3, Vitest 4.1.12. Playwright always with at most two workers.

## T01 — Baseline (2026-12-22, application code at `44f945b`)

| Check | Result |
|---|---|
| `npm run build` | pass |
| `npm test` | 17 files, 298 tests passed |
| `tests/canvas.spec.ts` on Chromium, Firefox, WebKit | 24 passed |
| Full Playwright suite, Chromium | 74 passed |

The `canvas` run was repeated once: during the first attempt another process held port 4173 and went away mid-run, so that attempt says nothing about the application.

## T12 — Local verification (2026-12-22)

Application code is final at `9870029`. `363b461` after it changes one test only.

| Check | Commit | Result |
|---|---|---|
| Clean export, `npm ci`, lint, format, build, unit tests on Windows | `9870029` | pass; 19 files, 396 tests |
| Full Playwright suite, Chromium, Firefox and WebKit | `9870029` | 309 passed, 2 skipped |
| `canvas.spec.ts`, three browsers, after the test-only change | `363b461` | 82 passed, 2 skipped |
| The CI frontend jobs from a clean export in `mcr.microsoft.com/playwright:v1.66.0-noble` | `69823c6` | lint, format, build pass; 396 unit tests; 108 Chromium tests |

The two skipped tests are the accessibility scan on Firefox and WebKit. It runs on Chromium only.

### Evidence by acceptance criterion

Unit test files are in `frontend/src`, browser specs in `frontend/tests`.

| Criterion | Evidence | Result |
|---|---|---|
| AC-01 | `canvas.spec`: a print preset opens as shown and can be drawn on at once | pass |
| AC-02 | `canvas.spec`: document and PNG preserve…; messages are linked…; pressing Create twice makes one project | pass |
| AC-03 | `canvas.spec`: closing with Escape, Cancel, Close dialog leaves no trace. `open-requests.test`: cancelled while waiting (idle, save); frees the rasters of an open cancelled in the engine | pass |
| AC-04 | `canvas.spec`: a failed allocation keeps the dialog, its values and the reason | pass |
| AC-05 | `studio.spec` and `engine.spec`, which begin with Start drawing | pass |
| AC-06 | `canvas.test`: built-in presets | pass |
| AC-07 | `presets.spec`: update and delete presets…; `canvas.spec`: edited presets, the B4 draft and search results… | pass |
| AC-08 | `canvas-draft.test`: notices a change in every setting; `canvas.spec`: edited presets… | pass |
| AC-09 | `canvas-draft.test`: never changes a preset by switching units; resolution | pass |
| AC-10 | `canvas.test`: rounds exact halves up and their closest neighbours correctly | pass |
| AC-11 | `canvas.test`: canvas size validation | pass |
| AC-12 | `canvas.spec`: sizes can be typed digit by digit and stay exact | pass |
| AC-13 | `canvas.spec`: print units…; looking at a size in another unit…; messages are linked… | pass |
| AC-14 | `canvas.spec`: resolution is metadata…; document and PNG preserve… | pass |
| AC-15 | `canvas-draft.test`: orientation, ratio lock | pass |
| AC-16 | `canvas.spec`: looking at a size in another unit never changes it (counts created canvases) | pass |
| AC-17 | `engine.lifecycle.test`: start with a transparent layer…; `canvas.spec`: document and PNG preserve… | pass |
| AC-18 | `presets.spec`: update and delete presets…; `canvas.spec`: save, rename, reuse… | pass |
| AC-19 | `canvas-presets.test`: refuses…; stops at the limit… | pass |
| AC-20 | `presets.spec`: two additions waiting for the same slot are both kept | pass |
| AC-21 | `presets.spec`: are moved unchanged, unreadable and oversized ones included; `canvas-presets.test`: hides entries it cannot read… | pass |
| AC-22 | `canvas.spec`: a canvas over the limit is explained…; `engine.lifecycle.test`: is refused by the engine alone… | pass |
| AC-23 | `engine.lifecycle.test`: is refused by the engine alone…; `canvas.spec`: a failed allocation… | pass |
| AC-24 | `canvas.spec`: messages are linked…; motion respects…; the longest message…; no accessibility problems… | pass |
| AC-25 | `canvas.spec`: the whole flow works from the keyboard; the longest message and the update dialog fit every screen | pass |
| AC-26 | `canvas.spec`: creating and saving presets works offline | pass |
| AC-27 | `visual.spec` on Windows and Linux; only `1440-new` and `390-new` changed in each set | pass |
| AC-28 | `open-requests.test`: finishes a request that can no longer be cancelled; `canvas.spec`: storage failures before and after… | pass |
| AC-29 | `canvas.spec`: a dialog knows nothing of the one before it; opening another project wins…; `open-requests.test`: cancels only the request it belongs to | pass |
| AC-30 | `canvas-draft.test`: keeps whole pixels with px shown; uses whole pixels once an edit is made in px | pass |
| AC-31 | `presets.spec`: changes based on an outdated list are explained; deleting a preset twice…; `canvas-presets.test`: refuses… | pass |
| AC-32 | `presets.spec`: a failing recent list undoes nothing | pass |
| AC-33 | `canvas.spec`: the limit follows memory while the dialog is open | pass |
| AC-34 | `presets.spec`: presets of an earlier version; two tabs move earlier presets once | pass |
| AC-35 | `presets.spec`: are moved unchanged… (writes to the old key, then reloads) | pass |
| AC-36 | `presets.spec`: storage failures | pass |
| AC-37 | `presets.spec`: a preset keeps the size as entered, in any unit; `canvas-draft.test`: gives the same pixels when reused…; does not move the other side… | pass |

### Observations

- Another project's server took port 4173 during the work. Playwright reused it and tested the wrong application. Those runs were discarded, and later runs used a server of their own on port 4273 through `PLAYWRIGHT_BASE_URL`.
- One run of `canvas` and `presets` started all 129 tests without a failure, then hung while WebKit was closing. It was stopped and not counted. The same command passed when repeated, and so did the full suite after it. The cause is unknown and the issue stays open; it may be intermittent or specific to this machine.
- With the cancel call removed on purpose, the four tests for closing the dialog failed, as they should.
- The review found that Dexie reopens a database that a later version has upgraded. The store now refuses it, with a browser test that failed before the change.

### Not run

- CI on GitHub and the full-stack job. They ran later; see T13.
- Real touch devices, Safari on macOS or iOS, and devices with little physical memory. The memory limit was tested with an injected value.

## T13 — CI and completion (2026-12-22)

**Status: complete.** All mandatory checks pass on `817d3e119952c093ecc42951bb402b87778f041d`. The merge into `main` still needs approval.

### First run, commit `14a132630928342dee7354a7095851d48c12d648`

| Check | Result |
|---|---|
| Branch CI, push run `51001878320` | success |
| — frontend, job `157456692771` | 19 files, 396 tests passed |
| — e2e (Chromium), job `157456693291` | 109 passed |
| — rust, job `157456693143` | 5 passed |
| — backend, job `157456693178` | 78 unit and 27 integration tests passed |
| Dispatched run `51001878462` | **failure**: the four jobs above pass again with the same counts; the full-stack job does not |
| — stack, job `157456701580` | **failed** at `docker compose up --build --wait`; its tests did not run |
| Full Playwright suite, local, three browsers | 309 passed, 2 skipped (the accessibility scan runs on Chromium only) |
| `tests/presets.spec.ts`, local, three browsers | 45 passed |
| Saved presets upgraded by a later version while the page is open (separate probe, three browsers) | the page asks for a reload, keeps asking on retry, leaves the stored data unchanged, and still creates canvases |

### Full-stack failure

- **Cause:** the health check of the `api` container calls `curl`, and the image `eclipse-temurin:25-jre` does not contain it. The API itself starts in about 5 seconds and answers `UP`, but Docker reports it as unhealthy and Compose stops.
- **Origin:** `44f945b` on `main` changed the image from `21-jre`, which contains `curl`, to `25-jre`. Run `50981033905` on that commit fails with the same message; run `50976808840` on the commit before it passes. F003 does not touch these files.
- **Reproduced locally:** with the unchanged Dockerfile, every health check reports `curl: not found`.
- **Fix tried outside the repository:** installing `curl` in the runtime image made all containers start with the same `docker compose up --build --wait` command, and the 4 tests in `tests/stack` passed against this branch's frontend. This is local evidence; it does not replace the CI job.
- **Scope:** the backend and Docker files are outside the scope of F003, so the fix waited for approval. It was then approved as a narrow exception.

### Fix and final run, commit `817d3e119952c093ecc42951bb402b87778f041d`

The commit installs `curl` in the runtime image with the package manager of the base image. The Java version, the health check and all other infrastructure are unchanged. `backend/Dockerfile` and this log are the only files that differ from `14a1326`, so the local browser results above still apply to the application code.

| Check | Result |
|---|---|
| Local, before the push: `mvn -B clean verify` on Java 25 | 78 unit and 27 integration tests passed |
| Local, before the push: `compose.yaml` on separate ports, then `tests/stack` | all containers started, all health checks passed, 4 tests passed |
| Branch CI, push run `51006549996` | success |
| — frontend, job `157472096862` | 19 files, 396 tests passed |
| — e2e (Chromium), job `157472096863` | 109 passed |
| — rust, job `157472096502` | 5 passed |
| — backend, job `157472096878` | 78 unit and 27 integration tests passed |
| Dispatched run `51006551812` | success |
| — stack, job `157472111205` | `api`, `postgres` and `minio` healthy, `frontend` running (it defines no health check); 4 of 4 tests passed |
| — frontend `157472111213`, e2e `157472111222`, rust `157472110813`, backend `157472111185` | success, with the same counts as branch CI |

The evidence for AC-01 to AC-37 is in the T12 table. The limits listed under "Not run" for real devices, and the unexplained WebKit hang, still apply.
