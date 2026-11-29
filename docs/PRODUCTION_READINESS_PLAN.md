# AutoMate OS Production Readiness Plan

**Status:** The Python lifecycle engine is integrated with the Node API and main dashboard for three fictional profiles and five fixed synthetic use patterns. Input/output validation, trend charts, modeled events, and optional Gemini summaries are implemented. Lifecycle result persistence, background jobs, OEM source ingestion, and production operations remain planned.
**Repository baseline:** Branch and working tree may vary. Check `git status` before starting work and preserve unrelated changes.

## Product target

Build an automated, simulation-only vehicle condition laboratory. A user selects a vehicle variant, driving and road-use profile, maintenance history, and horizon (for example, one simulated year). A run completes in seconds or minutes of wall time, emits a time series and part-condition history, marks rule-based maintenance/anomaly events on graphs, then optionally produces an AI summary tied to evidence. Simulation time, wall-clock run time, and sensor update cadence are separate concepts. Never present synthetic wear as a real-car prediction or repair diagnosis.

## Current baseline and gaps

- React/Vite, a Web-standard Node API, TypeScript domain/catalog/simulation packages, and PostgreSQL session/report persistence exist. In-memory storage remains possible when `DATABASE_URL` is absent.
- The catalog has three fictional profiles and 30 signals. `POST /analysis-batches` automatically enumerates every registered scenario applicable to the selected fictional profile, groups them in batches of at most three, and returns full short-run traces, warning timing, event timing, and summary counts. The UI no longer asks users to select a scenario and shows the returned trends and findings. “Every” means every scenario in this profile's current catalog, not every real-world road, fault, or driving condition.
- `POST /lifecycle-analyses` invokes a bounded Python child process. It compares five fixed synthetic use patterns across compact petrol, electric SUV, and luxury diesel fictional profiles and returns 30-day trend samples, profile-specific component states, modeled events, assumption IDs, and provenance. The Node API validates the response before charting or AI summarization.
- The main dashboard invokes the lifecycle route and renders the returned trends and events. When configured, Gemini receives a bounded summary of the validated synthetic lifecycle result; if unavailable or failing, the deterministic result still returns. Neither lifecycle results nor AI text are persisted. The separate `POST /analysis-batches` endpoint still covers short TypeScript catalog scenarios.
- `updatePeriodMs` is catalog metadata; the TypeScript trip engine does not schedule readings at those rates. The lifecycle worker uses fixed 30-day samples plus the exact final horizon; these are simulation samples, not sensor updates.
- PostgreSQL persistence applies only to the legacy session/report repository, not lifecycle runs. Hosting, user identity/access controls, service limits, backup/restore, and production operations are not yet designed.
- PostgreSQL persistence and live Gemini integration lack completed live-service verification. Hosting, user identity/access controls, service limits, backup/restore, and production operations are not yet designed.
- The foundation design retains the historical initial-slice target; current behavior is recorded in the low-level design and README. No production readiness claim is made.

## Target architecture beyond the current synchronous integration

```mermaid
flowchart LR
  User[Vehicle variant + use profile + horizon] --> API[Node API: validate and create run]
  API --> Job[Simulation run/job record]
  Job --> Py[Python simulation worker]
  Source[Versioned OEM/authority facts] --> Py
  Catalog[Vehicle applicability + wear models] --> Py
  Py --> Results[Time series + condition states + events]
  Results --> DB[(PostgreSQL)]
  DB --> Graph[Trend graphs + evidence report]
  DB --> AI[Optional evidence-grounded AI summary]
  AI --> Graph
```

The current Node API is the public boundary and invokes `apps/sim-worker/` synchronously through a bounded JSON-lines subprocess contract. The diagram above shows the future durable/job-based target: persist run inputs and outputs, then add queued execution with status, cancellation, retry, and bounded resource use if measured runtimes require it. Do not let the LLM generate authoritative signals, wear deltas, thresholds, or service decisions.

Each part model must declare its model applicability, model version, inputs, units, update rule, reset/replacement behavior, uncertainty, and evidence IDs. Support distinct model types: scheduled maintenance (time/distance/usage, including whichever-first rules), inspection/measurement thresholds, cumulative wear, and fault/event conditions. Unknown or unsupported applicability stays unknown. A maintenance interval is not a physical lifetime estimate.

## Source-of-truth and data plan

Use exact OEM owner/service manuals and manufacturer service information for vehicle-specific maintenance and specifications; use government safety/recall sources for their defined scope. Store structured, reviewed facts with manufacturer, model year, market, powertrain/variant, document revision, URL, section/page, retrieval/access date, applicability, units, conditions, reviewer, and status. Store short paraphrases and locators rather than republishing complete copyrighted manuals. Keep OEM facts separate from inferred or synthetic wear coefficients. A source fact without exact applicability must not become a vehicle-specific rule.

The current `docs/research/MANUFACTURER_MANUAL_REVIEW.md` is a selected-source review with explicit gaps, not complete vehicle coverage. Expand it through a model-by-model coverage matrix. Examples already checked show why broad defaults are unsafe: Honda's 2025 CR-V guidance includes a one-year oil fallback and use-condition-specific service notes; Toyota's cited guidance describes a 5,000-mile/six-month schedule; NHTSA tire guidance uses tread, damage, and age criteria rather than a universal mileage life. See [Honda guide](https://owners.honda.com/utility/download?path=%2Fstatic%2Fpdfs%2F2025%2FCR-V%2F2025_CR-V_Maintenance_Minder_System.pdf), [Toyota guidance](https://support.toyota.com/s/article/How-often-should-I-ma-10042?language=en_US), and [NHTSA tire guidance](https://www.nhtsa.gov/vehicle-safety/tires).

## Delivery phases and documentation changes

1. **Scope and decisions (implemented):** Repository guidance and current design docs describe the integrated lifecycle route, retained short-scenario/session APIs, and provider boundary. ADR-006 records the engine assumptions and deterministic/AI responsibilities. Preserve the Gemini ADR/provider decision unless a separately reviewed ADR changes it.
2. **Design evidence records:** Add domain schemas and a catalog proposal for vehicle variants, source records, maintenance policies, applicability, and part-condition models. Update `docs/research/MANUFACTURER_MANUAL_REVIEW.md` with a coverage ledger and unresolved evidence. Keep fictional profiles clearly distinct from real-vehicle recommendations.
3. **Python simulation contract (initial integration implemented):** The Python package, JSON-lines worker, API subprocess adapter, input bounds, result validation, deterministic model versioning, provenance, reproducible run IDs, three fictional profiles, five use patterns, and dashboard trends are implemented. Additional inputs such as engine hours, trips/starts, idling, ambient conditions, load, and maintenance/replacement behavior require separate reviewed models and cases.
4. **Lifecycle persistence and job operations:** Add run/job persistence for model/source versions, inputs, time-series outputs, component states, events, and report summaries. Add progress, cancellation/retry, resource quotas, and drill-down replay only when runtime measurements and user needs justify them. Keep synchronous use bounded.
5. **Ground and harden explanations:** The provider-neutral boundary already supports bounded lifecycle summaries with synthetic provenance, fixed headings, an output budget, and deterministic fallback. Add stronger structured-output validation and evidence checks if output becomes an operational product. Keep simulation useful when the provider is unavailable.
6. **Production gate:** Add authenticated ownership/access policy, request and run quotas, secret management, operational logging/metrics, database migration/backup/restore procedures, deployment configuration, and health/readiness behavior before public release.

## Verification and release gates

For each phase, author test cases first and have the Review Agent approve coverage, assertions, and expected outcomes before running them, per `AGENTS.md`. Cover deterministic replays, unit conversions, zero/low/high usage, severe/normal mixed use, exact threshold boundaries, overdue/replaced parts, missing/conflicting source applicability, invalid/extreme inputs, worker timeouts/retries, authorization, and AI evidence grounding. Add Python unit/contract tests plus Node/Python API contract tests; PostgreSQL integration and deployment smoke tests need live target services. Record review approval separately from execution in `docs/testing/FOUNDATION_TEST_PLAN.md` and `evidence/README.md`. Do not claim an OEM-accurate life estimate without validated model evidence.

## Next product decision

ADR-006 establishes the current direction as fictional educational simulation. Before adding real-vehicle guidance, choose target markets and exact make/model/year/powertrain coverage, then build reviewed source applicability records. Until then, keep all lifecycle coefficients, event thresholds, and profile labels explicitly synthetic.
