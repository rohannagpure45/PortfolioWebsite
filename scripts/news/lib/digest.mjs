// The daily digest: a numbered list of relevant stories the user replies to
// with "<number>: <take>". Digest state (stories, takes) is kept locally in
// .news/digests/<date>.json, which is gitignored.

import fs from "node:fs";
import path from "node:path";

export const STATE_DIR = ".news";
export const DIGEST_HEADER = "News digest";

/**
 * @typedef {{n: number, story: import("./operator.mjs").Story, relevance: import("./relevance.mjs").Relevance}} DigestItem
 * @typedef {{date: string, createdAt: string, operatorFile: string | null, sentAt: string | null, sentTo: string | null, items: DigestItem[], takes: Record<string, {take: string, at: string, via: string}>}} DigestState
 */

/** Local calendar date, YYYY-MM-DD. @param {Date} [d] */
export function localDate(d = new Date()) {
  const p = (/** @type {number} */ n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** @param {string} text @param {number} max */
function clip(text, max) {
  const t = text.replace(/\s+/g, " ").trim();
  return t.length <= max ? t : `${t.slice(0, max - 1).replace(/\s+\S*$/, "")}…`;
}

/**
 * Plain-text digest for iMessage. Story lines start with "[n]" so they can
 * never be mistaken for a "n: take" reply.
 * @param {string} date
 * @param {DigestItem[]} items
 */
export function formatDigest(date, items) {
  const day = new Date(`${date}T12:00:00`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
  if (items.length === 0) return `${DIGEST_HEADER} · ${day}\nNothing matched your holdings or themes today.`;
  const lines = [
    `${DIGEST_HEADER} · ${day}`,
    `Reply "<number>: <your take>" for stories you want to post about. One line each; skip the rest.`,
  ];
  for (const { n, story, relevance } of items) {
    const sites = [...new Set(story.sources.map((s) => s.site))].slice(0, 2).join(", ");
    const tags = [...relevance.tickers, ...relevance.themes].join(" ");
    lines.push("", `[${n}] ${clip(story.title, 110)} (${sites})${tags ? ` · ${tags}` : ""}`);
    lines.push(clip(story.executiveSummary, 220));
    const unverified = story.factCheck.unverified.length;
    if (unverified > 0 && story.factCheck.verified.length === 0) {
      lines.push(`Note: ${unverified} key claim${unverified === 1 ? "" : "s"} not independently verified.`);
    }
  }
  return lines.join("\n");
}

/**
 * @param {string} date
 * @param {{story: import("./operator.mjs").Story, relevance: import("./relevance.mjs").Relevance}[]} selected
 * @param {string | null} operatorFile
 * @returns {DigestState}
 */
export function createDigest(date, selected, operatorFile) {
  return {
    date,
    createdAt: new Date().toISOString(),
    operatorFile,
    sentAt: null,
    sentTo: null,
    items: selected.map((s, i) => ({ n: i + 1, ...s })),
    takes: {},
  };
}

/** @param {string} rootDir @param {string} date */
export function digestPath(rootDir, date) {
  return path.join(rootDir, STATE_DIR, "digests", `${date}.json`);
}

/** @param {string} rootDir @param {DigestState} state */
export function saveDigest(rootDir, state) {
  const file = digestPath(rootDir, state.date);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(state, null, 2)}\n`);
  return file;
}

/** @param {string} rootDir @param {string} date @returns {DigestState} */
export function loadDigest(rootDir, date) {
  const file = digestPath(rootDir, date);
  if (!fs.existsSync(file)) throw new Error(`No digest for ${date} (${file}). Run the digest step first.`);
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

/**
 * Record takes against a digest. Unknown story numbers are reported, not
 * guessed at. Later takes for the same story replace earlier ones.
 * @param {DigestState} state
 * @param {{n: number, take: string, at?: string}[]} takes
 * @param {string} via
 */
export function applyTakes(state, takes, via) {
  const known = new Set(state.items.map((i) => i.n));
  const accepted = [];
  const rejected = [];
  for (const t of takes) {
    if (!known.has(t.n)) {
      rejected.push({ ...t, reason: `no story [${t.n}] in the ${state.date} digest` });
      continue;
    }
    state.takes[String(t.n)] = { take: t.take, at: t.at ?? new Date().toISOString(), via };
    accepted.push(t);
  }
  return { accepted, rejected };
}
