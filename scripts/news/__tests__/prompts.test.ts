import { describe, expect, it } from "vitest";
import { CHECK_SCHEMA, DRAFT_SCHEMA, buildCheckPrompt, buildDraftPrompt, buildRevisionPrompt, buildSourcePack, loadVoice } from "../lib/prompts.mjs";
import { ROOT, SOURCE_URL, goodDraft, nvidiaStory } from "./helpers";

const story = nvidiaStory();
const take = "Picks and shovels win the arms race.";
const voice = loadVoice(ROOT);

describe("buildSourcePack", () => {
  const pack = buildSourcePack(story);

  it("numbers sources with their URLs", () => {
    expect(pack).toContain("[1] Wccftech,");
    expect(pack).toContain(SOURCE_URL);
  });

  it("marks every unverified claim for attribution", () => {
    for (const c of story.factCheck.unverified) expect(pack).toContain(`NOT INDEPENDENTLY VERIFIED (single source; attribute it): "${c}"`);
  });

  it("includes the reported facts but none of Operator's opinions", () => {
    expect(pack).toContain("100 million IOPS");
    expect(pack).not.toMatch(/Democratization|Massive efficiency gains/);
  });
});

describe("buildDraftPrompt", () => {
  const prompt = buildDraftPrompt({ story, take, voice });

  it("carries the take verbatim and the voice samples", () => {
    expect(prompt).toContain(`<take>\n${take}\n</take>`);
    expect(voice.samples.map((s) => s.slug)).toEqual(["end-of-saas", "capital-flows-ai-infrastructure-foundation", "playoffs-break-parlay-math"]);
    for (const s of voice.samples) expect(prompt).toContain(s.content.slice(0, 80));
  });

  it("states the fact, opinion, format and X rules", () => {
    expect(prompt).toMatch(/Use only facts in <source_pack>/);
    expect(prompt).toMatch(/The only opinion is Rohan's take/);
    expect(prompt).toMatch(/Every sentence in the blog and the X post must be one of/);
    expect(prompt).toMatch(/No aphorisms or general lessons/);
    expect(prompt).toMatch(/600-1000 words/);
    expect(prompt).toMatch(/do not reuse the blog's sentences/);
    expect(prompt).toMatch(/No links, hashtags, emojis/);
  });

  it("puts the long inputs before the instructions", () => {
    expect(prompt.indexOf("<source_pack>")).toBeLessThan(prompt.indexOf("Write a blog post"));
  });
});

describe("revision and check prompts", () => {
  it("revision lists the problems and the previous draft", () => {
    const p = buildRevisionPrompt({ story, take, voice, previous: goodDraft(), problems: ["Drop the date claim."] });
    expect(p).toContain("<previous_draft>");
    expect(p).toContain("- Drop the date claim.");
    expect(p).toContain("Do not add new commentary to fill the gap.");
  });

  it("check prompt shows the draft and every verdict", () => {
    const p = buildCheckPrompt({ story, take, draft: goodDraft() });
    expect(p).toContain("<draft_x>\n[post 1] Everyone watches GPUs.");
    for (const v of CHECK_SCHEMA.properties.claims.items.properties.verdict.enum) expect(p).toContain(`"${v}"`);
  });

  it("schemas are closed objects", () => {
    expect(DRAFT_SCHEMA.additionalProperties).toBe(false);
    expect(CHECK_SCHEMA.required).toEqual(["claims", "opinions"]);
  });
});
