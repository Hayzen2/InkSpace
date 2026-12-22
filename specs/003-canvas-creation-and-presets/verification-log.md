# F003 — Canvas Creation and Presets: Verification Log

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
