// Draft one story: write -> check -> (revise -> re-check) -> post files.
// Tags, tickers, slug and date are set here from Operator data and the
// watchlist, not by the model.

import fs from "node:fs";
import path from "node:path";
import { CONTENT_DIR, parsePostFile, serializePost } from "../../../lib/content/postFiles.mjs";
import { checkDraft, claimProblems } from "./checks.mjs";
import { runClaude } from "./claude.mjs";
import {
  CHECK_SCHEMA,
  CHECK_SYSTEM,
  DRAFT_SCHEMA,
  DRAFT_SYSTEM,
  buildCheckPrompt,
  buildDraftPrompt,
  buildRevisionPrompt,
  loadVoice,
} from "./prompts.mjs";

/**
 * @param {string} title
 * @param {Set<string>} taken existing slugs
 * @param {string} date
 */
export function slugify(title, taken, date) {
  let slug = title
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (slug.length > 60) slug = slug.slice(0, 60).replace(/-[^-]*$/, "");
  if (!slug) slug = "news";
  if (taken.has(slug)) slug = `${slug}-${date}`;
  return slug;
}

/** @param {string} rootDir */
export function existingSlugs(rootDir) {
  const dir = path.join(rootDir, CONTENT_DIR);
  return new Set(fs.readdirSync(dir).filter((f) => f.endsWith(".md")).map((f) => f.slice(0, -3)));
}

/** @param {unknown} d @returns {import("./prompts.mjs").Draft} */
function asDraft(d) {
  const x = /** @type {any} */ (d);
  if (!x || typeof x.title !== "string" || typeof x.body !== "string" || !Array.isArray(x?.x?.posts)) {
    throw new Error("Draft output is missing title, body or x.posts");
  }
  return { title: x.title.trim(), excerpt: String(x.excerpt ?? "").trim(), body: x.body.trim(), x: { posts: x.x.posts.map((p) => String(p).trim()) }, claims: x.claims ?? [] };
}

/** @param {unknown} c @returns {import("./prompts.mjs").CheckResult} */
function asCheck(c) {
  const x = /** @type {any} */ (c);
  if (!x || !Array.isArray(x.claims) || !Array.isArray(x.opinions)) throw new Error("Check output is missing claims or opinions");
  return x;
}

/**
 * @typedef {{
 *   draft: import("./prompts.mjs").Draft,
 *   check: import("./prompts.mjs").CheckResult,
 *   deterministic: ReturnType<typeof checkDraft>,
 *   problems: string[],
 *   revised: boolean,
 *   history: {round: number, problems: string[]}[],
 *   runs: {step: string, durationMs: number | null, model: string | null}[],
 * }} DraftResult
 */

/**
 * @param {{
 *   rootDir: string,
 *   story: import("./operator.mjs").Story,
 *   take: string,
 *   maxRevisions?: number,
 *   run?: typeof runClaude,
 *   log?: (msg: string) => void,
 * }} opts
 * @returns {Promise<DraftResult>}
 */
export async function draftStory({ rootDir, story, take, maxRevisions = 1, run = runClaude, log = () => {} }) {
  if (!take || !take.trim()) throw new Error("A take is required. The pipeline never drafts without Rohan's own take.");
  const voice = loadVoice(rootDir);
  const runs = [];

  log("drafting…");
  const first = await run({ system: DRAFT_SYSTEM, prompt: buildDraftPrompt({ story, take, voice }), schema: DRAFT_SCHEMA });
  runs.push({ step: "draft", ...first.meta });
  let draft = asDraft(first.output);

  let revised = false;
  const history = [];
  for (let attempt = 0; ; attempt++) {
    log(attempt === 0 ? "checking claims…" : "re-checking claims…");
    const checked = await run({ system: CHECK_SYSTEM, prompt: buildCheckPrompt({ story, take, draft }), schema: CHECK_SCHEMA, effort: "high" });
    runs.push({ step: attempt === 0 ? "check" : "recheck", ...checked.meta });
    const check = asCheck(checked.output);
    const deterministic = checkDraft(draft, story, take);
    const problems = [...deterministic.blocking, ...claimProblems(check)];
    history.push({ round: attempt + 1, problems });

    if (problems.length === 0 || attempt >= maxRevisions) {
      return { draft, check, deterministic, problems, revised, history, runs };
    }
    log(`revising (${problems.length} problem${problems.length === 1 ? "" : "s"})…`);
    const next = await run({
      system: DRAFT_SYSTEM,
      prompt: buildRevisionPrompt({ story, take, voice, previous: draft, problems }),
      schema: DRAFT_SCHEMA,
    });
    runs.push({ step: "revise", ...next.meta });
    draft = asDraft(next.output);
    revised = true;
  }
}

/**
 * Turn a draft into the two files a PR adds.
 * @param {{rootDir: string, draft: import("./prompts.mjs").Draft, relevance: import("./relevance.mjs").Relevance, date: string}} opts
 */
export function buildPostFiles({ rootDir, draft, relevance, date }) {
  const slug = slugify(draft.title, existingSlugs(rootDir), date);
  const tags = relevance.themes.length > 0 ? relevance.themes : ["markets"];
  const markdown = serializePost({
    title: draft.title,
    date,
    excerpt: draft.excerpt,
    tags,
    tickers: relevance.tickers,
    content: draft.body,
  });
  // Validate exactly as the site build will.
  const post = parsePostFile(markdown, `${slug}.md`);
  const xText = `${draft.x.posts.join("\n\n---\n\n")}\n`;
  return {
    slug,
    post,
    files: {
      [`${CONTENT_DIR}/${slug}.md`]: markdown,
      [`content/x/${slug}.txt`]: xText,
    },
  };
}
