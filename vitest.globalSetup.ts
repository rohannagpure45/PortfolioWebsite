// lib/posts.ts imports lib/generated/posts.json, which is built from
// content/posts/*.md and not committed. Build it once before any test runs.
import { buildPostsIndex } from "./lib/content/postFiles.mjs";

export default function setup() {
  buildPostsIndex(__dirname);
}
