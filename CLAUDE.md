# CLAUDE.md

Inkspace is a browser-first, local-first drawing app.

- `frontend/` holds the app: Vue 3, Vite, TypeScript, Pinia and Tailwind 4.
- `rust/ink-brush/` builds the Rust → WASM brush.
- `backend/` holds the optional cloud save: Spring Boot 4, Java 25 (LTS), PostgreSQL and MinIO.
- `docs/` holds the architecture and flow diagrams, plus `tasks.md`.

See `README.md` for how to run the app.

## Commands

| Area | Command (run from the folder) |
|---|---|
| Frontend dev | `cd frontend && npm run dev` (http://localhost:5173) |
| Frontend type-check + build | `cd frontend && npm run build` |
| Unit tests (Vitest) | `cd frontend && npm test` |
| Lint | `cd frontend && npm run lint` |
| Format check | `cd frontend && npm run format:check` (fix with `npm run format`) |
| E2E (Playwright) | `cd frontend && npm run e2e` |
| Rust brush | `cargo test --manifest-path rust/ink-brush/Cargo.toml` |
| Backend | `cd backend && mvn -B clean verify` (unit + Testcontainers integration tests, Docker required; `mvn -B clean test` runs unit tests only) |
| Full-stack smoke | with the stack up: `cd frontend && PLAYWRIGHT_BASE_URL=http://127.0.0.1:5173 npx playwright test tests/stack --project=chromium --workers=2` |
| Engine performance (opt-in) | after `npm run build`: `cd frontend && PERF=1 npx playwright test tests/perf --project=chromium --workers=1` |
| Compatibility with an older build (opt-in) | serve the older build, then `cd frontend && COMPAT_BASE_URL=http://127.0.0.1:<port> npx playwright test tests/compat.spec.ts --workers=2` |
| Full stack | `docker compose up --build` |

## Code Comment Guidelines

- Write clear, concise comments in simple English that are easy to understand and maintain.
- Explain why the code exists, why a particular approach is used, or what important behavior must be preserved.
- Do not reference specification documents, feature IDs, requirement IDs, ticket numbers, or implementation task numbers.
- Make comments self-contained so developers can understand the code without reading external documentation.
- Avoid unnecessarily technical language, vague explanations, and unexplained abbreviations.
- Do not comment on obvious code or repeat what the code already expresses.
- Explain non-obvious business rules, edge cases, workarounds, and design decisions.
- Document important assumptions, constraints, and potential side effects where relevant.
- Keep comments accurate and update or remove outdated comments whenever the associated code changes.
- Prefer readable code and meaningful names over excessive comments.
- Write comments for future maintainers who may have no knowledge of the original implementation context.

## Playwright: max 2 workers

- **Never run Playwright with more than 2 workers.** `frontend/playwright.config.ts` sets `workers: 2`. Don't raise it. Don't pass `--workers` above 2, and don't pass `--fully-parallel`.
- When you use the Playwright MCP browser tools, open one browser session at a time and close it when you're done (`browser_close`).

### Test against a fresh build

Playwright tests the built `dist` through `vite preview`, with `reuseExistingServer: true`. So:

- Run `npm run build` before any targeted `npx playwright test` run. Without it you test the previous build. `npm run e2e` rebuilds, but it always runs the whole suite.
- Make sure no old `vite preview` server is still running on port 4173. Playwright reuses it and tests whatever build it serves.

### Run only what's relevant, in tiers

Run these from `frontend/`:

| When | What to run |
|---|---|
| While iterating | Only the related specs, on chromium: `npx playwright test tests/canvas.spec.ts --project=chromium --workers=2` |
| Before a commit that touches UI | The related specs on all browsers (drop `--project`), plus the full suite on chromium: `npx playwright test --project=chromium --workers=2` |
| Before a push, or after shared changes | The full suite on all three browsers: `npx playwright test --workers=2` |

Shared changes are those that can break any screen: Pinia stores, the app or studio shell, the shared dropdown, persistence (IndexedDB or `.inkproj`), theme, global styles or Tailwind config.

Pure logic changes with Vitest coverage, and backend-only or Rust-only changes, don't need E2E. If the WASM brush bridge changed, run `studio`.

### Which specs cover what

| Area changed | Specs |
|---|---|
| New-canvas dialog, presets, print units, the canvas sheet | `canvas` |
| Saved canvas presets: storage, several tabs, moving earlier presets, storage failures | `presets` |
| Studio menu commands, document tabs, closing documents | `controls` |
| Dropdowns, comboboxes, listboxes | `dropdown` |
| Drawing, erasing, undo/redo, layers, viewport, export, local recovery, library, account states, mobile drawer, theme | `studio` |
| Storage failures, motion, pinch/touch navigation | `recovery` |
| Library and gallery layout stability | `stability` |
| API client, service adapters, backend status in the Mock cloud dialog, offline drawing without a backend | `foundation` |
| Drawing engine: compositing, partial redraws, stroke regions, coordinates, memory budget, open and save ordering | `engine` |
| Project file format or how documents are saved | `engine`, plus the opt-in `compat` run against the previous build |
| Engine rendering or memory performance | the opt-in `tests/perf` workloads (one worker) |
| Any visible layout change | `visual` (chromium only) |

If a change spans several rows, run each spec they list. If no row fits, run the full chromium suite.

### Visual baselines

Visual baselines live in `tests/baselines/` and run on chromium only. Only run `--update-snapshots` when a visual change is intended, and say in the commit which baselines changed.

Windows and Linux render text differently, so Linux has its own set in `tests/baselines/linux/`. CI runs the e2e job in the `mcr.microsoft.com/playwright` image named in `.github/workflows/ci.yml`. For an intended visual change, update both sets, and make the Linux one in that image. When you upgrade `@playwright/test`, change the image tag to match and regenerate the Linux set in the new image.

## Design and UI work: use the skills

For UI work, invoke a design skill before you write code:

- **`impeccable`**: design, redesign, critique, audit, polish or animate screens and components, such as the studio, the library, the canvas chrome, dialogs and menus. Use it also to create or update `DESIGN.md`. This is the default for most UI changes in this repo.
- **`ui-ux-pro-max:ui-ux-pro-max`**: UX decisions, such as layout, accessibility, interaction patterns, responsive behaviour, palettes, font pairing and chart choice. Use it also for a quick review of a UI before it ships.
- **`ui-ux-pro-max:design-system`**: design tokens and component specs.
- **`ui-ux-pro-max:ui-styling`**: Tailwind styling patterns.
- **`ui-ux-pro-max:banner-design`**, **`brand`** or **`design`**: marketing assets, logos and icons.

Pure logic changes don't need a design skill: stores, persistence, the WASM bridge and the backend. Keep the existing look: Fraunces and Manrope fonts, Lucide icons, and the shared dropdown component. Reuse existing components before you add new ones.

Other skills to use:

- `superpowers:systematic-debugging` for bugs.
- `superpowers:test-driven-development` for new behaviour.
- `superpowers:verification-before-completion` before you claim something works.

## Commit rules

- Use Conventional Commits with a scope, as in the history: `feat(frontend): …`, `fix(backend): …`, `docs(backend): …`, `test(frontend): …`, `refactor(rust): …`, `chore: …`, `ci: …`.
  - Scopes: `frontend`, `backend`, `rust`, `docs`, `ci`, `infra`.
  - Write the subject in the imperative and lower case, with no trailing period and at most about 72 characters.
- Make one logical change per commit, and don't mix unrelated work.
- Before you commit, run the checks for each area you touched:
  - Frontend: `npm run build`, `npm test`, `npm run lint` and `npm run format:check`, plus the pre-commit E2E tier above if the UI changed.
  - Rust: `cargo test`.
  - Backend: `mvn -B clean verify` (needs Docker for the integration tests; `mvn -B clean test` alone runs unit tests only). Always use `clean`: CI builds from scratch, and a stale `target/` can hide compile errors or cause false `NoClassDefFoundError` failures.
  - Don't commit if a check fails. Fix the cause, or tell the user.
- Never commit secrets or local files: `.env`, credentials, `.claude/settings.local.json`, `node_modules/`, `backend/target/`, `frontend/dist/`, the generated `frontend/public/wasm/`, or Playwright `test-results/` and `playwright-report/`.
- Stage files by name. Don't use `git add -A` or `git add .`.
- Never skip hooks (`--no-verify`) and never amend a commit that has been pushed.

## Push rules

- **Only push when the user asks.** Committing doesn't mean pushing.
- The remote is `origin` (GitHub, `Hayzen2/InkSpace`), and the default branch is `main`.
- Only push to `main` after the checks above pass locally. CI (`.github/workflows/ci.yml`) runs the frontend build and tests, Rust and backend on every push.
- Use a `feat/…` or `fix/…` branch and open a PR with `gh pr create` for large or risky changes, or when the user asks.
- **Never force-push** (`--force` or `--force-with-lease`) to `main`. Never rewrite pushed history unless the user explicitly asks.
- After a push, say what was pushed (branch and commits). If CI is reachable via `gh run list`, report its status.

## Keep CI green: check before it runs

CI should only confirm what you already checked locally. It shouldn't be where you find out.

- **Run what CI runs, the way CI runs it.** Read `.github/workflows/ci.yml` and run the same commands for every job your change can affect. CI starts from a clean checkout, so build clean too (`mvn -B clean verify`, a fresh `npm run build`). Leftover build output can hide failures or invent new ones.
- **Treat dependency and config changes as code changes.** A version bump in `pom.xml`, `package.json` or `Cargo.toml`, or a change to the workflow, Docker or build config, needs the full checks for that area, even if no source file changed.
- **Read the release notes before a major-version bump**, for libraries and for GitHub Actions alike. Look for breaking changes, renamed artifacts and changed signatures, then build to confirm.
- **Fix CI warnings before they turn into errors.** Deprecations (old action versions, old runtimes, deprecated APIs) belong in their own small commit, not left to pile up.
- **Check the run after every push** with `gh run list --limit 1`. If it fails, read `gh run view <id> --log-failed`, find the job and the step that failed, and fix the real cause before you push anything else. Don't stack new commits on a red `main`.
- **Diagnose before you fix.** Don't assume which step broke from the run's name or a guess. Read the log first.

## Development Resource Management

Keep the development environment resource-efficient, particularly
on machines with limited RAM and disk space.

- Periodically inspect disk usage, memory consumption and
  background processes during development.
- Monitor Rust compilation artifacts, Cargo target directories,
  WASM outputs, Docker build caches and Playwright artifacts.
- Run `cargo clean` when build artifacts become excessively
  large or when troubleshooting stale compilation artifacts.
- Avoid unnecessary clean builds. Reuse compilation caches
  during normal development.
- Remove obsolete generated files and temporary test artifacts.
- Stop development servers, browser instances, benchmark
  processes and containers started during verification when
  they are no longer required.
- Preserve Docker images and build caches that are still useful.
- Never delete database volumes, object storage volumes,
  saved projects, tracked files or user data during cleanup.
- Do not change global Docker, WSL or system configurations
  without approval.
- Release application-owned Canvas buffers, WASM resources,
  event listeners and temporary allocations when no longer needed.
- Check resource usage at the end of each feature and report
  significant cleanup actions.

## Conventions

- Keep the frontend working without the backend: local-first, with IndexedDB autosave. Cloud save is optional and manual.
- The Canvas 2D brush must keep working when the WASM build is missing.
- When a change alters a flow or the architecture, update the matching diagram JSON in `docs/` and re-render it with the `render.mjs` script in that folder.
