#!/usr/bin/env node
// Print the tap-to-post PR comment for every content/x/<slug>.txt in a list
// of changed files. Run by .github/workflows/news-x-link.yml after a news PR
// merges. Dependency-free on purpose (the Action skips npm install).
//
// Usage: node scripts/news/x-link.mjs <changed-files.txt>

import fs from "node:fs";
import { DEFAULT_SITE_URL, X_FILE_RE, parseXFile, renderMergeComment } from "./lib/xIntent.mjs";

const listFile = process.argv[2];
if (!listFile) {
  console.error("usage: x-link.mjs <file listing changed paths>");
  process.exit(2);
}

const siteUrl = process.env.NEWS_SITE_URL || DEFAULT_SITE_URL;
const comments = [];
for (const p of fs.readFileSync(listFile, "utf8").split(/\r?\n/).map((l) => l.trim())) {
  const m = p.match(X_FILE_RE);
  if (!m || !fs.existsSync(p)) continue;
  comments.push(renderMergeComment({ slug: m[1], posts: parseXFile(fs.readFileSync(p, "utf8")), siteUrl }));
}
process.stdout.write(comments.filter(Boolean).join("\n---\n\n"));
