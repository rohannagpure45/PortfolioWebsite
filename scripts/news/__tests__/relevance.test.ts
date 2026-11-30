import { describe, expect, it } from "vitest";
import { holdings } from "@/lib/portfolio";
import { aliasPattern, loadWatchlist, scoreStory, selectStories } from "../lib/relevance.mjs";
import { ROOT, nvidiaStory } from "./helpers";

const watchlist = loadWatchlist(ROOT);

describe("watchlist", () => {
  it("covers every holding on the portfolio page", () => {
    const missing = holdings.map((h) => h.symbol).filter((s) => !(s in watchlist.holdings));
    expect(missing, `add these to content/news/watchlist.json: ${missing.join(", ")}`).toEqual([]);
  });

  it("covers the four themes", () => {
    expect(Object.keys(watchlist.themes).sort()).toEqual(["ai", "fintech", "markets", "semis"]);
  });
});

describe("aliasPattern", () => {
  it("matches whole words only", () => {
    expect(aliasPattern("Meta").test("Meta said")).toBe(true);
    expect(aliasPattern("Meta").test("metadata and Metaverse")).toBe(false);
    expect(aliasPattern("AI").test("an AI model")).toBe(true);
    expect(aliasPattern("AI").test("said Kai")).toBe(false);
  });

  it("is case-sensitive only when the alias has capitals", () => {
    expect(aliasPattern("Apple").test("an apple a day")).toBe(false);
    expect(aliasPattern("chip").test("Chip shortage")).toBe(true);
  });

  it("escapes regex characters", () => {
    expect(aliasPattern("S&P 500").test("the S&P 500 fell")).toBe(true);
    expect(aliasPattern("Nasdaq-100").test("Nasdaq-100 rose")).toBe(true);
  });
});

describe("scoreStory / selectStories", () => {
  it("tags the NVIDIA + SK hynix story with the holding and themes", () => {
    const r = scoreStory(nvidiaStory(), watchlist);
    expect(r.tickers).toEqual(["NVDA"]);
    expect(r.themes).toEqual(expect.arrayContaining(["ai", "semis"]));
    expect(r.score).toBe(3 + r.themes.length);
  });

  it("ranks holdings above themes and drops irrelevant stories", () => {
    const base = nvidiaStory();
    const make = (title: string) => ({ ...base, title, executiveSummary: title, keyPoints: [], entities: [], topics: [], sources: [] });
    const picked = selectStories([make("A new chip foundry opens"), make("Gardening tips"), make("Micron beats on earnings")], watchlist);
    expect(picked.map((p) => p.story.title)).toEqual(["Micron beats on earnings", "A new chip foundry opens"]);
    expect(selectStories([make("x chip"), make("y chip")], watchlist, { limit: 1 })).toHaveLength(1);
  });
});
