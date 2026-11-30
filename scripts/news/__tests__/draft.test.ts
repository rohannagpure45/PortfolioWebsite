import { describe, expect, it } from "vitest";
import { parsePostFile } from "@/lib/content/postFiles.mjs";
import { buildPostFiles, draftStory, slugify } from "../lib/draft.mjs";
import type { CheckResult, Draft } from "../lib/prompts.mjs";
import { ROOT, goodDraft, nvidiaStory } from "./helpers";

const story = nvidiaStory();
const take = "Picks and shovels win the arms race.";
const cleanCheck: CheckResult = {
  claims: [{ text: "Wccftech reports NVIDIA and SK hynix are co-developing an AI SSD", location: "blog", verdict: "attributed_unverified", sourceIds: [1], note: "" }],
  opinions: [{ text: "Picks and shovels keep winning", location: "x", fromTake: true }],
};

/** Fake runner: returns queued outputs in order and records each call. */
function scripted(outputs: (Draft | CheckResult)[]) {
  const calls: { prompt: string; schema: object }[] = [];
  const run = async (opts: { prompt: string; schema: object }) => {
    calls.push(opts);
    const output = outputs.shift();
    if (!output) throw new Error("unexpected extra call");
    return { output, meta: { durationMs: 1, costUsd: 0, model: "claude-opus-5-5" } };
  };
  return { run: run as never, calls };
}

describe("draftStory", () => {
  it("refuses to draft without a take", async () => {
    await expect(draftStory({ rootDir: ROOT, story, take: "  ", run: scripted([]).run })).rejects.toThrow(/never drafts without/);
  });

  it("drafts and checks once when everything passes", async () => {
    const { run, calls } = scripted([goodDraft(), cleanCheck]);
    const res = await draftStory({ rootDir: ROOT, story, take, run });
    expect(calls).toHaveLength(2);
    expect(calls[0].prompt).toContain(take);
    expect(res.problems).toEqual([]);
    expect(res.revised).toBe(false);
    expect(res.runs.map((r) => r.step)).toEqual(["draft", "check"]);
  });

  it("sends problems back for one revision, then re-checks", async () => {
    const badCheck: CheckResult = {
      claims: [{ text: "a prototype is due by late 2026", location: "blog", verdict: "sources_disagree", sourceIds: [1], note: "" }],
      opinions: [],
    };
    const { run, calls } = scripted([goodDraft({ title: "x".repeat(95) }), badCheck, goodDraft(), cleanCheck]);
    const res = await draftStory({ rootDir: ROOT, story, take, run });
    expect(res.runs.map((r) => r.step)).toEqual(["draft", "check", "revise", "recheck"]);
    expect(calls[2].prompt).toContain("Title is 95 characters");
    expect(calls[2].prompt).toContain('"a prototype is due by late 2026" is reported inconsistently');
    expect(res.problems).toEqual([]);
    expect(res.revised).toBe(true);
    expect(res.history.map((h) => h.problems.length)).toEqual([2, 0]);
  });

  it("stops after the revision budget and reports what is left", async () => {
    const badCheck: CheckResult = { claims: [], opinions: [{ text: "Buy MU", location: "x", fromTake: false }] };
    const { run } = scripted([goodDraft(), badCheck, goodDraft(), badCheck]);
    const res = await draftStory({ rootDir: ROOT, story, take, run });
    expect(res.problems).toEqual(['X post opinion "Buy MU" is not Rohan\'s take; remove it.']);
  });
});

describe("slugify", () => {
  it("makes short kebab slugs and avoids existing ones", () => {
    expect(slugify("NVIDIA & SK hynix's “AI SSD”: 10× faster?", new Set(), "2026-11-30")).toBe("nvidia-and-sk-hynix-s-ai-ssd-10-faster");
    expect(slugify("End of SaaS", new Set(["end-of-saas"]), "2026-11-30")).toBe("end-of-saas-2026-11-30");
    expect(slugify("a ".repeat(80), new Set(), "d").length).toBeLessThanOrEqual(60);
  });
});

describe("buildPostFiles", () => {
  it("writes a valid post (tags and tickers from the watchlist match, not the model) and the X file", () => {
    const relevance = { tickers: ["NVDA"], themes: ["ai", "semis"], score: 5, hits: [] };
    const draft = goodDraft({ x: { posts: ["one", "two", "three"] } });
    const { slug, files, post } = buildPostFiles({ rootDir: ROOT, draft, relevance, date: "2026-11-30" });
    expect(slug).toBe("nvidia-s-next-bottleneck-bet-is-storage");
    expect(post).toMatchObject({ date: "2026-11-30", tags: ["ai", "semis"], tickers: ["NVDA"] });
    expect(parsePostFile(files[`content/posts/${slug}.md`], `${slug}.md`).content).toBe(draft.body);
    expect(files[`content/x/${slug}.txt`]).toBe("one\n\n---\n\ntwo\n\n---\n\nthree\n");
  });
});
