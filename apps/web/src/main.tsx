import { StrictMode, useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import { healthResponseSchema, vehicleDetailResponseSchema, vehicleListResponseSchema, type CapabilityResult, type VehicleDetail, type VehicleSummary } from "@automate/domain";
import "./styles.css";
import { AutomaticAnalysis, type LifecycleAnalysisResponseView } from "./AutomaticAnalysis.tsx";
import { visibleCapabilities } from "./capability-view.ts";

const powertrainNames = { petrol_ice: "Petrol", battery_electric: "Electric", diesel_ice: "Diesel" };
const names: Record<string, string> = {
  "vehicle.speed": "Vehicle speed", "vehicle.odometer": "Odometer", "vehicle.trip_distance": "Trip distance",
  "engine.rpm": "Engine speed", "engine.coolant_temperature": "Coolant temperature", "engine.oil_pressure": "Oil pressure",
  "engine.oil_level_status": "Oil level", "engine.load": "Engine load", "engine.fuel_level": "Fuel level", "engine.fuel_rate": "Fuel consumption rate",
  "transmission.temperature": "Transmission temperature", "electrical.system_voltage": "Low-voltage system",
  "electrical.module_communication_status": "Module communication", "brakes.abs_status": "Anti-lock braking",
  "brakes.wheel_speed_front_left": "Front-left wheel speed", "stability.esc_status": "Electronic stability control",
  "steering.eps_status": "Electric power steering", "steering.angle": "Steering angle", "tires.pressure_front_left": "Front-left tire pressure",
  "body.door_open_count": "Open doors", "body.seatbelt_driver": "Driver seatbelt", "ev.battery_state_of_charge": "Battery state of charge",
  "ev.pack_temperature": "Battery temperature", "ev.pack_voltage": "Traction battery voltage", "ev.pack_current": "Traction battery current",
  "ev.motor_temperature": "Motor temperature", "ev.regenerative_braking": "Regenerative braking",
  "adas.blind_spot_status": "Blind spot assistance", "suspension.ride_height_status": "Suspension ride height", "maintenance.service_due": "Service reminder",
};

function VehicleDrawing({ powertrain, large = false }: { powertrain: VehicleSummary["powertrain"]; large?: boolean }) {
  const suv = powertrain === "battery_electric";
  return <svg className={`vehicle-drawing ${large ? "large" : ""}`} viewBox="0 0 480 180" role="img" aria-label={`${powertrainNames[powertrain]} fictional vehicle illustration`}>
    <ellipse cx="241" cy="153" rx="191" ry="9" fill="currentColor" opacity=".1" />
    <path d={suv ? "M45 116 65 87 124 78 156 36 331 36 369 78 426 91 440 120 435 140H49Z" : "M43 117 68 96 125 87 177 45 301 45 363 87 420 102 439 124 432 141H47Z"} fill="currentColor" opacity=".9" />
    <path d={suv ? "M141 77 166 45H238V77ZM250 45H324L351 77H250Z" : "M144 86 183 54H238V86ZM250 54H296L340 86H250Z"} fill="#17211e" />
    <path d="M80 112H399M246 93V131" fill="none" stroke="#17211e" strokeWidth="2" opacity=".35" />
    <path d="M57 105H83L75 117H48M412 108H430" fill="none" stroke="#f2f5e9" strokeWidth="5" />
    <circle cx="126" cy="137" r="31" fill="#101817" /><circle cx="126" cy="137" r="17" fill="#9da99c" /><circle cx="126" cy="137" r="8" fill="#26332b" />
    <circle cx="365" cy="137" r="31" fill="#101817" /><circle cx="365" cy="137" r="17" fill="#9da99c" /><circle cx="365" cy="137" r="8" fill="#26332b" />
    {suv && <path d="M180 125H300" stroke="#17211e" strokeWidth="6" />}
  </svg>;
}

async function fetchJson(path: string, signal: AbortSignal): Promise<unknown> {
  const response = await fetch(path, { signal });
  if (!response.ok) throw new Error(`The catalog service returned ${response.status}. Check that the API is running and retry.`);
  return response.json();
}

async function postJson(path: string, body: unknown): Promise<unknown> {
  const response = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const result = await response.json();
  if (!response.ok) throw new Error((result as { error?: { message?: string } }).error?.message ?? `Request failed (${response.status}).`);
  return result;
}

function SignalRow({ capability, value, sessionActive }: { capability: CapabilityResult; value: number | string | boolean | undefined; sessionActive: boolean }) {
  const signal = capability.definition;
  return <tr>
    <td><strong>{names[signal.id] ?? signal.id}</strong><code>{signal.id}</code></td>
    <td className="signal-type">{signal.valueType === "number" ? "Measurement" : signal.valueType === "enum" ? "System status" : "State"}</td>
    <td>{signal.unit === "degC" ? "°C" : signal.unit || "—"}</td>
    <td><span className={`status-tag ${capability.availability}`} title={capability.reason}>{capability.availability === "supported" ? "Configured" : capability.availability === "unsupported" ? "Unavailable" : "Unknown"}</span></td>
    <td>{capability.availability === "supported" && sessionActive && value !== undefined ? <><span className="reading-value">{String(value)}</span><small>Simulated</small></> : <><span className="no-reading">—</span><small>{capability.availability === "supported" ? "No session yet" : "Unavailable"}</small></>}</td>
  </tr>;
}

function App() {
  const [vehicles, setVehicles] = useState<VehicleSummary[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [detail, setDetail] = useState<VehicleDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [error, setError] = useState("");
  const [detailError, setDetailError] = useState("");
  const [health, setHealth] = useState<"checking" | "connected" | "offline">("checking");
  const [retry, setRetry] = useState(0);
  const [query, setQuery] = useState("");
  const [availability, setAvailability] = useState<"supported" | "unavailable">("supported");
  const [subsystem, setSubsystem] = useState("all");
  const [analysis, setAnalysis] = useState<LifecycleAnalysisResponseView | null>(null);
  const [analysisState, setAnalysisState] = useState<"idle" | "running" | "complete" | "error">("idle");
  const [analysisError, setAnalysisError] = useState("");
  const [horizonDays, setHorizonDays] = useState(365);
  const [annualDistanceKm, setAnnualDistanceKm] = useState(12_000);
  const [daysSinceOilChange, setDaysSinceOilChange] = useState(0);
  const [kmSinceOilChange, setKmSinceOilChange] = useState(0);
  const [tireTreadMm, setTireTreadMm] = useState(7);
  const [brakePadRemainingPercent, setBrakePadRemainingPercent] = useState(100);
  const [evBatteryHealthPercent, setEvBatteryHealthPercent] = useState(100);
  const [dieselDpfLoadPercent, setDieselDpfLoadPercent] = useState(0);
  const analysisBusy = analysisState === "running";

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError(""); setHealth("checking");
    Promise.all([
      fetchJson("/api/health", controller.signal).then((body) => healthResponseSchema.parse(body)),
      fetchJson("/api/catalog/vehicles", controller.signal).then((body) => vehicleListResponseSchema.parse(body)),
    ]).then(([, list]) => {
      if (controller.signal.aborted) return;
      setVehicles(list.vehicles);
      setSelectedId((current) => list.vehicles.some((vehicle) => vehicle.id === current) ? current : list.vehicles[0]?.id ?? "");
      setHealth("connected");
    }).catch((failure: unknown) => {
      if (!controller.signal.aborted) { setError(failure instanceof Error ? failure.message : "Unable to load vehicle catalog."); setHealth("offline"); }
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [retry]);

  useEffect(() => {
    if (!selectedId) return;
    const controller = new AbortController();
    setDetail(null); setDetailError(""); setDetailLoading(true);
    fetchJson(`/api/catalog/vehicles/${encodeURIComponent(selectedId)}`, controller.signal)
      .then((body) => {
        const parsed = vehicleDetailResponseSchema.parse(body);
        if (parsed.vehicle.id !== selectedId) throw new Error("The catalog returned a different vehicle. Please retry.");
        if (!controller.signal.aborted) setDetail(parsed);
      }).catch((failure: unknown) => {
        if (!controller.signal.aborted) setDetailError(failure instanceof Error ? failure.message : "Unable to load profile.");
      }).finally(() => { if (!controller.signal.aborted) setDetailLoading(false); });
    return () => controller.abort();
  }, [selectedId, retry]);

  const selected = vehicles.find((vehicle) => vehicle.id === selectedId);
  const currentDetail = detail?.vehicle.id === selectedId ? detail : null;
  const filtered = useMemo(() => visibleCapabilities(currentDetail?.capabilities ?? [], availability).filter((entry) => {
    const search = `${entry.signalId} ${names[entry.signalId] ?? ""}`.toLowerCase();
    return search.includes(query.trim().toLowerCase())
      && (subsystem === "all" || entry.definition.subsystemId === subsystem);
  }) ?? [], [currentDetail, query, availability, subsystem]);
  function resetAnalysis() { setAnalysis(null); setAnalysisError(""); setAnalysisState("idle"); }
  function selectVehicle(id: string) { setSelectedId(id); setQuery(""); setAvailability("supported"); setSubsystem("all"); resetAnalysis(); }
  async function startAutomaticAnalysis() {
    setAnalysisState("running"); setAnalysisError(""); setAnalysis(null);
    try {
      const result = await postJson("/api/lifecycle-analyses", {
        vehicleProfileId: selectedId,
        horizonDays,
        annualDistanceKm,
        tireTreadMm,
        brakePadRemainingPercent,
        ...(selected?.powertrain === "battery_electric"
          ? { evBatteryHealthPercent }
          : { daysSinceOilChange, kmSinceOilChange }),
        ...(selected?.powertrain === "diesel_ice" ? { dieselDpfLoadPercent } : {}),
      }) as LifecycleAnalysisResponseView;
      setAnalysis(result); setAnalysisState("complete");
    } catch (failure) {
      setAnalysisError(failure instanceof Error ? failure.message : "Automatic analysis could not be completed.");
      setAnalysisState("error");
    }
  }

  return <div className="app-shell">
    <header className="topbar">
      <a className="brand" href="#top" aria-label="AutoMate OS home"><span className="brand-mark">a<span>.</span></span><span>AutoMate<span className="brand-os">OS</span></span></a>
      <nav aria-label="Main navigation"><a className="active" href="#garage">Vehicle laboratory</a><a href="#pipeline">The foundation</a></nav>
      <span className={`api-status ${health}`} role="status"><span />{health === "connected" ? "Catalog connected" : health === "checking" ? "Connecting" : "Service offline"}</span>
    </header>

    <main id="top">
      <section className="intro">
        <div><p className="eyebrow"><span className="accent-line" />AUTOMOTIVE INTELLIGENCE LAB</p><h1>Every vehicle.<br /><span>One shared language.</span></h1><p className="intro-copy">Explore the systems that make a vehicle work. Start with a fictional profile and discover the signals behind its dashboard.</p><a className="primary-link" href="#capabilities">Explore the signal registry</a></div>
        <div className="intro-aside"><span className="outline-word">LAB / 01</span><p>Built to understand.<br />Designed to investigate.</p><span className="stage-label">FOUNDATION · SIMULATION + REPORTS</span></div>
      </section>

      <aside className="simulation-banner"><span className="banner-label">SIMULATED</span><p>Educational vehicle profiles. <strong>Not a real vehicle diagnostic.</strong> All profile capabilities and numeric bounds are fictional.</p></aside>

      <section id="garage" className="garage" aria-labelledby="garage-heading">
        <div className="section-heading"><div><p className="eyebrow">YOUR STARTING POINT</p><h2 id="garage-heading">Choose your vehicle</h2></div><p>Three powertrains. One capability registry.</p></div>
        {loading && <p className="loading" role="status">Loading the vehicle catalog…</p>}
        {error && <div className="error-panel" role="alert"><strong>We couldn’t reach the catalog.</strong><p>{error}</p><button type="button" onClick={() => setRetry((value) => value + 1)}>Retry connection</button></div>}
        {!loading && !error && <div className="vehicle-grid">{vehicles.map((vehicle, index) => <button type="button" className={`vehicle-card ${selectedId === vehicle.id ? "selected" : ""}`} key={vehicle.id} aria-pressed={selectedId === vehicle.id} onClick={() => selectVehicle(vehicle.id)} disabled={analysisBusy}>
          <div className="card-top"><span className="card-index">PROFILE / 0{index + 1}</span><span className="powertrain">{powertrainNames[vehicle.powertrain]}</span></div>
          <VehicleDrawing powertrain={vehicle.powertrain} />
          <div className="card-bottom"><div><h3>{vehicle.displayName}</h3><p>{vehicle.segment.replaceAll("_", " ")} · Fictional</p></div><span className="selected-mark" aria-hidden="true">{selectedId === vehicle.id ? "✓" : "+"}</span></div>
          <div className="card-meta"><span><strong>{vehicle.supportedCount}</strong> configured signals</span><span>{vehicle.unsupportedCount} unavailable</span></div>
        </button>)}</div>}
      </section>

      {selected && !error && <section className="profile-overview" aria-label="Selected profile overview">
        <div className="profile-identity"><p className="eyebrow">SELECTED PROFILE</p><h2>{selected.displayName}</h2><p>{powertrainNames[selected.powertrain]} architecture · Catalog {currentDetail?.catalogVersion ?? "…"}</p><span className="profile-code">{selected.id}</span></div>
        <div className="profile-count"><strong>{selected.supportedCount.toString().padStart(2, "0")}</strong><span>Configured signals</span><small>Defined for this simulation profile</small></div>
        <div className="profile-count"><strong>{selected.unsupportedCount.toString().padStart(2, "0")}</strong><span>Unavailable signals</span><small>No values will be invented</small></div>
        <div className="next-stage"><span className="stage-label">AUTOMATIC ANALYSIS</span><h3>Every applicable situation.</h3><p>AutoMate runs the selected profile’s full scenario set and gathers its trend and warning evidence.</p></div>
      </section>}

      {selected && !error && <AutomaticAnalysis
        vehicleName={selected.displayName}
        powertrain={selected.powertrain}
        state={analysisState}
        result={analysis}
        error={analysisError}
        horizonDays={horizonDays}
        annualDistanceKm={annualDistanceKm}
        daysSinceOilChange={daysSinceOilChange}
        kmSinceOilChange={kmSinceOilChange}
        tireTreadMm={tireTreadMm}
        brakePadRemainingPercent={brakePadRemainingPercent}
        evBatteryHealthPercent={evBatteryHealthPercent}
        dieselDpfLoadPercent={dieselDpfLoadPercent}
        onRun={startAutomaticAnalysis}
        onHorizonDaysChange={setHorizonDays}
        onAnnualDistanceKmChange={setAnnualDistanceKm}
        onInitialConditionChange={(field, value) => {
          const setters: Record<string, (next: number) => void> = {
            daysSinceOilChange: setDaysSinceOilChange,
            kmSinceOilChange: setKmSinceOilChange,
            tireTreadMm: setTireTreadMm,
            brakePadRemainingPercent: setBrakePadRemainingPercent,
            evBatteryHealthPercent: setEvBatteryHealthPercent,
            dieselDpfLoadPercent: setDieselDpfLoadPercent,
          };
          setters[field]?.(value);
        }}
      />}

      <section id="capabilities" className="capability-section" aria-labelledby="signals-heading">
        <div className="section-heading"><div><p className="eyebrow">UNDER THE HOOD</p><h2 id="signals-heading">Signal registry</h2></div><p>Capability definitions, with their limits in view.</p></div>
        {detailLoading && <p className="loading" role="status">Loading profile capabilities…</p>}
        {detailError && !error && <div className="error-panel" role="alert"><p>{detailError}</p><button type="button" onClick={() => setRetry((value) => value + 1)}>Retry profile</button></div>}
        {currentDetail && !error && <>
          <div className="registry-toolbar">
            <div className="search-field"><label htmlFor="signal-search">Find a signal</label><input id="signal-search" type="search" placeholder="Search by name or signal ID" value={query} onChange={(event) => setQuery(event.target.value)} /></div>
            <div className="filter-field"><label htmlFor="subsystem">System</label><select id="subsystem" value={subsystem} onChange={(event) => setSubsystem(event.target.value)}><option value="all">All systems</option>{currentDetail.subsystems.map((system) => <option key={system.id} value={system.id}>{system.name}</option>)}</select></div>
            <div className="availability-filter" role="group" aria-label="Signal availability">{[["supported", "Configured for this vehicle"], ["unavailable", "Show unavailable"]].map(([value, label]) => <button type="button" key={value} aria-pressed={availability === value} onClick={() => setAvailability(value as "supported" | "unavailable")}>{label}</button>)}</div>
          </div>
          <p className="results-count" role="status">{filtered.length} of {currentDetail.capabilities.length} signals · {selected?.displayName}</p>
          <div className="table-scroll" tabIndex={0} role="region" aria-label="Vehicle capability table"><table><thead><tr><th scope="col">Signal</th><th scope="col">Type</th><th scope="col">Unit</th><th scope="col">Capability</th><th scope="col">Reading</th></tr></thead><tbody>{filtered.map((capability) => <SignalRow key={capability.signalId} capability={capability} value={undefined} sessionActive={false} />)}</tbody></table></div>
          {filtered.length === 0 && <div className="empty-state"><h3>No signals match these filters.</h3><p>Try a different signal name or system.</p><button type="button" onClick={() => { setQuery(""); setSubsystem("all"); setAvailability("supported"); }}>Clear filters</button></div>}
          <details className="catalog-notes"><summary>About these definitions and scenarios</summary><p>{currentDetail.rangeNotice}</p><p>“Configured” means the profile includes the signal. It does not mean a sensor was measured, or that a production vehicle exposes it.</p><p>Available scenario definitions: {currentDetail.scenarios.map((scenario) => scenario.id.replace(/-v1$/, "").replaceAll("-", " ")).join(", ")}. The automatic analysis runs every applicable scenario for the selected profile. Its outputs are synthetic.</p></details>
        </>}
        {!selected && !loading && !error && <p>No fictional vehicle profiles are available.</p>}
      </section>

      <section id="pipeline" className="pipeline"><div><p className="eyebrow">AUTOMATED ANALYSIS</p><h2>One profile. Every applicable situation.</h2><p>The API enumerates the selected profile’s catalog scenarios, runs them in bounded batches, retains each tick, then presents trends, warning transitions, and event timing together.</p></div><ol><li><span>01</span><div><strong>Vehicle profile</strong><small>Fictional identity and powertrain</small></div></li><li><span>02</span><div><strong>Capability registry</strong><small>Only applicable scenarios and signals</small></div></li><li><span>03</span><div><strong>Automatic batches</strong><small>Complete traces, warnings, and event timing</small></div></li><li className="future"><span>04</span><div><strong>Evidence summary</strong><small>Trend plots and synthetic result report</small></div></li></ol></section>
    </main>
    <footer><a className="footer-brand" href="#top">AutoMate OS</a><p>One Intelligent Platform. Every Vehicle.</p><span>FICTIONAL PROFILES · SYNTHETIC DATA</span></footer>
  </div>;
}

const root = document.getElementById("root");
if (!root) throw new Error("Missing application root");
createRoot(root).render(<StrictMode><App /></StrictMode>);
