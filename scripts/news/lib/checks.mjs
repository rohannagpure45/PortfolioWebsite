// Deterministic checks on a draft, plus the gate that combines them with the
// model's claim check. "blocking" problems go back to the model for one
// revision; whatever is still blocking after that is flagged in the PR (which
// opens as a draft PR) instead of being silently published.

import { BLOG_WORDS, X_LIMIT } from "./prompts.mjs";

const URL_RE = /https?:\/\/[^\s)\]>]+/g;
const MIN_SHARED_WORDS = 6;

/**
 * X's weighted length (twitter-text v3 config): code points in a few Latin
 * ranges count 1, everything else (CJK, emoji, ...) counts 2, and any URL
 * counts 23.
 * @param {string} text
 */
export function xLength(text) {
  const light = [
    [0, 4351],
    [8192, 8205],
    [8208, 8223],
    [8242, 8247],
  ];
  let total = 0;
  let rest = text;
  const urls = text.match(URL_RE) ?? [];
  for (const u of urls) {
    total += 23;
    rest = rest.replace(u, "");
  }
  for (const ch of rest.normalize("NFC")) {
    const cp = /** @type {number} */ (ch.codePointAt(0));
    total += light.some(([lo, hi]) => cp >= lo && cp <= hi) ? 1 : 2;
  }
  return total;
}

/** Body without the trailing Sources section. @param {string} body */
export function articleText(body) {
  const idx = body.search(/^\*\*Sources\*\*\s*$/m);
  return idx >= 0 ? body.slice(0, idx) : body;
}

/** @param {string} text */
export function wordCount(text) {
  const plain = text.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").replace(/\*\*/g, "");
  return plain.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
}

/** @param {string} url */
function normalizeUrl(url) {
  return url.replace(/[.,;:]+$/, "").replace(/\/+$/, "").replace(/^http:/, "https:");
}

/** @param {string} text */
function words(text) {
  return text
    .toLowerCase()
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/[^\p{L}\p{N}'\s]/gu, " ")
    .split(/\s+/)
    .filter(Boolean);
}

/**
 * Mask every run of 3+ words that also appears in `phrase` with a token that
 * matches nothing, so quoting Rohan's take in both places doesn't count.
 * @param {string[]} ws
 * @param {string[]} phrase
 * @param {string} tag
 */
function maskPhrase(ws, phrase, tag) {
  const out = [...ws];
  if (phrase.length < 3) return out;
  for (let i = 0; i < ws.length; i++) {
    let best = 0;
    for (let j = 0; j < phrase.length; j++) {
      let k = 0;
      while (i + k < ws.length && j + k < phrase.length && ws[i + k] === phrase[j + k]) k++;
      best = Math.max(best, k);
    }
    if (best >= 3) for (let k = 0; k < best; k++) out[i + k] = `\u0000${tag}${i + k}`;
  }
  return out;
}

/**
 * Longest run of consecutive words two texts share, ignoring wording that
 * comes from `ignore` (the take).
 * @param {string} a
 * @param {string} b
 * @param {string} [ignore]
 * @returns {string}
 */
export function longestSharedRun(a, b, ignore = "") {
  const skip = words(ignore);
  const wa = maskPhrase(words(a), skip, "a");
  const wb = maskPhrase(words(b), skip, "b");
  let best = { len: 0, end: 0 };
  let prev = new Array(wb.length + 1).fill(0);
  for (let i = 1; i <= wa.length; i++) {
    const cur = new Array(wb.length + 1).fill(0);
    for (let j = 1; j <= wb.length; j++) {
      if (wa[i - 1] === wb[j - 1]) {
        cur[j] = prev[j - 1] + 1;
        if (cur[j] > best.len) best = { len: cur[j], end: i };
      }
    }
    prev = cur;
  }
  return wa.slice(best.end - best.len, best.end).join(" ");
}

/**
 * @param {import("./prompts.mjs").Draft} draft
 * @param {import("./operator.mjs").Story} story
 * @param {string} [take] Rohan's take; repeating its wording in the blog and X post is fine
 * @returns {{blocking: string[], warnings: string[], stats: {words: number, xLengths: number[]}}}
 */
export function checkDraft(draft, story, take = "") {
  const blocking = [];
  const warnings = [];
  const allowed = new Set(story.sources.map((s) => normalizeUrl(s.url)));

  // Blog
  const article = articleText(draft.body);
  const count = wordCount(article);
  if (count < BLOG_WORDS.min || count > BLOG_WORDS.max) {
    blocking.push(`Blog body is ${count} words; it must be ${BLOG_WORDS.min}-${BLOG_WORDS.max} (not counting Sources).`);
  }
  if (!/^\*\*Sources\*\*\s*$/m.test(draft.body)) blocking.push("Blog body must end with a **Sources** list.");
  for (const url of draft.body.match(URL_RE) ?? []) {
    if (!allowed.has(normalizeUrl(url))) blocking.push(`Blog links to ${url}, which is not one of the story's sources.`);
  }
  if (!story.sources.some((s) => article.includes(s.url) || article.includes(normalizeUrl(s.url)))) {
    blocking.push("Blog body never cites a source inline; link the source the first time it is used.");
  }
  for (const line of draft.body.split("\n")) {
    const t = line.trim();
    if (/^(#|>|\||!\[|```)/.test(t)) blocking.push(`Unsupported markdown on the site: "${t.slice(0, 40)}"`);
    if (/^\d+\.\d/.test(t)) blocking.push(`Paragraph starts with a decimal number and would render as a list item: "${t.slice(0, 40)}"`);
  }
  if (draft.title.length > 90) blocking.push(`Title is ${draft.title.length} characters; keep it to 90.`);
  if (draft.excerpt.length > 220) blocking.push(`Excerpt is ${draft.excerpt.length} characters; keep it to 220.`);

  // X
  const posts = draft.x.posts;
  if (!(posts.length === 1 || (posts.length >= 3 && posts.length <= 5))) {
    blocking.push(`X draft has ${posts.length} posts; use 1, or a thread of 3-5.`);
  }
  const xLengths = posts.map(xLength);
  posts.forEach((p, i) => {
    const label = posts.length === 1 ? "X post" : `X post ${i + 1}`;
    if (xLengths[i] > X_LIMIT) blocking.push(`${label} is ${xLengths[i]} characters by X's count; the limit is ${X_LIMIT}.`);
    if (/https?:\/\/|\bwww\.\S/i.test(p)) blocking.push(`${label} contains a link; keep links out of the X post.`);
    if (/(^|\s)#[\p{L}\p{N}_]+/u.test(p)) blocking.push(`${label} has a hashtag.`);
    if (/🧵|^\s*\d+\s*\/\s*\d*/u.test(p)) blocking.push(`${label} has a thread marker.`);
    const shared = longestSharedRun(p, article, take);
    if (shared.split(" ").length >= MIN_SHARED_WORDS) {
      blocking.push(`${label} reuses the blog's wording ("${shared}"); X copy must be written fresh.`);
    }
  });

  if (story.factCheck.verified.length === 0 && story.factCheck.unverified.length > 0) {
    warnings.push("Operator could not independently verify any of this story's key claims; it rests on the cited source.");
  }
  return { blocking, warnings, stats: { words: count, xLengths } };
}

const BLOCKING_VERDICTS = new Set(["unverified_unattributed", "unsupported", "contradicted", "sources_disagree"]);

/**
 * Problems from the model's claim check that must be fixed before review.
 * @param {import("./prompts.mjs").CheckResult} check
 */
export function claimProblems(check) {
  const problems = [];
  for (const c of check.claims) {
    if (!BLOCKING_VERDICTS.has(c.verdict)) continue;
    const why = {
      unverified_unattributed: "is not independently verified but is stated as fact; attribute it to the source or drop it",
      unsupported: "is not in the sources; drop it",
      contradicted: "conflicts with the sources or the fact-check; drop or correct it",
      sources_disagree: "is reported inconsistently by the sources; don't state it as fact",
    }[c.verdict];
    problems.push(`${c.location === "x" ? "X post" : "Blog"} claim "${c.text}" ${why}.${c.note ? ` (${c.note})` : ""}`);
  }
  for (const o of check.opinions) {
    if (!o.fromTake) {
      problems.push(`${o.location === "x" ? "X post" : "Blog"} opinion "${o.text}" is not Rohan's take; remove it.`);
    }
  }
  return problems;
}
