import { spawn } from "node:child_process";
import { classifyPythonWorkerFailure, PYTHON_RUNTIME_UNAVAILABLE_MESSAGE, type LifecycleAnalysisRequest, type LifecycleRunner } from "./lifecycle-runner.ts";

const maxOutputBytes = 4 * 1024 * 1024;
const timeoutMs = 60_000;

/** Node-only adapter. The pure API handler receives this boundary by injection. */
export class PythonLifecycleRunner implements LifecycleRunner {
  constructor(private readonly options: { pythonExecutable?: string; workerDirectory: string; timeoutMs?: number }) {}

  run(input: LifecycleAnalysisRequest): Promise<unknown> {
    const executable = this.options.pythonExecutable ?? (process.platform === "win32" ? "py" : "python3");
    const args = process.platform === "win32" && executable === "py"
      ? ["-3", "-m", "automate_sim.worker"]
      : ["-m", "automate_sim.worker"];
    const payload = {
      vehicle_profile_id: input.vehicleProfileId,
      horizon_days: input.horizonDays,
      annual_distance_km: input.annualDistanceKm,
      days_since_oil_change: input.daysSinceOilChange ?? 0,
      km_since_oil_change: input.kmSinceOilChange ?? 0,
      tire_tread_mm: input.tireTreadMm ?? 7,
      brake_pad_remaining_percent: input.brakePadRemainingPercent ?? 100,
      ev_battery_health_percent: input.evBatteryHealthPercent ?? 100,
      diesel_dpf_load_percent: input.dieselDpfLoadPercent ?? 0,
    };

    return new Promise((resolve, reject) => {
      const child = spawn(executable, args, { cwd: this.options.workerDirectory, stdio: ["pipe", "pipe", "pipe"] });
      const chunks: Buffer[] = [];
      const errorChunks: Buffer[] = [];
      let outputBytes = 0;
      let errorBytes = 0;
      let settled = false;
      const finishError = (message: string) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        child.kill();
        reject(new Error(message));
      };
      const timer = setTimeout(() => finishError("Lifecycle worker timed out."), this.options.timeoutMs ?? timeoutMs);
      child.stdout.on("data", (chunk: Buffer | string) => {
        const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        outputBytes += buffer.length;
        if (outputBytes > maxOutputBytes) {
          finishError("Lifecycle worker output exceeded the size limit.");
          return;
        }
        chunks.push(buffer);
      });
      child.stderr.on("data", (chunk: Buffer | string) => {
        if (errorBytes >= 8192) return;
        const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        const bounded = buffer.subarray(0, 8192 - errorBytes);
        errorBytes += bounded.length;
        errorChunks.push(bounded);
      });
      child.on("error", (error: NodeJS.ErrnoException) => finishError(error.code === "ENOENT"
        ? PYTHON_RUNTIME_UNAVAILABLE_MESSAGE
        : "Lifecycle worker could not be started."));
      child.on("close", (code) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (code !== 0) {
          reject(new Error(classifyPythonWorkerFailure(Buffer.concat(errorChunks).toString("utf8"), code)));
          return;
        }
        try { resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown); }
        catch { reject(new Error("Lifecycle worker returned malformed JSON.")); }
      });
      child.stdin.on("error", () => finishError("Lifecycle worker input failed."));
      child.stdin.end(JSON.stringify(payload));
    });
  }
}
