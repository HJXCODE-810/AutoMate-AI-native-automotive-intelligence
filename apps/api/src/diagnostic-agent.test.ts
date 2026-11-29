import { describe, expect, it, vi } from "vitest";
import type { SimulationSnapshot } from "@automate/simulation";
import { createApi } from "./index.ts";
import { GeminiDiagnosticProvider } from "./gemini-diagnostic-provider.ts";
import { InMemorySessionRepository } from "./session-repository.ts";

function request(api: ReturnType<typeof createApi>, path: string, method = "GET", body?: unknown) {
  const init: RequestInit = { method };
  if (body !== undefined) {
    init.headers = { "Content-Type": "application/json" };
    init.body = JSON.stringify(body);
  }
  return api(new Request(`http://localhost/api${path}`, init));
}

async function savedPetrolSession(api: ReturnType<typeof createApi>) {
  const created = await request(api, "/sessions", "POST", {
    vehicleProfileId: "compact-petrol-v1", scenarioId: "eps-assist-fault-v1", seed: 42,
  });
  const initial = await created.json() as SimulationSnapshot;
  await request(api, `/sessions/${initial.id}/advance`, "POST", { ticks: 10 });
  await request(api, `/sessions/${initial.id}/report`, "POST", {});
  expect((await (await request(api, "/reports")).json() as { reports: unknown[] }).reports).toHaveLength(1);
  return initial.id;
}

describe("API: optional synthetic-evidence investigator", () => {
  it("API-AI-01 returns unavailable when Gemini is not configured without disabling reports", async () => {
    const api = createApi(undefined, undefined, undefined, null);
    const id = await savedPetrolSession(api);
    const investigation = await request(api, `/sessions/${id}/investigate`, "POST");
    expect(investigation.status).toBe(503);
    expect(await investigation.json()).toMatchObject({ error: { code: "INVESTIGATOR_UNAVAILABLE" } });
    const history = await request(api, "/reports");
    expect(history.status).toBe(200);
    expect((await history.json() as { reports: unknown[] }).reports).toHaveLength(1);
  });

  it("API-AI-02 requires a saved report, sends its stored snapshot, and does not mutate it", async () => {
    const repository = new InMemorySessionRepository();
    const investigate = vi.fn(async (_snapshot: SimulationSnapshot) => ({ model: "gemini-3.5-flash-lite", text: "Synthetic EPS event at tick 8 is consistent with the active simulated EPS rule." }));
    const api = createApi(undefined, undefined, repository, { investigate });
    const createResponse = await request(api, "/sessions", "POST", {
      vehicleProfileId: "compact-petrol-v1", scenarioId: "eps-assist-fault-v1", seed: 42,
    });
    const created = await createResponse.json() as SimulationSnapshot;
    const unsaved = await request(api, `/sessions/${created.id}/investigate`, "POST");
    expect(unsaved.status).toBe(409);
    expect(investigate).not.toHaveBeenCalled();

    await request(api, `/sessions/${created.id}/advance`, "POST", { ticks: 10 });
    const savedResponse = await request(api, `/sessions/${created.id}/report`, "POST", {});
    const saved = await savedResponse.json() as Record<string, unknown>;
    await request(api, `/sessions/${created.id}/advance`, "POST", { ticks: 1 });
    const before = await (await request(api, `/sessions/${created.id}`)).json();
    const reportsBefore = await (await request(api, "/reports")).json();
    const response = await request(api, `/sessions/${created.id}/investigate`, "POST", { fabricatedTelemetry: { "steering.eps": false } });
    const after = await (await request(api, `/sessions/${created.id}`)).json();
    const reportsAfter = await (await request(api, "/reports")).json();

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      source: "synthetic", provider: "gemini", sessionId: created.id, reportId: saved.reportId, tick: 10, model: "gemini-3.5-flash-lite",
      text: expect.stringContaining("Synthetic EPS event"),
    });
    expect(investigate).toHaveBeenCalledTimes(1);
    const persistedSnapshot = Object.fromEntries(Object.entries(saved).filter(([key]) => key !== "reportId" && key !== "durability"));
    expect(investigate.mock.calls[0]?.[0]).toEqual(persistedSnapshot);
    expect((investigate.mock.calls[0]?.[0] as SimulationSnapshot).tick).toBe(10);
    expect(after).toEqual(before);
    expect(reportsAfter).toEqual(reportsBefore);
  });

  it("API-AI-03 hides provider failure details from the API response", async () => {
    const api = createApi(undefined, undefined, undefined, {
      investigate: async () => { throw new Error("upstream error containing a-secret-token"); },
    });
    const id = await savedPetrolSession(api);
    const response = await request(api, `/sessions/${id}/investigate`, "POST");
    expect(response.status).toBe(502);
    const body = await response.text();
    expect(JSON.parse(body)).toEqual({ error: { code: "INVESTIGATION_FAILED", message: "AI investigation could not be completed. The saved simulation report is unchanged." } });
    expect(body).not.toContain("upstream error");
    expect(body).not.toContain("a-secret-token");
  });

  it("API-AI-06 logs only the Gemini HTTP status and preserves the generic API response", async () => {
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const upstreamSecret = "test-only-upstream-detail";
      const provider = new GeminiDiagnosticProvider("test-only-api-key", {
        fetchImpl: async () => new Response(JSON.stringify({ error: { message: upstreamSecret } }), { status: 401 }),
      });
      const api = createApi(undefined, undefined, undefined, provider);
      const id = await savedPetrolSession(api);
      const response = await request(api, `/sessions/${id}/investigate`, "POST");
      const body = await response.text();

      expect(response.status).toBe(502);
      expect(JSON.parse(body)).toEqual({ error: { code: "INVESTIGATION_FAILED", message: "AI investigation could not be completed. The saved simulation report is unchanged." } });
      expect(errorLog.mock.calls).toEqual([["Gemini request failed with HTTP 401."]]);
      expect(body).not.toContain(upstreamSecret);
      expect(errorLog.mock.calls.flat().join(" ")).not.toContain(upstreamSecret);
    } finally {
      errorLog.mockRestore();
    }
  });
});

describe("Gemini Interactions REST adapter", () => {
  const snapshot: SimulationSnapshot = {
    id: "session-fixture", vehicleProfileId: "compact-petrol-v1", scenarioId: "eps-assist-fault-v1",
    seed: 42, tick: 10, tickDurationMs: 1000, values: { "engine.rpm": 900 }, events: ["eps_assist_fault"],
    indicators: [{ id: "steering.eps", severity: "warning", ruleId: "warn-eps-assist-event-v1", status: "active", explanation: "Simulated EPS assist event." }],
    savedReport: true, source: "synthetic", notice: "Fictional simulation data.",
  };

  it("API-AI-04 sends synthetic evidence with a server-side API key and extracts model text", async () => {
    const secret = "test-only-key";
    const fetchImpl = vi.fn(async (_input: string | URL | Request, _init?: RequestInit) => Response.json({
      status: "completed", steps: [{ type: "model_output", content: [{ type: "text", text: "The synthetic EPS event is active." }] }],
    }));
    const provider = new GeminiDiagnosticProvider(secret, { fetchImpl });

    const result = await provider.investigate(snapshot);

    expect(result).toEqual({ model: "gemini-3.5-flash-lite", text: "The synthetic EPS event is active." });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0] ?? [];
    expect(url).toBe("https://generativelanguage.googleapis.com/v1beta/interactions");
    expect(new Headers(init?.headers).get("x-goog-api-key")).toBe(secret);
    expect(new Headers(init?.headers).get("Api-Revision")).toBe("2026-05-20");
    const body = JSON.parse(String(init?.body)) as { model: string; store: boolean; input: string };
    expect(body).toMatchObject({ model: "gemini-3.5-flash-lite", store: false });
    expect(body.input).toContain("session-fixture");
    expect(body.input).toContain("eps_assist_fault");
    expect(body.input).toContain("Fictional simulation data.");
  });

  it("API-AI-05 rejects a completed interaction with no model-output text", async () => {
    const provider = new GeminiDiagnosticProvider("test-only-key", {
      fetchImpl: async () => Response.json({ status: "completed", steps: [{ type: "thought", content: [] }] }),
    });
    await expect(provider.investigate(snapshot)).rejects.toThrow("Gemini returned no investigation text");
  });
});
