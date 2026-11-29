export type LifecycleAnalysisPointView = {
  day: number;
  distance_km: number;
  fuel_liters_total: number;
  fuel_liters_per_minute: number;
  energy_kwh_total: number;
  components: Record<string, number>;
};

export type LifecycleAnalysisCaseView = {
  case_id: string;
  label: string;
  conditions: Record<string, number>;
  points: LifecycleAnalysisPointView[];
  events: { event_id: string; component_id: string; event_type: string; day: number; distance_km: number; explanation: string; evidence_refs: string[] }[];
};

export type LifecycleAnalysisResponseView = {
  source: "synthetic";
  notice: string;
  lifecycle: {
    run_id: string;
    vehicle_profile_id: string;
    model_version: string;
    provenance: "synthetic";
    assumption_ids: string[];
    component_units: Record<string, string>;
    simulated_days: number;
    cases: LifecycleAnalysisCaseView[];
  };
  aiAnalysis:
    | { status: "complete"; model: string; text: string }
    | { status: "unavailable" | "failed"; message: string };
};

type Props = {
  vehicleName: string;
  powertrain: "petrol_ice" | "diesel_ice" | "battery_electric";
  state: "idle" | "running" | "complete" | "error";
  result: LifecycleAnalysisResponseView | null;
  error: string;
  horizonDays: number;
  annualDistanceKm: number;
  daysSinceOilChange: number;
  kmSinceOilChange: number;
  tireTreadMm: number;
  brakePadRemainingPercent: number;
  evBatteryHealthPercent: number;
  dieselDpfLoadPercent: number;
  onRun: () => void;
  onHorizonDaysChange: (value: number) => void;
  onAnnualDistanceKmChange: (value: number) => void;
  onInitialConditionChange: (field: string, value: number) => void;
};

const componentLabels: Record<string, string> = {
  "tires.front_pair": "Front tire tread",
  "brakes.front_pair": "Front brake pad remaining",
  "engine.oil": "Engine oil service interval remaining",
  "ev.battery_pack": "EV battery capacity health",
  "diesel.dpf_filter": "Diesel filter soot load",
};

const eventLabels: Record<string, string> = {
  maintenance_due: "Service interval due",
  inspection_threshold: "Model threshold reached",
  synthetic_regeneration: "Modeled filter regeneration",
};

const trendSpecs = [
  { id: "fuel_liters_total", label: "Fuel used", unit: "L" },
  { id: "energy_kwh_total", label: "Energy used", unit: "kWh" },
] as const;

function TrendChart({ caseResult, seriesId, label, unit }: { caseResult: LifecycleAnalysisCaseView; seriesId: string; label: string; unit: string }) {
  const values = caseResult.points.map((point) => seriesId in point.components ? point.components[seriesId] : point[seriesId as keyof LifecycleAnalysisPointView])
    .filter((value): value is number => typeof value === "number" && Number.isFinite(value));
  if (values.length < 2) return null;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const range = max - min || 1;
  const points = values.map((value, index) => `${16 + index * 568 / (values.length - 1)},${112 - (value - min) * 88 / range}`).join(" ");
  const first = values[0]!;
  const last = values.at(-1)!;
  return <figure className="analysis-chart">
    <figcaption>{label}<span>{unit}</span></figcaption>
    <svg viewBox="0 0 600 140" role="img" aria-label={`${label} trend for ${caseResult.label}`}>
      <path d="M16 24H584M16 68H584M16 112H584" className="chart-grid" />
      <polyline points={points} className="chart-series" />
      <text x="16" y="134">Start · day 0</text><text x="584" y="134" textAnchor="end">End · day {caseResult.points.at(-1)?.day}</text>
    </svg>
    <div className="chart-range"><span>{first.toFixed(2)} {unit}</span><span>{last.toFixed(2)} {unit}</span></div>
  </figure>;
}

function ConditionSummary({ conditions }: { conditions: Record<string, number> }) {
  return <dl className="condition-summary">
    <div><dt>Average speed</dt><dd>{conditions.average_speed_kph} km/h</dd></div>
    <div><dt>City use</dt><dd>{Math.round((conditions.city_share ?? 0) * 100)}%</dd></div>
    <div><dt>Rough roads</dt><dd>{Math.round((conditions.rough_road_share ?? 0) * 100)}%</dd></div>
    <div><dt>Aggressive use</dt><dd>{Math.round((conditions.aggressive_driving_share ?? 0) * 100)}%</dd></div>
    <div><dt>Ambient</dt><dd>{conditions.ambient_temperature_c} °C</dd></div>
    <div><dt>Load factor</dt><dd>{Math.round((conditions.load_factor ?? 0) * 100)}%</dd></div>
  </dl>;
}

function UseCaseResult({ item, componentUnits }: { item: LifecycleAnalysisCaseView; componentUnits: Record<string, string> }) {
  const specs = [
    ...trendSpecs,
    ...Object.entries(componentUnits).map(([id, unit]) => ({ id, label: componentLabels[id] ?? id, unit })),
  ];
  return <article className="scenario-result">
    <div className="scenario-result-heading"><div><span className="stage-label">AUTOMATIC USE-PATTERN CHECK</span><h3>{item.label}</h3></div><span>{item.points.at(-1)?.day} simulated days</span></div>
    <ConditionSummary conditions={item.conditions} />
    <div className="analysis-trend-grid">{specs.map((spec) => <TrendChart key={spec.id} caseResult={item} seriesId={spec.id} label={spec.label} unit={spec.unit} />)}</div>
    <div className="scenario-findings"><div><h4>Modeled events</h4>{item.events.length > 0
      ? <ul>{item.events.map((event) => <li key={event.event_id}><strong>{eventLabels[event.event_type] ?? event.event_type}</strong> · day {event.day} · {componentLabels[event.component_id] ?? event.component_id}<small>{event.explanation} Evidence: {event.evidence_refs.join(", ")}</small></li>)}</ul>
      : <p>No modeled threshold or maintenance event in this case.</p>}</div></div>
  </article>;
}

function NumberField({ label, value, min, max, step, onChange, suffix }: { label: string; value: number; min: number; max: number; step: number; suffix: string; onChange: (value: number) => void }) {
  const id = `analysis-${label.toLowerCase().replaceAll(" ", "-")}`;
  return <label className="analysis-number-field" htmlFor={id}>{label}<span><input id={id} type="number" min={min} max={max} step={step} value={value} onChange={(event) => onChange(Number(event.target.value))} /><small>{suffix}</small></span></label>;
}

export function AutomaticAnalysis({
  vehicleName, powertrain, state, result, error, horizonDays, annualDistanceKm,
  daysSinceOilChange, kmSinceOilChange, tireTreadMm, brakePadRemainingPercent, evBatteryHealthPercent, dieselDpfLoadPercent,
  onRun, onHorizonDaysChange, onAnnualDistanceKmChange, onInitialConditionChange,
}: Props) {
  const running = state === "running";
  const eventCount = result?.lifecycle.cases.reduce((total, item) => total + item.events.length, 0) ?? 0;
  const useCaseCount = result?.lifecycle.cases.length ?? 5;
  const ai = result?.aiAnalysis;
  return <section className="simulator automatic-analysis" aria-labelledby="analysis-heading">
    <div className="section-heading"><div><p className="eyebrow">AUTOMATED VEHICLE CHECK</p><h2 id="analysis-heading">Compare the vehicle over time</h2></div><p>AutoMate runs every built-in use pattern automatically; there is no situation picker.</p></div>
    <div className="analysis-run-controls">
      <div className="analysis-config">
        <span className="stage-label">SELECTED VEHICLE</span><strong>{vehicleName}</strong>
        <div className="analysis-config-grid">
          <label className="analysis-number-field" htmlFor="analysis-horizon">Analysis horizon<select id="analysis-horizon" value={horizonDays} onChange={(event) => onHorizonDaysChange(Number(event.target.value))}><option value={90}>90 days</option><option value={365}>1 year</option><option value={1095}>3 years</option><option value={1825}>5 years</option><option value={3650}>10 years</option></select></label>
          <NumberField label="Annual distance" value={annualDistanceKm} min={0} max={200_000} step={500} suffix="km/year" onChange={onAnnualDistanceKmChange} />
        </div>
        <details className="starting-condition-details"><summary>Starting vehicle condition</summary><div className="analysis-config-grid">
          {powertrain !== "battery_electric" && <>
            <NumberField label="Days since oil change" value={daysSinceOilChange} min={0} max={36_500} step={1} suffix="days" onChange={(value) => onInitialConditionChange("daysSinceOilChange", value)} />
            <NumberField label="Distance since oil change" value={kmSinceOilChange} min={0} max={1_000_000} step={100} suffix="km" onChange={(value) => onInitialConditionChange("kmSinceOilChange", value)} />
          </>}
          <NumberField label="Tire tread" value={tireTreadMm} min={0} max={12} step={0.1} suffix="mm" onChange={(value) => onInitialConditionChange("tireTreadMm", value)} />
          <NumberField label="Brake pads remaining" value={brakePadRemainingPercent} min={0} max={100} step={1} suffix="%" onChange={(value) => onInitialConditionChange("brakePadRemainingPercent", value)} />
          {powertrain === "battery_electric" && <NumberField label="EV battery health" value={evBatteryHealthPercent} min={0} max={100} step={1} suffix="%" onChange={(value) => onInitialConditionChange("evBatteryHealthPercent", value)} />}
          {powertrain === "diesel_ice" && <NumberField label="Diesel filter load" value={dieselDpfLoadPercent} min={0} max={100} step={1} suffix="%" onChange={(value) => onInitialConditionChange("dieselDpfLoadPercent", value)} />}
        </div></details>
      </div>
      <button type="button" onClick={onRun} disabled={running}>{running ? "Running the lifecycle model…" : result ? "Run analysis again" : "Run automatic lifecycle analysis"}</button>
    </div>
    {running && <p className="analysis-progress" role="status">Running five combined use patterns across the selected timeline and checking modeled component thresholds…</p>}
    {state === "error" && error && <p className="sim-error" role="alert">{error}</p>}
    {result && <section className="analysis-results" aria-labelledby="analysis-results-heading">
      <div className="analysis-summary-heading"><div><p className="eyebrow">LIFECYCLE RUN · {result.lifecycle.run_id}</p><h3 id="analysis-results-heading">Analysis complete</h3></div><span>{result.lifecycle.vehicle_profile_id}</span></div>
      <p className="analysis-summary-copy">{useCaseCount} automatic use patterns · {result.lifecycle.simulated_days} simulated days · {eventCount} modeled events · model {result.lifecycle.model_version}</p>
      <div className={`ai-analysis ${ai?.status ?? "unavailable"}`} aria-live="polite"><div><span className="stage-label">AI analysis</span><span className="ai-status">{ai?.status === "complete" ? `Generated with ${ai.model}` : ai?.status === "failed" ? "AI explanation unavailable" : "Deterministic analysis complete"}</span></div>
        {ai?.status === "complete" ? <p className="ai-analysis-text">{ai.text}</p> : <p>{ai?.message ?? "AI analysis is not configured; the deterministic result remains available."}</p>}
      </div>
      <div className="scenario-result-list">{result.lifecycle.cases.map((item) => <UseCaseResult key={item.case_id} item={item} componentUnits={result.lifecycle.component_units} />)}</div>
      <p className="sim-notice">{result.notice} Every use pattern, rate, threshold, and component model is synthetic. The AI text explains modeled evidence; it is not a real vehicle root-cause diagnosis.</p>
    </section>}
  </section>;
}
