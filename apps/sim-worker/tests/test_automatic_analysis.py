"""Review-first contract for automated multi-condition lifecycle analysis."""

import math
import unittest

from automate_sim import LifecycleAnalysisInput, simulate_automatic_analysis


def request(**overrides: object) -> LifecycleAnalysisInput:
    values: dict[str, object] = {
        "vehicle_profile_id": "compact-petrol-v1",
        "horizon_days": 730,
        "annual_distance_km": 12_000.0,
        "days_since_oil_change": 0,
        "km_since_oil_change": 0.0,
        "tire_tread_mm": 7.0,
        "brake_pad_remaining_percent": 100.0,
        "ev_battery_health_percent": 100.0,
        "diesel_dpf_load_percent": 0.0,
    }
    values.update(overrides)
    return LifecycleAnalysisInput(**values)  # type: ignore[arg-type]


class AutomaticLifecycleAnalysisTests(unittest.TestCase):
    def test_automatically_runs_all_registered_use_cases_without_situation_input(self) -> None:
        result = simulate_automatic_analysis(request())

        self.assertEqual(
            [case.case_id for case in result.cases],
            ["mixed-use", "urban-stop-start", "highway", "rough-road", "aggressive-use"],
        )
        self.assertEqual(result.provenance, "synthetic")
        self.assertEqual(result.simulated_days, 730)

    def test_each_use_case_retains_monthly_trend_and_exact_horizon(self) -> None:
        result = simulate_automatic_analysis(request(horizon_days=400))

        for case in result.cases:
            with self.subTest(case=case.case_id):
                self.assertEqual([point.day for point in case.points], [*range(0, 391, 30), 400])
                self.assertEqual(case.points[-1].day, 400)
                self.assertTrue(case.points[0].components)
                self.assertLessEqual(case.points[0].distance_km, case.points[-1].distance_km)
                self.assertEqual(case.points[0].components["tires.front_pair"], 7.0)
                self.assertEqual(case.conditions["average_speed_kph"] > 0, True)

    def test_use_cases_combine_conditions_and_change_relevant_trends(self) -> None:
        result = simulate_automatic_analysis(request())
        cases = {case.case_id: case for case in result.cases}
        base = cases["mixed-use"].points[-1]

        self.assertGreater(cases["urban-stop-start"].points[-1].fuel_liters_total, base.fuel_liters_total)
        self.assertLess(cases["urban-stop-start"].points[-1].components["brakes.front_pair"], base.components["brakes.front_pair"])
        self.assertLess(cases["rough-road"].points[-1].components["tires.front_pair"], base.components["tires.front_pair"])
        self.assertGreater(cases["highway"].points[-1].fuel_liters_per_minute, 0)
        self.assertLess(cases["aggressive-use"].points[-1].components["brakes.front_pair"], base.components["brakes.front_pair"])

    def test_powertrain_specific_components_are_applicable_only(self) -> None:
        petrol = simulate_automatic_analysis(request(vehicle_profile_id="compact-petrol-v1"))
        ev = simulate_automatic_analysis(request(vehicle_profile_id="electric-suv-v1"))
        diesel = simulate_automatic_analysis(request(vehicle_profile_id="luxury-diesel-v1"))

        petrol_components = set(petrol.cases[0].points[-1].components)
        ev_components = set(ev.cases[0].points[-1].components)
        diesel_components = set(diesel.cases[0].points[-1].components)
        self.assertIn("engine.oil", petrol_components)
        self.assertNotIn("ev.battery_pack", petrol_components)
        self.assertIn("ev.battery_pack", ev_components)
        self.assertNotIn("engine.oil", ev_components)
        self.assertIn("diesel.dpf_filter", diesel_components)
        self.assertNotIn("ev.battery_pack", diesel_components)

    def test_ev_heat_use_accelerates_only_synthetic_battery_degradation(self) -> None:
        result = simulate_automatic_analysis(request(vehicle_profile_id="electric-suv-v1"))
        cases = {case.case_id: case for case in result.cases}
        baseline = cases["mixed-use"].points[-1].components["ev.battery_pack"]
        hot_aggressive = cases["aggressive-use"].points[-1].components["ev.battery_pack"]

        self.assertGreater(baseline, hot_aggressive)
        self.assertGreaterEqual(hot_aggressive, 0)
        self.assertLessEqual(baseline, 100)
        self.assertEqual(result.component_units["ev.battery_pack"], "%")

    def test_diesel_filter_regeneration_event_is_one_time_and_evidence_linked(self) -> None:
        result = simulate_automatic_analysis(request(
            vehicle_profile_id="luxury-diesel-v1", horizon_days=365,
            diesel_dpf_load_percent=79,
        ))
        highway = next(case for case in result.cases if case.case_id == "highway")
        regen = [event for event in highway.events if event.component_id == "diesel.dpf_filter"]

        self.assertGreaterEqual(len(regen), 1)
        self.assertEqual(regen[0].event_type, "synthetic_regeneration")
        self.assertGreater(regen[0].day, 0)
        before = next(point for point in highway.points if point.day < regen[0].day)
        after = next(point for point in highway.points if point.day > regen[0].day)
        self.assertLess(after.components["diesel.dpf_filter"], before.components["diesel.dpf_filter"])
        self.assertTrue(set(regen[0].evidence_refs).issubset(result.assumption_ids))

    def test_dpf_does_not_regenerate_without_use_or_threshold_crossing(self) -> None:
        result = simulate_automatic_analysis(request(
            vehicle_profile_id="luxury-diesel-v1", horizon_days=365, annual_distance_km=0,
            diesel_dpf_load_percent=20,
        ))

        for case in result.cases:
            self.assertFalse(any(event.event_type == "synthetic_regeneration" for event in case.events))

    def test_events_reference_model_assumptions_and_stay_within_horizon(self) -> None:
        result = simulate_automatic_analysis(request(horizon_days=365, annual_distance_km=36_525))

        assumption_ids = set(result.assumption_ids)
        for case in result.cases:
            for event in case.events:
                with self.subTest(case=case.case_id, event=event.event_id):
                    self.assertGreaterEqual(event.day, 0)
                    self.assertLessEqual(event.day, result.simulated_days)
                    self.assertGreaterEqual(event.distance_km, 0)
                    self.assertTrue(event.evidence_refs)
                    self.assertTrue(set(event.evidence_refs).issubset(assumption_ids))

    def test_each_event_uses_its_component_policy_reference_for_every_powertrain(self) -> None:
        expected_ref = {
            "tires.front_pair": "demo-tire-wear-v1",
            "brakes.front_pair": "demo-brake-wear-v1",
            "engine.oil": "demo-oil-service-interval-v1",
            "ev.battery_pack": "demo-ev-battery-degradation-v1",
            "diesel.dpf_filter": "demo-dpf-regeneration-v1",
        }
        for profile in ("compact-petrol-v1", "electric-suv-v1", "luxury-diesel-v1"):
            result = simulate_automatic_analysis(request(
                vehicle_profile_id=profile, horizon_days=365, annual_distance_km=36_525,
                tire_tread_mm=2.001, brake_pad_remaining_percent=20.001,
                ev_battery_health_percent=20.001, diesel_dpf_load_percent=79,
            ))
            for case in result.cases:
                for event in case.events:
                    self.assertIn(expected_ref[event.component_id], event.evidence_refs)

    def test_identical_request_replays_identically_and_changed_request_changes_run_id(self) -> None:
        first = simulate_automatic_analysis(request())
        replay = simulate_automatic_analysis(request())
        changed = simulate_automatic_analysis(request(annual_distance_km=15_000))

        self.assertEqual(first, replay)
        self.assertNotEqual(first.run_id, changed.run_id)

    def test_unknown_profile_and_out_of_bounds_inputs_reject(self) -> None:
        invalid = (
            {"vehicle_profile_id": "unmapped-v1"},
            {"horizon_days": 0},
            {"horizon_days": 3651},
            {"horizon_days": 1.5},
            {"horizon_days": True},
            {"annual_distance_km": -1},
            {"annual_distance_km": 200_001},
            {"annual_distance_km": float("inf")},
            {"days_since_oil_change": -1},
            {"days_since_oil_change": 1.5},
            {"km_since_oil_change": -1},
            {"km_since_oil_change": 1_000_001},
            {"tire_tread_mm": 13},
            {"tire_tread_mm": -0.1},
            {"brake_pad_remaining_percent": -1},
            {"brake_pad_remaining_percent": 100.1},
            {"ev_battery_health_percent": 101},
            {"ev_battery_health_percent": -0.1},
            {"diesel_dpf_load_percent": float("nan")},
            {"diesel_dpf_load_percent": 100.1},
        )
        for values in invalid:
            with self.subTest(values=values):
                with self.assertRaises(ValueError):
                    simulate_automatic_analysis(request(**values))

    def test_zero_distance_has_no_fuel_or_distance_wear_but_calendar_due_events_remain(self) -> None:
        result = simulate_automatic_analysis(request(horizon_days=365, annual_distance_km=0))

        for case in result.cases:
            self.assertEqual(case.points[-1].fuel_liters_total, 0)
            self.assertEqual(case.points[-1].fuel_liters_per_minute, 0)
            self.assertEqual(case.points[-1].distance_km, 0)
            self.assertEqual(case.points[-1].components["tires.front_pair"], case.points[0].components["tires.front_pair"])
            self.assertEqual(case.points[-1].components["brakes.front_pair"], case.points[0].components["brakes.front_pair"])
        petrol_events = result.cases[0].events
        self.assertTrue(any(event.component_id == "engine.oil" and event.event_type == "maintenance_due" for event in petrol_events))

    def test_tire_and_brake_threshold_events_have_exact_first_crossing_days(self) -> None:
        result = simulate_automatic_analysis(request(
            horizon_days=3, annual_distance_km=36_525,
            tire_tread_mm=2.001, brake_pad_remaining_percent=20.001,
        ))
        mixed = result.cases[0]
        tire = [event for event in mixed.events if event.component_id == "tires.front_pair"]
        brakes = [event for event in mixed.events if event.component_id == "brakes.front_pair"]

        self.assertEqual(len(tire), 1)
        self.assertEqual(len(brakes), 1)
        self.assertEqual(tire[0].day, 1)
        self.assertEqual(brakes[0].day, 1)
        self.assertEqual(result.component_units["tires.front_pair"], "mm")
        self.assertEqual(result.component_units["brakes.front_pair"], "%")

    def test_oil_due_at_start_and_exact_distance_boundary_are_one_time_events(self) -> None:
        at_start = simulate_automatic_analysis(request(horizon_days=30, days_since_oil_change=365))
        at_distance = simulate_automatic_analysis(request(horizon_days=365, annual_distance_km=36_525))
        start_events = [event for event in at_start.cases[0].events if event.component_id == "engine.oil"]
        crossing_events = [event for event in at_distance.cases[0].events if event.component_id == "engine.oil"]

        self.assertEqual([event.day for event in start_events], [0])
        self.assertEqual([event.day for event in crossing_events], [100])

    def test_annual_distance_and_oil_service_distance_follow_a_365_day_run(self) -> None:
        result = simulate_automatic_analysis(request(
            horizon_days=365, annual_distance_km=36_500, km_since_oil_change=9_500,
        ))
        for case in result.cases:
            self.assertEqual(case.points[-1].distance_km, 36_500)
            oil_events = [event for event in case.events if event.component_id == "engine.oil"]
            self.assertEqual([event.day for event in oil_events], [5])

    def test_all_numeric_trends_are_finite_and_component_bounds_are_respected(self) -> None:
        for profile in ("compact-petrol-v1", "electric-suv-v1", "luxury-diesel-v1"):
            result = simulate_automatic_analysis(request(vehicle_profile_id=profile, horizon_days=3650, annual_distance_km=200_000))
            for case in result.cases:
                for point in case.points:
                    self.assertTrue(math.isfinite(point.distance_km))
                    self.assertTrue(math.isfinite(point.fuel_liters_total))
                    self.assertGreaterEqual(point.fuel_liters_total, 0)
                    self.assertTrue(math.isfinite(point.fuel_liters_per_minute))
                    for component_id, value in point.components.items():
                        self.assertTrue(math.isfinite(value))
                        if component_id == "tires.front_pair":
                            self.assertGreaterEqual(value, 0)
                            self.assertLessEqual(value, 12)
                        else:
                            self.assertGreaterEqual(value, 0)
                            self.assertLessEqual(value, 100)

    def test_component_applicability_holds_for_every_case_point_and_event(self) -> None:
        expected = {
            "compact-petrol-v1": {"tires.front_pair", "brakes.front_pair", "engine.oil"},
            "electric-suv-v1": {"tires.front_pair", "brakes.front_pair", "ev.battery_pack"},
            "luxury-diesel-v1": {"tires.front_pair", "brakes.front_pair", "engine.oil", "diesel.dpf_filter"},
        }
        for profile, applicable in expected.items():
            result = simulate_automatic_analysis(request(vehicle_profile_id=profile))
            self.assertEqual(set(result.component_units), applicable)
            for case in result.cases:
                for point in case.points:
                    self.assertEqual(set(point.components), applicable)
                for event in case.events:
                    self.assertIn(event.component_id, applicable)

    def test_ev_has_energy_not_fuel_and_calendar_degradation_without_standby_energy(self) -> None:
        used = simulate_automatic_analysis(request(vehicle_profile_id="electric-suv-v1", annual_distance_km=12_000))
        parked = simulate_automatic_analysis(request(vehicle_profile_id="electric-suv-v1", annual_distance_km=0))
        mixed = used.cases[0]
        parked_mixed = parked.cases[0]
        self.assertEqual(mixed.points[-1].fuel_liters_total, 0)
        self.assertGreater(mixed.points[-1].energy_kwh_total, 0)
        self.assertEqual(parked_mixed.points[-1].energy_kwh_total, 0)
        self.assertLess(parked_mixed.points[-1].components["ev.battery_pack"], parked_mixed.points[0].components["ev.battery_pack"])
        self.assertFalse(any(event.component_id == "engine.oil" for result in (used, parked) for case in result.cases for event in case.events))


if __name__ == "__main__":
    unittest.main()
