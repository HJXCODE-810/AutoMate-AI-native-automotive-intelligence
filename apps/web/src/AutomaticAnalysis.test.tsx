import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { AutomaticAnalysis, type LifecycleAnalysisResponseView } from "./AutomaticAnalysis.tsx";

function response(aiStatus: "complete" | "unavailable" | "failed" = "complete"): LifecycleAnalysisResponseView {
  const ids = ["mixed-use", "urban-stop-start", "highway", "rough-road", "aggressive-use"];
  return {
    source: "synthetic",
    notice: "Synthetic educational analysis only.",
    aiAnalysis: aiStatus === "complete"
      ? { status: "complete", model: "test-model", text: "Overall result\nThe synthetic aggressive-use case has the greatest modeled brake wear." }
      : { status: aiStatus, message: "The deterministic simulation is complete; AI explanation is unavailable." },
    lifecycle: {
      run_id: "run-123", vehicle_profile_id: "compact-petrol-v1", model_version: "synthetic-lifecycle-v0.2",
      provenance: "synthetic", assumption_ids: ["demo-brake-wear-v1"],
      component_units: { "tires.front_pair": "mm", "brakes.front_pair": "%", "engine.oil": "%" }, simulated_days: 365,
      cases: ids.map((case_id) => ({
        case_id,
        label: case_id.replaceAll("-", " "),
        conditions: { average_speed_kph: 42, city_share: 0.45, rough_road_share: 0.15, aggressive_driving_share: 0.1, ambient_temperature_c: 20, load_factor: 0.5, cold_starts_per_day: 3 },
        points: [0, 180, 365].map((day) => ({
          day, distance_km: 12_000 * day / 365.25, fuel_liters_total: 960 * day / 365.25,
          fuel_liters_per_minute: day === 0 ? 0 : 0.056, energy_kwh_total: 0,
          components: { "tires.front_pair": 7 - day * 0.001, "brakes.front_pair": 100 - day * 0.05, "engine.oil": Math.max(0, 100 - day * 100 / 365) },
        })),
        events: case_id === "mixed-use" ? [{ event_id: "oil-due", component_id: "engine.oil", event_type: "maintenance_due", day: 365, distance_km: 12_000, explanation: "Synthetic service interval crossed.", evidence_refs: ["demo-oil-service-interval-v1"] }] : [],
      })),
    },
  };
}

const defaults = {
  vehicleName: "City Compact P1",
  powertrain: "petrol_ice" as const,
  state: "idle" as const,
  result: null,
  error: "",
  horizonDays: 365,
  annualDistanceKm: 12_000,
  daysSinceOilChange: 0,
  kmSinceOilChange: 0,
  tireTreadMm: 7,
  brakePadRemainingPercent: 100,
  evBatteryHealthPercent: 100,
  dieselDpfLoadPercent: 0,
  onRun: vi.fn(),
  onHorizonDaysChange: vi.fn(),
  onAnnualDistanceKmChange: vi.fn(),
  onInitialConditionChange: vi.fn(),
};

describe("automatic lifecycle analysis panel", () => {
  it("lets the user configure timeline and starting state without choosing a driving situation", () => {
    const html = renderToStaticMarkup(<AutomaticAnalysis {...defaults} />);

    expect(html).toContain("Run automatic lifecycle analysis");
    expect(html).toContain("Analysis horizon");
    expect(html).toContain("Annual distance");
    expect(html).toContain("Starting vehicle condition");
    expect(html).toContain('id="analysis-horizon"');
    expect(html).toContain('id="analysis-annual-distance"');
    expect(html).toContain('id="analysis-tire-tread"');
    expect(html).toContain('value="365" selected=""');
    expect(html).toContain('value="12000"');
    expect(html).toContain('value="7"');
    expect(html).not.toMatch(/Driving situation|Pick a situation|scenario-choice|caseIds/);
  });

  it.each([
    ["petrol_ice", ["Days since oil change", "Distance since oil change"], ["EV battery health", "Diesel filter load"]],
    ["battery_electric", ["EV battery health"], ["Days since oil change", "Distance since oil change", "Diesel filter load"]],
    ["diesel_ice", ["Days since oil change", "Distance since oil change", "Diesel filter load"], ["EV battery health"]],
  ] as const)("shows only applicable maintenance fields for %s", (powertrain, visible, hidden) => {
    const html = renderToStaticMarkup(<AutomaticAnalysis {...defaults} powertrain={powertrain} />);
    for (const label of visible) expect(html).toContain(label);
    for (const label of hidden) expect(html).not.toContain(label);
    expect(html).toContain("Tire tread");
    expect(html).toContain("Brake pads remaining");
  });

  it("renders all five use cases, their long-horizon trends, events, and AI reasoning", () => {
    const html = renderToStaticMarkup(<AutomaticAnalysis {...defaults} state="complete" result={response()} />);

    expect(html).toContain("5 automatic use patterns");
    for (const label of ["mixed use", "urban stop start", "highway", "rough road", "aggressive use"]) {
      expect(html).toContain(label);
      expect(html).toContain(`trend for ${label}`);
    }
    expect(html.match(/<polyline points="[^"]+"/g) ?? []).toHaveLength(25);
    expect(html).toContain("End · day 365");
    expect(html).toContain("Service interval due");
    expect(html).toContain("Service interval due</strong> · day 365 · Engine oil service interval remaining");
    expect(html).toContain("AI analysis");
    expect(html).toContain("greatest modeled brake wear");
    expect(html).toContain("Synthetic educational analysis only.");
  });

  it("reports unavailable or failed AI while retaining the completed simulation", () => {
    const unavailable = renderToStaticMarkup(<AutomaticAnalysis {...defaults} state="complete" result={response("unavailable")} />);
    const failed = renderToStaticMarkup(<AutomaticAnalysis {...defaults} state="complete" result={response("failed")} />);

    expect(unavailable).toContain("deterministic simulation is complete");
    expect(failed).toContain("deterministic simulation is complete");
    expect(unavailable).toContain("5 automatic use patterns");
    expect(failed).toContain("5 automatic use patterns");
  });

  it("shows progress and disables repeat submission, then exposes retry after an error", () => {
    const running = renderToStaticMarkup(<AutomaticAnalysis {...defaults} state="running" />);
    const error = renderToStaticMarkup(<AutomaticAnalysis {...defaults} state="error" error="Worker unavailable." />);

    expect(running).toContain("Running the lifecycle model");
    const runningButton = running.match(/<button[^>]*>Running the lifecycle model…<\/button>/)?.[0] ?? "";
    expect(runningButton).toMatch(/disabled/);
    expect(error).toContain("Worker unavailable.");
    expect(error).toContain("Run automatic lifecycle analysis");
    const retryButton = error.match(/<button[^>]*>Run automatic lifecycle analysis<\/button>/)?.[0] ?? "";
    expect(retryButton).not.toBe("");
    expect(retryButton).not.toMatch(/disabled/);
  });
});
