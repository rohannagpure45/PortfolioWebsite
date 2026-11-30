import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  PostFileError,
  buildPostsIndex,
  comparePosts,
  idForSlug,
  loadPostsFromDir,
  parsePostFile,
  serializePost,
} from "../postFiles.mjs";

const valid = `---
title: "Hello: world"
date: "2026-11-30"
excerpt: "An excerpt."
tags: ["ai", "semis"]
tickers: ["NVDA"]
---

First paragraph.

**A header**
- a list item
`;

describe("parsePostFile", () => {
  it("parses frontmatter and trims the body", () => {
    const post = parsePostFile(valid, "hello-world.md");
    expect(post).toEqual({
      id: idForSlug("hello-world"),
      slug: "hello-world",
      title: "Hello: world",
      date: "2026-11-30",
      excerpt: "An excerpt.",
      tags: ["ai", "semis"],
      tickers: ["NVDA"],
      content: "First paragraph.\n\n**A header**\n- a list item",
    });
  });

  it("accepts plain hand-written YAML (unquoted date, block lists)", () => {
    const raw = `---
title: Hand written
date: 2026-01-02
excerpt: Plain YAML works too
tags:
  - markets
---
Body`;
    const post = parsePostFile(raw, "hand-written.md");
    expect(post.date).toBe("2026-01-02");
    expect(post.tags).toEqual(["markets"]);
    expect(post.tickers).toBeUndefined();
    expect(post.content).toBe("Body");
  });

  it("omits an empty tickers list", () => {
    const raw = valid.replace('tickers: ["NVDA"]', "tickers: []");
    expect(parsePostFile(raw, "hello-world.md").tickers).toBeUndefined();
  });

  it.each([
    ["missing title", valid.replace('title: "Hello: world"\n', ""), /"title" must be a non-empty string/],
    ["missing excerpt", valid.replace('excerpt: "An excerpt."\n', ""), /"excerpt" must be a non-empty string/],
    ["bad date", valid.replace('"2026-11-30"', '"Nov 30 2026"'), /must be YYYY-MM-DD/],
    ["impossible date", valid.replace('"2026-11-30"', '"2026-13-45"'), /must be YYYY-MM-DD/],
    ["missing tags", valid.replace('tags: ["ai", "semis"]\n', ""), /"tags" is required/],
    ["empty tags", valid.replace('["ai", "semis"]', "[]"), /at least one tag/],
    ["tags not a list", valid.replace('["ai", "semis"]', '"ai"'), /must be a list of strings/],
    ["bad tag", valid.replace('["ai", "semis"]', '["AI Stuff"]'), /invalid entries: AI Stuff/],
    ["duplicate tags", valid.replace('["ai", "semis"]', '["ai", "ai"]'), /has duplicates/],
    ["lowercase ticker", valid.replace('["NVDA"]', '["nvda"]'), /"tickers" has invalid entries: nvda/],
    ["unknown key", valid.replace("---\n\n", "draft: true\n---\n\n"), /unknown frontmatter keys: draft/],
    ["empty body", valid.split("---\n\n")[0] + "---\n\n   \n", /body is empty/],
    ["no frontmatter", "Just text", /missing frontmatter/],
  ])("rejects %s", (_name, raw, message) => {
    expect(() => parsePostFile(raw, "hello-world.md")).toThrow(message);
  });

  it("rejects file names that aren't kebab-case slugs", () => {
    expect(() => parsePostFile(valid, "Hello World.md")).toThrow(PostFileError);
  });

  it("names the file in errors", () => {
    expect(() => parsePostFile("Just text", "some-post.md")).toThrow(/^some-post\.md: /);
  });
});

describe("serializePost", () => {
  it("round-trips awkward strings exactly", () => {
    const post = {
      title: 'Gemini 3: The "Insignificant" — ’quotes’ #1 \\ backslash',
      date: "2026-02-06",
      excerpt: "Colons: yes. Leading dash? - sure. Newline escape \\n stays literal.",
      tags: ["ai", "markets"],
      tickers: ["BRK.B", "NVDA"],
      content: "Line one\n---\nNot frontmatter\n\n    indented line\n1. **bold** [link](https://example.com)",
    };
    const parsed = parsePostFile(serializePost(post), "round-trip.md");
    expect(parsed).toEqual({ id: idForSlug("round-trip"), slug: "round-trip", ...post });
  });

  it("writes readable frontmatter", () => {
    const text = serializePost({ title: "T", date: "2026-01-01", excerpt: "E", tags: ["a", "b"], content: "Body" });
    expect(text).toBe('---\ntitle: "T"\ndate: "2026-01-01"\nexcerpt: "E"\ntags: ["a", "b"]\n---\n\nBody\n');
  });
});

describe("idForSlug", () => {
  it("is a stable negative integer", () => {
    expect(idForSlug("end-of-saas")).toBe(idForSlug("end-of-saas"));
    expect(idForSlug("end-of-saas")).toBeLessThan(0);
    expect(Number.isInteger(idForSlug("end-of-saas"))).toBe(true);
    expect(idForSlug("end-of-saas")).not.toBe(idForSlug("end-of-saa"));
  });
});

describe("comparePosts", () => {
  it("sorts newest first, then by slug", () => {
    const p = (slug: string, date: string) => ({ slug, date }) as Parameters<typeof comparePosts>[0];
    const sorted = [p("b", "2026-01-01"), p("c", "2026-02-01"), p("a", "2026-01-01")].sort(comparePosts);
    expect(sorted.map((x) => x.slug)).toEqual(["c", "a", "b"]);
  });
});

describe("loadPostsFromDir / buildPostsIndex", () => {
  const dirs: string[] = [];
  const makeRepo = (files: Record<string, string>) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "posts-"));
    dirs.push(root);
    fs.mkdirSync(path.join(root, "content/posts"), { recursive: true });
    for (const [name, text] of Object.entries(files)) {
      fs.writeFileSync(path.join(root, "content/posts", name), text);
    }
    return root;
  };
  afterEach(() => {
    for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
  });

  const post = (date: string) => serializePost({ title: "T", date, excerpt: "E", tags: ["ai"], content: "Body" });

  it("loads only .md files, newest first", () => {
    const root = makeRepo({ "old-one.md": post("2025-01-01"), "new-one.md": post("2026-01-01"), "notes.txt": "ignored" });
    expect(loadPostsFromDir(path.join(root, "content/posts")).map((p) => p.slug)).toEqual(["new-one", "old-one"]);
  });

  it("fails the whole build on one invalid post", () => {
    const root = makeRepo({ "good.md": post("2026-01-01"), "bad.md": "no frontmatter" });
    expect(() => buildPostsIndex(root)).toThrow(/bad\.md: missing frontmatter/);
  });

  it("writes the index once and skips unchanged rewrites", () => {
    const root = makeRepo({ "a-post.md": post("2026-01-01") });
    const first = buildPostsIndex(root);
    expect(first.changed).toBe(true);
    expect(JSON.parse(fs.readFileSync(first.outFile, "utf8"))).toEqual(first.posts);
    expect(buildPostsIndex(root).changed).toBe(false);

    fs.writeFileSync(path.join(root, "content/posts/b-post.md"), post("2026-02-01"));
    const third = buildPostsIndex(root);
    expect(third.changed).toBe(true);
    expect(third.posts.map((p) => p.slug)).toEqual(["b-post", "a-post"]);
  });
});
