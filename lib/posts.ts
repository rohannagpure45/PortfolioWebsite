// Blog posts, compiled from content/posts/*.md into lib/generated/posts.json
// by lib/content/postFiles.mjs (run automatically by `next dev`, `next build`
// and vitest; run it by hand with `npm run posts:build`).
//
// This module is safe to import from client components: it only reads the
// bundled JSON, never the filesystem.

import generated from "./generated/posts.json";

export interface BlogPost {
  /** Stable negative id derived from the slug. */
  id: number;
  slug: string;
  title: string;
  /** YYYY-MM-DD */
  date: string;
  excerpt: string;
  tags: string[];
  tickers?: string[];
  /** Body text rendered by renderContent() in app/blog/[slug]/page.tsx. */
  content: string;
}

// Already sorted newest first by the build step.
const posts = generated as BlogPost[];

export function getAllPosts(): BlogPost[] {
  return [...posts];
}

export function getPostBySlug(slug: string): BlogPost | null {
  return posts.find((p) => p.slug === slug) ?? null;
}
