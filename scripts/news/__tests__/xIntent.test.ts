import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { SITE_URL } from "@/lib/site";
import { DEFAULT_SITE_URL, X_FILE_RE, intentUrl, parseXFile, renderMergeComment } from "../lib/xIntent.mjs";

it("defaults to the site's live URL (lib/site.ts)", () => {
  // xIntent.mjs can't import lib/site.ts (the Action runs it without TypeScript), so keep them equal here.
  expect(DEFAULT_SITE_URL).toBe(SITE_URL);
});

describe("parseXFile", () => {
  it("reads one post or a thread split by --- lines", () => {
    expect(parseXFile("Just one post.\n")).toEqual(["Just one post."]);
    expect(parseXFile("one\n\n---\n\ntwo -- with dashes\n\n---\nthree\n")).toEqual(["one", "two -- with dashes", "three"]);
  });
});

describe("intentUrl", () => {
  it("encodes the text for x.com/intent/post", () => {
    expect(intentUrl("A & B? 100% “yes”\nok")).toBe(
      "https://x.com/intent/post?text=A%20%26%20B%3F%20100%25%20%E2%80%9Cyes%E2%80%9D%0Aok",
    );
  });
});

describe("renderMergeComment", () => {
  it("links the first post and lists the rest of a thread", () => {
    const md = renderMergeComment({ slug: "ai-ssd", posts: ["first", "second", "third"], siteUrl: "https://site.test/" });
    expect(md).toContain("https://site.test/blog/ai-ssd");
    expect(md).toContain(`**[Open X with this post filled in](${intentUrl("first")})**`);
    expect(md).toContain("**2/3**\n\n> second");
    expect(md).toContain("**3/3**\n\n> third");
  });

  it("is empty with no posts", () => {
    expect(renderMergeComment({ slug: "x", posts: [] })).toBe("");
  });

  it("only accepts content/x/<slug>.txt paths", () => {
    expect(X_FILE_RE.test("content/x/ai-ssd.txt")).toBe(true);
    expect(X_FILE_RE.test("content/x/../../etc/passwd.txt")).toBe(false);
    expect(X_FILE_RE.test("content/posts/ai-ssd.md")).toBe(false);
  });
});

describe("x-link.mjs (what the GitHub Action runs)", () => {
  it("prints a comment for each changed X file and ignores everything else", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "xlink-"));
    try {
      fs.mkdirSync(path.join(dir, "content/x"), { recursive: true });
      fs.writeFileSync(path.join(dir, "content/x/ai-ssd.txt"), "Storage is the new bottleneck.\n");
      fs.writeFileSync(path.join(dir, "changed.txt"), "content/posts/ai-ssd.md\ncontent/x/ai-ssd.txt\nREADME.md\n");
      const script = path.resolve(__dirname, "../x-link.mjs");
      const out = execFileSync("node", [script, "changed.txt"], { cwd: dir, env: { ...process.env, NEWS_SITE_URL: "https://site.test" } }).toString();
      expect(out).toContain("### Ready to post on X: `ai-ssd`");
      expect(out).toContain(intentUrl("Storage is the new bottleneck."));
      expect(out.match(/Ready to post/g)).toHaveLength(1);

      fs.writeFileSync(path.join(dir, "changed.txt"), "README.md\n");
      expect(execFileSync("node", [script, "changed.txt"], { cwd: dir }).toString()).toBe("");
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
