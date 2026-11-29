"""Review-first contract tests for the first synthetic lifecycle simulation slice."""

import unittest
import math

from automate_sim import LifecycleInput, simulate_lifecycle


def typical_run(**overrides: object) -> LifecycleInput:
    values: dict[str, object] = {
        "vehicle_profile_id": "compact-petrol-v1",
        "horizon_days": 365,
        "annual_distance_km": 12_000.0,
        "average_speed_kph": 42.0,
        "city_share": 0.45,
        "rough_road_share": 0.15,
        "aggressive_driving_share": 0.10,
    }
    values.update(overrides)
    return LifecycleInput(**values)  # type: ignore[arg-type]


class LifecycleSimulationTests(unittest.TestCase):
    def test_replay_is_deterministic_for_identical_inputs(self) -> None:
        request = typical_run()

        first = simulate_lifecycle(request)
        second = simulate_lifecycle(request)

        self.assertEqual(first, second)
        self.assertEqual(first.provenance, "synthetic")
        self.assertEqual(first.model_version, "synthetic-lifecycle-v0.1")

    def test_outputs_monthly_trend_points_and_exact_final_horizon(self) -> None:
        result = simulate_lifecycle(typical_run(horizon_days=400))

        self.assertEqual([point.day for point in result.points], [*range(0, 391, 30), 400])
        self.assertAlmostEqual(result.points[-1].distance_km, 12_000 * 400 / 365.25, places=2)

    def test_calendar_based_oil_service_can_be_due_with_zero_distance(self) -> None:
        result = simulate_lifecycle(typical_run(horizon_days=365, annual_distance_km=0))

        oil_events = [event for event in result.events if event.component_id == "engine.oil"]
        self.assertEqual(len(oil_events), 1)
        self.assertEqual(oil_events[0].event_type, "maintenance_due")
        self.assertEqual(oil_events[0].day, 365)
        self.assertEqual(result.points[-1].distance_km, 0)
        self.assertEqual(result.points[-1].fuel_liters_total, 0)
        self.assertEqual(result.points[-1].fuel_liters_per_minute, 0)
        self.assertEqual(result.points[-1].tire_tread_mm, result.points[0].tire_tread_mm)
        self.assertEqual(result.points[-1].brake_pad_remaining_percent, result.points[0].brake_pad_remaining_percent)

    def test_distance_interval_triggers_on_the_exact_crossing_day(self) -> None:
        result = simulate_lifecycle(typical_run(horizon_days=365, annual_distance_km=36_525))

        oil_events = [event for event in result.events if event.component_id == "engine.oil"]
        self.assertEqual(len(oil_events), 1)
        self.assertEqual(oil_events[0].day, 100)
        self.assertEqual(oil_events[0].distance_km, 10_000)

    def test_no_oil_event_just_before_distance_or_calendar_boundary(self) -> None:
        distance_result = simulate_lifecycle(typical_run(horizon_days=99, annual_distance_km=36_525))
        calendar_result = simulate_lifecycle(typical_run(horizon_days=364, annual_distance_km=0))

        self.assertFalse(any(event.component_id == "engine.oil" for event in distance_result.events))
        self.assertFalse(any(event.component_id == "engine.oil" for event in calendar_result.events))

    def test_oil_event_occurs_when_maintenance_history_is_exactly_at_boundary(self) -> None:
        for history in (
            {"days_since_oil_change": 365},
            {"km_since_oil_change": 10_000},
        ):
            with self.subTest(history=history):
                result = simulate_lifecycle(typical_run(horizon_days=1, **history))
                oil_events = [event for event in result.events if event.component_id == "engine.oil"]
                self.assertEqual(len(oil_events), 1)
                self.assertEqual(oil_events[0].day, 0)

    def test_city_use_increases_fuel_and_brake_wear(self) -> None:
        baseline = simulate_lifecycle(typical_run(city_share=0))
        city = simulate_lifecycle(typical_run(city_share=1))

        self.assertGreater(city.points[-1].fuel_liters_total, baseline.points[-1].fuel_liters_total)
        self.assertLess(city.points[-1].brake_pad_remaining_percent, baseline.points[-1].brake_pad_remaining_percent)

    def test_rough_roads_increase_fuel_and_tire_wear(self) -> None:
        baseline = simulate_lifecycle(typical_run(rough_road_share=0))
        rough = simulate_lifecycle(typical_run(rough_road_share=1))

        self.assertGreater(rough.points[-1].fuel_liters_total, baseline.points[-1].fuel_liters_total)
        self.assertLess(rough.points[-1].tire_tread_mm, baseline.points[-1].tire_tread_mm)

    def test_aggressive_use_increases_fuel_and_brake_wear(self) -> None:
        baseline = simulate_lifecycle(typical_run(aggressive_driving_share=0))
        aggressive = simulate_lifecycle(typical_run(aggressive_driving_share=1))

        self.assertGreater(aggressive.points[-1].fuel_liters_total, baseline.points[-1].fuel_liters_total)
        self.assertLess(aggressive.points[-1].brake_pad_remaining_percent, baseline.points[-1].brake_pad_remaining_percent)

    def test_tire_and_brake_events_fire_once_on_threshold_crossing(self) -> None:
        tire = simulate_lifecycle(typical_run(
            horizon_days=3, annual_distance_km=36_525, tire_tread_mm=2.001,
        ))
        brakes = simulate_lifecycle(typical_run(
            horizon_days=3, annual_distance_km=21_915, brake_pad_remaining_percent=20.001,
        ))

        tire_events = [event for event in tire.events if event.component_id == "tires.front_pair"]
        brake_events = [event for event in brakes.events if event.component_id == "brakes.front_pair"]
        self.assertGreater(tire.points[0].tire_tread_mm, 2.0)
        self.assertLessEqual(tire.points[-1].tire_tread_mm, 2.0)
        self.assertGreater(brakes.points[0].brake_pad_remaining_percent, 20.0)
        self.assertLessEqual(brakes.points[-1].brake_pad_remaining_percent, 20.0)
        self.assertEqual([(event.day, event.event_type, event.distance_km) for event in tire_events], [(1, "inspection_threshold", 100.0)])
        self.assertEqual([(event.day, event.event_type, event.distance_km) for event in brake_events], [(1, "inspection_threshold", 60.0)])

    def test_fuel_rate_uses_liters_per_minute_units(self) -> None:
        result = simulate_lifecycle(typical_run(horizon_days=30))
        final = result.points[-1]
        moving_minutes = final.distance_km / 42.0 * 60

        self.assertAlmostEqual(final.fuel_liters_per_minute, final.fuel_liters_total / moving_minutes, places=6)

    def test_existing_maintenance_history_can_make_service_due_at_start(self) -> None:
        result = simulate_lifecycle(typical_run(days_since_oil_change=366, km_since_oil_change=0))

        oil_events = [event for event in result.events if event.component_id == "engine.oil"]
        self.assertEqual(len(oil_events), 1)
        self.assertEqual(oil_events[0].day, 0)

    def test_unknown_vehicle_profile_is_rejected(self) -> None:
        with self.assertRaises(ValueError):
            simulate_lifecycle(typical_run(vehicle_profile_id="unmapped-profile-v1"))

    def test_invalid_horizon_or_usage_values_are_rejected(self) -> None:
        invalid_inputs = (
            {"horizon_days": 0},
            {"horizon_days": 3651},
            {"horizon_days": 1.5},
            {"horizon_days": True},
            {"annual_distance_km": -1},
            {"annual_distance_km": float("inf")},
            {"annual_distance_km": 200_001},
            {"average_speed_kph": 0},
            {"average_speed_kph": 201},
            {"average_speed_kph": float("nan")},
            {"city_share": -0.01},
            {"city_share": 1.01},
            {"rough_road_share": -0.01},
            {"rough_road_share": 1.01},
            {"aggressive_driving_share": -0.01},
            {"aggressive_driving_share": 1.01},
            {"city_share": float("inf")},
            {"rough_road_share": float("nan")},
            {"aggressive_driving_share": float("nan")},
            {"days_since_oil_change": -1},
            {"days_since_oil_change": float("inf")},
            {"km_since_oil_change": -1},
            {"km_since_oil_change": float("nan")},
            {"tire_tread_mm": -0.1},
            {"tire_tread_mm": float("inf")},
            {"brake_pad_remaining_percent": 100.1},
            {"brake_pad_remaining_percent": float("nan")},
        )
        for values in invalid_inputs:
            with self.subTest(values=values):
                with self.assertRaises(ValueError):
                    simulate_lifecycle(typical_run(**values))

    def test_maximum_horizon_and_usage_stay_finite_and_bounded(self) -> None:
        result = simulate_lifecycle(typical_run(horizon_days=3650, annual_distance_km=200_000))

        self.assertEqual(result.points[-1].day, 3650)
        self.assertLessEqual(len(result.points), 124)
        for point in result.points:
            for value in (
                point.distance_km,
                point.fuel_liters_total,
                point.fuel_liters_per_minute,
                point.tire_tread_mm,
                point.brake_pad_remaining_percent,
            ):
                self.assertTrue(math.isfinite(value))
            self.assertGreaterEqual(point.distance_km, 0)
            self.assertGreaterEqual(point.fuel_liters_total, 0)
            self.assertGreaterEqual(point.fuel_liters_per_minute, 0)
            self.assertGreaterEqual(point.tire_tread_mm, 0)
            self.assertLessEqual(point.tire_tread_mm, result.points[0].tire_tread_mm)
            self.assertGreaterEqual(point.brake_pad_remaining_percent, 0)
            self.assertLessEqual(point.brake_pad_remaining_percent, 100)
        for event in result.events:
            self.assertTrue(math.isfinite(event.distance_km))


if __name__ == "__main__":
    unittest.main()
