import { catalog } from "@automate/catalog";
import { describe, expect, it } from "vitest";
import { createApi } from "./index.ts";

const api = createApi();

function runBatch(body: unknown) {
  return api(new Request("http://localhost/api/analysis-batches", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }));
}

function runRaw(body: string) {
  return api(new Request("http://localhost/api/analysis-batches", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body,
  }));
}

describe("API: automatic scenario batch analysis", () => {
  it("BATCH-01 runs every applicable catalog scenario in bounded batches without a scenario choice", async () => {
    const profileId = "compact-petrol-v1";
    const response = await runBatch({ vehicleProfileId: profileId, seed: 42 });

    expect(response.status).toBe(201);
    const result = await response.json();
    const expected = catalog.scenarios.filter((scenario) => scenario.profiles.includes(profileId));
    expect(result).toMatchObject({ vehicleProfileId: profileId, seed: 42, source: "synthetic", status: "complete" });
    expect(result.scenarioCount).toBe(expected.length);
    expect(result.batchSize).toBe(3);
    expect(result.batchCount).toBe(Math.ceil(expected.length / 3));
    expect(result.batches).toHaveLength(Math.ceil(expected.length / 3));
    expect(result.batchCount).toBe(result.batches.length);
    expect(result.scenarios.map((scenario: { scenarioId: string }) => scenario.scenarioId)).toEqual(expected.map((scenario) => scenario.id));
    const flattenedBatchIds = result.batches.flatMap((batch: { scenarioIds: string[] }) => {
      expect(batch.scenarioIds.length).toBeGreaterThan(0);
      expect(batch.scenarioIds.length).toBeLessThanOrEqual(3);
      return batch.scenarioIds;
    });
    expect(flattenedBatchIds).toEqual(expected.map((scenario) => scenario.id));
    expect(new Set(flattenedBatchIds).size).toBe(expected.length);
    for (const [index, scenario] of result.scenarios.entries()) {
      expect(scenario.points.map((point: { tick: number }) => point.tick)).toEqual(Array.from({ length: expected[index]!.durationTicks + 1 }, (_, tick) => tick));
      const supportedSignals = catalog.vehicles.find((vehicle) => vehicle.id === profileId)!.supportedSignalIds;
      for (const point of scenario.points) expect(Object.keys(point.values).sort()).toEqual([...supportedSignals].sort());
    }
    expect(result.summary.completedScenarioCount).toBe(expected.length);
    expect(result.summary.eventCount).toBe(result.scenarios.reduce((total: number, scenario: { points: { eventsAtTick: string[] }[] }) => total + scenario.points.reduce((count, point) => count + point.eventsAtTick.length, 0), 0));
    expect(result.summary.warningScenarioCount).toBe(result.scenarios.filter((scenario: { points: { activeIndicatorIds: string[] }[] }) => scenario.points.some((point) => point.activeIndicatorIds.length > 0)).length);
  });

  it("BATCH-02 runs the exact applicable scenario set for EV and diesel profiles", async () => {
    for (const profileId of ["electric-suv-v1", "luxury-diesel-v1"]) {
      const response = await runBatch({ vehicleProfileId: profileId, seed: 7 });
      const result = await response.json();
      const expectedIds = catalog.scenarios.filter((scenario) => scenario.profiles.includes(profileId)).map((scenario) => scenario.id);

      expect(response.status).toBe(201);
      expect(result.scenarios.map((scenario: { scenarioId: string }) => scenario.scenarioId)).toEqual(expectedIds);
      expect(result.scenarioCount).toBe(expectedIds.length);
      expect(expectedIds.length).toBeGreaterThan(0);
      if (profileId === "electric-suv-v1") {
        expect(result.scenarios.every((scenario: { points: { values: Record<string, unknown> }[] }) => scenario.points.every((point) => !("engine.rpm" in point.values)))).toBe(true);
        expect(expectedIds).not.toContain("engine-overheat-v1");
      }
    }
  });

  it("BATCH-03 records the EPS fault event and warning at their scheduled tick", async () => {
    const response = await runBatch({ vehicleProfileId: "compact-petrol-v1", seed: 42 });
    const result = await response.json();
    const eps = result.scenarios.find((scenario: { scenarioId: string }) => scenario.scenarioId === "eps-assist-fault-v1");

    expect(eps.points[7]).toMatchObject({ tick: 7, activeIndicatorIds: [] });
    expect(eps.points.slice(0, 8).every((point: { eventsAtTick: string[] }) => point.eventsAtTick.length === 0)).toBe(true);
    expect(eps.points[8]).toMatchObject({ tick: 8, activeIndicatorIds: ["steering.eps"], eventsAtTick: ["eps_assist_fault"] });
    expect(eps.points.slice(9).every((point: { eventsAtTick: string[] }) => point.eventsAtTick.length === 0)).toBe(true);
    expect(eps.points.slice(8).every((point: { activeIndicatorIds: string[] }) => point.activeIndicatorIds.includes("steering.eps"))).toBe(true);

    const oil = result.scenarios.find((scenario: { scenarioId: string }) => scenario.scenarioId === "low-oil-pressure-v1");
    expect(oil.points[7].values["engine.oil_pressure"]).toBeGreaterThan(80);
    expect(oil.points[7].activeIndicatorIds).not.toContain("engine.oil_pressure");
    expect(oil.points[8].values["engine.oil_pressure"]).toBe(55);
    expect(oil.points[8].activeIndicatorIds).toContain("engine.oil_pressure");

    const voltage = result.scenarios.find((scenario: { scenarioId: string }) => scenario.scenarioId === "low-12v-voltage-v1");
    expect([8, 13, 18].map((tick) => voltage.points[tick].values["electrical.system_voltage"])).toEqual([13.8, 12.4, 10.9]);
  });

  it("BATCH-04 repeats the same trace for identical profile and seed", async () => {
    const request = { vehicleProfileId: "compact-petrol-v1", seed: 42 };
    const first = await (await runBatch(request)).json();
    const second = await (await runBatch(request)).json();

    expect(first.analysisId).not.toBe(second.analysisId);
    expect(first.scenarios).toEqual(second.scenarios);
    expect(first.summary).toEqual(second.summary);
  });

  it("BATCH-04b lets seed affect readings without changing scenario coverage or scheduled events", async () => {
    const first = await (await runBatch({ vehicleProfileId: "compact-petrol-v1", seed: 42 })).json();
    const second = await (await runBatch({ vehicleProfileId: "compact-petrol-v1", seed: 43 })).json();
    const normalFirst = first.scenarios.find((scenario: { scenarioId: string }) => scenario.scenarioId === "normal-idle-v1");
    const normalSecond = second.scenarios.find((scenario: { scenarioId: string }) => scenario.scenarioId === "normal-idle-v1");
    const epsFirst = first.scenarios.find((scenario: { scenarioId: string }) => scenario.scenarioId === "eps-assist-fault-v1");
    const epsSecond = second.scenarios.find((scenario: { scenarioId: string }) => scenario.scenarioId === "eps-assist-fault-v1");

    expect(first.scenarios.map((scenario: { scenarioId: string }) => scenario.scenarioId)).toEqual(second.scenarios.map((scenario: { scenarioId: string }) => scenario.scenarioId));
    expect(normalFirst.points[0].values["engine.rpm"]).not.toBe(normalSecond.points[0].values["engine.rpm"]);
    expect(epsFirst.points.map((point: { eventsAtTick: string[] }) => point.eventsAtTick)).toEqual(epsSecond.points.map((point: { eventsAtTick: string[] }) => point.eventsAtTick));
  });

  it("BATCH-05 rejects malformed, invalid, or manually selected batch requests with structured errors", async () => {
    for (const body of [
      null,
      [],
      { seed: 42 },
      { vehicleProfileId: "unknown-profile", seed: 42 },
      { vehicleProfileId: "compact-petrol-v1", seed: -1 },
      { vehicleProfileId: "compact-petrol-v1", seed: 1.5 },
      { vehicleProfileId: "compact-petrol-v1", seed: "42" },
      { vehicleProfileId: "compact-petrol-v1", seed: 2_147_483_648 },
      { vehicleProfileId: "compact-petrol-v1", seed: 42, scenarioId: "eps-assist-fault-v1" },
      { vehicleProfileId: "compact-petrol-v1", seed: 42, scenarioIds: ["eps-assist-fault-v1"] },
    ]) {
      const response = await runBatch(body);
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({ error: { code: "INVALID_ANALYSIS" } });
    }
    const malformed = await runRaw("{");
    expect(malformed.status).toBe(400);
    expect(await malformed.json()).toMatchObject({ error: { code: "INVALID_ANALYSIS" } });
  });
});
