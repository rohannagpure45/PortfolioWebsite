#!/usr/bin/env node
// Compile content/posts/*.md into lib/generated/posts.json and report problems.
// `next dev` and `next build` already do this via next.config.mjs; run it by
// hand (`npm run posts:build`) to validate posts without starting Next.

import { buildPostsIndex } from "../lib/content/postFiles.mjs";

try {
  const { posts, outFile, changed } = buildPostsIndex();
  console.log(`${posts.length} posts -> ${outFile}${changed ? "" : " (unchanged)"}`);
} catch (err) {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
}
