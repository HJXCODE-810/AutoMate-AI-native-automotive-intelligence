import { describe, expect, it } from "vitest";
import { fileURLToPath } from "node:url";
import { classifyPythonWorkerFailure, PYTHON_RUNTIME_UNAVAILABLE_MESSAGE, validateLifecycleAnalysisResult, type LifecycleAnalysisRequest } from "./lifecycle-runner.ts";
import { PythonLifecycleRunner } from "./python-lifecycle-runner.ts";

describe("Python lifecycle worker startup diagnostics", () => {
  it("recognizes the Windows launcher message when no Python runtime is installed", () => {
    expect(classifyPythonWorkerFailure("No installed Python found!", 103)).toBe(PYTHON_RUNTIME_UNAVAILABLE_MESSAGE);
  });

  it("keeps unrelated worker failures generic", () => {
    expect(classifyPythonWorkerFailure("Traceback: private path", 1)).toBe("Lifecycle worker exited unexpectedly.");
  });

  it("runs the real worker or returns actionable guidance when this machine lacks Python", async () => {
    const runner = new PythonLifecycleRunner({
      workerDirectory: fileURLToPath(new URL("../../sim-worker", import.meta.url)),
      ...(process.env.AUTOMATE_PYTHON ? { pythonExecutable: process.env.AUTOMATE_PYTHON } : {}),
    });
    const input: LifecycleAnalysisRequest = {
      vehicleProfileId: "compact-petrol-v1", horizonDays: 365, annualDistanceKm: 36_500, kmSinceOilChange: 9_500,
    };
    try {
      const output = await runner.run(input);
      const result = validateLifecycleAnalysisResult(output, input);
      expect(result.cases[0]?.points.at(-1)?.distance_km).toBe(36_500);
      expect(result.cases[0]?.events.find((event) => event.component_id === "engine.oil")?.day).toBe(5);
    } catch (error) {
      expect(error).toBeInstanceOf(Error);
      expect((error as Error).message).toBe(PYTHON_RUNTIME_UNAVAILABLE_MESSAGE);
    }
  });
});
