# ADR-006: Python lifecycle simulation engine

**Status:** Accepted; initial compact-petrol slice expanded and integrated  
**Date:** 2026-11-29

## Context

AutoMate's TypeScript simulator supports short, manually advanced synthetic fault scenarios. The product direction adds automatic runs over longer simulated periods, with usage-dependent fuel or energy trends, part-condition trends, modeled events, graphs, and an optional AI summary. No vehicle-specific wear dataset has been approved, and all current vehicle profiles are fictional.

## Decision

- Keep a dependency-free Python simulation package under `apps/sim-worker/`. The engine remains deterministic and independent of API, database, wall clock, network, and LLM code.
- The focused initial model, `synthetic-lifecycle-v0.1`, supports only `compact-petrol-v1`. The integrated automatic-analysis model, `synthetic-lifecycle-v0.2`, supports the three fictional catalog profiles: `compact-petrol-v1`, `electric-suv-v1`, and `luxury-diesel-v1`. Reject unknown profile IDs rather than applying another profile's model.
- The integrated route compares five fixed synthetic use patterns (mixed use, urban stop/start, highway, rough road, and aggressive use) across the requested horizon. The engine returns profile-specific component states and units, fuel or energy totals, modeled events, assumption IDs, model version, and synthetic provenance.
- Keep all coefficients, component transitions, use patterns, and maintenance/event thresholds explicitly fictional. Do not present results as real vehicle predictions, OEM service facts, diagnoses, or repair advice.
- Accept bounded horizon, annual distance, and relevant starting maintenance/component conditions. The engine owns the five fixed use-pattern conditions; callers cannot submit arbitrary coefficients or choose an unmodeled condition.
- Sample at day 0, each fixed 30-day interval, and the exact final horizon. Evaluate event crossings at daily resolution. Fixed 30-day samples are not calendar-month or sensor samples.
- Keep this contract independent from the TypeScript short-scenario package. The Node API invokes the JSON-lines worker through a subprocess adapter with bounded input/output and a timeout. The API validates profile match, ordered case completeness, sampling cadence, numeric bounds, component applicability, and event evidence references before returning results or passing them to AI.
- Lifecycle results and AI text are returned to the UI and are not persisted. PostgreSQL stores legacy simulation sessions and saved reports only. Queueing, lifecycle history, and durable replay need a separate decision.
- If configured, the provider-neutral Gemini adapter receives a bounded summary of validated lifecycle evidence. Gemini is optional, non-persistent, non-authoritative, and cannot change simulated values or events. Without a provider, deterministic lifecycle results still complete.
- Changes to assumptions require an updated model version and separately reviewed tests.

## Consequences

The integrated analysis produces reproducible traces for three fictional profiles without AI API credits; Gemini adds only an optional explanation. Python 3.12+ is a runtime requirement for the lifecycle route. The current models cannot support real-vehicle service guidance, calibrated component lifetimes, or production conclusions. Those require versioned source evidence, exact vehicle applicability, reviewed models, and later ADRs.

## Verification gate

Initial compact-petrol cases LIFE-01 through LIFE-11 in `apps/sim-worker/tests/test_engine.py` were statically approved by the Review Agent on 2026-11-29 before execution. The later three-profile automatic analysis, Node subprocess/API contract, and lifecycle UI have separate cases in `apps/sim-worker/tests/test_automatic_analysis.py`, `apps/api/src/lifecycle-analysis.test.ts`, `apps/api/src/python-lifecycle-runner.test.ts`, and `apps/web/src/AutomaticAnalysis.test.tsx`. Record review and execution for those additions separately in the test plan and evidence log. Persistence, source ingestion, and deployment still need their own reviewed cases.
