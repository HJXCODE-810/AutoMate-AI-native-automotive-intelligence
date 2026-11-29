import { describe, expect, it, vi } from "vitest";
import { createApi } from "./index.ts";
import { GeminiDiagnosticProvider } from "./gemini-diagnostic-provider.ts";
import { PYTHON_RUNTIME_UNAVAILABLE_MESSAGE } from "./lifecycle-runner.ts";
import type { LifecycleAnalysisRequest, LifecycleAnalysisResult } from "./lifecycle-runner.ts";

function evidenceFor(vehicleProfileId: string, horizon = 365, starting: Record<string, number> = {}) {
  const tire = starting.tireTreadMm ?? 7;
  const brake = starting.brakePadRemainingPercent ?? 100;
  const oilRemaining = Math.max(0, Math.min(100,
    (1 - (starting.kmSinceOilChange ?? 0) / 10_000) * 100,
    (1 - (starting.daysSinceOilChange ?? 0) / 365) * 100,
  ));
  const batteryHealth = starting.evBatteryHealthPercent ?? 100;
  const caseConditions = [
    ["mixed-use", { average_speed_kph: 42, city_share: 0.45, rough_road_share: 0.15, aggressive_driving_share: 0.1, ambient_temperature_c: 20, load_factor: 0.5 }],
    ["urban-stop-start", { average_speed_kph: 25, city_share: 0.85, rough_road_share: 0.2, aggressive_driving_share: 0.4, ambient_temperature_c: 30, load_factor: 0.75 }],
    ["highway", { average_speed_kph: 95, city_share: 0.05, rough_road_share: 0.02, aggressive_driving_share: 0.05, ambient_temperature_c: 20, load_factor: 0.4 }],
    ["rough-road", { average_speed_kph: 45, city_share: 0.35, rough_road_share: 0.8, aggressive_driving_share: 0.15, ambient_temperature_c: 25, load_factor: 0.6 }],
    ["aggressive-use", { average_speed_kph: 65, city_share: 0.5, rough_road_share: 0.3, aggressive_driving_share: 0.85, ambient_temperature_c: 35, load_factor: 0.8 }],
  ] as const;
  const sampleDays = [...Array.from({ length: Math.floor(horizon / 30) + 1 }, (_, index) => index * 30), horizon].filter((day, index, all) => all.indexOf(day) === index);
  const points = sampleDays.map((day) => ({
    day,
    distance_km: 12_000 * day / 365.25,
    fuel_liters_total: vehicleProfileId === "electric-suv-v1" ? 0 : 960 * day / 365.25,
    fuel_liters_per_minute: vehicleProfileId === "electric-suv-v1" || day === 0 ? 0 : 0.056,
    energy_kwh_total: vehicleProfileId === "electric-suv-v1" ? 2_400 * day / 365.25 : 0,
    components: {
      "tires.front_pair": Math.max(0, tire - 0.5 * day / horizon),
      "brakes.front_pair": Math.max(0, brake - 20 * day / horizon),
      ...(vehicleProfileId === "electric-suv-v1"
          ? { "ev.battery_pack": Math.max(0, batteryHealth - 1 * day / horizon) }
        : vehicleProfileId === "luxury-diesel-v1"
          ? { "engine.oil": Math.max(0, oilRemaining - 100 * day / horizon), "diesel.dpf_filter": Math.min(100, (starting.dieselDpfLoadPercent ?? 0) + 20 * day / horizon) }
          : { "engine.oil": Math.max(0, oilRemaining - 100 * day / horizon) }),
    },
  }));
  return {
    run_id: `run-${vehicleProfileId}`,
    vehicle_profile_id: vehicleProfileId,
    model_version: "synthetic-lifecycle-v0.2",
    provenance: "synthetic",
    simulated_days: horizon,
    component_units: {
      "tires.front_pair": "mm", "brakes.front_pair": "%",
      ...(vehicleProfileId === "electric-suv-v1" ? { "ev.battery_pack": "%" } : { "engine.oil": "%" }),
      ...(vehicleProfileId === "luxury-diesel-v1" ? { "diesel.dpf_filter": "%" } : {}),
    },
    assumption_ids: ["demo-oil-service-interval-v1", "demo-tire-wear-v1", "demo-brake-wear-v1", "demo-ev-battery-degradation-v1", "demo-dpf-regeneration-v1"],
    cases: caseConditions.map(([case_id, conditions]) => ({
      case_id,
      label: case_id,
      conditions,
      points,
      events: [],
    })),
    notice: "Fictional simulation data.",
  };
}

async function postAnalysis(api: ReturnType<typeof createApi>, body: unknown) {
  return api(new Request("http://local/lifecycle-analyses", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  }));
}

async function postRawAnalysis(api: ReturnType<typeof createApi>, body: string) {
  return api(new Request("http://local/lifecycle-analyses", {
    method: "POST", headers: { "Content-Type": "application/json" }, body,
  }));
}

describe("automatic lifecycle analysis API contract", () => {
  it("runs the profile lifecycle model and invokes the AI investigator on completed evidence", async () => {
    const evidence = evidenceFor("compact-petrol-v1");
    const run = vi.fn(async (_input: unknown) => evidence);
    const investigate = vi.fn(async (_result: unknown) => ({ model: "test-model", text: "The synthetic oil interval is due based on elapsed simulated days." }));
    const api = createApi(undefined, undefined, undefined, { investigate: vi.fn(), investigateLifecycleAnalysis: investigate }, { run });
    const body = { vehicleProfileId: "compact-petrol-v1", horizonDays: 365, annualDistanceKm: 12_000 };

    const response = await postAnalysis(api, body);
    const result = await response.json() as Record<string, unknown>;

    expect(response.status).toBe(201);
    expect(run).toHaveBeenCalledWith(body);
    expect(investigate).toHaveBeenCalledTimes(1);
    expect(investigate).toHaveBeenCalledWith(evidence);
    expect(result).toMatchObject({
      source: "synthetic",
      lifecycle: evidence,
      aiAnalysis: { status: "complete", model: "test-model", text: expect.stringContaining("oil interval") },
    });
  });

  it("keeps deterministic simulation usable when AI is not configured", async () => {
    const evidence = evidenceFor("electric-suv-v1");
    const run = vi.fn(async () => evidence);
    const api = createApi(undefined, undefined, undefined, null, { run });

    const response = await postAnalysis(api, { vehicleProfileId: "electric-suv-v1", horizonDays: 365, annualDistanceKm: 12_000 });

    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({ source: "synthetic", lifecycle: evidence, aiAnalysis: { status: "unavailable" } });
  });

  it("returns lifecycle output if the optional AI investigator fails", async () => {
    const evidence = evidenceFor("luxury-diesel-v1");
    const api = createApi(undefined, undefined, undefined, {
      investigate: vi.fn(), investigateLifecycleAnalysis: vi.fn(async () => { throw new Error("provider secret detail"); }),
    }, { run: vi.fn(async () => evidence) });

    const response = await postAnalysis(api, { vehicleProfileId: "luxury-diesel-v1", horizonDays: 365, annualDistanceKm: 12_000 });
    const body = await response.text();

    expect(response.status).toBe(201);
    expect(JSON.parse(body)).toMatchObject({ source: "synthetic", lifecycle: evidence, aiAnalysis: { status: "failed" } });
    expect(body).not.toContain("provider secret detail");
  });

  it("rejects malformed or wrong-profile worker output without invoking AI", async () => {
    const investigateLifecycleAnalysis = vi.fn(async () => ({ model: "test-model", text: "Should not run." }));
    const api = createApi(undefined, undefined, undefined, { investigate: vi.fn(), investigateLifecycleAnalysis }, {
      run: vi.fn(async () => evidenceFor("electric-suv-v1")),
    });

    const response = await postAnalysis(api, { vehicleProfileId: "compact-petrol-v1", horizonDays: 365, annualDistanceKm: 12_000 });
    expect(response.status).toBe(502);
    expect(investigateLifecycleAnalysis).not.toHaveBeenCalled();
  });

  it("rejects worker output with a mismatched horizon and never sends it to AI", async () => {
    const investigateLifecycleAnalysis = vi.fn(async () => ({ model: "test-model", text: "Should not run." }));
    const api = createApi(undefined, undefined, undefined, { investigate: vi.fn(), investigateLifecycleAnalysis }, {
      run: vi.fn(async () => evidenceFor("compact-petrol-v1", 180)),
    });

    const response = await postAnalysis(api, { vehicleProfileId: "compact-petrol-v1", horizonDays: 365, annualDistanceKm: 12_000 });
    expect(response.status).toBe(502);
    expect(investigateLifecycleAnalysis).not.toHaveBeenCalled();
  });

  it("rejects null, missing-case, nonfinite, and incomplete-horizon worker outputs", async () => {
    const valid = evidenceFor("compact-petrol-v1");
    const invalidResults: unknown[] = [
      null,
      { ...valid, cases: [] },
      { ...valid, cases: [{ ...valid.cases[0], points: [{ ...valid.cases[0]!.points[0], fuel_liters_total: Number.NaN }] }] },
      { ...valid, cases: valid.cases.map((item, caseIndex) => caseIndex === 0 ? { ...item, points: item.points.map((point, pointIndex) => pointIndex === 0 ? { ...point, fuel_liters_total: Number.NaN } : point) } : item) },
      { ...valid, cases: valid.cases.map((item) => ({ ...item, points: item.points.filter((point) => point.day !== 365) })) },
    ];
    for (const workerOutput of invalidResults) {
      const investigateLifecycleAnalysis = vi.fn();
      const api = createApi(undefined, undefined, undefined, { investigate: vi.fn(), investigateLifecycleAnalysis }, {
        run: vi.fn(async () => workerOutput),
      });
      const response = await postAnalysis(api, { vehicleProfileId: "compact-petrol-v1", horizonDays: 365, annualDistanceKm: 12_000 });
      expect(response.status).toBe(502);
      expect(await response.json()).toMatchObject({ error: { code: "INVALID_LIFECYCLE_RESULT" } });
      expect(investigateLifecycleAnalysis).not.toHaveBeenCalled();
    }
  });

  it("passes valid initial maintenance and component states to the lifecycle runner", async () => {
    const run = vi.fn(async (input: LifecycleAnalysisRequest) => evidenceFor("compact-petrol-v1", 365, input as unknown as Record<string, number>));
    const api = createApi(undefined, undefined, undefined, null, { run });
    const body = { vehicleProfileId: "compact-petrol-v1", horizonDays: 365, annualDistanceKm: 12_000, daysSinceOilChange: 120, kmSinceOilChange: 4_000, tireTreadMm: 5.5, brakePadRemainingPercent: 76 };

    const response = await postAnalysis(api, body);
    expect(response.status).toBe(201);
    expect(run).toHaveBeenCalledWith(body);
    const result = await response.json() as { lifecycle: { cases: { case_id: string; points: { day: number; components: Record<string, number> }[] }[] } };
    const mixedDayZero = result.lifecycle.cases.find((item) => item.case_id === "mixed-use")?.points.find((point) => point.day === 0);
    expect(mixedDayZero?.components).toMatchObject({ "tires.front_pair": 5.5, "brakes.front_pair": 76, "engine.oil": 60 });
  });

  it("rejects malformed JSON and invalid body shapes without calling the worker", async () => {
    const run = vi.fn(async () => evidenceFor("compact-petrol-v1"));
    const api = createApi(undefined, undefined, undefined, null, { run });
    const malformed = await postRawAnalysis(api, "{");
    expect(malformed.status).toBe(400);
    expect(await malformed.json()).toMatchObject({ error: { code: "INVALID_ANALYSIS" } });
    const invalidBodies = ["null", "[]", "{}", JSON.stringify({ vehicleProfileId: "compact-petrol-v1", horizonDays: true, annualDistanceKm: 10 }), JSON.stringify({ vehicleProfileId: "compact-petrol-v1", horizonDays: 1.5, annualDistanceKm: 10 }), JSON.stringify({ vehicleProfileId: "compact-petrol-v1", horizonDays: 365, annualDistanceKm: 12_000, caseIds: ["highway"] })];

    for (const body of invalidBodies) {
      const response = await postRawAnalysis(api, body);
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({ error: { code: "INVALID_ANALYSIS" } });
    }
    expect(run).not.toHaveBeenCalled();
  });

  it("uses a configured legacy-only provider as unavailable for lifecycle explanations", async () => {
    const legacyInvestigate = vi.fn();
    const api = createApi(undefined, undefined, undefined, { investigate: legacyInvestigate }, {
      run: vi.fn(async () => evidenceFor("compact-petrol-v1")),
    });

    const response = await postAnalysis(api, { vehicleProfileId: "compact-petrol-v1", horizonDays: 365, annualDistanceKm: 12_000 });
    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({ aiAnalysis: { status: "unavailable" } });
    expect(legacyInvestigate).not.toHaveBeenCalled();
  });

  it("does not call AI when lifecycle execution fails", async () => {
    const investigateLifecycleAnalysis = vi.fn();
    const api = createApi(undefined, undefined, undefined, { investigate: vi.fn(), investigateLifecycleAnalysis }, {
      run: vi.fn(async () => { throw new Error("worker path or key detail"); }),
    });

    const response = await postAnalysis(api, { vehicleProfileId: "compact-petrol-v1", horizonDays: 365, annualDistanceKm: 12_000 });
    expect(response.status).toBe(503);
    expect(investigateLifecycleAnalysis).not.toHaveBeenCalled();
  });

  it("rejects unsupported profiles, invalid bounds, and user-selected situation IDs before starting a run", async () => {
    const run = vi.fn(async () => evidenceFor("compact-petrol-v1"));
    const api = createApi(undefined, undefined, undefined, null, { run });
    const invalidInputs = [
      { vehicleProfileId: "unknown-v1", horizonDays: 365, annualDistanceKm: 12_000 },
      { vehicleProfileId: "compact-petrol-v1", horizonDays: 0, annualDistanceKm: 12_000 },
      { vehicleProfileId: "compact-petrol-v1", horizonDays: 365, annualDistanceKm: -1 },
      { vehicleProfileId: "compact-petrol-v1", horizonDays: 365, annualDistanceKm: 12_000, daysSinceOilChange: -1 },
      { vehicleProfileId: "compact-petrol-v1", horizonDays: 365, annualDistanceKm: 12_000, tireTreadMm: 13 },
      { vehicleProfileId: "compact-petrol-v1", horizonDays: 365, annualDistanceKm: 12_000, situationId: "rough-road" },
    ];

    for (const input of invalidInputs) {
      const response = await postAnalysis(api, input);
      expect(response.status).toBe(400);
    }
    expect(run).not.toHaveBeenCalled();
  });

  it("returns a bounded service error when the lifecycle worker fails", async () => {
    const api = createApi(undefined, undefined, undefined, null, {
      run: vi.fn(async () => { throw new Error("worker path or key detail"); }),
    });

    const response = await postAnalysis(api, { vehicleProfileId: "compact-petrol-v1", horizonDays: 365, annualDistanceKm: 12_000 });
    const body = await response.text();
    expect(response.status).toBe(503);
    expect(body).not.toContain("worker path or key detail");
  });

  it("explains the Python setup requirement when no interpreter is installed", async () => {
    const api = createApi(undefined, undefined, undefined, null, {
      run: vi.fn(async () => { throw new Error(PYTHON_RUNTIME_UNAVAILABLE_MESSAGE); }),
    });

    const response = await postAnalysis(api, { vehicleProfileId: "compact-petrol-v1", horizonDays: 365, annualDistanceKm: 12_000 });
    expect(response.status).toBe(503);
    const body = await response.json() as { error: { code: string; message: string } };
    expect(body.error).toMatchObject({ code: "LIFECYCLE_ENGINE_FAILED" });
    expect(body.error.message).toContain("Python 3.12");
    expect(body.error.message).toContain("Install Python");
    expect(body.error.message).toContain("AUTOMATE_PYTHON");
  });
});

describe("Gemini lifecycle evidence summary", () => {
  it("sends bounded trend and condition evidence for an end-of-run explanation", async () => {
    const rawAnalysis = evidenceFor("compact-petrol-v1", 3650);
    const fetchImpl = vi.fn<typeof fetch>(async (_input, _init) => Response.json({
      status: "completed",
      steps: [{ type: "model_output", content: [{ type: "text", text: "The synthetic hot, aggressive case has the greatest modeled brake wear." }] }],
    }));
    const provider = new GeminiDiagnosticProvider("test-only-key", { fetchImpl });

    const result = await provider.investigateLifecycleAnalysis!(rawAnalysis as unknown as LifecycleAnalysisResult);

    expect(result.model).toBe("gemini-3.5-flash-lite");
    expect(result.text).toContain("greatest modeled brake wear");
    const [url, init] = fetchImpl.mock.calls[0] ?? [];
    expect(url).toBe("https://generativelanguage.googleapis.com/v1beta/interactions");
    const request = JSON.parse(String(init?.body)) as { model: string; store: boolean; input: string };
    expect(request).toMatchObject({ model: "gemini-3.5-flash-lite", store: false });
    expect(request.input).toContain("run-compact-petrol-v1");
    const marker = "Bounded synthetic evidence JSON:\n\n";
    const summary = JSON.parse(request.input.slice(request.input.indexOf(marker) + marker.length)) as {
      simulated_days: number;
      cases: { case_id: string; conditions: { average_speed_kph: number }; component_trends: { component_id: string; start: { value: number }; end: { value: number } }[] }[];
    };
    expect(summary.simulated_days).toBe(3650);
    const mixed = summary.cases.find((item) => item.case_id === "mixed-use");
    expect(mixed?.conditions.average_speed_kph).toBe(42);
    expect(mixed?.component_trends.find((trend) => trend.component_id === "tires.front_pair")).toMatchObject({ start: { value: 7 }, end: { value: 6.5 } });
    expect(summary.cases.map((item) => item.case_id)).toContain("aggressive-use");
    expect(request.input.length).toBeLessThanOrEqual(20_000);
    expect(request.input.length).toBeLessThan(JSON.stringify(rawAnalysis).length);
    expect(request.input).toContain("simulation-only");
  });
});
