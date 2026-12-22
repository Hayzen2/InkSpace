# F004 — Native Project Format and Local Persistence: Verification Log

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

This equals the audit reference.

Production builds of `31e7896`, `783652d`, `c86eec7`, `0c313b9` and `dae1373` were made in a temporary folder outside the repository, with the dependencies installed for the current build.

## Evidence by acceptance criterion

| Criterion | Evidence | Result |
|---|---|---|
| AC-01 | | not run |
| AC-02 | | not run |
| AC-03 | | not run |
| AC-04 | | not run |
| AC-05 | | not run |
| AC-06 | | not run |
| AC-07 | | not run |
| AC-08 | | not run |
| AC-09 | | not run |
| AC-10 | | not run |
| AC-11 | | not run |
| AC-12 | | not run |
| AC-13 | | not run |
| AC-14 | | not run |
| AC-15 | | not run |
| AC-16 | | not run |
| AC-17 | | not run |
| AC-18 | | not run |
| AC-19 | | not run |
| AC-20 | | not run |
| AC-21 | | not run |
| AC-22 | | not run |
| AC-23 | | not run |
| AC-24 | | not run |
| AC-25 | | not run |
| AC-26 | | not run |
| AC-27 | | not run |
| AC-28 | | not run |
| AC-29 | | not run |
| AC-30 | | not run |
| AC-31 | | not run |
| AC-32 | | not run |
| AC-33 | | not run |
| AC-34 | | not run |
| AC-35 | | not run |
| AC-36 | | not run |
| AC-37 | | not run |
| AC-38 | | not run |
| AC-39 | | not run |
| AC-40 | | not run |
| AC-41 | | not run |
| AC-42 | | not run |
| AC-43 | | not run |
| AC-44 | | not run |
| AC-45 | | not run |
| AC-46 | | not run |
| AC-47 | | not run |
