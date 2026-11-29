import { describe, expect, it } from "vitest";
import type { CapabilityResult } from "@automate/domain";
import { visibleCapabilities } from "./capability-view.ts";

const capability = (signalId: string, availability: CapabilityResult["availability"]) => ({
  vehicleProfileId: "compact-petrol-v1",
  signalId,
  availability,
  reason: "test fixture",
  definition: { id: signalId, subsystemId: "vehicle.motion", valueType: "number", unit: "km/h", validRange: [0, 200], nominalRange: [0, 100], updatePeriodMs: 1000 },
  readingStatus: availability === "supported" ? "not_started" : "unavailable",
  value: null,
}) as CapabilityResult;

describe("profile-scoped capability view", () => {
  it("shows all configured signals while hiding unsupported and unknown vehicle features", () => {
    const capabilities = [
      capability("vehicle.speed", "supported"),
      capability("engine.rpm", "supported"),
      capability("ev.pack_voltage", "unsupported"),
      capability("adas.lidar_status", "unknown"),
    ];
    expect(visibleCapabilities(capabilities).map((entry) => entry.signalId)).toEqual(["vehicle.speed", "engine.rpm"]);
  });
});
