import crypto from "node:crypto";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { loadPostsFromDir } from "@/lib/content/postFiles.mjs";
import { getAllPosts, getPostBySlug } from "@/lib/posts";
import legacyHashes from "./fixtures/legacy-post-hashes.json";

const posts = getAllPosts();

describe("content/posts", () => {
  it("serves exactly what is on disk", () => {
    const onDisk = loadPostsFromDir(path.resolve(__dirname, "../../content/posts"));
    expect(posts).toEqual(onDisk);
  });

  it("is sorted newest first with unique slugs and ids", () => {
    const dates = posts.map((p) => p.date);
    expect(dates).toEqual([...dates].sort().reverse());
    expect(new Set(posts.map((p) => p.slug)).size).toBe(posts.length);
    expect(new Set(posts.map((p) => p.id)).size).toBe(posts.length);
  });

  it("gives every post the fields the blog pages, RSS feed and sitemap read", () => {
    for (const p of posts) {
      expect(p.title, p.slug).toBeTruthy();
      expect(p.excerpt, p.slug).toBeTruthy();
      expect(p.content, p.slug).toBeTruthy();
      expect(p.date, p.slug).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(p.tags.length, p.slug).toBeGreaterThan(0);
    }
  });

  // Guards the move from the hardcoded localBackupPosts array in
  // lib/supabaseClient.ts. If you intentionally edit one of these older posts,
  // update its hash in fixtures/legacy-post-hashes.json.
  it.each(Object.entries(legacyHashes))("keeps migrated post %s byte-identical", (slug, hash) => {
    const p = getPostBySlug(slug);
    expect(p, `missing ${slug}`).not.toBeNull();
    const digest = crypto
      .createHash("sha256")
      .update(JSON.stringify({ title: p!.title, date: p!.date, excerpt: p!.excerpt, content: p!.content }))
      .digest("hex");
    expect(digest).toBe(hash);
  });
});

describe("tickers", () => {
  // /portfolio pins a post tagged with a holding as "My take" (lib/portfolioNews.ts).
  it("keeps the My take tags", () => {
    const tagged = Object.fromEntries(posts.filter((p) => p.tickers).map((p) => [p.slug, p.tickers]));
    expect(tagged).toEqual({
      "fable-5-monthly-tool-flip": ["ANT"],
      "singularity-construction-schedule": ["MU", "NVDA"],
      "capital-flows-ai-infrastructure-foundation": ["NVDA"],
      "gemini-3-significance": ["GOOGL"],
    });
  });
});

describe("getPostBySlug", () => {
  it("finds a post", () => {
    expect(getPostBySlug("end-of-saas")?.title).toBe("The End of SaaS (I Told You So)");
  });

  it("returns null for unknown slugs", () => {
    expect(getPostBySlug("does-not-exist")).toBeNull();
  });
});

describe("getAllPosts", () => {
  it("returns a copy callers can't use to reorder the shared list", () => {
    const first = getAllPosts();
    first.reverse();
    expect(getAllPosts()[0]).toEqual(posts[0]);
  });
});
