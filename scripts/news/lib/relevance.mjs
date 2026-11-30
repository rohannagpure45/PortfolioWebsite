// Score Operator stories against the user's holdings and themes and pick the
// ones worth a digest slot.
//
// Holdings come straight from lib/portfolio.ts (the list the /portfolio page
// shows), each matched by its symbol, company name and `aliases`, so adding
// or selling a position needs no edit here. content/news/watchlist.json only
// adds extra names for a holding ("Jensen Huang" for NVDA) and the theme
// keywords.

import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

export const WATCHLIST_FILE = "content/news/watchlist.json";
export const PORTFOLIO_FILE = "lib/portfolio.ts";

/**
 * @typedef {{holdings: Record<string, string[]>, themes: Record<string, string[]>}} Watchlist
 * @typedef {{tickers: string[], themes: string[], score: number, hits: string[]}} Relevance
 * @typedef {{symbol: string, company: string, aliases?: string[]}} HoldingName
 */

/**
 * Combine the portfolio's holdings with the extra names and themes from
 * watchlist.json. Extra names for symbols that aren't held are ignored.
 * @param {HoldingName[]} holdings
 * @param {{aliases?: Record<string, string[]>, themes: Record<string, string[]>}} config
 * @returns {Watchlist}
 */
export function buildWatchlist(holdings, config) {
  /** @type {Record<string, string[]>} */
  const names = {};
  for (const { symbol, company, aliases = [] } of holdings) {
    // "S&P 500 (Vanguard ETF)" -> "S&P 500"
    const plain = company.replace(/\s*\([^)]*\)\s*/g, " ").trim();
    names[symbol] = [...new Set([plain, ...aliases, ...(config.aliases?.[symbol] ?? [])].filter(Boolean))];
  }
  return { holdings: names, themes: config.themes };
}

/**
 * Holdings from lib/portfolio.ts. Node runs the TypeScript file directly
 * (type stripping, Node 22.18+); the file only has a type-only import.
 * @param {string} rootDir
 * @returns {Promise<HoldingName[]>}
 */
export async function loadHoldings(rootDir) {
  const file = path.join(rootDir, PORTFOLIO_FILE);
  let mod;
  try {
    mod = await import(pathToFileURL(file).href);
  } catch (err) {
    throw new Error(
      `Couldn't load ${PORTFOLIO_FILE} (needs Node 22.18+ to run TypeScript directly; you have ${process.version}): ${err instanceof Error ? err.message : err}`,
    );
  }
  if (!Array.isArray(mod.holdings)) throw new Error(`${PORTFOLIO_FILE} no longer exports a holdings array`);
  return mod.holdings.map((/** @type {HoldingName} */ h) => ({
    symbol: h.symbol,
    company: h.company,
    aliases: Array.isArray(h.aliases) ? h.aliases : [],
  }));
}

/** @param {string} [rootDir] @returns {Promise<Watchlist>} */
export async function loadWatchlist(rootDir = process.cwd()) {
  const config = JSON.parse(fs.readFileSync(path.join(rootDir, WATCHLIST_FILE), "utf8"));
  return buildWatchlist(await loadHoldings(rootDir), config);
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
