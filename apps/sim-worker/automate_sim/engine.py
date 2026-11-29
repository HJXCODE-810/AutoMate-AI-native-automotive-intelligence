"""Pure deterministic lifecycle simulation for a fictional compact petrol profile.

All coefficients and maintenance thresholds in this prototype are synthetic
assumptions. They are not OEM data, predictive service advice, or real-vehicle
diagnostics.
"""

from __future__ import annotations

from dataclasses import asdict, dataclass
import hashlib
import json
import math


MODEL_VERSION = "synthetic-lifecycle-v0.1"
SUPPORTED_PROFILE = "compact-petrol-v1"
PROVENANCE = "synthetic"
ASSUMPTION_IDS = (
    "demo-fuel-baseline-v1",
    "demo-road-use-fuel-effects-v1",
    "demo-tire-wear-v1",
    "demo-brake-wear-v1",
    "demo-oil-service-interval-v1",
)

_DAYS_PER_YEAR = 365.25
_ANALYSIS_DAYS_PER_YEAR = 365.0
_MAX_HORIZON_DAYS = 3650
_MAX_ANNUAL_DISTANCE_KM = 200_000.0
_MAX_AVERAGE_SPEED_KPH = 200.0
_MAX_TIRE_TREAD_MM = 12.0
_OIL_INTERVAL_DAYS = 365
_OIL_INTERVAL_KM = 10_000.0
_TIRE_INSPECTION_THRESHOLD_MM = 2.0
_BRAKE_REPLACEMENT_THRESHOLD_PERCENT = 20.0
_SUPPORTED_PROFILES = {"compact-petrol-v1", "electric-suv-v1", "luxury-diesel-v1"}

_AUTOMATIC_USE_CASES = (
    ("mixed-use", "Mixed urban and open-road use", 42.0, 0.45, 0.15, 0.10, 20.0, 0.50, 3.0),
    ("urban-stop-start", "Urban stop-and-go with warm ambient conditions", 25.0, 0.85, 0.20, 0.40, 30.0, 0.75, 8.0),
    ("highway", "Steady higher-speed open-road use", 95.0, 0.05, 0.02, 0.05, 20.0, 0.40, 1.0),
    ("rough-road", "Mixed-speed use on rough roads", 45.0, 0.35, 0.80, 0.15, 25.0, 0.60, 3.0),
    ("aggressive-use", "Higher-load, faster, aggressive mixed use", 65.0, 0.50, 0.30, 0.85, 35.0, 0.80, 6.0),
)


@dataclass(frozen=True, slots=True)
class LifecycleInput:
    """Validated input shape for one bounded synthetic lifecycle run."""

    vehicle_profile_id: str
    horizon_days: int
    annual_distance_km: float
    average_speed_kph: float
    city_share: float
    rough_road_share: float
    aggressive_driving_share: float
    days_since_oil_change: int = 0
    km_since_oil_change: float = 0.0
    tire_tread_mm: float = 7.0
    brake_pad_remaining_percent: float = 100.0


@dataclass(frozen=True, slots=True)
class LifecyclePoint:
    day: int
    distance_km: float
    fuel_liters_total: float
    fuel_liters_per_minute: float
    tire_tread_mm: float
    brake_pad_remaining_percent: float


@dataclass(frozen=True, slots=True)
class LifecycleEvent:
    event_id: str
    component_id: str
    event_type: str
    day: int
    distance_km: float
    explanation: str
    evidence_refs: tuple[str, ...]


@dataclass(frozen=True, slots=True)
class LifecycleResult:
    run_id: str
    vehicle_profile_id: str
    model_version: str
    provenance: str
    assumption_ids: tuple[str, ...]
    simulated_days: int
    points: tuple[LifecyclePoint, ...]
    events: tuple[LifecycleEvent, ...]
    notice: str


@dataclass(frozen=True, slots=True)
class LifecycleAnalysisInput:
    """Validated inputs; the engine enumerates use cases instead of accepting a case choice."""

    vehicle_profile_id: str
    horizon_days: int
    annual_distance_km: float
    days_since_oil_change: int = 0
    km_since_oil_change: float = 0.0
    tire_tread_mm: float = 7.0
    brake_pad_remaining_percent: float = 100.0
    ev_battery_health_percent: float = 100.0
    diesel_dpf_load_percent: float = 0.0


@dataclass(frozen=True, slots=True)
class AutomaticAnalysisPoint:
    day: int
    distance_km: float
    fuel_liters_total: float
    fuel_liters_per_minute: float
    energy_kwh_total: float
    components: dict[str, float]


@dataclass(frozen=True, slots=True)
class AutomaticAnalysisCase:
    case_id: str
    label: str
    conditions: dict[str, float]
    points: tuple[AutomaticAnalysisPoint, ...]
    events: tuple[LifecycleEvent, ...]


@dataclass(frozen=True, slots=True)
class AutomaticLifecycleAnalysis:
    run_id: str
    vehicle_profile_id: str
    model_version: str
    provenance: str
    assumption_ids: tuple[str, ...]
    component_units: dict[str, str]
    simulated_days: int
    cases: tuple[AutomaticAnalysisCase, ...]
    notice: str


def _finite_number(name: str, value: object) -> float:
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value):
        raise ValueError(f"{name} must be a finite number")
    return float(value)


def _validate(request: LifecycleInput) -> None:
    if request.vehicle_profile_id != SUPPORTED_PROFILE:
        raise ValueError(f"Unsupported fictional vehicle profile: {request.vehicle_profile_id}")
    if isinstance(request.horizon_days, bool) or not isinstance(request.horizon_days, int):
        raise ValueError("horizon_days must be an integer")
    if not 1 <= request.horizon_days <= _MAX_HORIZON_DAYS:
        raise ValueError(f"horizon_days must be between 1 and {_MAX_HORIZON_DAYS}")
    if not 0 <= _finite_number("annual_distance_km", request.annual_distance_km) <= _MAX_ANNUAL_DISTANCE_KM:
        raise ValueError(f"annual_distance_km must be between 0 and {_MAX_ANNUAL_DISTANCE_KM:g}")
    speed = _finite_number("average_speed_kph", request.average_speed_kph)
    if not 0 < speed <= _MAX_AVERAGE_SPEED_KPH:
        raise ValueError(f"average_speed_kph must be greater than 0 and at most {_MAX_AVERAGE_SPEED_KPH:g}")
    for name in ("city_share", "rough_road_share", "aggressive_driving_share"):
        if not 0 <= _finite_number(name, getattr(request, name)) <= 1:
            raise ValueError(f"{name} must be between 0 and 1")
    if isinstance(request.days_since_oil_change, bool) or not isinstance(request.days_since_oil_change, int):
        raise ValueError("days_since_oil_change must be a nonnegative integer")
    if not 0 <= request.days_since_oil_change <= 36_500:
        raise ValueError("days_since_oil_change must be between 0 and 36500")
    if not 0 <= _finite_number("km_since_oil_change", request.km_since_oil_change) <= 1_000_000:
        raise ValueError("km_since_oil_change must be between 0 and 1000000")
    if not 0 <= _finite_number("tire_tread_mm", request.tire_tread_mm) <= _MAX_TIRE_TREAD_MM:
        raise ValueError(f"tire_tread_mm must be between 0 and {_MAX_TIRE_TREAD_MM:g}")
    if not 0 <= _finite_number("brake_pad_remaining_percent", request.brake_pad_remaining_percent) <= 100:
        raise ValueError("brake_pad_remaining_percent must be between 0 and 100")


def _run_id(request: LifecycleInput) -> str:
    payload = {"model_version": MODEL_VERSION, "input": asdict(request)}
    canonical = json.dumps(payload, sort_keys=True, separators=(",", ":"), allow_nan=False)
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()[:24]


def _fuel_liters_per_100km(request: LifecycleInput) -> float:
    """Return an invented fuel-use rate with explicit, tunable demo factors."""
    speed_penalty = max(0.0, request.average_speed_kph - 60.0) * 0.003
    low_speed_penalty = max(0.0, 40.0 - request.average_speed_kph) * 0.002
    use_factor = (
        1.0
        + 0.20 * request.city_share
        + 0.10 * request.rough_road_share
        + 0.20 * request.aggressive_driving_share
        + speed_penalty
        + low_speed_penalty
    )
    return 8.0 * use_factor


def _point(request: LifecycleInput, day: int, fuel_l_per_100km: float) -> LifecyclePoint:
    distance_km = request.annual_distance_km * day / _DAYS_PER_YEAR
    fuel_liters = distance_km * fuel_l_per_100km / 100.0
    moving_minutes = distance_km / request.average_speed_kph * 60.0
    liters_per_minute = fuel_liters / moving_minutes if moving_minutes > 0 else 0.0

    tire_wear_per_km = 0.00004 * (1 + 0.50 * request.rough_road_share + 0.30 * request.aggressive_driving_share)
    tire_tread = max(0.0, request.tire_tread_mm - distance_km * tire_wear_per_km)
    brake_wear_per_km = (100.0 / 60_000.0) * (1 + 0.80 * request.city_share + 0.80 * request.aggressive_driving_share)
    brake_remaining = max(0.0, request.brake_pad_remaining_percent - distance_km * brake_wear_per_km)

    return LifecyclePoint(
        day=day,
        distance_km=round(distance_km, 6),
        fuel_liters_total=round(fuel_liters, 6),
        fuel_liters_per_minute=round(liters_per_minute, 9),
        tire_tread_mm=round(tire_tread, 6),
        brake_pad_remaining_percent=round(brake_remaining, 6),
    )


def _threshold_events(request: LifecycleInput, day: int, point: LifecyclePoint) -> list[LifecycleEvent]:
    events: list[LifecycleEvent] = []
    if point.tire_tread_mm <= _TIRE_INSPECTION_THRESHOLD_MM:
        events.append(LifecycleEvent(
            event_id="tire.tread.inspection-threshold",
            component_id="tires.front_pair",
            event_type="inspection_threshold",
            day=day,
            distance_km=point.distance_km,
            explanation="Synthetic tire-tread value reached the demo inspection threshold.",
            evidence_refs=("demo-tire-wear-v1",),
        ))
    if point.brake_pad_remaining_percent <= _BRAKE_REPLACEMENT_THRESHOLD_PERCENT:
        events.append(LifecycleEvent(
            event_id="brakes.pad.demo-threshold",
            component_id="brakes.front_pair",
            event_type="inspection_threshold",
            day=day,
            distance_km=point.distance_km,
            explanation="Synthetic brake-pad estimate reached the demo inspection threshold.",
            evidence_refs=("demo-brake-wear-v1",),
        ))
    return events


def simulate_lifecycle(request: LifecycleInput) -> LifecycleResult:
    """Run one reproducible, bounded lifecycle simulation with synthetic assumptions."""
    _validate(request)
    fuel_l_per_100km = _fuel_liters_per_100km(request)
    days = {0, request.horizon_days, *range(30, request.horizon_days, 30)}
    points: list[LifecyclePoint] = []
    events: list[LifecycleEvent] = []
    oil_event_emitted = False
    tire_event_emitted = False
    brake_event_emitted = False

    for day in range(request.horizon_days + 1):
        point = _point(request, day, fuel_l_per_100km)
        if day in days:
            points.append(point)

        oil_distance = request.km_since_oil_change + point.distance_km
        oil_age = request.days_since_oil_change + day
        if not oil_event_emitted and (oil_distance >= _OIL_INTERVAL_KM or oil_age >= _OIL_INTERVAL_DAYS):
            reason = "10,000 simulated km" if oil_distance >= _OIL_INTERVAL_KM else "365 simulated days"
            events.append(LifecycleEvent(
                event_id="engine.oil.synthetic-service-due",
                component_id="engine.oil",
                event_type="maintenance_due",
                day=day,
                distance_km=round(oil_distance, 6),
                explanation=f"Synthetic demo policy reached its first service limit: {reason}.",
                evidence_refs=("demo-oil-service-interval-v1",),
            ))
            oil_event_emitted = True

        for event in _threshold_events(request, day, point):
            if event.component_id == "tires.front_pair" and not tire_event_emitted:
                events.append(event)
                tire_event_emitted = True
            elif event.component_id == "brakes.front_pair" and not brake_event_emitted:
                events.append(event)
                brake_event_emitted = True

    notice = (
        "Synthetic educational simulation only. Wear coefficients, fuel factors, and service limits are demo assumptions; "
        "they are not OEM specifications, real vehicle predictions, or maintenance advice."
    )
    return LifecycleResult(
        run_id=_run_id(request),
        vehicle_profile_id=request.vehicle_profile_id,
        model_version=MODEL_VERSION,
        provenance=PROVENANCE,
        assumption_ids=ASSUMPTION_IDS,
        simulated_days=request.horizon_days,
        points=tuple(points),
        events=tuple(events),
        notice=notice,
    )


_AUTOMATIC_MODEL_VERSION = "synthetic-lifecycle-v0.2"
_AUTOMATIC_ASSUMPTION_IDS = (
    "demo-use-case-matrix-v1",
    "demo-fuel-energy-model-v1",
    "demo-tire-wear-v1",
    "demo-brake-wear-v1",
    "demo-oil-service-interval-v1",
    "demo-ev-battery-degradation-v1",
    "demo-dpf-regeneration-v1",
)


def _validate_analysis(request: LifecycleAnalysisInput) -> None:
    if request.vehicle_profile_id not in _SUPPORTED_PROFILES:
        raise ValueError(f"Unsupported fictional vehicle profile: {request.vehicle_profile_id}")
    if isinstance(request.horizon_days, bool) or not isinstance(request.horizon_days, int):
        raise ValueError("horizon_days must be an integer")
    if not 1 <= request.horizon_days <= _MAX_HORIZON_DAYS:
        raise ValueError(f"horizon_days must be between 1 and {_MAX_HORIZON_DAYS}")
    distance = _finite_number("annual_distance_km", request.annual_distance_km)
    if not 0 <= distance <= _MAX_ANNUAL_DISTANCE_KM:
        raise ValueError(f"annual_distance_km must be between 0 and {_MAX_ANNUAL_DISTANCE_KM:g}")
    if isinstance(request.days_since_oil_change, bool) or not isinstance(request.days_since_oil_change, int):
        raise ValueError("days_since_oil_change must be a nonnegative integer")
    if not 0 <= request.days_since_oil_change <= 36_500:
        raise ValueError("days_since_oil_change must be between 0 and 36500")
    if not 0 <= _finite_number("km_since_oil_change", request.km_since_oil_change) <= 1_000_000:
        raise ValueError("km_since_oil_change must be between 0 and 1000000")
    if not 0 <= _finite_number("tire_tread_mm", request.tire_tread_mm) <= _MAX_TIRE_TREAD_MM:
        raise ValueError(f"tire_tread_mm must be between 0 and {_MAX_TIRE_TREAD_MM:g}")
    for name in ("brake_pad_remaining_percent", "ev_battery_health_percent", "diesel_dpf_load_percent"):
        if not 0 <= _finite_number(name, getattr(request, name)) <= 100:
            raise ValueError(f"{name} must be between 0 and 100")


def _component_units(profile_id: str) -> dict[str, str]:
    units = {"tires.front_pair": "mm", "brakes.front_pair": "%"}
    if profile_id in {"compact-petrol-v1", "luxury-diesel-v1"}:
        units["engine.oil"] = "%"
    if profile_id == "electric-suv-v1":
        units["ev.battery_pack"] = "%"
    if profile_id == "luxury-diesel-v1":
        units["diesel.dpf_filter"] = "%"
    return units


def _analysis_run_id(request: LifecycleAnalysisInput) -> str:
    canonical = json.dumps(
        {"model_version": _AUTOMATIC_MODEL_VERSION, "input": asdict(request)},
        sort_keys=True, separators=(",", ":"), allow_nan=False,
    )
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()[:24]


def _analysis_case(request: LifecycleAnalysisInput, case: tuple) -> AutomaticAnalysisCase:
    case_id, label, speed, city, rough, aggressive, ambient, load, starts = case
    conditions = {
        "average_speed_kph": speed,
        "city_share": city,
        "rough_road_share": rough,
        "aggressive_driving_share": aggressive,
        "ambient_temperature_c": ambient,
        "load_factor": load,
        "cold_starts_per_day": starts,
    }
    profile = request.vehicle_profile_id
    # The lifecycle horizon and annual-distance input share a 365-day calendar year.
    distance_per_day = request.annual_distance_km / _ANALYSIS_DAYS_PER_YEAR
    fuel_l_per_100 = 0.0
    if profile == "compact-petrol-v1":
        fuel_l_per_100 = 8.0 * (1 + 0.20 * city + 0.10 * rough + 0.20 * aggressive
                                + max(0, speed - 60) * 0.003 + max(0, 40 - speed) * 0.002
                                + 0.04 * load + 0.01 * starts)
    elif profile == "luxury-diesel-v1":
        fuel_l_per_100 = 6.5 * (1 + 0.18 * city + 0.12 * rough + 0.22 * aggressive
                                + max(0, speed - 70) * 0.002 + max(0, 35 - speed) * 0.002
                                + 0.05 * load + 0.008 * starts)

    sample_days = {0, request.horizon_days, *range(30, request.horizon_days, 30)}
    points: list[AutomaticAnalysisPoint] = []
    events: list[LifecycleEvent] = []
    oil_event_sent = False
    tire_event_sent = False
    brake_event_sent = False
    battery_event_sent = False
    dpf_load = request.diesel_dpf_load_percent
    if profile in {"compact-petrol-v1", "luxury-diesel-v1"} and (
        request.days_since_oil_change >= _OIL_INTERVAL_DAYS or request.km_since_oil_change >= _OIL_INTERVAL_KM
    ):
        events.append(LifecycleEvent(
            event_id="engine.oil.synthetic-service-due.day-0", component_id="engine.oil",
            event_type="maintenance_due", day=0, distance_km=0.0,
            explanation="Synthetic demo policy was already due at the start from the supplied service history.",
            evidence_refs=("demo-oil-service-interval-v1",),
        ))
        oil_event_sent = True

    for day in range(request.horizon_days + 1):
        distance = request.annual_distance_km * day / _ANALYSIS_DAYS_PER_YEAR
        moving_minutes = distance / speed * 60.0
        fuel = distance * fuel_l_per_100 / 100.0
        energy = 0.0
        if profile == "electric-suv-v1":
            energy_factor = max(0.5, 1 + 0.10 * rough + 0.15 * aggressive + 0.20 * load
                                + abs(ambient - 20) * 0.002 - 0.03 * city)
            energy = distance * 19.5 * energy_factor / 100.0

        tire_factor = 1 + 0.50 * rough + 0.30 * aggressive + 0.10 * load
        tire_tread = max(0.0, request.tire_tread_mm - distance * 0.00004 * tire_factor)
        brake_factor = 1 + 0.80 * city + 0.80 * aggressive + 0.03 * starts
        brake_remaining = max(0.0, request.brake_pad_remaining_percent - distance * (100 / 60_000) * brake_factor)
        components = {"tires.front_pair": round(tire_tread, 6), "brakes.front_pair": round(brake_remaining, 6)}

        oil_distance = request.km_since_oil_change + distance
        oil_age = request.days_since_oil_change + day
        if profile in {"compact-petrol-v1", "luxury-diesel-v1"}:
            oil_remaining = max(0.0, min(100.0, (1 - oil_distance / _OIL_INTERVAL_KM) * 100,
                                         (1 - oil_age / _OIL_INTERVAL_DAYS) * 100))
            components["engine.oil"] = round(oil_remaining, 6)
            if not oil_event_sent and (oil_distance >= _OIL_INTERVAL_KM or oil_age >= _OIL_INTERVAL_DAYS):
                reason = "10,000 simulated km" if oil_distance >= _OIL_INTERVAL_KM else "365 simulated days"
                events.append(LifecycleEvent(
                    event_id=f"engine.oil.synthetic-service-due.day-{day}", component_id="engine.oil",
                    event_type="maintenance_due", day=day, distance_km=round(distance, 6),
                    explanation=f"Synthetic demo policy reached its first service limit: {reason}.",
                    evidence_refs=("demo-oil-service-interval-v1",),
                ))
                oil_event_sent = True

        if not tire_event_sent and tire_tread <= _TIRE_INSPECTION_THRESHOLD_MM:
            events.append(LifecycleEvent(
                event_id=f"tires.front_pair.demo-inspection.day-{day}", component_id="tires.front_pair",
                event_type="inspection_threshold", day=day, distance_km=round(distance, 6),
                explanation="Synthetic tread estimate reached the demo inspection threshold.",
                evidence_refs=("demo-tire-wear-v1",),
            ))
            tire_event_sent = True
        if not brake_event_sent and brake_remaining <= _BRAKE_REPLACEMENT_THRESHOLD_PERCENT:
            events.append(LifecycleEvent(
                event_id=f"brakes.front_pair.demo-inspection.day-{day}", component_id="brakes.front_pair",
                event_type="inspection_threshold", day=day, distance_km=round(distance, 6),
                explanation="Synthetic brake-pad estimate reached the demo inspection threshold.",
                evidence_refs=("demo-brake-wear-v1",),
            ))
            brake_event_sent = True

        if profile == "electric-suv-v1":
            calendar_loss = day / _DAYS_PER_YEAR * 2.0
            distance_loss = distance * (0.00003 + max(0.0, ambient - 25) * 0.00002 + aggressive * 0.00001 + load * 0.000005)
            battery_health = max(0.0, request.ev_battery_health_percent - calendar_loss - distance_loss)
            components["ev.battery_pack"] = round(battery_health, 6)
            if not battery_event_sent and battery_health <= 80.0:
                events.append(LifecycleEvent(
                    event_id=f"ev.battery.demo-inspection.day-{day}", component_id="ev.battery_pack",
                    event_type="inspection_threshold", day=day, distance_km=round(distance, 6),
                    explanation="Synthetic battery-capacity estimate reached the demo inspection threshold.",
                    evidence_refs=("demo-ev-battery-degradation-v1",),
                ))
                battery_event_sent = True

        if profile == "luxury-diesel-v1":
            if day > 0:
                dpf_use_rate = 0.035 * (0.5 + 1.5 * city + 0.5 * aggressive + 0.25 * load)
                dpf_load = min(100.0, dpf_load + distance_per_day * dpf_use_rate)
            if dpf_load >= 80.0:
                events.append(LifecycleEvent(
                    event_id=f"diesel.dpf.synthetic-regeneration.day-{day}", component_id="diesel.dpf_filter",
                    event_type="synthetic_regeneration", day=day, distance_km=round(distance, 6),
                    explanation="Synthetic filter-load model reached its demo regeneration threshold and reset its modeled load.",
                    evidence_refs=("demo-dpf-regeneration-v1",),
                ))
                dpf_load = 30.0
            components["diesel.dpf_filter"] = round(dpf_load, 6)

        if day in sample_days:
            points.append(AutomaticAnalysisPoint(
                day=day,
                distance_km=round(distance, 6),
                fuel_liters_total=round(fuel, 6),
                fuel_liters_per_minute=round(fuel / moving_minutes, 9) if moving_minutes > 0 else 0.0,
                energy_kwh_total=round(energy, 6),
                components=components,
            ))

    return AutomaticAnalysisCase(case_id, label, conditions, tuple(points), tuple(events))


def simulate_automatic_analysis(request: LifecycleAnalysisInput) -> AutomaticLifecycleAnalysis:
    """Compare all defined synthetic use patterns over a shared lifecycle horizon."""
    _validate_analysis(request)
    cases = tuple(_analysis_case(request, case) for case in _AUTOMATIC_USE_CASES)
    return AutomaticLifecycleAnalysis(
        run_id=_analysis_run_id(request),
        vehicle_profile_id=request.vehicle_profile_id,
        model_version=_AUTOMATIC_MODEL_VERSION,
        provenance=PROVENANCE,
        assumption_ids=_AUTOMATIC_ASSUMPTION_IDS,
        component_units=_component_units(request.vehicle_profile_id),
        simulated_days=request.horizon_days,
        cases=cases,
        notice=("Synthetic educational simulation only. The five use patterns, wear coefficients, energy/fuel rates, and thresholds "
                "are fictional model assumptions, not OEM specifications, real vehicle predictions, diagnoses, or maintenance advice."),
    )
