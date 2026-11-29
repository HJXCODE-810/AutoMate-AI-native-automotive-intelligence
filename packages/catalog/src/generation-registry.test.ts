import { describe, expect, it } from "vitest";
import { catalog } from "./index.ts";
import { generationCatalog, createGenerationRegistry } from "./generation-registry.ts";

describe("generation knowledge registry", () => {
  const registry = createGenerationRegistry(generationCatalog, catalog);

  it("keeps the compact reference set linked to known fictional profiles and signals", () => {
    const listed = registry.list();
    expect(listed).toHaveLength(4);
    expect(listed.every((item) => catalog.vehicles.some((vehicle) => vehicle.id === item.baseProfileId))).toBe(true);
    for (const archetype of listed) {
      for (const signal of archetype.signals) {
        expect(catalog.signals.some((definition) => definition.id === signal.signalId)).toBe(true);
      }
    }
  });

  it("preserves uncertainty and keeps researched definitions non-executable", () => {
    const detail = registry.get("ev-400v-domain-v1");
    expect(detail).toBeDefined();
    expect(registry.list().some((archetype) => archetype.signals.some((signal) => signal.applicability === "optional"))).toBe(true);
    expect(detail?.signals.some((signal) => signal.applicability === "unknown")).toBe(true);
    expect(registry.list().every((archetype) => archetype.signals.every((signal) => signal.executable === false))).toBe(true);
    expect(detail?.sourceRefs.length).toBeGreaterThan(0);
  });

  it("rejects dangling signal references and missing provenance", () => {
    const invalid = {
      ...generationCatalog,
      archetypes: generationCatalog.archetypes.map((item, index) => index === 0
        ? { ...item, signals: [{ ...item.signals[0]!, signalId: "invented.sensor" }, ...item.signals.slice(1)] }
        : item),
    };
    expect(() => createGenerationRegistry(invalid, catalog)).toThrow(/Unknown signal/);

    const unknownProfile = {
      ...generationCatalog,
      archetypes: generationCatalog.archetypes.map((item, index) => index === 0 ? { ...item, baseProfileId: "unknown-profile" } : item),
    };
    expect(() => createGenerationRegistry(unknownProfile, catalog)).toThrow(/Unknown profile/);

    const missingSource = {
      ...generationCatalog,
      archetypes: generationCatalog.archetypes.map((item, index) => index === 0 ? { ...item, sourceRefs: [] } : item),
    };
    expect(() => createGenerationRegistry(missingSource, catalog)).toThrow(/at least one source reference/);

    const executableReference = {
      ...generationCatalog,
      archetypes: generationCatalog.archetypes.map((item, index) => index === 0
        ? { ...item, signals: [{ ...item.signals[0]!, executable: true }, ...item.signals.slice(1)] }
        : item),
    };
    expect(() => createGenerationRegistry(executableReference, catalog)).toThrow();
  });
});
