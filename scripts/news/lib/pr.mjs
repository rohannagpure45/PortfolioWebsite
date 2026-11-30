// One PR per news post. Merging it into main publishes: Vercel deploys the
// blog post, and the news-x-link Action comments a tap-to-post X link.
//
// Branches are built in a temporary git worktree off origin/main, so the
// user's own checkout (and any branch they have open) is never touched.

import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { X_LIMIT } from "./prompts.mjs";
import { DEFAULT_SITE_URL } from "./xIntent.mjs";

const execFileAsync = promisify(execFile);
export const BASE_BRANCH = "main"; // Vercel deploys main (the GitHub default branch is master)

/** Commit messages and PR titles must never contain "codex". @param {string} s */
export function scrub(s) {
  return /codex/i.test(s) ? null : s;
}

/** @param {string} date @param {string} slug */
export function branchName(date, slug) {
  return `news/${date}-${slug}`.slice(0, 100);
}

/** @param {string} date @param {string} slug */
export function commitMessage(date, slug) {
  return `content: news draft ${scrub(slug) ?? "post"} (${date})`;
}

/** @param {string} title @param {string} date */
export function prTitle(title, date) {
  return `News: ${scrub(title) ?? `draft post for ${date}`}`;
}

const VERDICT_LABEL = {
  supported: "✅ supported",
  attributed_unverified: "⚠️ single source, attributed",
  unverified_unattributed: "❌ unverified, stated as fact",
  unsupported: "❌ not in sources",
  contradicted: "❌ contradicts sources",
  sources_disagree: "❌ sources disagree",
};

/** @param {string} s */
function cell(s) {
  return s.replace(/\|/g, "\\|").replace(/\n/g, " ");
}

/**
 * @param {{
 *   slug: string,
 *   date: string,
 *   take: string,
 *   story: import("./operator.mjs").Story,
 *   relevance: import("./relevance.mjs").Relevance,
 *   result: import("./draft.mjs").DraftResult,
 *   siteUrl?: string,
 * }} opts
 */
export function renderPrBody({ slug, date, take, story, relevance, result, siteUrl = DEFAULT_SITE_URL }) {
  const { draft, check, deterministic, problems } = result;
  const sources = story.sources.map((s) => `[${s.site}](${s.url})${s.published ? ` (${s.published})` : ""}`).join(", ");
  const lines = [];

  if (problems.length > 0) {
    lines.push(
      "> [!CAUTION]",
      `> **Needs edits before merge.** ${problems.length} problem${problems.length === 1 ? "" : "s"} survived the automatic revision:`,
      ...problems.map((p) => `> - ${p}`),
      "",
    );
  }

  lines.push(
    `**Your take:** “${take}”`,
    "",
    `**Story:** ${story.title}`,
    `**Sources:** ${sources}`,
    `**Tickers:** ${relevance.tickers.join(", ") || "none"} · **Tags:** ${(relevance.themes.length ? relevance.themes : ["markets"]).join(", ")} · **Date:** ${date}`,
    "",
    `Merging publishes: Vercel deploys \`/blog/${slug}\` and a bot comment here gives you a one-tap link to post on X.`,
    "",
    "### Claim check",
    "",
    "| | Claim | Where | Sources |",
    "|---|---|---|---|",
  );
  for (const c of check.claims) {
    const ids = c.sourceIds.map((id) => `[${id}]`).join("") || "—";
    lines.push(`| ${VERDICT_LABEL[c.verdict] ?? c.verdict} | ${cell(c.text)} | ${c.location} | ${ids} |`);
  }
  const offTake = check.opinions.filter((o) => !o.fromTake);
  lines.push("", `Opinions: ${check.opinions.length} found, ${offTake.length} not from your take.`);
  const firstRound = result.history?.[0]?.problems ?? [];
  if (result.revised && firstRound.length > 0) {
    lines.push(
      "",
      `<details><summary>The first draft had ${firstRound.length} problem${firstRound.length === 1 ? "" : "s"}; it was revised once</summary>`,
      "",
      ...firstRound.map((p) => `- ${p}`),
      "",
      "</details>",
    );
  }
  for (const w of deterministic.warnings) lines.push("", `> [!NOTE]\n> ${w}`);

  const xHeader = draft.x.posts.length === 1 ? "X post" : `X thread (${draft.x.posts.length} posts)`;
  lines.push("", `### ${xHeader} · \`content/x/${slug}.txt\``, "");
  draft.x.posts.forEach((p, i) => {
    lines.push("```text", p, "```", `${deterministic.stats.xLengths[i]}/${X_LIMIT} characters`, "");
  });

  lines.push(
    `### Blog post · \`content/posts/${slug}.md\` · ${deterministic.stats.words} words`,
    "",
    `**${draft.title}**`,
    "",
    `_${draft.excerpt}_`,
    "",
    "<details open><summary>Body</summary>",
    "",
    draft.body,
    "",
    "</details>",
    "",
    "### Before merging",
    "",
    "- [ ] Every number and name matches the sources",
    "- [ ] The take reads like me and says no more than I meant",
    "- [ ] The X post is how I'd say it",
    "",
    `Preview after merge: ${siteUrl.replace(/\/+$/, "")}/blog/${slug}`,
    "",
    "<sub>Drafted with Claude Code from Operator News Curation output. Nothing is published until this PR is merged.</sub>",
  );
  return `${lines.join("\n")}\n`;
}

/**
 * @typedef {(file: string, args: string[], opts?: {cwd?: string}) => Promise<{stdout: string}>} Exec
 */

/**
 * Create the branch and PR. With dryRun, returns the commands it would run
 * and changes nothing.
 * @param {{
 *   rootDir: string,
 *   date: string,
 *   slug: string,
 *   title: string,
 *   body: string,
 *   files: Record<string, string>,
 *   needsEdits: boolean,
 *   dryRun?: boolean,
 *   exec?: Exec,
 *   log?: (msg: string) => void,
 * }} opts
 */
export async function openPr({ rootDir, date, slug, title, body, files, needsEdits, dryRun = true, exec, log = () => {} }) {
  const run = exec ?? ((file, args, opts) => execFileAsync(file, args, { cwd: opts?.cwd ?? rootDir }));
  const branch = branchName(date, slug);
  const tmp = path.join(os.tmpdir(), `news-pr-${slug}-${process.pid}`);
  const bodyFile = path.join(os.tmpdir(), `news-pr-${slug}-${process.pid}.md`);
  const paths = Object.keys(files);
  const prArgs = ["pr", "create", "--base", BASE_BRANCH, "--head", branch, "--title", prTitle(title, date), "--body-file", bodyFile];
  if (needsEdits) prArgs.push("--draft");

  /** @type {[string, string[], {cwd: string}][]} */
  const steps = [
    ["git", ["fetch", "origin", BASE_BRANCH], { cwd: rootDir }],
    ["git", ["worktree", "add", "-b", branch, tmp, `origin/${BASE_BRANCH}`], { cwd: rootDir }],
    ["git", ["add", "--", ...paths], { cwd: tmp }],
    ["git", ["commit", "-m", commitMessage(date, slug)], { cwd: tmp }],
    ["git", ["push", "-u", "origin", branch], { cwd: tmp }],
    ["gh", prArgs, { cwd: tmp }],
  ];
  if (dryRun) {
    return { branch, url: null, commands: steps.map(([f, a, o]) => `(cd ${o.cwd}) ${f} ${a.map((x) => (/\s/.test(x) ? JSON.stringify(x) : x)).join(" ")}`) };
  }

  fs.writeFileSync(bodyFile, body);
  let url = null;
  try {
    for (const [i, [file, args, opts]] of steps.entries()) {
      if (i === 2) {
        for (const [rel, text] of Object.entries(files)) {
          fs.mkdirSync(path.dirname(path.join(tmp, rel)), { recursive: true });
          fs.writeFileSync(path.join(tmp, rel), text);
        }
      }
      log(`${file} ${args.slice(0, 2).join(" ")}`);
      const { stdout } = await run(file, args, opts);
      if (file === "gh") url = stdout.trim().split("\n").pop() ?? null;
    }
  } finally {
    fs.rmSync(bodyFile, { force: true });
    if (fs.existsSync(tmp)) await run("git", ["worktree", "remove", "--force", tmp], { cwd: rootDir }).catch(() => {});
  }
  return { branch, url, commands: [] };
}
