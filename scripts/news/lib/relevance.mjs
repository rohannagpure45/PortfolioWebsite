// Score Operator stories against the user's holdings and themes
// (content/news/watchlist.json) and pick the ones worth a digest slot.

import fs from "node:fs";
import path from "node:path";

export const WATCHLIST_FILE = "content/news/watchlist.json";

/**
 * @typedef {{holdings: Record<string, string[]>, themes: Record<string, string[]>}} Watchlist
 * @typedef {{tickers: string[], themes: string[], score: number, hits: string[]}} Relevance
 */

/** @param {string} [rootDir] @returns {Watchlist} */
export function loadWatchlist(rootDir = process.cwd()) {
  const raw = JSON.parse(fs.readFileSync(path.join(rootDir, WATCHLIST_FILE), "utf8"));
  return { holdings: raw.holdings, themes: raw.themes };
}

/** @param {string} s */
function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Whole-word matcher. Aliases with an uppercase letter are case-sensitive
 * ("Meta", "AI"); all-lowercase keywords match any case ("chip").
 * @param {string} alias
 */
export function aliasPattern(alias) {
  const flags = /[A-Z]/.test(alias) ? "u" : "iu";
  return new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(alias)}(?![\\p{L}\\p{N}])`, flags);
}

/** @param {import("./operator.mjs").Story} story */
export function storyText(story) {
  return [
    story.title,
    story.executiveSummary,
    ...story.keyPoints,
    ...story.entities.map((e) => e.text),
    ...story.topics,
    ...story.sources.map((s) => s.title ?? ""),
  ].join("\n");
}

/**
 * @param {import("./operator.mjs").Story} story
 * @param {Watchlist} watchlist
 * @returns {Relevance}
 */
export function scoreStory(story, watchlist) {
  const text = storyText(story);
  const hits = [];
  const tickers = [];
  for (const [ticker, aliases] of Object.entries(watchlist.holdings)) {
    const hit = [ticker, ...aliases].find((a) => aliasPattern(a).test(text));
    if (hit) {
      tickers.push(ticker);
      hits.push(hit);
    }
  }
  const themes = [];
  for (const [theme, keywords] of Object.entries(watchlist.themes)) {
    const hit = keywords.find((k) => aliasPattern(k).test(text));
    if (hit) {
      themes.push(theme);
      hits.push(hit);
    }
  }
  // A held name matters more than a theme keyword.
  return { tickers, themes, score: tickers.length * 3 + themes.length, hits };
}

/**
 * Relevant stories, best first.
 * @param {import("./operator.mjs").Story[]} stories
 * @param {Watchlist} watchlist
 * @param {{limit?: number}} [opts]
 */
export function selectStories(stories, watchlist, { limit = 6 } = {}) {
  return stories
    .map((story, index) => ({ story, index, relevance: scoreStory(story, watchlist) }))
    .filter((s) => s.relevance.score > 0)
    .sort((a, b) => b.relevance.score - a.relevance.score || a.index - b.index)
    .slice(0, limit)
    .map(({ story, relevance }) => ({ story, relevance }));
}
