# Foundation implementation evidence

Date: 2026-11-25 (Asia/Kolkata).

## Starting state and scope

GitHub PR #1 was observed closed and merged into `main`, with merge commit `622f0ce0fa394828a4be1315562c60b8ef86162b`. Local main was fast-forwarded, and work continued on `codex/runnable-foundation`. The user authorized a runnable foundation and then required Review Agent review of test cases before execution.

Implemented: npm workspace, strict TypeScript, React vehicle selector, read-only health/catalog API, Zod validation, capability registry, and a pure clock boundary. No API credits were consumed; no OpenAI runtime integration is implemented.

## Test design review

A Review Agent performed static review before test execution. First review found weak scenario error assertions, missing lower-threshold rule coverage, insufficient profile-count checks, and an uncontrolled browser race procedure. A second review found an event-rule fixture dependency accidentally removed from a positive test. Those cases were corrected, and the final static review explicitly approved execution. The reviewer did not run tests or build commands. See [the cases and review record](../docs/testing/FOUNDATION_TEST_PLAN.md).

## Actual verification

| Check | Observed result |
|---|---|
| `npm.cmd run typecheck` | Passed |
| `npm.cmd test` | 57 passed across 3 files; first observed suite duration 1.08 seconds |
| Reviewed CAT-07 regression update | Two additional cases approved before execution; after validator fix, typecheck passed and 59 tests passed across 3 files (604ms) |
| Web production build | Passed; Vite emitted HTML, CSS, and JavaScript |
| API production build | Passed on retry with approved elevated execution; initial sandbox run was denied directory access |
| Final `npm.cmd run build` | Passed end-to-end after event/profile fix with approved elevated execution: typecheck, web build, and API bundle |
| Local API `/health` | Returned status ok, catalog 0.1.0, simulation not_implemented |
| Browser checks | WEB-01 through WEB-04 and WEB-06 through WEB-08 observed; WEB-05 unexercised |

Dependency installation initially hit sandbox network EACCES and was retried with approval. PowerShell blocked `npm.ps1`; commands used `npm.cmd` without changing execution policy. An initial dev launch found port 5173 occupied. The existing local app was inspected; after its services stopped, owned web/API sessions were started for the offline/retry acceptance case.

Final source review found missing profile applicability on event-based scenarios. Two regression cases were written, statically reviewed and approved, then the validator was updated to union applicable profiles from event rules and check every scenario profile. The resulting 59-case suite passed. The revised one-command launcher was also started successfully; direct API health and the proxied vehicle list returned status ok and all three profiles. Owned preview processes were stopped after verification.

## Evidence limitations

- Current tests cover a clock primitive, not seeded telemetry determinism or fault-warning execution.
- Browser checks are manual observations, not an installed Playwright suite. Controlled stale-response behavior remains unchecked.
- GitHub Actions configuration is added; a remote CI run has not been observed.
- Build outputs are local. No Site, database, runtime secret, paid service, or production deployment was created.
- No implementation commit or PR was created in this session; source changes are available for review in the working tree.
- Model and reasoning effort selections were not independently recorded; no model comparison, token usage, or cost measurements are claimed.

## First simulation slice

Date: 2026-11-26 (Asia/Kolkata).

Implemented after the Day 2 foundation: seeded synthetic readings, scenario execution, EPS/ABS/low-voltage warnings with deterministic rule references, explicit session advancement, and in-memory report saving. The web app exposes vehicle/scenario selection, a replay seed, the instrument cluster, indicators, signal readings, and report action. ADR-003 records the process-local storage decision and its restart limitation.

| Check | Observed result |
|---|---|
| `npm.cmd run typecheck` | Passed after the simulation/API/UI changes |
| `npm.cmd run build` | Passed; Vite web build and portable API bundle completed |
| Direct API smoke flow | Created compact EPS session (201), advanced to tick 10 (200), observed active EPS warning and `eps_assist_fault`, saved report (201, `savedReport: true`) |
| Vitest suite | Review Agent approved SIM-01..SIM-07 and API-SIM-01..API-SIM-03. Final `npm.cmd test` passed: 69 tests across 3 files (594ms). First run exposed a case-sensitive error-message regex; it was fixed, re-reviewed, then the suite passed. |
| Typecheck | `npm.cmd run typecheck` passed after adding the simulation/API cases. |
| Persistence | At that point process-local only; this limitation was addressed in the Day 3 persistence work below. |

## Day 3 PostgreSQL persistence

Date: 2026-11-27 (Asia/Kolkata).

Added a `SessionRepository` boundary with an in-memory implementation and a PostgreSQL adapter. PostgreSQL stores session replay state, per-tick snapshot JSON, typed JSONB telemetry values, warning states, scenario events with scheduled event ticks, and saved reports. Added migration `001_initial.sql`, a loopback-only Compose database with named volume, optional `DATABASE_URL`, startup migration, and UI/API durability labels. Catalog definitions and thresholds remain in the reviewed fictional JSON seed.

| Check | Observed result |
|---|---|
| Review Agent test design review | Approved API-SIM-04, SIM-08, and revised API-01 durability contract assertion before final execution; no remaining findings. |
| `npm.cmd run typecheck` | Passed. |
| `npm.cmd run build` | Passed; Vite web build and portable API bundle completed. |
| `npm.cmd test` | Passed: 71 tests across 3 files (553ms). The initial run had two health schema failures; schema and assertion were corrected, reviewed, and the full suite passed on rerun. |
| `git diff --check` | Passed; only Git line-ending conversion warnings were printed. |
| Live PostgreSQL integration | Not run: Docker/Compose and `psql` are unavailable in this environment. Migration execution, restart durability, and direct SQL assertions remain pending. |

The API defaults to process memory until a local PostgreSQL service is configured and `DATABASE_URL` is set. No real vehicle data or thresholds are asserted, and no hosted database was provisioned.

## Day 4 optional Gemini investigation

Date: 2026-11-28 (Asia/Kolkata).

Model selection update: the user supplied a successful direct `gemini-3.5-flash-lite` response (`HTTP 200`, `status: completed`, 2.2 seconds, text `Connection successful`). Based on that evidence, the provider default, local `GEMINI_MODEL`, example configuration, test fixtures, and documentation now select this model. This user-run smoke request verifies a simple prompt; a complete saved-report investigation remains unverified. The Review Agent approved the revised model expectations before execution. The targeted investigator suite passed all 6 cases; typecheck and whitespace checks passed. No live API call was made by the agent during this update.

Added an optional API-side Gemini investigator and an explicit browser action for saved simulation reports. The investigator sends the latest saved synthetic snapshot to Google's Gemini Interactions API with `store: false`, `x-goog-api-key`, and the documented `Api-Revision: 2026-05-20` header; it extracts final model text and labels the result AI-generated and non-authoritative. It does not alter telemetry, deterministic indicators, session state, or PostgreSQL report history. Without `GEMINI_API_KEY`, the endpoint returns a clear unavailable response and the simulation/report flow still runs. Configuration is through the ignored local `.env`; no credential is committed or bundled into the browser.

| Check | Observed result |
|---|---|
| Review Agent test design review | Approved API-AI-01 through API-AI-05 before test execution; static review only, no test execution by reviewer. |
| `npm.cmd test` | Passed: 76 tests across 4 files, including 5 new mocked Gemini/provider-route cases. No external Gemini request was made. |
| `npm.cmd run typecheck` | Passed. |
| `npm.cmd run build` | Passed: typecheck, Vite web build, and portable API bundle. |
| Live Gemini request | Not attempted. The key previously shared in chat must be revoked/rotated before a new key is configured locally. Free-tier access, quotas, and live model response remain unverified. |

The investigator only analyzes saved synthetic reports and is not a real vehicle diagnostic. AI text is ephemeral; only the deterministic snapshot and report are persisted.

After the initial Day 4 run, troubleshooting showed that the public 502 intentionally hides Gemini errors and the server had no safe diagnostic log. API-AI-06 was added and reviewed before rerun. The provider now logs only the upstream HTTP status (or a fixed timeout/response category); it does not log the key or upstream body. Final `npm.cmd test` passed 77 tests across 4 files; final `npm.cmd run build` and `git diff --check` passed. The live Gemini API was not called because the key shared in chat must be rotated first.

## Automatic catalog-scenario batch flow

Date: 2026-11-29 (Asia/Kolkata).

Replaced the visible per-situation picker/manual drive workflow with a single automatic analysis action. The API enumerates every scenario currently registered for the chosen fictional profile, groups the runs in batches of at most three, and returns complete per-tick traces. The UI presents summary counts, trend plots, warning onset, event timing, and a synthetic-data notice. “Every applicable situation” is limited to the profile’s current catalog; it does not mean exhaustive real-world vehicle coverage. The synchronous TypeScript batch flow remains separate from the Python long-horizon wear prototype and does not invoke AI automatically.

| Check | Observed result |
|---|---|
| Review Agent test design review | Approved BATCH-01..05 and WEB-BATCH-01..05 on 2026-11-29 before execution; static review only. |
| `npm.cmd test` | Passed: 89 tests across 7 files. The first full run exposed one stale exact-copy assertion after clarifying UI scope; copy was aligned with the approved expectation while retaining the profile coverage disclaimer, then the full suite passed. |
| `npm.cmd run typecheck` | Passed. |
| `npm.cmd run build` | Passed: typecheck, Vite web build, and API bundle. |
| `git diff --check` | Passed; Git emitted only line-ending conversion warnings. |
| Python lifecycle suite in this environment | Not rerun: the Windows Python launcher reports no installed Python. The previously recorded Python 3.12.4 run remains historical evidence, not a result from this verification pass. |
| Manual browser case WEB-BATCH-05 | Not exercised in this pass; no browser-run result is claimed. |

The batch endpoint executes registered short TypeScript scenarios synchronously. Bounded groups currently describe orchestration and returned grouping metadata; they are not queued background jobs or the months/years lifecycle simulation.

## Initial Python lifecycle simulation prototype

Date: 2026-11-29 (Asia/Kolkata).

The first engine increment was a standalone pure Python lifecycle engine for the fictional `compact-petrol-v1` profile. It simulated up to ten years from bounded usage assumptions and returned fixed 30-day trend points, fuel totals/rates, synthetic tire and brake condition, and the first oil-service due event. Its oil policy, baseline fuel rate, wear coefficients, and demo condition thresholds were invented values. This section records that initial state; the later integration is recorded below. It is not real-vehicle maintenance or diagnostic guidance.

| Check | Observed result |
|---|---|
| Review Agent design review | Approved LIFE-01 through LIFE-11 on 2026-11-29 before execution. Review was static and ran no tests. |
| Python command | `python -m unittest discover -s tests -v` from `apps/sim-worker`, using Python 3.12.4. |
| Python unit suite | Passed: 15 tests in 0.055 seconds. |
| Live data/provider use | None. The tests use only synthetic inputs and make no network or AI calls. |

## Integrated lifecycle analysis route

Date: 2026-11-29 (Asia/Kolkata).

The main dashboard now submits lifecycle inputs to `POST /lifecycle-analyses`. The Node-only adapter starts the Python JSON-lines worker with bounded runtime/output, and the API validates profile identity, five-case completeness, trend cadence, numeric bounds, component applicability, and evidence references. The worker supports the three fictional profiles and compares five fixed synthetic use patterns. The UI renders their long-horizon trends and modeled events. When configured, Gemini receives a bounded summary of validated output; without Gemini, or when Gemini fails, the deterministic result still completes. Lifecycle results and AI text are not persisted. PostgreSQL remains limited to legacy sessions and saved reports.

The current automatic-analysis test files are `apps/sim-worker/tests/test_automatic_analysis.py`, `apps/api/src/lifecycle-analysis.test.ts`, `apps/api/src/python-lifecycle-runner.test.ts`, and `apps/web/src/AutomaticAnalysis.test.tsx`. Their review approval and execution results are not recorded in this evidence log yet; see [the test plan](../docs/testing/FOUNDATION_TEST_PLAN.md). No test or build result is claimed here for this integration update.

The model version is `synthetic-lifecycle-v0.2`. Profile-specific wear/energy behavior, thresholds, and all five use patterns remain fictional assumptions, not OEM facts or real vehicle predictions. The worker and Gemini provider do not access real vehicle data, and no external AI request is required for deterministic results.
