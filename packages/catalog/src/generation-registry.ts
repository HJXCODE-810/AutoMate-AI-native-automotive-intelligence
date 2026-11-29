import { generationKnowledgeSchema, type Catalog, type GenerationArchetypeView } from "@automate/domain";
import seed from "../data/generation-knowledge.json";

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

/** Reference-only generation knowledge. It cannot define simulation values or warning rules. */
export function createGenerationRegistry(input: unknown, catalog: Catalog) {
  const knowledge = generationKnowledgeSchema.parse(input);
  const sourceIds = new Set(knowledge.sourceRefs.map((source) => source.id));
  const profileIds = new Set(catalog.vehicles.map((profile) => profile.id));
  const signalIds = new Set(catalog.signals.map((signal) => signal.id));
  const archetypeIds = new Set<string>();

  for (const archetype of knowledge.archetypes) {
    check(!archetypeIds.has(archetype.id), `Duplicate archetype ID ${archetype.id}`);
    archetypeIds.add(archetype.id);
    check(profileIds.has(archetype.baseProfileId), `Unknown profile ${archetype.baseProfileId}`);
    check(archetype.sourceRefs.length > 0, `Archetype ${archetype.id} requires at least one source reference`);
    for (const sourceId of archetype.sourceRefs) check(sourceIds.has(sourceId), `Unknown source reference ${sourceId}`);
    const assignedSignals = new Set<string>();
    for (const signal of archetype.signals) {
      check(signalIds.has(signal.signalId), `Unknown signal ${signal.signalId} on ${archetype.id}`);
      check(!assignedSignals.has(signal.signalId), `Duplicate signal ${signal.signalId} on ${archetype.id}`);
      assignedSignals.add(signal.signalId);
    }
  }

  const toView = (archetype: typeof knowledge.archetypes[number]): GenerationArchetypeView => ({
    ...structuredClone(archetype),
    signals: archetype.signals.map((signal) => ({ ...signal, executable: false as const })),
  });

  return {
    version: knowledge.schemaVersion,
    notice: knowledge.notice,
    list(): GenerationArchetypeView[] {
      return knowledge.archetypes.map(toView);
    },
    get(id: string): GenerationArchetypeView | undefined {
      const archetype = knowledge.archetypes.find((item) => item.id === id);
      return archetype ? toView(archetype) : undefined;
    },
    listSources() {
      return structuredClone(knowledge.sourceRefs);
    },
  };
}

export const generationCatalog = generationKnowledgeSchema.parse(seed);
