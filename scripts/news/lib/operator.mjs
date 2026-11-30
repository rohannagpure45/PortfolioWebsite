// Load stories from Operator News Curation output
// (~/Documents/unboundedscaling/operatorNewsCuration, src/models/schemas.py).
//
// Accepted shapes:
//   - AggregatedResultSet  {results: AggregatedResult[]}   (deliverables/aggregated_results_*.json)
//   - JobStatus            {job_id, results: ProcessedResult[]}
//   - ProcessedResult[]                                     (batch_results*.json, results.json)
//   - a single ProcessedResult
//
// Only fields that state what a source reported are kept: the executive
// summary, key points, quotes (footnotes), entities and the fact-check report.
// Operator's `implications` and slide "contrarian"/"elephant" fields are its
// own LLM opinions, so they are dropped: the user's take is the only opinion
// a draft may carry.

import crypto from "node:crypto";
import fs from "node:fs";

/**
 * @typedef {{id: number, url: string, title: string, site: string, author: string | null, published: string | null, type: string}} Source
 * @typedef {{claim: string, rating: string, source: string, url: string | null, explanation: string | null}} CheckedClaim
 * @typedef {{
 *   id: string,
 *   title: string,
 *   sources: Source[],
 *   executiveSummary: string,
 *   keyPoints: string[],
 *   quotes: {text: string, context: string}[],
 *   entities: {text: string, type: string}[],
 *   topics: string[],
 *   factCheck: {analyzed: number, verified: CheckedClaim[], unverified: string[], credibility: {score: number | null, source: string} | null},
 * }} Story
 */

/** @param {unknown} value */
function isoDate(value) {
  if (typeof value !== "string" || value.length < 10) return null;
  const d = value.slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : null;
}

/** @param {string} url */
function hostname(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

/** @param {unknown} list */
function strings(list) {
  return Array.isArray(list) ? list.filter((s) => typeof s === "string" && s.trim()).map((s) => s.trim()) : [];
}

/** @param {any} fc */
function normalizeFactCheck(fc) {
  return {
    analyzed: Number(fc?.claims_analyzed ?? 0),
    verified: (Array.isArray(fc?.verified_claims) ? fc.verified_claims : []).map((c) => ({
      claim: String(c.claim ?? ""),
      rating: String(c.rating ?? "unverified"),
      source: String(c.source ?? ""),
      url: c.source_url ?? c.url ?? null,
      explanation: c.explanation ?? null,
    })),
    unverified: strings(fc?.unverified_claims),
    credibility: fc?.publisher_credibility
      ? { score: fc.publisher_credibility.score ?? null, source: String(fc.publisher_credibility.source ?? "") }
      : null,
  };
}

/**
 * @param {any} summary
 * @param {any[]} rawSources
 * @param {string | null | undefined} title
 * @param {any} factCheck
 * @returns {Story}
 */
function buildStory(summary, rawSources, title, factCheck) {
  const sources = rawSources.map((s, i) => ({
    id: i + 1,
    url: String(s.url),
    title: s.title ?? null,
    site: s.site_name || hostname(String(s.url)),
    author: s.author ?? null,
    published: isoDate(s.published_date),
    type: s.source_type ?? "unknown",
  }));
  const executiveSummary = String(summary.executive_summary ?? "").trim();
  const usableTitle =
    title && title !== "Untitled" ? title.trim() : executiveSummary.split(/(?<=[.!?])\s/)[0].slice(0, 120);
  return {
    id: crypto.createHash("sha1").update(sources.map((s) => s.url).join("|")).digest("hex").slice(0, 10),
    title: usableTitle,
    sources,
    executiveSummary,
    keyPoints: strings(summary.key_points),
    quotes: (Array.isArray(summary.footnotes) ? summary.footnotes : [])
      .filter((f) => f?.source_text)
      .map((f) => ({ text: String(f.source_text), context: String(f.context ?? "") })),
    entities: (Array.isArray(summary.entities) ? summary.entities : [])
      .filter((e) => e?.text)
      .map((e) => ({ text: String(e.text), type: String(e.type ?? "") })),
    topics: strings(summary.topics),
    factCheck: normalizeFactCheck(factCheck),
  };
}

/**
 * @param {any} r
 * @returns {{story?: Story, skip?: string}}
 */
function fromProcessed(r) {
  if (r.status && r.status !== "completed") return { skip: `status ${r.status}${r.error ? `: ${r.error}` : ""}` };
  if (!r.summary?.executive_summary) return { skip: "no summary" };
  const meta = r.content ?? {};
  const source = {
    url: r.url,
    title: meta.title,
    site_name: meta.site_name,
    author: meta.author,
    published_date: meta.published_date,
    source_type: r.source_type,
  };
  return { story: buildStory(r.summary, [source], meta.title, r.fact_check) };
}

/**
 * @param {any} r
 * @returns {{story?: Story, skip?: string}}
 */
function fromAggregated(r) {
  if (r.status && r.status !== "completed") return { skip: `status ${r.status}` };
  if (!r.summary?.executive_summary) return { skip: "no summary" };
  if (!Array.isArray(r.sources) || r.sources.length === 0) return { skip: "no sources" };
  return { story: buildStory(r.summary, r.sources, r.title, r.fact_check) };
}

/**
 * Normalize parsed Operator JSON into stories.
 * @param {unknown} json
 * @returns {{stories: Story[], skipped: {title: string, reason: string}[]}}
 */
export function normalizeOperatorOutput(json) {
  /** @type {any[]} */
  let items;
  if (Array.isArray(json)) items = json;
  else if (json && typeof json === "object" && Array.isArray(/** @type {any} */ (json).results)) items = /** @type {any} */ (json).results;
  else if (json && typeof json === "object" && "url" in json) items = [json];
  else throw new Error("Unrecognized Operator output: expected results[], a list of results, or one result");

  /** @type {Story[]} */
  const stories = [];
  const skipped = [];
  const seen = new Set();
  for (const item of items) {
    const { story, skip } = Array.isArray(item?.sources) ? fromAggregated(item) : fromProcessed(item);
    if (!story) {
      skipped.push({ title: item?.title ?? item?.content?.title ?? item?.url ?? "?", reason: skip ?? "unknown" });
      continue;
    }
    if (seen.has(story.id)) continue;
    seen.add(story.id);
    stories.push(story);
  }
  return { stories, skipped };
}

/** @param {string} filePath */
export function loadOperatorOutput(filePath) {
  return normalizeOperatorOutput(JSON.parse(fs.readFileSync(filePath, "utf8")));
}
