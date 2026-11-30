import path from "node:path";
import { loadOperatorOutput } from "../lib/operator.mjs";
import type { Draft } from "../lib/prompts.mjs";

export const ROOT = path.resolve(__dirname, "../../..");
export const FIXTURE = path.join(__dirname, "fixtures/operator-aggregated.json");

/** The real NVIDIA + SK hynix "AI SSD" story from Operator's 2026-01-07 run. */
export function nvidiaStory() {
  return loadOperatorOutput(FIXTURE).stories[0];
}

export const SOURCE_URL = "https://wccftech.com/after-gobbling-up-dram-nvidia-sk-hynix-plan-to-introduce-an-ai-ssd";

/** A draft that passes every deterministic check. */
export function goodDraft(overrides: Partial<Draft> = {}): Draft {
  const para =
    "Memory has become the quiet bottleneck of the inference era and the market keeps relearning that lesson every quarter as model sizes climb faster than anyone planned for.";
  const filler = Array.from({ length: 22 }, () => para).join("\n\n");
  const body = [
    `[Wccftech](${SOURCE_URL}) reports that NVIDIA and SK hynix are co-developing an "AI SSD" under the name Storage Next.`,
    "",
    "**Why storage matters now**",
    "",
    filler,
    "",
    "**Sources**",
    `- [Wccftech: AI SSD](${SOURCE_URL})`,
  ].join("\n");
  return {
    title: "NVIDIA's next bottleneck bet is storage",
    excerpt: "A reported NVIDIA and SK hynix SSD project says a lot about where inference spending goes next.",
    body,
    x: { posts: ["Everyone watches GPUs. The next fight is over where model weights live when HBM runs out. Picks and shovels keep winning."] },
    claims: [{ text: "NVIDIA and SK hynix are co-developing an AI SSD", sourceIds: [1] }],
    ...overrides,
  };
}
