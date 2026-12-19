# CLAUDE.md

Inkspace is a browser-first, local-first drawing app.

- `frontend/` holds the app: Vue 3, Vite, TypeScript, Pinia and Tailwind 4.
- `rust/ink-brush/` builds the Rust → WASM brush.
- `backend/` holds the optional cloud save: Spring Boot 4, Java 21, PostgreSQL and MinIO.
- `docs/` holds the architecture and flow diagrams, plus `tasks.md`.

See `README.md` for how to run the app.

## Commands

| Area | Command (run from the folder) |
|---|---|
| Frontend dev | `cd frontend && npm run dev` (http://localhost:5173) |
| Frontend type-check + build | `cd frontend && npm run build` |
| Unit tests (Vitest) | `cd frontend && npm test` |
| Lint | `cd frontend && npm run lint` |
| E2E (Playwright) | `cd frontend && npm run e2e` |
| Rust brush | `cargo test --manifest-path rust/ink-brush/Cargo.toml` |
| Backend | `cd backend && mvn -B test` |
| Full stack | `docker compose up --build` |

## Playwright: max 2 workers

- **Never run Playwright with more than 2 workers.** `frontend/playwright.config.ts` sets `workers: 2`. Don't raise it. Don't pass `--workers` above 2, and don't pass `--fully-parallel`.
- When you run a subset, pass the limit explicitly: `npx playwright test tests/canvas.spec.ts --project=chromium --workers=2`.
- Run `--project=chromium` first while you iterate. Run all three browsers (chromium, firefox and webkit) only before a commit that touches the UI.
- Visual baselines live in `tests/baselines/` and run on chromium only. Only run `--update-snapshots` when a visual change is intended, and say in the commit which baselines changed.
- When you use the Playwright MCP browser tools, open one browser session at a time and close it when you're done (`browser_close`).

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
  - Frontend: `npm run build`, `npm test` and `npm run lint`, plus the Playwright suite (2 workers) if the UI changed.
  - Rust: `cargo test`.
  - Backend: `mvn -B test`.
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

## Conventions

- Keep the frontend working without the backend: local-first, with IndexedDB autosave. Cloud save is optional and manual.
- The Canvas 2D brush must keep working when the WASM build is missing.
- When a change alters a flow or the architecture, update the matching diagram JSON in `docs/` and re-render it with the `render.mjs` script in that folder.
