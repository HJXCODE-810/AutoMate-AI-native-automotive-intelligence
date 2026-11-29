import seed from "../data/catalog-seed.json";
import { createRegistry, parseCatalog } from "./registry.ts";
import { createGenerationRegistry, generationCatalog } from "./generation-registry.ts";

export { parseCatalog, createRegistry, type Registry } from "./registry.ts";
export { createGenerationRegistry, generationCatalog } from "./generation-registry.ts";
export const catalog = parseCatalog(seed);
export const registry = createRegistry(seed);
export const generationRegistry = createGenerationRegistry(generationCatalog, catalog);
