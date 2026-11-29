# AutoMate OS

**One Intelligent Platform. Every Vehicle.** AutoMate OS is an automotive simulation laboratory for learning about vehicle systems through fictional profiles and deterministic scenarios.

## Current status

The main UI runs a long-horizon lifecycle analysis for one of three fictional profiles. The API starts a bounded Python worker, validates its response, and returns five synthetic use-case traces with component trends and modeled events. When a server-side Gemini key is configured, Gemini also receives a bounded summary of that synthetic evidence; the deterministic simulation remains authoritative. Lifecycle results and AI text are returned to the UI but are not persisted.

The repository also retains the short TypeScript scenario simulator and its automatic catalog-scenario batch endpoint, plus PostgreSQL persistence and an optional Gemini explanation for explicitly saved legacy reports. In-memory storage remains the default when `DATABASE_URL` is unset. Both analysis paths are educational and use fictional assumptions only.

The project is educational and simulation-only. It does not connect to or control real vehicles. Manufacturer research is non-executable and separate from the fictional catalog.

The separate generation knowledge registry groups signals into broad architecture archetypes. Its source references and applicability labels are reference-only; they do not establish a specific manufacturer's model-year fitment and cannot drive simulation values or warnings.

## Run locally

Use Node.js 22.12 or newer; Node.js 24 is the CI target. Python 3.12 or newer is required for the lifecycle analysis route. Install Node dependencies from the repository root:

```sh
npm ci
npm run dev
```

On Windows PowerShell, use `npm.cmd` in place of `npm` if execution policy blocks `npm.ps1`. The API and deterministic simulation do not require an AI key. The lifecycle route still returns deterministic results without Gemini; its AI summary is marked unavailable. Install Python 3.12+ and ensure `python` (or Windows `py -3`) can start the worker. Set `AUTOMATE_PYTHON` in `.env` only if you need to select a specific Python executable.

- Web: http://127.0.0.1:5173
- API health: http://127.0.0.1:3001/health
- Vehicle list: http://127.0.0.1:3001/catalog/vehicles
- Profile example: http://127.0.0.1:3001/catalog/vehicles/electric-suv-v1

The web server proxies `/api` to the local API; it does not embed catalog data or a secret key in frontend configuration. Web edits reload automatically; restart `npm run dev` after API changes. Stop the launcher with Ctrl+C. If a port is already occupied, stop the existing development server before starting another copy.

`PORT` may be set in the shell before starting the launcher; both API and web proxy use it. The API loads the repository-root `.env` at startup. Set `DATABASE_URL` to enable PostgreSQL; the API applies pending SQL migrations when it starts. If PostgreSQL is already installed and running natively on Windows, use its connection URL and skip the Docker commands. If neither a database nor `DATABASE_URL` is configured, the API uses process-local memory. When starting web and API separately, give both the same `PORT` value.

PowerShell setup for PostgreSQL persistence:

```powershell
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
npm.cmd run db:up
npm.cmd run dev
```

The API starts only after the configured database is reachable and migration succeeds. For a native PostgreSQL installation, ensure `.env` contains its `DATABASE_URL`, then run only `npm.cmd run dev`; `npm.cmd run db:up` is for Docker Compose. To stop a Compose database without deleting its data, run `npm.cmd run db:down`.

To enable Gemini, put a **new, unexposed** Google AI Studio key in the ignored root `.env` as `GEMINI_API_KEY=...`; optionally set `GEMINI_MODEL` (defaults to `gemini-3.5-flash-lite`) and restart the API. Never put the key in React/Vite settings, source files, screenshots, or Git. For lifecycle runs, the API sends a bounded summary of the validated synthetic output; for the legacy investigator route, it sends only the explicitly saved synthetic report snapshot. Both requests use Google's official Gemini Interactions endpoint, `Api-Revision: 2026-05-20`, and `store: false`. Gemini output is optional, non-authoritative, and never changes simulation state. On provider failure, the API returns deterministic lifecycle results with a generic AI status, or a generic error for the legacy investigation route; server logs contain only safe error categories or HTTP status.

## Development commands

| Command | Purpose |
|---|---|
| `npm run dev` | Run the web and API locally |
| `npm run dev:web` / `npm run dev:api` | Run either service independently |
| `npm run db:up` / `npm run db:down` | Start or stop the local PostgreSQL service (Docker Compose required) |
| `npm run typecheck` | Check strict TypeScript without emitting files |
| `npm test` | Run the reviewed Vitest cases |
| `npm run build` | Typecheck, build web assets, and bundle the portable API |
| `npm run preview` | Serve the web build at port 4173; requires the API running separately |
| `python -m unittest discover -s tests -v` from `apps/sim-worker` | Run the Python lifecycle-engine tests |

Tests must receive Review Agent review before execution. See [test cases, review findings, and results](docs/testing/FOUNDATION_TEST_PLAN.md).

## Structure and data flow

```text
apps/web/                React UI and Vite config
apps/api/                Web-standard API and local Node adapter
packages/domain/         Zod schemas and inferred domain/API types
packages/catalog/        Fictional data, validation, and registry
packages/simulation/     Seeded telemetry, scenario execution, warnings
apps/sim-worker/         Python lifecycle engine and JSON-lines worker called by the API
docs/                    Design, ADRs, research, and test plan
evidence/                Actual implementation and validation record
```

```mermaid
flowchart LR
  Seed[Versioned fictional catalog] --> Validation[Schema and reference validation]
  Validation --> Registry[Capability registry]
  Registry --> API[Catalog, lifecycle, and session API]
  Simulator[Seeded simulation and warning rules] --> API
  Registry --> API
  API -->|JSON-lines worker contract| Worker[Python lifecycle worker]
  Worker --> API
  API -. optional bounded summary .-> Gemini[Gemini investigator]
  API --> UI[Vehicle selector, lifecycle trends, and capability table]
  Manuals[Manufacturer observations] --> Research[Non-executable research]
```

## Delivery boundary

The build creates `apps/web/dist/` and `apps/api/dist/index.js`. These are local build outputs, not a complete Sites deployment. The API has a portable fetch handler, but static asset routing, hosting configuration, runtime secrets, access controls, and durable lifecycle storage must be integrated before publication. This repository does not include a deployed hosting configuration.

All `validRange`, `nominalRange`, sampling periods, lifecycle coefficients, and warning thresholds are fictional assumptions. Profile support does not imply real-car sensor availability or diagnostic access. See [ADR-005](docs/decisions/ADR-005-optional-gemini-investigator.md) and [ADR-006](docs/decisions/ADR-006-python-lifecycle-simulation.md) for the provider and lifecycle boundaries.

PostgreSQL stores mutable simulation history only. The fictional vehicle catalog and thresholds remain version-controlled JSON; session rows record the catalog version used. Database schema changes belong in ordered SQL files under `apps/api/db/migrations/`.

## Design

- [Weekend 1 foundation design](docs/FOUNDATION_DESIGN.md)
- [ADR-001: catalog-driven modular monolith](docs/decisions/ADR-001-foundation.md)
- [ADR-002: local runtime and portable API](docs/decisions/ADR-002-local-foundation-runtime.md)
- [ADR-003: deterministic simulation and in-memory reports](docs/decisions/ADR-003-simulation-slice.md)
- [Low-level design and architecture diagrams](docs/LOW_LEVEL_DESIGN.md)
- [Production readiness and lifecycle simulation plan](docs/PRODUCTION_READINESS_PLAN.md)
- [ADR-006: Python lifecycle simulation engine](docs/decisions/ADR-006-python-lifecycle-simulation.md)
- [ADR-004: PostgreSQL session persistence](docs/decisions/ADR-004-postgresql-persistence.md)
- [Synthetic catalog seed](packages/catalog/data/catalog-seed.json)
- [Reference-only generation knowledge](packages/catalog/data/generation-knowledge.json)
- [Manufacturer manual research and coverage gaps](docs/research/MANUFACTURER_MANUAL_REVIEW.md)
- [Structured manual observations](packages/catalog/data/manual-observations.json)
- [Foundation test plan and review](docs/testing/FOUNDATION_TEST_PLAN.md)
- [Implementation evidence](evidence/README.md)
