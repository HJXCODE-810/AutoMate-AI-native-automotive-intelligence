# Foundation test cases and review gate

Date: 2026-11-29. Status: The initial catalog, short simulation, saved-report/Gemini flow, automatic catalog-batch flow, and compact-petrol lifecycle engine have recorded review/execution history below. The later three-profile lifecycle API/worker/UI cases are present in source, but their review and execution results are not yet recorded here. Live PostgreSQL integration and live Gemini checks remain unexecuted.

## Required workflow

Author test cases -> Review Agent checks test design -> resolve findings -> review any materially changed cases -> execute approved cases -> record actual results. A source review or a passing typecheck does not establish passing behavioral tests.

The cases below cover the initial foundation through the current lifecycle integration. Database behavior still requires PostgreSQL integration coverage before it can be claimed verified. Authentication, a live Gemini call, and deployment remain out of scope for the deterministic automated suite. Gemini provider tests use an injected mock fetch and never require a credential or external API request.

Integrated lifecycle analysis cases (review/execution status not yet recorded for this addition):

| Area | Expected outcome | File |
|---|---|---|
| Three-profile worker | Petrol, EV, and diesel receive five ordered use patterns with only applicable component states and units | `apps/sim-worker/tests/test_automatic_analysis.py` |
| Lifecycle cadence and trends | Fixed 30-day points include day zero and the exact horizon; synthetic use patterns alter modeled fuel, energy, and wear trends | Same |
| Event behavior and evidence | Oil, tire, brake, EV battery, and diesel filter events stay within the horizon, occur according to synthetic thresholds, and cite applicable assumption IDs | Same |
| API input and output contract | Invalid inputs reject before worker invocation; wrong-profile, incomplete, nonfinite, or mismatched-horizon worker output is rejected before AI | `apps/api/src/lifecycle-analysis.test.ts` |
| Optional AI behavior | Valid output is summarized when configured; missing/failing AI preserves deterministic results; malformed worker output is never sent to AI | Same |
| Python subprocess boundary | Startup/runtime failures return bounded errors; output handling and Python-not-installed guidance are covered | `apps/api/src/python-lifecycle-runner.test.ts` |
| Lifecycle UI | No use-pattern picker; profile-appropriate initial conditions, all five traces, charts, events, AI status, progress, and retry states render | `apps/web/src/AutomaticAnalysis.test.tsx` |

These cases are listed from the current source files. Do not treat them as approved or executed until a review record and actual command output are added below.

## Automated cases

Automatic scenario-batch API cases (2026-11-29; statically approved by Review Agent before execution):

| ID | Area | Expected outcome | File |
|---|---|---|---|
| BATCH-01 | Full applicable set | Runs each catalog scenario for the profile exactly once in batches of at most three; retains every tick and supported signal | `apps/api/src/analysis-batch.test.ts` |
| BATCH-02 | Profile applicability | Petrol, EV, and diesel receive only their exact applicable scenario sets | Same |
| BATCH-03 | Event/warning timing | EPS event emits once at tick 8 and warning persists; oil-pressure warning follows its numeric reading; voltage ramp history is retained | Same |
| BATCH-04 | Deterministic replay | Same profile and seed produce identical traces; a changed seed changes seeded readings without moving scheduled events | Same |
| BATCH-05 | Request validation | Malformed, invalid, or user-selected-situation requests reject with structured errors | Same |

Automatic analysis UI cases (2026-11-29; statically approved by Review Agent before execution):

| ID | Area | Expected outcome | File |
|---|---|---|---|
| WEB-BATCH-01 | No manual situation choice | Start view explains automatic coverage and exposes no scenario dropdown | `apps/web/src/AutomaticAnalysis.test.tsx` |
| WEB-BATCH-02 | Running state | Progress is visible and duplicate run control is disabled | Same |
| WEB-BATCH-03 | Completed report | Summary, nonempty trend series, warning timing, event timing, and synthetic notice render | Same |
| WEB-BATCH-04 | Error state | Error is visible and an enabled run control remains available | Same |

Python lifecycle engine cases (2026-11-29; statically approved by Review Agent before execution):

| ID | Area | Expected outcome | File |
|---|---|---|---|
| LIFE-01 | Deterministic replay | Identical validated inputs produce identical run ID, trend points, and events, labeled synthetic with the model version | `apps/sim-worker/tests/test_engine.py` |
| LIFE-02 | Horizon/cadence | Points occur at day 0, every fixed 30 days, and the exact final horizon; distance follows 365.25 days/year | Same |
| LIFE-03 | Calendar maintenance | Oil service becomes due at day 365 even with zero distance; zero use creates no fuel or distance-based wear | Same |
| LIFE-04 | Distance maintenance | Oil service becomes due at the first daily crossing of 10,000 km, and not before the boundary | Same |
| LIFE-05 | Existing maintenance state | Oil history exactly at either threshold emits one due event at day 0 | Same |
| LIFE-06 | Usage effects | City, rough-road, and aggressive-driving shares each independently change only their documented synthetic fuel/wear trends | Same |
| LIFE-07 | Fuel units | Liters/minute equals cumulative liters divided by moving minutes; zero distance returns finite zero | Same |
| LIFE-08 | Vehicle applicability | An unmapped profile is rejected rather than receiving compact-petrol behavior | Same |
| LIFE-09 | Input bounds | Invalid horizon, nonfinite values, invalid shares, and out-of-range starting condition reject | Same |
| LIFE-10 | Output bounds | Maximum horizon/use remains finite, nonnegative, and within component-state bounds | Same |
| LIFE-11 | Component threshold transitions | Tire/brake thresholds emit one inspection event on the exact daily crossing and no repeats in later days | Same |

The oil interval, fuel baseline/effects, tire and brake wear rates, thresholds, and compact profile are synthetic prototype assumptions, not OEM facts. See [ADR-006](../decisions/ADR-006-python-lifecycle-simulation.md).

Simulation usability cases (2026-11-28; statically approved by Review Agent before execution):

| ID | Area | Expected outcome | File |
|---|---|---|---|
| WEB-SUM-01 | Summary layout | Markdown becomes semantic headings, nested lists, emphasis and code without showing heading markers | `apps/web/src/simulation-ui.test.ts` |
| WEB-SUM-02 | Model output safety | Raw HTML, executable links and remote images are excluded while ordinary summary text remains visible | Same |

Retired UI cases: WEB-CTRL-01/02 were approved and executed for the previous manual-tick/saved-report interface. WEB-09 through WEB-11 and WEB-BATCH-05 describe the intermediate catalog-batch UI. The API batch endpoint remains available, but the main UI now uses the long-horizon lifecycle route; use the integrated lifecycle cases above for current UI acceptance. Historical review and execution records remain below.

| ID | Area | Expected outcome | File |
|---|---|---|---|
| CAT-01 | Starter catalog | Three fictional profiles and 30 signal definitions load; known IDs exist | `packages/catalog/src/registry.test.ts` |
| CAT-02 | Duplicate IDs | Duplicated subsystem, signal, vehicle, rule, or scenario ID rejects catalog | Same |
| CAT-03 | Signal schema | Reversed ranges, nominal range outside valid range, unknown unit, empty enums, and nonpositive sample periods reject | Same |
| CAT-04 | References | Missing subsystem, unknown assignment, duplicate/overlapping assignments, and unknown profile reject | Same |
| CAT-05 | Rule validation | Unsupported target, wrong value type, out-of-range threshold, or reversed clearing threshold rejects | Same |
| CAT-06 | Scenario validation | Unsupported target, wrong set-value type, out-of-range ramp, invalid event, unordered/out-of-duration actions, and overlong ramp reject | Same |
| CAT-07 | Event/profile scope | Scenario events reject if any scenario profile lacks applicable event-rule support; support may be combined across multiple scoped rules | Same |
| CAP-01 | Petrol versus EV | Petrol RPM is supported; EV RPM is unavailable; EV SOC is supported; petrol SOC is unavailable | Same |
| CAP-02 | Missing assignment | Known but unassigned signal is unknown/unavailable, never assumed supported | Same |
| CAP-03 | No readings yet | Every returned reading is null; supported signals are not_started and others unavailable | Same |
| CAP-04 | Isolation | Mutating a returned profile, signal definition, or subsystem cannot change later registry responses | Same |
| CAP-05 | Scenario applicability | EV receives only applicable scenarios; unknown vehicle/signal cannot resolve | Same |
| API-01 | Routes and contracts | Health and catalog routes work through bare and /api paths, with validated response contracts | `apps/api/src/index.test.ts` |
| API-02 | Error paths | Unknown route/profile gives 404, malformed percent encoding gives 400, non-GET gives 405 with Allow header | Same |
| API-03 | Provenance boundary | Responses identify fictional/synthetic data, contain no readings, and exclude manual research | Same |
| CLK-01 | Deterministic clock | Same duration and advances produce same time; input clock unchanged | `packages/simulation/src/index.test.ts` |
| CLK-02 | Invalid clock | Negative/fractional/nonfinite values and unsafe integer overflow reject | Same |
| SIM-01 | Replay determinism | Matching profile/scenario/seed/tick produce identical signal values, events, and indicator states | `packages/simulation/src/index.test.ts` |
| SIM-02 | Capability gating and ranges | Only profile-supported values are emitted; generated values match their declared types and valid ranges | Same |
| SIM-03 | EPS fault transition | EPS remains clear before its scenario event, then activates with the configured rule ID and explanation | Same |
| SIM-04 | Voltage and communication faults | EV low-voltage ramp activates the voltage indicator; communication event activates its indicator | Same |
| SIM-05 | Scenario and seed validation | Unsupported profile/scenario pairs, unknown profiles, and invalid seeds reject | Same |
| SIM-06 | Advance bounds | Zero, fractional, excessive, and beyond-duration advances reject | Same |
| SIM-07 | Warning hysteresis | Low-voltage warning activates below threshold and clears only after the configured clear threshold | Same |
| API-SIM-01 | Session lifecycle | Session creation returns a synthetic capability-filtered snapshot; advance and GET return current tick | `apps/api/src/index.test.ts` |
| API-SIM-02 | Saved report history | Saving returns an in-memory report and adds it to report history; session records saved status | Same |
| API-SIM-03 | Session API errors | Invalid profile/scenario/seed, invalid or excessive advances, and missing sessions return errors | Same |
| API-SIM-04 | Repository boundary | A second API handler using the same repository can read the saved current session after create and advance | Same |
| API-AI-01 | Optional investigator boundary | The investigation endpoint returns a clear unavailable response when Gemini is not configured; simulation and reports remain usable | `apps/api/src/diagnostic-agent.test.ts` |
| API-AI-02 | Saved evidence and non-mutation | Only a saved session can be investigated; the provider receives the stored snapshot, and the endpoint does not alter the session or report history | Same |
| API-AI-03 | Provider failure | An upstream Gemini failure returns a generic gateway error without exposing provider response details or secrets | Same |
| API-AI-04 | Gemini REST contract | A mocked REST call uses the server-side API-key and API revision headers, Interactions request shape, and extracts only model-output text | Same |
| API-AI-05 | Malformed Gemini response | A successful HTTP response without usable model-output text is treated as a provider failure | Same |
| API-AI-06 | Safe upstream diagnostics | A Gemini HTTP failure logs its status code server-side while the API response stays generic and reveals no credential or provider body | Same |
| SIM-08 | Crossed event tick | Advancing from tick 0 past a scheduled event records its configured `atTick`, not the later observed tick | `packages/simulation/src/index.test.ts` |

## Browser acceptance cases (manual, no Playwright dependency yet)

| ID | Steps | Expected outcome |
|---|---|---|
| WEB-01 | Open local app with API running | Health displays connected, three fictional profiles appear, simulation-only label is visible |
| WEB-02 | Select petrol, EV, then diesel | Selected heading/counts and capabilities match each profile; selection is keyboard-accessible |
| WEB-03 | Select EV and search engine.rpm; select unavailable filter | RPM shows unavailable and no number; no gauge implies live measurements |
| WEB-04 | Search nonexistent signal, then clear | Empty result explanation appears; clearing restores rows |
| WEB-05 | In a test-only reverse proxy, hold the petrol-detail response for 1500ms and release the EV response immediately. Select petrol, then EV before releasing petrol. Observe after both requests finish or the earlier request is aborted. | Heading and rows remain EV; stale petrol data never replaces them. If controlled delay tooling is unavailable, record this case as unexercised, not passed. Ordinary rapid clicks alone do not establish race coverage. |
| WEB-06 | Open with API stopped, then retry after API starts | Actionable error appears; retry restores data without page reload |
| WEB-07 | Inspect at 390px and desktop widths | Controls remain usable; horizontal table scroll stays within its container |
| WEB-08 | Inspect catalog detail | Units and fictional range notice are visible; profile scenarios are described as automatically included |
| WEB-09 | Run automatic analysis for petrol, EV, and diesel profiles | Each profile completes its full applicable scenario set; unsupported powertrain signals remain absent |
| WEB-10 | Inspect EPS and low-voltage batch results | EPS event is marked at step 8, low-voltage values show their ramp, and warnings appear at their configured transition points |
| WEB-11 | Change profile after a completed analysis | Previous profile’s results clear; a new run reports only the new profile’s applicable situations |
| WEB-BATCH-05 | Select any profile and run automatic analysis | No situation picker appears; one start action checks every applicable catalog scenario in batches; duplicate starts are disabled while running; completion shows all scenarios, trend plots, event/warning summary, and synthetic notice |

## Database cases planned (not yet exercised)

| ID | Area | Expected outcome | Status |
|---|---|---|---|
| DB-01 | Migration | Against a disposable empty PostgreSQL database, start the migration twice and assert `schema_migrations` contains exactly one `001_initial` row and all six application tables exist | Needs live PostgreSQL |
| DB-02 | Durable session lifecycle | Create an EPS scenario with seed 42, advance to tick 10, stop and recreate the API/repository using the same DB, then assert GET returns the complete same tick-10 snapshot; advance the restored session one tick and compare its full deterministic tick-11 snapshot with a fresh replay using the same profile/scenario/seed/session ID | Needs live PostgreSQL |
| DB-03 | Telemetry and indicators | For DB-02 session/tick 10, query `telemetry_readings` and `indicator_states`; assert each returned supported signal has one matching value row and `steering.eps`/`warn-eps-assist-event-v1` is active with the API explanation | Needs live PostgreSQL |
| DB-04 | Reports/events | Save the DB-02 report, query `session_events` and assert `eps_assist_fault.first_tick = 8` despite advancing directly to tick 10, restart API/repository, then assert report history contains the same report ID and snapshot | Needs live PostgreSQL |

## Review record

The Review Agent statically approved BATCH-01 through BATCH-05 and WEB-BATCH-01 through WEB-BATCH-05 on 2026-11-29 before execution. API review required complete profile coverage, bounded batches, full retained traces, warning/event timing, seed effects, and structured malformed-input cases. UI review required TSX test discovery, nonempty plotted series, accessible warning/event timing, retry controls, and manual page-level verification. The reviewer ran no tests.

The Review Agent statically approved LIFE-01 through LIFE-11 on 2026-11-29 before implementation verification. Review required exact maintenance-boundary and pre-boundary assertions, explicit zero-use fuel/wear behavior, a fixed trend cadence, isolated usage-factor assertions, expanded invalid-input cases, finite/bounded output checks, and one-time wear-threshold event assertions. The final approved scope is the synthetic compact-petrol engine only; no tests were run by the reviewer.

The Review Agent approved WEB-SUM-01/02 and WEB-CTRL-01/02 on 2026-11-28 before execution. Review added direct assertions for clamping advance counts at the scenario end and confirmed that those counts feed the button callbacks. The reviewer ran no tests.

On 2026-11-28, the Review Agent approved updating API-AI-02/API-AI-04 model fixtures and expectations to `gemini-3.5-flash-lite` before the targeted rerun. Assertions otherwise remain unchanged; the reviewer ran no tests.

Day 4 API-AI-01 through API-AI-06 were statically reviewed and approved by the Review Agent on 2026-11-28 before final execution. The review required explicit provider disablement, report-history preservation checks, exact generic error assertions, and a realistic mocked upstream 401 check that verifies status-only server logging without provider body or secret details. API-AI-02 was tightened to assert the saved report ID and tick; API-AI-04 now asserts the documented API revision header. The reviewer approved the refinements and ran no tests.

Simulation cases SIM-01 through SIM-07 and API-SIM-01 through API-SIM-03 were authored on 2026-11-26 and approved by a static Review Agent on 2026-11-26. Review findings added fractional-advance cases and warning hysteresis coverage. The first test run found a case-sensitive message regex mismatch; the corrected assertion was reviewed and approved before the final run. API-SIM-04 and SIM-08 were approved by the Review Agent on 2026-11-27. API-01 health assertions were updated after adding durability to the response schema; the Review Agent approved the corrected expectation before rerun. Database cases DB-01 through DB-04 are specified but await an available PostgreSQL instance for execution. WEB-09 through WEB-11 are proposed manual acceptance cases and remain pending review.

First static review completed by Review Agent on 2026-11-25; no cases executed. Findings: scenario negative assertions needed specific errors and a valid baseline; lower-threshold clearing rules needed coverage; summary counts needed comparison with all three profile detail responses; stale-response browser coverage needed controlled response ordering. A second static review caught a fixture dependency error: replacing all warning rules removed definitions needed by retained event scenarios. That fixture was corrected without executing tests.

Final static review approved the authored automated cases and WEB-01 through WEB-08 for execution on 2026-11-25, with no remaining material findings. The reviewer ran no tests, typecheck, build, or browser cases. A plan approval does not imply any case passed.

## Execution results

Python lifecycle prototype on 2026-11-29:

- The Review Agent approved LIFE-01 through LIFE-11 before the implementation test run. The review was static and did not run tests.
- `python -m unittest discover -s tests -v` from `apps/sim-worker` passed all 15 cases in 0.055 seconds using Python 3.12.4.
- These cases validate only the standalone synthetic `compact-petrol-v1` engine contract. They do not verify API integration, PostgreSQL persistence, browser graphs, OEM applicability, or AI analysis.

Model selection update on 2026-11-28: `npm.cmd test -- apps/api/src/diagnostic-agent.test.ts` passed all 6 cases after review approval. `npm.cmd run typecheck` and `git diff --check` passed. No live provider call was made during this configuration update.

Additional source review found that event existence was validated globally without checking applicable profiles. Two CAT-07 regression cases were authored before changing that validation. Review Agent approved both before execution, confirming they isolate applicability and preserve dependencies. The test labels were aligned with CAT-07. The validator was then changed to check the union of event-rule profiles against every scenario profile; initial results below refer to the original 57 cases.

- `npm.cmd run typecheck`: passed after review approval.
- `npm.cmd test`: passed, 57 cases in three files. These check catalog integrity, registry/API contracts, and the clock boundary, not full sensor simulation.
- After the separately approved CAT-07 cases and event/profile validation fix: `npm.cmd run typecheck` passed and `npm.cmd test` passed 59 cases across three files (604ms reported by Vitest). No regression case was run before review approval.
- `npm.cmd run build`: typecheck and web build passed; API bundling was blocked by sandbox directory access. The unchanged API build passed when rerun with approved elevated execution using `npm.cmd run build --workspace=@automate/api`.
- Final `npm.cmd run build` after the event/profile fix: passed end-to-end with approved elevated execution, including typecheck and both application builds.
- WEB-01: observed connected catalog, three fictional profiles, and simulation labeling.
- WEB-02: observed petrol, EV, and diesel selection; diesel selected using Enter, with 23 configured and 7 unavailable signals and loaded catalog version.
- WEB-03: EV `engine.rpm` showed unavailable with an empty reading after search and availability filtering.
- WEB-04: nonexistent search showed an empty result explanation; Clear filters restored 30 rows.
- WEB-05: unexercised; no controlled delayed-response proxy was used. No claim of race coverage.
- WEB-06: observed the catalog error with API intentionally stopped, then started API and used Retry connection to restore data without a page reload.
- WEB-07: inspected 390px and 1440px viewports. At 390px, the table was 630px wide inside an approximately 338px scroll container, and document width did not exceed the viewport. Desktop showed three cards in one row.
- WEB-08: observed units, synthetic range notice, and applicable scenario names in the expanded notes; no scenario-run controls were presented.

Browser checks were performed through the in-app browser against local development services. Screenshots were inspected during the checks. No automated browser suite, GitHub CI run, OEM conformance check, or deployed Site was exercised.

Simulation/API test execution on 2026-11-26:

- `npm.cmd test`: final run passed, 69 tests across three files (594ms reported by Vitest). This includes the approved SIM-01 through SIM-07 and API-SIM-01 through API-SIM-03 cases.
- First run: 68 passed and one failed because the SIM-05 regex was case-sensitive against a capitalized `Seed` error. The expectation was corrected to `/seed/i`, reviewed and approved, then the complete suite passed.
- `npm.cmd run typecheck`: passed after adding the simulation/API cases.

Database/repository test execution on 2026-11-27:

- The Review Agent approved API-SIM-04 (shared repository behavior), SIM-08 (crossed event preserves scheduled `atTick`), and the revised API-01 durability contract assertion before execution.
- First `npm.cmd test` attempt: 69 passed and two health route assertions failed because the newly returned `durability` field was missing from the strict shared health schema. The schema and expectation were updated, reviewed, and approved before rerunning.
- Final `npm.cmd test`: passed, 71 tests across three files (553ms reported by Vitest).
- `npm.cmd run typecheck`: passed after repository, event tick, and durability schema changes.
- `npm.cmd run build`: passed, including typecheck, Vite production build, and portable API bundle.
- `git diff --check`: passed; Git reported only line-ending conversion warnings.
- PostgreSQL integration cases DB-01 through DB-04 were not executed: this environment has neither Docker Compose/Docker nor `psql`; live migration, restart durability, and SQL row assertions remain unverified.

Day 4 optional Gemini investigator execution on 2026-11-28:

- The Review Agent approved API-AI-01 through API-AI-06 before final execution; its review was static and ran no tests.
- `npm.cmd test`: passed, 77 tests across 4 files. The Gemini tests use mocked fetches; they make no external API request and require no key.
- `npm.cmd run typecheck`: passed.
- `npm.cmd run build`: passed, including strict typecheck, Vite web build, and API bundle.
- The actual Gemini API was not called because the key shared in chat must be rotated before use. A live Gemini response, account quota, and free-tier availability are unverified. Provider failures now log only safe status/categories in the API terminal while keeping the HTTP response generic.
