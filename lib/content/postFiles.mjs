// Node-only helpers for blog posts stored as `content/posts/<slug>.md`.
//
// Each file is Markdown-ish body text (rendered by renderContent() in
// app/blog/[slug]/page.tsx) under a YAML frontmatter block:
//
//   ---
//   title: "Post title"
//   date: "2026-11-30"
//   excerpt: "One or two sentences for cards, RSS and meta tags."
//   tags: ["ai", "semis"]
//   tickers: ["NVDA"]        # optional
//   ---
//
//   Body...
//
// The blog index and home page are client components, so posts can't be read
// from disk at request time. Instead buildPostsIndex() compiles every file into
// lib/generated/posts.json, which lib/posts.ts imports (and the bundler ships to
// both server and client, like the old hardcoded array). next.config.mjs runs
// it on every `next dev` / `next build`, and vitest runs it before tests.

import fs from "node:fs";
import path from "node:path";
import matter from "gray-matter";

export const CONTENT_DIR = "content/posts";
export const GENERATED_FILE = "lib/generated/posts.json";

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TAG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const TICKER_RE = /^[A-Z][A-Z0-9.\-]{0,9}$/;

/**
 * @typedef {Object} PostRecord
 * @property {number} id       Stable negative id derived from the slug (React keys; never clashes with Supabase ids).
 * @property {string} slug
 * @property {string} title
 * @property {string} date     YYYY-MM-DD
 * @property {string} excerpt
 * @property {string[]} tags
 * @property {string[]} [tickers]
 * @property {string} content
 */

export class PostFileError extends Error {
  /** @param {string} file @param {string} message */
  constructor(file, message) {
    super(`${file}: ${message}`);
    this.name = "PostFileError";
    this.file = file;
  }
}

/**
 * 32-bit FNV-1a hash of the slug, mapped to a negative integer.
 * @param {string} slug
 */
export function idForSlug(slug) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < slug.length; i++) {
    hash ^= slug.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return -((hash >>> 1) + 1);
}

/** @param {unknown} value */
function normalizeDate(value) {
  // Unquoted YAML dates (date: 2026-11-30) arrive as Date objects at UTC midnight.
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString().slice(0, 10);
  }
  return value;
}

/**
 * @param {string} file
 * @param {Record<string, unknown>} data
 * @param {string} key
 */
function requireString(file, data, key) {
  const value = data[key];
  if (typeof value !== "string" || value.trim() === "") {
    throw new PostFileError(file, `frontmatter "${key}" must be a non-empty string`);
  }
  return value.trim();
}

/**
 * @param {string} file
 * @param {Record<string, unknown>} data
 * @param {string} key
 * @param {RegExp} pattern
 * @param {boolean} required
 */
function stringList(file, data, key, pattern, required) {
  const value = data[key];
  if (value === undefined || value === null) {
    if (required) throw new PostFileError(file, `frontmatter "${key}" is required (a list, e.g. ["ai"])`);
    return undefined;
  }
  if (!Array.isArray(value) || value.some((v) => typeof v !== "string")) {
    throw new PostFileError(file, `frontmatter "${key}" must be a list of strings`);
  }
  const bad = value.filter((v) => !pattern.test(v));
  if (bad.length > 0) {
    throw new PostFileError(file, `frontmatter "${key}" has invalid entries: ${bad.join(", ")}`);
  }
  if (new Set(value).size !== value.length) {
    throw new PostFileError(file, `frontmatter "${key}" has duplicates`);
  }
  return value;
}

/**
 * Parse one post file. `fileName` is the basename, e.g. "end-of-saas.md";
 * the slug is the basename without the extension.
 *
 * @param {string} raw
 * @param {string} fileName
 * @returns {PostRecord}
 */
export function parsePostFile(raw, fileName) {
  const slug = path.basename(fileName, ".md");
  if (!SLUG_RE.test(slug)) {
    throw new PostFileError(fileName, `file name must be a lowercase kebab-case slug`);
  }
  if (!raw.startsWith("---")) {
    throw new PostFileError(fileName, `missing frontmatter block`);
  }

  // Passing options bypasses gray-matter's global parse cache.
  const parsed = matter(raw, { excerpt: false });
  const data = /** @type {Record<string, unknown>} */ ({ ...parsed.data, date: normalizeDate(parsed.data.date) });

  const known = new Set(["title", "date", "excerpt", "tags", "tickers"]);
  const unknown = Object.keys(data).filter((k) => !known.has(k));
  if (unknown.length > 0) {
    throw new PostFileError(fileName, `unknown frontmatter keys: ${unknown.join(", ")}`);
  }

  const title = requireString(fileName, data, "title");
  const excerpt = requireString(fileName, data, "excerpt");
  const date = requireString(fileName, data, "date");
  if (!DATE_RE.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00Z`))) {
    throw new PostFileError(fileName, `frontmatter "date" must be YYYY-MM-DD, got "${date}"`);
  }
  const tags = /** @type {string[]} */ (stringList(fileName, data, "tags", TAG_RE, true));
  if (tags.length === 0) {
    throw new PostFileError(fileName, `frontmatter "tags" needs at least one tag`);
  }
  const tickers = stringList(fileName, data, "tickers", TICKER_RE, false);

  const content = parsed.content.trim();
  if (content === "") {
    throw new PostFileError(fileName, `post body is empty`);
  }

  /** @type {PostRecord} */
  const post = { id: idForSlug(slug), slug, title, date, excerpt, tags, content };
  if (tickers && tickers.length > 0) post.tickers = tickers;
  return post;
}

/**
 * Serialize a post to file contents. Values are written as JSON strings and
 * flow lists, which are valid YAML and round-trip exactly through parsePostFile.
 *
 * @param {{title: string, date: string, excerpt: string, tags: string[], tickers?: string[], content: string}} post
 */
export function serializePost(post) {
  const lines = [
    "---",
    `title: ${JSON.stringify(post.title)}`,
    `date: ${JSON.stringify(post.date)}`,
    `excerpt: ${JSON.stringify(post.excerpt)}`,
    `tags: ${JSON.stringify(post.tags).replace(/","/g, '", "')}`,
  ];
  if (post.tickers && post.tickers.length > 0) {
    lines.push(`tickers: ${JSON.stringify(post.tickers).replace(/","/g, '", "')}`);
  }
  lines.push("---", "", post.content.trim(), "");
  return lines.join("\n");
}

/**
 * Newest first; same-day posts by slug so the order is deterministic.
 * @param {PostRecord} a
 * @param {PostRecord} b
 */
export function comparePosts(a, b) {
  if (a.date !== b.date) return a.date < b.date ? 1 : -1;
  return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
}

/**
 * Read and validate every post in a directory.
 * @param {string} dir absolute path
 * @returns {PostRecord[]}
 */
export function loadPostsFromDir(dir) {
  const files = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".md"))
    .sort();
  const posts = files.map((f) => parsePostFile(fs.readFileSync(path.join(dir, f), "utf8"), f));

  const ids = new Map();
  for (const p of posts) {
    if (ids.has(p.id)) {
      throw new PostFileError(`${p.slug}.md`, `id collision with ${ids.get(p.id)}.md; rename one slug`);
    }
    ids.set(p.id, p.slug);
  }
  return posts.sort(comparePosts);
}

/**
 * Compile content/posts into lib/generated/posts.json. Writes only when the
 * output changed (and atomically), so parallel Next.js workers and the dev
 * file watcher don't thrash.
 *
 * @param {string} [rootDir] repository root (default: cwd)
 * @returns {{posts: PostRecord[], outFile: string, changed: boolean}}
 */
export function buildPostsIndex(rootDir = process.cwd()) {
  const posts = loadPostsFromDir(path.join(rootDir, CONTENT_DIR));
  const outFile = path.join(rootDir, GENERATED_FILE);
  const json = `${JSON.stringify(posts, null, 2)}\n`;

  let current = null;
  try {
    current = fs.readFileSync(outFile, "utf8");
  } catch {
    // first build
  }
  if (current === json) return { posts, outFile, changed: false };

  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  const tmp = `${outFile}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, json);
  fs.renameSync(tmp, outFile);
  return { posts, outFile, changed: true };
}

/**
 * Rebuild the index whenever a post file changes (used by `next dev`).
 * @param {string} [rootDir]
 */
export function watchPosts(rootDir = process.cwd()) {
  const dir = path.join(rootDir, CONTENT_DIR);
  /** @type {NodeJS.Timeout | undefined} */
  let timer;
  return fs.watch(dir, () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      try {
        const { changed, posts } = buildPostsIndex(rootDir);
        if (changed) console.log(`[posts] rebuilt index (${posts.length} posts)`);
      } catch (err) {
        console.error(`[posts] ${err instanceof Error ? err.message : err}`);
      }
    }, 100);
  });
}
