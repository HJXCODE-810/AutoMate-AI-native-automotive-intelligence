# Repository Guidelines

## Project Structure & Module Organization

AutoMate OS has a runnable synthetic catalog, deterministic short-trip simulator, PostgreSQL session persistence for legacy sessions/reports, and an optional Gemini investigator. The main UI calls a Node API lifecycle route that launches a bounded JSON-lines Python worker for three fictional profiles and validates the worker result before returning five use-case traces. Lifecycle runs and their optional Gemini summaries are not persisted.

- `docs/`: foundation design, ADRs, manufacturer research, and reviewed test cases.
- `packages/catalog/data/catalog-seed.json`: fictional profiles, signals, rules, and scenarios.
- `packages/catalog/data/manual-observations.json`: non-executable manufacturer observations.

Source lives in `apps/web/src`, `apps/api/src`, `apps/sim-worker/automate_sim`, and `packages/{domain,catalog,simulation}/src`. Tests are colocated under each runtime. Keep the Python engine and TypeScript trip simulator independent of UI, database, HTTP, and provider SDK code. Keep process spawning in the Node adapter and validate worker output at the API boundary. Lifecycle run persistence and queued/background jobs remain planned.

## Build, Test, and Development Commands

Use Node.js 22.12+ and npm workspaces for the web/API. Python 3.12+ is required for lifecycle analysis. Run Node commands from the root:

- `npm ci`: install locked dependencies.
- `npm run dev`: start web (5173) and API (3001).
- `npm run typecheck`: check strict TypeScript.
- `npm test`: execute reviewed Vitest cases.
- `npm run build`: typecheck and build both applications.
- `git diff --check`: check changed whitespace.

From `apps/sim-worker`, run `python -m unittest discover -s tests -v` for Python lifecycle tests.

Use `npm.cmd` on PowerShell if `npm.ps1` is blocked. API edits require restarting the development launcher; web edits reload automatically.

## Coding Style & Naming Conventions

Use two-space indentation for new JSON and TypeScript, and four spaces for Python. Prefer strict TypeScript, explicit boundary types, and pure simulation functions. No formatter or linter is configured yet.

Use stable dotted signal IDs (`engine.rpm`), descriptive profile IDs (`compact-petrol-v1`), and sequential ADR filenames. Preserve catalog versions and source references when changing data.

## Testing Guidelines

Write test cases before execution. Have a Review Agent review coverage, assertions, and expected outcomes; resolve findings before running tests. New or materially changed cases require the same gate. Record approval and execution results separately.

Vitest and Python's standard-library `unittest` are used; Playwright is not installed. Use `*.test.ts` for TypeScript unit/contract tests, `*.spec.ts` for future browser tests, and `test_*.py` for Python cases. Follow `docs/testing/FOUNDATION_TEST_PLAN.md`. Write or materially change cases first; have the Review Agent approve them before execution. Prioritize replay, profile applicability, worker failure/bounds, source references, wear boundaries, warning transitions, and authorization as implemented. No coverage percentage is established. Record results in `evidence/README.md`.

## Commit & Pull Request Guidelines

Use imperative commit subjects, following `Add project description to README.md` in existing history. Keep commits focused. Use `codex/` for agent-created branches. PRs should explain purpose, changed behavior or design, verification, limitations, and related issues when applicable. Include flowcharts for architecture changes and screenshots for implemented UI changes.

## Security & Data Integrity

Keep credentials out of Git and browser bundles; use hosted runtime secrets and untracked local environment files. Use only official provider APIs selected in an accepted ADR; the optional Gemini investigator uses Google's Gemini Interactions API under ADR-005. Label synthetic data and fictional thresholds explicitly. Preserve unknown manufacturer limits and applicability gaps. Keep the product simulation-only, without vehicle control or real diagnostic claims.
