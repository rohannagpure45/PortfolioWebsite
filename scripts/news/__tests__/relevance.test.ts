import { describe, expect, it } from "vitest";
import { holdings } from "@/lib/portfolio";
import { aliasPattern, buildWatchlist, loadWatchlist, scoreStory, selectStories } from "../lib/relevance.mjs";
import { ROOT, nvidiaStory } from "./helpers";

const watchlist = await loadWatchlist(ROOT);

/** A story whose only text is `text`. */
function storyAbout(text: string) {
  return { ...nvidiaStory(), title: text, executiveSummary: text, keyPoints: [], entities: [], topics: [], sources: [] };
}

describe("watchlist", () => {
  it("takes its holdings from lib/portfolio.ts", () => {
    expect(Object.keys(watchlist.holdings)).toEqual(holdings.map((h) => h.symbol));
  });

  it("finds every holding by its company name alone", () => {
    for (const h of holdings) {
      const name = h.company.replace(/\s*\([^)]*\)\s*/g, " ").trim();
      expect(scoreStory(storyAbout(`News about ${name} today.`), watchlist).tickers, h.symbol).toContain(h.symbol);
    }
  });

  it("covers a newly added holding with no watchlist.json edit, and ignores names for symbols not held", () => {
    const wl = buildWatchlist(
      [{ symbol: "AMD", company: "Advanced Micro Devices", aliases: ["Lisa Su"] }],
      { aliases: { AMD: ["Lisa Su", "Radeon"], SOLD: ["Gone Corp"] }, themes: {} },
    );
    expect(wl.holdings).toEqual({ AMD: ["Advanced Micro Devices", "Lisa Su", "Radeon"] });
    expect(scoreStory(storyAbout("Advanced Micro Devices beat estimates"), wl).tickers).toEqual(["AMD"]);
    expect(scoreStory(storyAbout("Radeon sales jumped"), wl).tickers).toEqual(["AMD"]);
    expect(scoreStory(storyAbout("Gone Corp news"), wl).tickers).toEqual([]);
  });

  it("adds the extra names from watchlist.json", () => {
    expect(watchlist.holdings.NVDA).toEqual(expect.arrayContaining(["NVIDIA", "Jensen Huang"]));
    expect(watchlist.holdings.VOO[0]).toBe("S&P 500");
    expect(watchlist.holdings.MU).toContain("Micron"); // from lib/portfolio.ts aliases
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
    const picked = selectStories([storyAbout("A new chip foundry opens"), storyAbout("Gardening tips"), storyAbout("Micron beats on earnings")], watchlist);
    expect(picked.map((p) => p.story.title)).toEqual(["Micron beats on earnings", "A new chip foundry opens"]);
    expect(selectStories([storyAbout("x chip"), storyAbout("y chip")], watchlist, { limit: 1 })).toHaveLength(1);
  });
});
