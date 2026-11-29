import type { CapabilityResult } from "@automate/domain";

/** The default vehicle view lists configured signals only; unsupported equipment stays out of its sensor list. */
export function visibleCapabilities(capabilities: readonly CapabilityResult[], view: "supported" | "unavailable" = "supported"): CapabilityResult[] {
  return capabilities.filter((capability) => view === "unavailable"
    ? capability.availability !== "supported"
    : capability.availability === "supported");
}
