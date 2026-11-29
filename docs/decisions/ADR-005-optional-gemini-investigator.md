# ADR-005: Optional Gemini investigator for saved synthetic reports

- **Status:** Accepted for Day 4 implementation
- **Date:** 2026-11-28

## Context

The deterministic simulation and PostgreSQL report history are available. The user requested an AI explanation feature and selected Gemini Developer API with a free-tier key. OpenAI remains optional and is not required. AI must not own telemetry generation, threshold evaluation, warning state, or report persistence. A Gemini key was exposed in chat before implementation; it must be rotated before any live request is made.

## Decision

- Keep a provider-neutral `DiagnosticProvider` contract in the API layer and implement the selected provider with Google's official Gemini Interactions REST API.
- Configure it only in the Node development adapter using `GEMINI_API_KEY`; the key never enters the web bundle, request body, API response, or logs. `GEMINI_MODEL` can select a model; the default is `gemini-3.5-flash-lite`.
- Require an explicitly saved report. Investigate the latest saved snapshot even if the active session has advanced since then.
- Use a one-shot `store: false` request containing only the saved synthetic snapshot. Do not expose tools, arbitrary user prompts, external retrieval, or vehicle-control actions.
- Return generated text with model and provenance caveats, but do not write AI text to PostgreSQL or mutate the session/report. Deterministic values and rule-linked explanations remain authoritative.
- Keep the investigator disabled when `GEMINI_API_KEY` is absent. The rest of the API, simulation, and report flow continues to work.
- Automated cases mock network calls. A live API check is separate and requires a newly rotated secret configured locally.
- On provider failure, log only a fixed category or HTTP status server-side; keep the client response generic and never log the API key or provider response body.
- This ADR's saved-report route remains separate from lifecycle summaries. The lifecycle API may call the provider with bounded, validated worker output under the additional constraints in [ADR-006](ADR-006-python-lifecycle-simulation.md).

## Consequences

The app can demonstrate AI-assisted explanation without making Gemini a runtime requirement. AI output is ephemeral and may vary across calls; reproducible replay is provided by the simulator, not the model. Quotas, free-tier eligibility, provider availability, model lifecycle, and hosted secret deployment need separate verification. This feature is educational and does not diagnose or recommend repairs for real vehicles.
