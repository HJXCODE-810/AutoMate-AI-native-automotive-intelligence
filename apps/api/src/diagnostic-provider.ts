import type { SimulationSnapshot } from "@automate/simulation";
import type { LifecycleAnalysisResult } from "./lifecycle-runner.ts";

export type DiagnosticResult = { model: string; text: string };

export interface DiagnosticProvider {
  investigate(snapshot: SimulationSnapshot): Promise<DiagnosticResult>;
  investigateLifecycleAnalysis?(analysis: LifecycleAnalysisResult): Promise<DiagnosticResult>;
}
