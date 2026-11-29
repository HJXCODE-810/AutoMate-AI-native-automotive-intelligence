export type LifecycleAnalysisRequest = {
  vehicleProfileId: string;
  horizonDays: number;
  annualDistanceKm: number;
  daysSinceOilChange?: number;
  kmSinceOilChange?: number;
  tireTreadMm?: number;
  brakePadRemainingPercent?: number;
  evBatteryHealthPercent?: number;
  dieselDpfLoadPercent?: number;
};

export interface LifecycleRunner {
  run(input: LifecycleAnalysisRequest): Promise<unknown>;
}

export const PYTHON_RUNTIME_UNAVAILABLE_MESSAGE = "Python 3.12 or newer is required for lifecycle simulation. Install Python or set AUTOMATE_PYTHON to its executable.";

export function classifyPythonWorkerFailure(stderr: string, _exitCode: number | null): string {
  return /no installed python found|no suitable python runtime|requested python version .* not installed/i.test(stderr)
    ? PYTHON_RUNTIME_UNAVAILABLE_MESSAGE
    : "Lifecycle worker exited unexpectedly.";
}

export type LifecycleAnalysisResult = {
  run_id: string;
  vehicle_profile_id: string;
  model_version: string;
  provenance: "synthetic";
  assumption_ids: string[];
  component_units: Record<string, string>;
  simulated_days: number;
  cases: {
    case_id: string;
    label: string;
    conditions: Record<string, number>;
    points: {
      day: number;
      distance_km: number;
      fuel_liters_total: number;
      fuel_liters_per_minute: number;
      energy_kwh_total: number;
      components: Record<string, number>;
    }[];
    events: {
      event_id: string;
      component_id: string;
      event_type: string;
      day: number;
      distance_km: number;
      explanation: string;
      evidence_refs: string[];
    }[];
  }[];
  notice: string;
};

const cases = ["mixed-use", "urban-stop-start", "highway", "rough-road", "aggressive-use"];
const componentSets: Record<string, Record<string, string>> = {
  "compact-petrol-v1": { "tires.front_pair": "mm", "brakes.front_pair": "%", "engine.oil": "%" },
  "electric-suv-v1": { "tires.front_pair": "mm", "brakes.front_pair": "%", "ev.battery_pack": "%" },
  "luxury-diesel-v1": { "tires.front_pair": "mm", "brakes.front_pair": "%", "engine.oil": "%", "diesel.dpf_filter": "%" },
};

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function finite(value: unknown): value is number { return typeof value === "number" && Number.isFinite(value); }

/** Reject incomplete or cross-profile worker output before it can reach charts or an AI provider. */
export function validateLifecycleAnalysisResult(value: unknown, input: LifecycleAnalysisRequest): LifecycleAnalysisResult {
  if (!record(value)) throw new Error("Lifecycle worker returned no result object.");
  const expectedUnits = componentSets[input.vehicleProfileId];
  if (!expectedUnits || value.vehicle_profile_id !== input.vehicleProfileId || value.simulated_days !== input.horizonDays
    || value.provenance !== "synthetic" || typeof value.run_id !== "string" || typeof value.model_version !== "string"
    || typeof value.notice !== "string" || !Array.isArray(value.assumption_ids) || !value.assumption_ids.every((id) => typeof id === "string")
    || !record(value.component_units) || JSON.stringify(value.component_units) !== JSON.stringify(expectedUnits)
    || !Array.isArray(value.cases) || value.cases.length !== cases.length) {
    throw new Error("Lifecycle worker response does not match the requested profile or contract.");
  }
  const expectedDays = [...Array.from({ length: Math.floor(input.horizonDays / 30) + 1 }, (_, index) => index * 30), input.horizonDays]
    .filter((day, index, all) => all.indexOf(day) === index);
  const assumptionIds = new Set(value.assumption_ids as string[]);
  const actualIds: string[] = [];
  for (const item of value.cases) {
    if (!record(item) || typeof item.case_id !== "string" || typeof item.label !== "string" || !record(item.conditions)
      || !Array.isArray(item.points) || !Array.isArray(item.events)) throw new Error("Lifecycle worker returned a malformed use-case trace.");
    actualIds.push(item.case_id);
    if (item.points.length !== expectedDays.length) throw new Error("Lifecycle worker returned an incomplete trend.");
    for (const [index, point] of item.points.entries()) {
      if (!record(point) || point.day !== expectedDays[index] || !finite(point.distance_km) || point.distance_km < 0
        || !finite(point.fuel_liters_total) || point.fuel_liters_total < 0
        || !finite(point.fuel_liters_per_minute) || point.fuel_liters_per_minute < 0
        || !finite(point.energy_kwh_total) || point.energy_kwh_total < 0 || !record(point.components)
        || Object.keys(point.components).length !== Object.keys(expectedUnits).length) throw new Error("Lifecycle worker returned invalid numeric trend data.");
      for (const [componentId, unit] of Object.entries(expectedUnits)) {
        const componentValue = point.components[componentId];
        const maximum = unit === "mm" ? 12 : 100;
        if (!finite(componentValue) || componentValue < 0 || componentValue > maximum) throw new Error("Lifecycle worker returned an invalid component state.");
      }
    }
    for (const event of item.events) {
      if (!record(event) || typeof event.event_id !== "string" || typeof event.component_id !== "string"
        || !Object.hasOwn(expectedUnits, event.component_id) || typeof event.event_type !== "string"
        || !Number.isInteger(event.day) || (event.day as number) < 0 || (event.day as number) > input.horizonDays
        || !finite(event.distance_km) || event.distance_km < 0 || typeof event.explanation !== "string"
        || !Array.isArray(event.evidence_refs) || event.evidence_refs.length === 0
        || !event.evidence_refs.every((ref) => typeof ref === "string" && assumptionIds.has(ref))) {
        throw new Error("Lifecycle worker returned an event without valid applicability or evidence references.");
      }
    }
  }
  if (JSON.stringify(actualIds) !== JSON.stringify(cases)) throw new Error("Lifecycle worker did not return the complete ordered use-case set.");
  return value as unknown as LifecycleAnalysisResult;
}
