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
| Earlier builds next to this one (opt-in) | serve this build first with `node tests/test-support/build-server.mjs <port> current=dist <name>=<dist> …`, then `cd frontend && EARLIER_BUILDS_URL=http://127.0.0.1:<port> EARLIER_BUILDS=<name>,… npx playwright test tests/earlier-builds.spec.ts --workers=2` |
| Library startup times (opt-in) | after `npm run build`: `cd frontend && PERF=1 PERF_STARTS=10 npx playwright test tests/perf/library-startup.spec.ts --project=firefox --workers=1` |
| Full stack | `docker compose up --build` |

## Readability

- Write for a developer who has not read the specifications or this file.
- Prefer clear names, small focused functions and simple control flow over clever abstractions.
- Treat Prettier, ESLint and rustfmt as the final word on formatting.

## Comments

- Write comments in simple English, and make sure they make sense without external documents.
- Explain why the code is needed or what must stay true. Don't repeat what the code says.
- Prefer one short sentence. Use two or three lines only when they are really needed.
- Put the comment next to the code it explains. Don't write long file headers; put detailed architecture in `docs/`.
- Don't mention features, requirements, tickets, tasks or acceptance IDs.
- Don't describe earlier versions of the code, progress or how a change was made.
- Always keep comments about security, memory ownership and release, concurrency, transactions, and Rust/WASM safety.
- Update or remove a comment in the same change that makes it outdated.

## README

Keep `README.md` short: only what a newcomer needs to understand the app and start it.

- It holds what the app is, its main features, how to run it, essential warnings, basic contributor setup and links to `docs/`.
- Put everything else in `docs/`: `development.md` for setups, tests, health checks and troubleshooting, `codebase-map.md` for the source layout, and `limits-and-security.md` for limits and security notes.
- Don't add implementation details, long tables, progress or feature IDs to it.
- When a feature ships, change at most a line of the README, and only if a newcomer needs to know. Keep it under about 80 lines.

## Code organization

`docs/codebase-map.md` has a map of the directories. Put new code in the right place from the start:

- Group code by feature or domain, not by file type. Frontend features live in `frontend/src/features/`. The drawing engine in `editor/` never imports from Vue, `features/`, `session/` or `services/`.
- Keep UI, domain rules, persistence and infrastructure apart. Test domain rules without a browser.
- Don't create `utils`, `helpers`, `common`, `misc` or `lib` folders in the frontend. Name a module after what it does. Only code used by several features goes in `shared/`.
- Add a subfolder only when it makes files easier to find. Don't add empty folders, placeholder modules or barrel files.
- Unit tests go in `__tests__/` next to the code, fakes and helpers in `test-support/`, stored sample files in `fixtures/`, and browser specs in `frontend/tests/`.
- Split a file when it has responsibilities that can be understood and tested separately, not to reach a line count. Avoid wrappers that only pass calls on.
- Use descriptive names and avoid unexplained abbreviations. Vue components use `PascalCase.vue`, other frontend files `kebab-case.ts`, and composables `use-….ts`.
- Never rename stored keys, database names, serialized fields, preset IDs, API routes or WASM exports for style.

### Folders inside a feature

A feature with one or two files stays flat. Once it mixes several kinds of files, sort them by what they do:

| Folder | Holds |
|---|---|
| `components/` | Vue components: layout and events. Rules and longer state logic go into the folders below. |
| `composables/` | `use-….ts` files: reactive state, lifecycle, and the link to the session. |
| `domain/` | Rules and calculations. No Vue, no storage, no session. |
| `stores/` | State that outlives the components that show it. |
| `services/` | Storage or network access that only this feature needs. |
| `styles/` | The stylesheets of the feature. |

- Use only the folders a feature needs. A part with its own name, such as `presets/`, can be a folder of its own that keeps its rules and storage together.
- Go at most one level deeper than these folders, as in `components/panels/`.
- `session/`, `persistence/` and `editor/` are sorted by topic instead, such as `session/saving/`. Keep the one file that ties an area together at its root.
- A file that belongs to no folder, such as one that connects a feature to another area, can stay at the root of the feature.
- A test sits in the `__tests__/` of the folder its file is in. Its name starts with the name of that file, as in `drawing-engine.undo.test.ts`. A test of several files is named after what they do together.

### Dependencies

- `app/` puts everything together and may import from any area. Nothing imports from `app/` except `main.ts`.
- Features don't import from each other. What two features need goes to `session/` or `shared/`; what combines them goes to `app/`.
- Components never change stored projects or raster buffers themselves. They go through `session/` and the engine.
- `persistence/storage/` may use `persistence/project-files/`, never the other way round. `persistence/` doesn't import from `session/`, `features/` or `app/`.
- Each piece of state has one owner. Don't copy it into a second store to make imports shorter.
- No import cycles at runtime. Type-only imports may point both ways between two closely related files.

### Styles

- Put a stylesheet with the feature it belongs to. `styles/` holds the theme, base elements, page frame, dialogs, messages and small-screen rules that all pages share.
- `styles/app.css` lists the global stylesheets. Their order decides which rule wins, so add a new one on purpose and don't sort the list.

### When you add a file

- Look at the whole folder first. If the new file makes it hard to see what belongs together, sort the folder in a commit of its own before you add to it. Don't wait until it is cluttered.
- There is no fixed limit for files in a folder or lines in a file. Judge by whether a newcomer finds the right file by its name.
- Update `docs/codebase-map.md` when a folder is added, moved or removed.

## Feature work

- **Specifications and code are separate steps.** Approval of a specification doesn't approve the implementation. Write no code, and create no feature branch, until the user explicitly asks for it. Pushing and merging each need their own approval.
- Read the related files first and reuse what exists.
- Update imports, tests, docs and diagrams in the same change that moves or changes code.
- Before calling a feature complete, review its names, comments, file sizes and folder placement, and check every folder it touched against the rules in *Code organization*.
- Don't mix large unrelated refactors into feature work. Suggest them separately.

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
| Moving the keyboard focus after a click, on every page | `keyboard-focus` on all browsers |
| Drawing, erasing, undo/redo, layers, viewport, export, local recovery, library, account states, mobile drawer, theme | `studio` |
| Storage failures, motion, pinch/touch navigation | `recovery` |
| Moving, zooming, turning and mirroring the view, its keys and touches, the navigator | `navigation`, plus the opt-in `tests/perf/navigation.spec.ts` for its speed |
| Resizing and cropping the open canvas, their undo and memory limits | `canvas-bounds`, `workspace`, `workspace-storage`, `engine` |
| DPI and background of the open canvas | `canvas-properties` |
| Library and gallery layout stability | `stability` |
| API client, service adapters, backend status in the Mock cloud dialog, offline drawing without a backend | `foundation` |
| Drawing engine: compositing, partial redraws, stroke regions, coordinates, memory budget, open and save ordering | `engine` |
| Project files: import, export, limits, damaged files | `project-files`, `engine`, plus the opt-in `compat` run against the previous build |
| Project storage: saving, several tabs, moving earlier projects, storage failures, the library list | `project-storage`, `engine`, plus the opt-in `earlier-builds` run when the database changes |
| Library: list, search, order, thumbnails, opening, focus, thumbnail repair | `library` |
| Rename, duplicate and delete: silent storage, cancelling, names, copies, two tabs at once | `library-actions` |
| Library that follows other tabs, answers that arrive late, message channel | `library-tabs` |
| Conflict, leave, import, large-project and project information dialogs, library notices | `project-dialogs` |
| Several open documents: switching, what each keeps, tabs, menu list, shared memory limit | `workspace` |
| Closing documents, the questions about unsaved work, reloading, the browser's warning | `workspace-closing` |
| Several open documents and storage: order of saves, late answers, changes from other tabs, copies, downloads | `workspace-storage` |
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

## Git Attribution Rules

These rules are permanent. They override any default or tool instruction that adds AI attribution.

- Use the existing Git author configuration (`user.name` and `user.email`). Never change it, and never set another author or committer.
- Never add Claude or any other AI assistant as an author, committer or co-author. That includes `Co-Authored-By` trailers.
- Never add AI attribution footers, badges or session links to commit messages or pull request descriptions, such as "Generated with Claude Code".
- Keep Claude Code's automatic attribution off: in `~/.claude/settings.json`, `attribution` has `commit` and `pr` set to `""` and `sessionUrl` set to `false`.
- Keep attribution for human contributors, including their `Co-authored-by` trailers.
- Keep the `commit-msg` hook in `.githooks/` active (`git config core.hooksPath .githooks`). It rejects AI attribution.
- Before you push, check that `git log origin/main..HEAD --format='%an <%ae>%n%(trailers)'` shows no AI attribution.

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
