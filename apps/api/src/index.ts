import { catalog as defaultCatalog, generationRegistry as defaultGenerationRegistry, registry as defaultRegistry, type Registry } from "@automate/catalog";
import { healthResponseSchema, vehicleDetailResponseSchema, vehicleListResponseSchema } from "@automate/domain";
import { advanceSimulation, createSimulationSession, getSimulationSnapshot, runAutomaticAnalysisBatch, type SimulationSession } from "@automate/simulation";
import type { Catalog } from "@automate/domain";
import { InMemorySessionRepository, type SessionRepository, type StoredSession } from "./session-repository.ts";
import type { DiagnosticProvider } from "./diagnostic-provider.ts";
import { GeminiRequestError } from "./gemini-diagnostic-provider.ts";
import { PYTHON_RUNTIME_UNAVAILABLE_MESSAGE, type LifecycleRunner, type LifecycleAnalysisRequest } from "./lifecycle-runner.ts";
import { validateLifecycleAnalysisResult } from "./lifecycle-runner.ts";

function json(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", ...headers } });
}
function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Web-standard handler; Node is confined to the local dev adapter. */
export function createApi(registry: Registry = defaultRegistry, catalog: Catalog = defaultCatalog, repository: SessionRepository = new InMemorySessionRepository(), diagnosticProvider: DiagnosticProvider | null = null, lifecycleRunner: LifecycleRunner | null = null) {
  function toStoredSession(session: SimulationSession): StoredSession {
    return { id: session.id, vehicleProfileId: session.profile.id, scenarioId: session.scenarioId, seed: session.seed, tick: session.tick,
      events: [...session.events], eventTicks: [...session.eventTicks.entries()], priorIndicators: [...session.priorIndicators.entries()], savedReport: session.savedReport, catalogVersion: registry.version };
  }
  function restoreSession(stored: StoredSession) {
    const session = createSimulationSession(catalog, stored.vehicleProfileId, stored.scenarioId, stored.seed, stored.id);
    session.tick = stored.tick;
    session.events = [...stored.events];
    session.eventTicks = new Map(stored.eventTicks);
    session.priorIndicators = new Map(stored.priorIndicators);
    session.savedReport = stored.savedReport;
    return session;
  }
  return async function fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname.replace(/^\/api(?=\/|$)/, "").replace(/\/$/, "") || "/";
    if (path === "/health" && request.method === "GET") return json(healthResponseSchema.parse({ status: "ok", service: "automate-api", catalogVersion: registry.version, simulation: "ready", durability: repository.durability }));
    if (path === "/analysis-batches" && request.method === "POST") {
      let body: unknown;
      try { body = await request.json(); }
      catch { return json({ error: { code: "INVALID_ANALYSIS", message: "Request body must be valid JSON." } }, 400); }
      if (typeof body !== "object" || body === null || Array.isArray(body)) {
        return json({ error: { code: "INVALID_ANALYSIS", message: "Provide a vehicleProfileId and seed; scenario selection is automatic." } }, 400);
      }
      const input = body as Record<string, unknown>;
      if (Object.keys(input).some((key) => key !== "vehicleProfileId" && key !== "seed")
        || typeof input.vehicleProfileId !== "string"
        || !Number.isSafeInteger(input.seed)
        || (input.seed as number) < 0
        || (input.seed as number) > 2147483647) {
        return json({ error: { code: "INVALID_ANALYSIS", message: "Provide only a supported vehicleProfileId and a nonnegative 32-bit integer seed; scenario selection is automatic." } }, 400);
      }
      try {
        const result = runAutomaticAnalysisBatch(catalog, input.vehicleProfileId, input.seed as number);
        return json({ ...result, analysisId: `analysis-${crypto.randomUUID()}` }, 201);
      } catch (error) {
        return json({ error: { code: "INVALID_ANALYSIS", message: error instanceof Error ? error.message : "Automatic analysis could not be started." } }, 400);
      }
    }
    if (path === "/lifecycle-analyses" && request.method === "POST") {
      let body: unknown;
      try { body = await request.json(); }
      catch { return json({ error: { code: "INVALID_ANALYSIS", message: "Request body must be valid JSON." } }, 400); }
      if (!record(body)) return json({ error: { code: "INVALID_ANALYSIS", message: "Provide a lifecycle analysis input object." } }, 400);
      const allowed = new Set(["vehicleProfileId", "horizonDays", "annualDistanceKm", "daysSinceOilChange", "kmSinceOilChange", "tireTreadMm", "brakePadRemainingPercent", "evBatteryHealthPercent", "dieselDpfLoadPercent"]);
      const ranges: Record<string, { min: number; max: number; integer?: boolean }> = {
        horizonDays: { min: 1, max: 3650, integer: true }, annualDistanceKm: { min: 0, max: 200_000 },
        daysSinceOilChange: { min: 0, max: 36_500, integer: true }, kmSinceOilChange: { min: 0, max: 1_000_000 },
        tireTreadMm: { min: 0, max: 12 }, brakePadRemainingPercent: { min: 0, max: 100 },
        evBatteryHealthPercent: { min: 0, max: 100 }, dieselDpfLoadPercent: { min: 0, max: 100 },
      };
      if (Object.keys(body).some((key) => !allowed.has(key)) || typeof body.vehicleProfileId !== "string"
        || !catalog.vehicles.some((vehicle) => vehicle.id === body.vehicleProfileId)) {
        return json({ error: { code: "INVALID_ANALYSIS", message: "Provide a supported fictional vehicle profile and no selected situation." } }, 400);
      }
      for (const [key, bounds] of Object.entries(ranges)) {
        const value = body[key];
        if (value === undefined && key !== "horizonDays" && key !== "annualDistanceKm") continue;
        if (typeof value !== "number" || !Number.isFinite(value) || value < bounds.min || value > bounds.max
          || (bounds.integer && !Number.isSafeInteger(value))) {
          return json({ error: { code: "INVALID_ANALYSIS", message: `The ${key} value is outside its supported range.` } }, 400);
        }
      }
      if (lifecycleRunner === null) return json({ error: { code: "LIFECYCLE_ENGINE_UNAVAILABLE", message: "The lifecycle simulation worker is not configured." } }, 503);
      const input: LifecycleAnalysisRequest = {
        vehicleProfileId: body.vehicleProfileId,
        horizonDays: body.horizonDays as number,
        annualDistanceKm: body.annualDistanceKm as number,
        ...(body.daysSinceOilChange === undefined ? {} : { daysSinceOilChange: body.daysSinceOilChange as number }),
        ...(body.kmSinceOilChange === undefined ? {} : { kmSinceOilChange: body.kmSinceOilChange as number }),
        ...(body.tireTreadMm === undefined ? {} : { tireTreadMm: body.tireTreadMm as number }),
        ...(body.brakePadRemainingPercent === undefined ? {} : { brakePadRemainingPercent: body.brakePadRemainingPercent as number }),
        ...(body.evBatteryHealthPercent === undefined ? {} : { evBatteryHealthPercent: body.evBatteryHealthPercent as number }),
        ...(body.dieselDpfLoadPercent === undefined ? {} : { dieselDpfLoadPercent: body.dieselDpfLoadPercent as number }),
      };
      let workerOutput: unknown;
      try { workerOutput = await lifecycleRunner.run(input); }
      catch (error) {
        const message = error instanceof Error && error.message === PYTHON_RUNTIME_UNAVAILABLE_MESSAGE
          ? PYTHON_RUNTIME_UNAVAILABLE_MESSAGE
          : "The lifecycle simulation could not be completed.";
        return json({ error: { code: "LIFECYCLE_ENGINE_FAILED", message } }, 503);
      }
      let lifecycle;
      try { lifecycle = validateLifecycleAnalysisResult(workerOutput, input); }
      catch { return json({ error: { code: "INVALID_LIFECYCLE_RESULT", message: "The lifecycle worker returned incomplete or invalid evidence." } }, 502); }
      let aiAnalysis: { status: "complete"; model: string; text: string } | { status: "unavailable" | "failed"; message: string };
      if (!diagnosticProvider?.investigateLifecycleAnalysis) {
        aiAnalysis = { status: "unavailable", message: "AI summary is not configured; the deterministic simulation result is complete." };
      } else {
        try {
          const summary = await diagnosticProvider.investigateLifecycleAnalysis(lifecycle);
          if (!summary.model.trim() || !summary.text.trim()) throw new Error("AI summary was empty.");
          aiAnalysis = { status: "complete", ...summary };
        } catch {
          aiAnalysis = { status: "failed", message: "AI analysis could not be completed; the deterministic simulation result is unchanged." };
        }
      }
      return json({ source: "synthetic", lifecycle, aiAnalysis, notice: "Synthetic educational analysis; not a real vehicle diagnosis or maintenance recommendation." }, 201);
    }
    if (path === "/sessions" && request.method === "POST") {
      let body: { vehicleProfileId?: unknown; scenarioId?: unknown; seed?: unknown };
      try {
        body = await request.json() as { vehicleProfileId?: unknown; scenarioId?: unknown; seed?: unknown };
      } catch {
        return json({ error: { code: "INVALID_SESSION", message: "Request body must be valid JSON." } }, 400);
      }
      if (typeof body.vehicleProfileId !== "string" || typeof body.scenarioId !== "string" || !Number.isSafeInteger(body.seed)) return json({ error: { code: "INVALID_SESSION", message: "Provide vehicleProfileId, scenarioId, and a nonnegative integer seed." } }, 400);
      let session: SimulationSession;
      try { session = createSimulationSession(catalog, body.vehicleProfileId, body.scenarioId, body.seed as number, `session-${crypto.randomUUID()}`); }
      catch (error) { return json({ error: { code: "SESSION_REJECTED", message: error instanceof Error ? error.message : "Unable to create simulation session." } }, 400); }
      const snapshot = getSimulationSnapshot(session);
      await repository.createSession(toStoredSession(session), snapshot);
      return json({ ...snapshot, durability: repository.durability }, 201);
    }
    if (path === "/reports" && request.method === "GET") {
      const reports = await repository.listReports();
      return json({ source: "synthetic", durability: repository.durability, reports: reports.map(({ reportId, snapshot }) => ({ reportId, ...snapshot })) });
    }
    const sessionMatch = /^\/sessions\/([^/]+)(?:\/(advance|report|investigate))?$/.exec(path);
    if (sessionMatch?.[1]) {
      let id: string;
      try { id = decodeURIComponent(sessionMatch[1]); } catch { return json({ error: { code: "INVALID_PATH", message: "Session ID contains invalid encoding." } }, 400); }
      const stored = await repository.getSession(id);
      if (!stored) return json({ error: { code: "SESSION_NOT_FOUND", message: "Simulation session not found." } }, 404);
      const session = restoreSession(stored.session);
      if (!sessionMatch[2] && request.method === "GET") return json({ ...stored.snapshot, durability: repository.durability });
      if (sessionMatch[2] === "investigate" && request.method === "POST") {
        if (diagnosticProvider === null) return json({ error: { code: "INVESTIGATOR_UNAVAILABLE", message: "AI investigation is not configured. Simulation and saved reports are still available." } }, 503);
        const report = stored.session.savedReport
          ? (await repository.listReports()).find((entry) => entry.sessionId === id)
          : undefined;
        if (!report) return json({ error: { code: "REPORT_NOT_SAVED", message: "Save a simulation report before requesting an AI investigation." } }, 409);
        try {
          const result = await diagnosticProvider.investigate(report.snapshot);
          return json({ source: "synthetic", provider: "gemini", sessionId: id, reportId: report.reportId, tick: report.snapshot.tick, ...result, notice: "AI-generated explanation of saved synthetic data; non-authoritative and not a real vehicle diagnosis. Deterministic simulation rules remain authoritative." });
        } catch (error) {
          if (error instanceof GeminiRequestError) console.error(`Gemini request failed with HTTP ${error.status}.`);
          else if (error instanceof Error && error.name === "TimeoutError") console.error("Gemini request timed out.");
          else if (error instanceof Error && error.message === "Gemini returned no investigation text.") console.error("Gemini response contained no model-output text.");
          else console.error("Gemini investigation failed due to a network or response error.");
          return json({ error: { code: "INVESTIGATION_FAILED", message: "AI investigation could not be completed. The saved simulation report is unchanged." } }, 502);
        }
      }
      if (sessionMatch[2] === "advance" && request.method === "POST") {
        let body: { ticks?: unknown };
        try {
          body = await request.json() as { ticks?: unknown };
        } catch { return json({ error: { code: "INVALID_ADVANCE", message: "Request body must be valid JSON." } }, 400); }
        if (!Number.isSafeInteger(body.ticks)) return json({ error: { code: "INVALID_ADVANCE", message: "ticks must be a positive integer." } }, 400);
        let snapshot;
        try { snapshot = advanceSimulation(session, body.ticks as number); }
        catch (error) { return json({ error: { code: "INVALID_ADVANCE", message: error instanceof Error ? error.message : "Advance rejected." } }, 400); }
        await repository.updateSession(toStoredSession(session), snapshot);
        return json({ ...snapshot, durability: repository.durability });
      }
      if (sessionMatch[2] === "report" && request.method === "POST") {
        const reportId = `report-${crypto.randomUUID()}`;
        session.savedReport = true;
        const snapshot = getSimulationSnapshot(session);
        await repository.saveReport(reportId, toStoredSession(session), snapshot);
        return json({ ...snapshot, reportId, savedReport: true, durability: repository.durability }, 201);
      }
    }
    if (request.method !== "GET" && (path === "/health" || path.startsWith("/catalog/"))) return json({ error: { code: "METHOD_NOT_ALLOWED", message: "Catalog endpoints accept GET only." } }, 405, { Allow: "GET" });
    if (request.method !== "GET") return json({ error: { code: "METHOD_NOT_ALLOWED", message: "This API accepts GET and simulation session POST requests." } }, 405, { Allow: "GET, POST" });
    if (path === "/catalog/vehicles") return json(vehicleListResponseSchema.parse(registry.listVehicles()));
    if (path === "/catalog/generations") return json({
      schemaVersion: defaultGenerationRegistry.version,
      notice: defaultGenerationRegistry.notice,
      sources: defaultGenerationRegistry.listSources(),
      archetypes: defaultGenerationRegistry.list(),
    });
    const match = /^\/catalog\/vehicles\/([^/]+)$/.exec(path);
    if (match?.[1]) {
      let vehicleId: string;
      try { vehicleId = decodeURIComponent(match[1]); }
      catch { return json({ error: { code: "INVALID_PATH", message: "Vehicle ID contains invalid encoding." } }, 400); }
      const vehicle = registry.getVehicle(vehicleId);
      return vehicle ? json(vehicleDetailResponseSchema.parse(vehicle))
        : json({ error: { code: "VEHICLE_NOT_FOUND", message: "Fictional vehicle profile not found." } }, 404);
    }
    return json({ error: { code: "NOT_FOUND", message: "Endpoint not found." } }, 404);
  };
}

export const handleRequest = createApi();
export default { fetch: handleRequest };
