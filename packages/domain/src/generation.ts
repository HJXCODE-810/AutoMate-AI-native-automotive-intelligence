import { z } from "zod";

const id = z.string().min(1).regex(/^[a-z][a-z0-9._-]*$/);

export const generationKnowledgeSchema = z.object({
  schemaVersion: z.string().regex(/^\d+\.\d+\.\d+$/),
  notice: z.string().min(1),
  sourceRefs: z.array(z.object({
    id,
    title: z.string().min(1),
    kind: z.enum(["user_supplied_reference", "public_standard"]),
    url: z.string().url().optional(),
    validatedByUser: z.boolean(),
  }).strict()).min(1),
  archetypes: z.array(z.object({
    id,
    name: z.string().min(1),
    architectureFamily: id,
    powertrain: z.enum(["ice", "battery_electric", "mixed"]),
    baseProfileId: id,
    profileRole: z.literal("fictional_demo_template"),
    sourceRefs: z.array(id),
    signals: z.array(z.object({
      signalId: id,
      category: z.enum(["physical_measurement", "derived_measurement", "ecu_status", "warning", "maintenance_estimate"]),
      applicability: z.enum(["confirmed", "optional", "unsupported", "unknown"]),
    }).strict()).min(1),
  }).strict()).min(1),
}).strict();

export type GenerationKnowledge = z.infer<typeof generationKnowledgeSchema>;
export type GenerationArchetype = GenerationKnowledge["archetypes"][number];
export type GenerationSignalReference = GenerationArchetype["signals"][number] & { executable: false };
export type GenerationArchetypeView = Omit<GenerationArchetype, "signals"> & { signals: GenerationSignalReference[] };
