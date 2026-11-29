import type { SimulationSnapshot } from "@automate/simulation";
import type { DiagnosticProvider, DiagnosticResult } from "./diagnostic-provider.ts";
import type { LifecycleAnalysisResult } from "./lifecycle-runner.ts";

const endpoint = "https://generativelanguage.googleapis.com/v1beta/interactions";
const defaultModel = "gemini-3.5-flash-lite";

type GeminiInteraction = {
  steps?: Array<{ type?: string; content?: Array<{ type?: string; text?: string }> }>;
};

export class GeminiRequestError extends Error {
  constructor(readonly status: number) {
    super(`Gemini request failed with HTTP ${status}.`);
    this.name = "GeminiRequestError";
  }
}

export class GeminiDiagnosticProvider implements DiagnosticProvider {
  private readonly model: string;
  private readonly fetchImpl: typeof fetch;

  constructor(private readonly apiKey: string, options: { model?: string; fetchImpl?: typeof fetch } = {}) {
    if (!apiKey.trim()) throw new Error("Gemini API key is required.");
    this.model = options.model ?? defaultModel;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  async investigate(snapshot: SimulationSnapshot): Promise<DiagnosticResult> {
    const evidence = JSON.stringify(snapshot, null, 2);
    const input = [
      "You are an educational investigator for AutoMate OS, a simulation-only vehicle learning app.",
      "Analyze only the supplied saved synthetic simulation evidence. It does not describe a real car.",
      "Do not invent readings, thresholds, vehicle specifications, causes, or repair instructions.",
      "Write for someone who has never worked on a car. Use short, everyday words and explain only what the saved readings show.",
      "Keep the entire answer under 50 words. Use exactly these three short headings: What happened, In simple words, What we do not know. Put no more than one short sentence under each heading. Use Markdown headings and bold only for a current warning.",
      "Name only currently active warnings. If there is no active warning, say: No warning is showing yet. A selected fault scenario does not mean its warning has appeared. A missing warning does not prove that a real car is healthy.",
      "Mention at most two useful readings, using the friendly measurement name and unit if supplied. Do not list all readings, events, indicators, or rules. Do not use abbreviations, raw sensor names, IDs, codes, seed numbers, or technical role introductions.",
      "Do not guess the cause, recommend repairs, or invent a warning time, unit, or limit. Say plainly when the evidence cannot tell us more.",
      "Do not add a greeting or disclaimer; the app already labels the result as AI-generated and simulated. The app's dashboard warnings are the authoritative result.",
      "Saved synthetic evidence JSON:",
      evidence,
    ].join("\n\n");

    const response = await this.fetchImpl(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": this.apiKey, "Api-Revision": "2026-05-20" },
      body: JSON.stringify({ model: this.model, input, store: false }),
      signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok) throw new GeminiRequestError(response.status);

    const payload: GeminiInteraction = await response.json() as GeminiInteraction;
    const text = payload.steps
      ?.filter((step) => step.type === "model_output")
      .flatMap((step) => step.content ?? [])
      .filter((part) => part.type === "text" && typeof part.text === "string")
      .map((part) => part.text!.trim())
      .filter(Boolean)
      .join("\n\n");
    if (!text) throw new Error("Gemini returned no investigation text.");
    return { model: this.model, text };
  }

  async investigateLifecycleAnalysis(analysis: LifecycleAnalysisResult): Promise<DiagnosticResult> {
    const cases = analysis.cases.map((item) => {
      const points = item.points;
      const componentTrends = Object.keys(analysis.component_units).map((componentId) => {
        const samples = points.flatMap((point) => {
          const value = point.components[componentId];
          return typeof value === "number" && Number.isFinite(value) ? [{ day: point.day, value }] : [];
        });
        if (samples.length === 0) return null;
        const first = samples[0]!;
        const last = samples.at(-1)!;
        const lowest = samples.reduce((current, sample) => sample.value < current.value ? sample : current);
        const highest = samples.reduce((current, sample) => sample.value > current.value ? sample : current);
        return { component_id: componentId, unit: analysis.component_units[componentId], start: first, end: last, minimum: lowest, maximum: highest };
      }).filter(Boolean);
      const sampleDays = new Set([0, Math.floor(analysis.simulated_days / 2), analysis.simulated_days]);
      const fuelEnergySamples = points.filter((point) => sampleDays.has(point.day)).map((point) => ({
        day: point.day,
        distance_km: point.distance_km,
        fuel_liters_total: point.fuel_liters_total,
        fuel_liters_per_minute: point.fuel_liters_per_minute,
        energy_kwh_total: point.energy_kwh_total,
      }));
      return {
        case_id: item.case_id,
        conditions: item.conditions,
        fuel_energy_samples: fuelEnergySamples,
        component_trends: componentTrends,
        events: item.events,
      };
    });
    const boundedEvidence = JSON.stringify({
      run_id: analysis.run_id,
      vehicle_profile_id: analysis.vehicle_profile_id,
      model_version: analysis.model_version,
      provenance: analysis.provenance,
      simulated_days: analysis.simulated_days,
      assumption_ids: analysis.assumption_ids,
      component_units: analysis.component_units,
      cases,
      notice: analysis.notice,
    });
    if (boundedEvidence.length > 20_000) throw new Error("Lifecycle analysis evidence exceeds the explanation budget.");
    const input = [
      "You are an educational analyst summarizing AutoMate OS synthetic, simulation-only lifecycle runs.",
      "Compare the supplied automatic use cases and long-horizon trends. Identify likely contributors only as factors in this synthetic model and tie each statement to the named case, measured trend, or event evidence provided.",
      "Do not claim a real vehicle root cause, OEM service interval, physical part lifetime, or repair recommendation. The model is fictional and deterministic; explain its modeled associations, not real-world causation.",
      "Use everyday language. State important differences across conditions, give the component and measurement units, and mention exact event day only when present in evidence. State what the simulation cannot establish.",
      "Use exactly these headings: Overall result, Evidence, Likely simulated contributors, What remains unknown. Keep the whole answer under 180 words. Do not invent values or cite IDs as manufacturer evidence.",
      "Bounded synthetic evidence JSON:",
      boundedEvidence,
    ].join("\n\n");
    const response = await this.fetchImpl(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": this.apiKey, "Api-Revision": "2026-05-20" },
      body: JSON.stringify({ model: this.model, input, store: false }),
      signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok) throw new GeminiRequestError(response.status);
    const payload: GeminiInteraction = await response.json() as GeminiInteraction;
    const text = payload.steps
      ?.filter((step) => step.type === "model_output")
      .flatMap((step) => step.content ?? [])
      .filter((part) => part.type === "text" && typeof part.text === "string")
      .map((part) => part.text!.trim())
      .filter(Boolean)
      .join("\n\n");
    if (!text) throw new Error("Gemini returned no lifecycle analysis text.");
    return { model: this.model, text };
  }
}
