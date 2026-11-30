import { describe, expect, it } from "vitest";
import { articleText, checkDraft, claimProblems, longestSharedRun, wordCount, xLength } from "../lib/checks.mjs";
import { SOURCE_URL, goodDraft, nvidiaStory } from "./helpers";

const story = nvidiaStory();

describe("xLength (X's weighted count)", () => {
  it("counts Latin text by character", () => {
    expect(xLength("hello world")).toBe(11);
    expect(xLength("café — “quotes”")).toBe(15);
  });

  it("counts CJK and emoji double and every URL as 23", () => {
    expect(xLength("日本")).toBe(4);
    expect(xLength("🚀")).toBe(2);
    expect(xLength(`read ${SOURCE_URL}`)).toBe(5 + 23);
  });
});

describe("articleText / wordCount", () => {
  it("excludes the Sources list and markdown syntax", () => {
    const body = "Two **bold** words and [a link](https://x.com/a).\n\n**Sources**\n- [X](https://x.com/a)";
    expect(articleText(body)).not.toContain("Sources");
    expect(wordCount(articleText(body))).toBe(6); // "Two bold words and a link."
  });
});

describe("longestSharedRun", () => {
  it("finds the longest shared word sequence, ignoring case and punctuation", () => {
    expect(longestSharedRun("The next fight is over storage, clearly.", "Clearly the NEXT fight is over memory")).toBe("the next fight is over");
    expect(longestSharedRun("abc", "xyz")).toBe("");
  });

  it("ignores wording that comes from the take", () => {
    const take = "Picks and shovels win the arms race.";
    const x = "That's data infrastructure. I think picks and shovels win the arms race, with more upside.";
    const blog = "My view is that picks and shovels win the arms race. Compute matters.";
    expect(longestSharedRun(x, blog)).toBe("picks and shovels win the arms race");
    expect(longestSharedRun(x, blog, take)).toBe("");
    // Wording outside the take still counts.
    expect(longestSharedRun(`${x} memory is the quiet bottleneck of inference`, `${blog} memory is the quiet bottleneck of inference`, take)).toBe(
      "memory is the quiet bottleneck of inference",
    );
  });
});

describe("checkDraft", () => {
  it("lets the X post and blog both quote the take", () => {
    const take = "Picks and shovels win the arms race.";
    const draft = goodDraft({ x: { posts: ["Storage for model weights is infrastructure. Picks and shovels win the arms race."] } });
    draft.body = draft.body.replace("**Why storage", `My view: picks and shovels win the arms race.\n\n**Why storage`);
    expect(checkDraft(draft, story).blocking.join("\n")).toMatch(/reuses the blog's wording/);
    expect(checkDraft(draft, story, take).blocking).toEqual([]);
  });

  it("passes a clean draft", () => {
    const res = checkDraft(goodDraft(), story);
    expect(res.blocking).toEqual([]);
    expect(res.stats.words).toBeGreaterThanOrEqual(600);
    expect(res.warnings[0]).toMatch(/could not independently verify/);
  });

  it.each([
    ["too short", { body: `[Wccftech](${SOURCE_URL}) says so.\n\n**Sources**\n- [W](${SOURCE_URL})` }, /words; it must be 600-1000/],
    ["no Sources list", { body: goodDraft().body.replace("**Sources**", "Sources") }, /must end with a \*\*Sources\*\* list/],
    ["foreign link", { body: goodDraft().body.replace("**Why storage", "See [CNBC](https://cnbc.com/x).\n\n**Why storage") }, /cnbc\.com\/x, which is not one of the story's sources/],
    ["heading syntax", { body: goodDraft().body.replace("**Why storage matters now**", "## Why storage") }, /Unsupported markdown/],
    ["decimal paragraph", { body: goodDraft().body.replace("**Why storage matters now**", "3.5 million drives") }, /would render as a list item/],
    ["long title", { title: "x".repeat(91) }, /Title is 91 characters/],
    ["long X post", { x: { posts: ["y ".repeat(141)] } }, /282 characters by X's count/],
    ["link in X", { x: { posts: [`Storage is the story ${SOURCE_URL}`] } }, /contains a link/],
    ["hashtag", { x: { posts: ["Storage is the story #AI"] } }, /hashtag/],
    ["two-post thread", { x: { posts: ["one", "two"] } }, /use 1, or a thread of 3-5/],
    [
      "X reuses blog wording",
      { x: { posts: ["Memory has become the quiet bottleneck of the inference era, says me."] } },
      /reuses the blog's wording \("memory has become the quiet bottleneck of the inference era/,
    ],
  ])("blocks %s", (_name, overrides, message) => {
    const res = checkDraft(goodDraft(overrides as never), story);
    expect(res.blocking.join("\n")).toMatch(message);
  });
});

describe("claimProblems", () => {
  it("turns blocking verdicts and off-take opinions into revision instructions", () => {
    const problems = claimProblems({
      claims: [
        { text: "a", location: "blog", verdict: "supported", sourceIds: [1], note: "" },
        { text: "b", location: "blog", verdict: "attributed_unverified", sourceIds: [1], note: "" },
        { text: "prototype by late 2026", location: "blog", verdict: "sources_disagree", sourceIds: [1], note: "fact-check says end of 2025" },
        { text: "stock will double", location: "x", verdict: "unsupported", sourceIds: [], note: "" },
      ],
      opinions: [
        { text: "picks and shovels win", location: "blog", fromTake: true },
        { text: "buy MU now", location: "x", fromTake: false },
      ],
    });
    expect(problems).toEqual([
      'Blog claim "prototype by late 2026" is reported inconsistently by the sources; don\'t state it as fact. (fact-check says end of 2025)',
      'X post claim "stock will double" is not in the sources; drop it.',
      'X post opinion "buy MU now" is not Rohan\'s take; remove it.',
    ]);
  });
});
