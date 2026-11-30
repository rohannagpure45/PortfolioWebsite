#!/usr/bin/env node
// News -> blog + X drafting pipeline. Nothing here publishes anything:
// publishing happens only when Rohan merges the PR that `pr --open` creates.
//
//   npm run news -- digest --operator <file> [--send]   pick stories, text the digest
//   npm run news -- takes  [--from-imessage] [--take "2: my take"]
//   npm run news -- draft  [--story 2 | --all]          write blog + X drafts (Claude Code)
//   npm run news -- pr     [--slug <slug> | --all] [--open]
//   npm run news -- status
//
// See scripts/news/README.md for setup.

import fs from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { STATE_DIR, applyTakes, createDigest, formatDigest, loadDigest, localDate, saveDigest } from "./lib/digest.mjs";
import { buildPostFiles, draftStory } from "./lib/draft.mjs";
import { parseTakes, readMessages, sendIMessage } from "./lib/imessage.mjs";
import { loadOperatorOutput } from "./lib/operator.mjs";
import { openPr, renderPrBody } from "./lib/pr.mjs";
import { loadWatchlist, selectStories } from "./lib/relevance.mjs";

const ROOT = process.cwd();
const log = (/** @type {string} */ m) => console.error(`[news] ${m}`);

const { positionals, values: opts } = parseArgs({
  allowPositionals: true,
  options: {
    operator: { type: "string" },
    date: { type: "string" },
    limit: { type: "string" },
    send: { type: "boolean", default: false },
    "from-imessage": { type: "boolean", default: false },
    take: { type: "string", multiple: true },
    story: { type: "string" },
    all: { type: "boolean", default: false },
    slug: { type: "string" },
    open: { type: "boolean", default: false },
  },
});

const command = positionals[0];
const date = opts.date ?? localDate();

/** Newest Operator export in NEWS_OPERATOR_DIR. */
function resolveOperatorFile() {
  const explicit = opts.operator ?? process.env.NEWS_OPERATOR_FILE;
  if (explicit) return path.resolve(explicit);
  const dir = process.env.NEWS_OPERATOR_DIR;
  if (!dir) throw new Error("Pass --operator <file>, or set NEWS_OPERATOR_FILE or NEWS_OPERATOR_DIR.");
  const files = fs
    .readdirSync(dir)
    .filter((f) => /^(aggregated_results|batch_results|results).*\.json$/.test(f))
    .map((f) => ({ f: path.join(dir, f), mtime: fs.statSync(path.join(dir, f)).mtimeMs }))
    .sort((a, b) => b.mtime - a.mtime);
  if (files.length === 0) throw new Error(`No Operator results JSON in ${dir}`);
  return files[0].f;
}

/** @param {string} handleVar */
function handle(handleVar = "DIGEST_IMESSAGE_TO") {
  const h = process.env[handleVar];
  if (!h) throw new Error(`Set ${handleVar} to your iMessage phone number or Apple ID email.`);
  return h;
}

function draftsDir() {
  return path.join(ROOT, STATE_DIR, "drafts", date);
}

async function cmdDigest() {
  const operatorFile = resolveOperatorFile();
  const { stories, skipped } = loadOperatorOutput(operatorFile);
  const selected = selectStories(stories, await loadWatchlist(ROOT), { limit: Number(opts.limit ?? 6) });
  const state = createDigest(date, selected, operatorFile);
  const text = formatDigest(date, state.items);
  log(`${stories.length} stories in ${path.basename(operatorFile)} (${skipped.length} skipped), ${selected.length} relevant`);
  if (opts.send) {
    const to = handle();
    await sendIMessage(text, to);
    state.sentAt = new Date().toISOString();
    state.sentTo = to;
    log(`sent digest to ${to}`);
  }
  const file = saveDigest(ROOT, state);
  console.log(text);
  log(`saved ${path.relative(ROOT, file)}${opts.send ? "" : " (not sent; add --send to text it)"}`);
}

async function cmdTakes() {
  const state = loadDigest(ROOT, date);
  /** @type {{n: number, take: string, at?: string}[]} */
  let incoming = [];
  let via = "cli";
  if (opts["from-imessage"]) {
    via = "imessage";
    const since = Date.parse(state.sentAt ?? state.createdAt);
    incoming = parseTakes(await readMessages({ handle: state.sentTo ?? handle(), sinceMs: since }));
  }
  if (opts.take?.length) incoming.push(...parseTakes(opts.take.map((text) => ({ text }))));
  const { accepted, rejected } = applyTakes(state, incoming, via);
  saveDigest(ROOT, state);
  for (const t of accepted) log(`take for [${t.n}]: ${t.take}`);
  for (const r of rejected) log(`ignored: ${r.reason}`);
  if (incoming.length === 0) log("no takes found");
}

async function cmdDraft() {
  const state = loadDigest(ROOT, date);
  if (opts.take?.length) {
    const { rejected } = applyTakes(state, parseTakes(opts.take.map((text) => ({ text }))), "cli");
    for (const r of rejected) log(`ignored: ${r.reason}`);
    saveDigest(ROOT, state);
  }
  const wanted = opts.all ? Object.keys(state.takes).map(Number) : opts.story ? [Number(opts.story)] : [];
  if (wanted.length === 0) throw new Error("Pass --story <n> or --all.");
  for (const n of wanted) {
    const item = state.items.find((i) => i.n === n);
    const take = state.takes[String(n)]?.take;
    if (!item) throw new Error(`No story [${n}] in the ${date} digest.`);
    if (!take) {
      log(`[${n}] skipped: no take yet. The pipeline never drafts without your take.`);
      continue;
    }
    log(`[${n}] ${item.story.title}`);
    const result = await draftStory({ rootDir: ROOT, story: item.story, take, log: (m) => log(`[${n}] ${m}`) });
    const { slug, files } = buildPostFiles({ rootDir: ROOT, draft: result.draft, relevance: item.relevance, date });
    const body = renderPrBody({ slug, date, take, story: item.story, relevance: item.relevance, result, siteUrl: process.env.NEWS_SITE_URL });
    const out = path.join(draftsDir(), slug);
    fs.mkdirSync(out, { recursive: true });
    for (const [rel, text] of Object.entries(files)) fs.writeFileSync(path.join(out, path.basename(rel)), text);
    fs.writeFileSync(path.join(out, "pr-body.md"), body);
    fs.writeFileSync(
      path.join(out, "draft.json"),
      `${JSON.stringify({ n, date, slug, take, title: result.draft.title, files, needsEdits: result.problems.length > 0, result }, null, 2)}\n`,
    );
    log(`[${n}] ${result.problems.length === 0 ? "ready for review" : `${result.problems.length} problem(s) flagged`} -> ${path.relative(ROOT, out)}`);
  }
}

async function cmdPr() {
  const dir = draftsDir();
  if (!fs.existsSync(dir)) throw new Error(`No drafts for ${date}. Run the draft step first.`);
  const slugs = opts.all ? fs.readdirSync(dir) : opts.slug ? [opts.slug] : [];
  if (slugs.length === 0) throw new Error("Pass --slug <slug> or --all.");
  for (const slug of slugs) {
    const saved = JSON.parse(fs.readFileSync(path.join(dir, slug, "draft.json"), "utf8"));
    const body = fs.readFileSync(path.join(dir, slug, "pr-body.md"), "utf8");
    const res = await openPr({
      rootDir: ROOT,
      date,
      slug,
      title: saved.title,
      body,
      files: saved.files,
      needsEdits: saved.needsEdits,
      dryRun: !opts.open,
      log,
    });
    if (opts.open) log(`opened ${res.url}`);
    else {
      log(`dry run for ${slug}; add --open to create the branch and PR:`);
      for (const c of res.commands) console.log(`  ${c}`);
    }
  }
}

function cmdStatus() {
  const state = loadDigest(ROOT, date);
  console.log(`Digest ${state.date}: ${state.items.length} stories, ${state.sentAt ? `sent ${state.sentAt}` : "not sent"}`);
  for (const item of state.items) {
    const take = state.takes[String(item.n)];
    console.log(`[${item.n}] ${item.story.title}\n    take: ${take ? take.take : "-"}`);
  }
  const dir = draftsDir();
  if (fs.existsSync(dir)) console.log(`Drafts: ${fs.readdirSync(dir).join(", ")}`);
}

const commands = { digest: cmdDigest, takes: cmdTakes, draft: cmdDraft, pr: cmdPr, status: cmdStatus };
const fn = commands[/** @type {keyof typeof commands} */ (command)];
if (!fn) {
  console.error("usage: npm run news -- <digest|takes|draft|pr|status> [options]  (see scripts/news/README.md)");
  process.exit(2);
}
try {
  await fn();
} catch (err) {
  console.error(`[news] ${err instanceof Error ? err.message : err}`);
  process.exit(1);
}
