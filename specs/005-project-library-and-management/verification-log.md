# F005 — Project Library and Management: Verification Log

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
| `cargo test`, `mvn -B clean verify` | not run for the baseline: F005 does not touch this code. See T10 |

**The failure:** `presets.spec.ts`, "a blocked database does not stop creation", on Firefox. The start page did not show its list within 5 s, before the test had done anything of its own. This looks like the Firefox startup stall that F001 and F004 recorded and could not explain. The test then passed 10 of 10 times by itself. Unit tests ran beside this suite and little memory was free, which may have contributed.

The reference of F004 is 554 passed and 2 skipped, so this failure is the only difference.

The production build of this commit was kept in a temporary folder for the checks against F004.
