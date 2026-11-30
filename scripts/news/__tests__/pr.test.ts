import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { branchName, commitMessage, openPr, prTitle, renderPrBody } from "../lib/pr.mjs";
import { goodDraft, nvidiaStory } from "./helpers";

const story = nvidiaStory();
const relevance = { tickers: ["NVDA"], themes: ["ai", "semis"], score: 5, hits: [] };
const result = {
  draft: goodDraft(),
  check: {
    claims: [
      { text: "Wccftech reports a | pipe", location: "blog" as const, verdict: "attributed_unverified" as const, sourceIds: [1], note: "" },
      { text: "NVIDIA makes GPUs", location: "x" as const, verdict: "supported" as const, sourceIds: [1], note: "" },
    ],
    opinions: [{ text: "Picks and shovels", location: "blog" as const, fromTake: true }],
  },
  deterministic: { blocking: [], warnings: ["Operator could not independently verify any of this story's key claims; it rests on the cited source."], stats: { words: 812, xLengths: [118] } },
  problems: [] as string[],
  revised: false,
  runs: [],
};
const take = "Picks and shovels win the arms race.";

describe("renderPrBody", () => {
  const body = renderPrBody({ slug: "s", date: "2026-11-30", take, story, relevance, result });

  it("shows the take, sources, both drafts and the claim table", () => {
    expect(body).toContain(`**Your take:** “${take}”`);
    expect(body).toContain("[Wccftech](https://wccftech.com/");
    expect(body).toContain("| ⚠️ single source, attributed | Wccftech reports a \\| pipe | blog | [1] |");
    expect(body).toContain("### X post · `content/x/s.txt`");
    expect(body).toContain("118/280 characters");
    expect(body).toContain("### Blog post · `content/posts/s.md` · 812 words");
    expect(body).toContain(goodDraft().body);
    expect(body).toContain("Merging publishes");
    expect(body).not.toContain("[!CAUTION]");
  });

  it("lists what the automatic revision fixed", () => {
    const revised = { ...result, revised: true, history: [{ round: 1, problems: ["Drop the aphorism."] }, { round: 2, problems: [] }] };
    const md = renderPrBody({ slug: "s", date: "d", take, story, relevance, result: revised });
    expect(md).toContain("<details><summary>The first draft had 1 problem; it was revised once</summary>");
    expect(md).toContain("- Drop the aphorism.");
    expect(body).not.toContain("it was revised once");
  });

  it("leads with a caution block when problems remain", () => {
    const flagged = renderPrBody({ slug: "s", date: "d", take, story, relevance, result: { ...result, problems: ["Drop claim X."] } });
    expect(flagged.startsWith("> [!CAUTION]\n> **Needs edits before merge.** 1 problem")).toBe(true);
    expect(flagged).toContain("> - Drop claim X.");
  });
});

describe("names", () => {
  it("never puts 'codex' in a commit message or PR title", () => {
    expect(commitMessage("2026-11-30", "openai-codex-ships")).not.toMatch(/codex/i);
    expect(prTitle("OpenAI's Codex ships", "2026-11-30")).toBe("News: draft post for 2026-11-30");
    expect(prTitle("NVIDIA bets on storage", "2026-11-30")).toBe("News: NVIDIA bets on storage");
    expect(branchName("2026-11-30", "nvidia-ssd")).toBe("news/2026-11-30-nvidia-ssd");
  });
});

describe("openPr", () => {
  const files = { "content/posts/s.md": "---\n", "content/x/s.txt": "post\n" };

  it("dry run changes nothing and lists the commands, targeting main", async () => {
    const calls: unknown[] = [];
    const res = await openPr({
      rootDir: "/repo", date: "2026-11-30", slug: "s", title: "T", body: "B", files, needsEdits: false,
      exec: async (...a) => (calls.push(a), { stdout: "" }),
    });
    expect(calls).toEqual([]);
    expect(res.commands.at(-1)).toMatch(/gh pr create --base main --head news\/2026-11-30-s --title "News: T"/);
    expect(res.commands.join("\n")).not.toMatch(/--draft/);
  });

  it("with dryRun false: builds the branch in a temp worktree, writes files, pushes and opens a draft PR when edits are needed", async () => {
    const calls: [string, string[], string | undefined][] = [];
    let written: string | null = null;
    const res = await openPr({
      rootDir: "/repo", date: "2026-11-30", slug: "s", title: "T", body: "B", files, needsEdits: true, dryRun: false,
      exec: async (file, args, opts) => {
        calls.push([file, args, opts?.cwd]);
        if (args[0] === "worktree" && args[1] === "add") fs.mkdirSync(args[4], { recursive: true });
        if (args[0] === "add") written = fs.readFileSync(`${opts!.cwd}/content/x/s.txt`, "utf8");
        if (args[0] === "worktree" && args[1] === "remove") fs.rmSync(args[3], { recursive: true, force: true });
        return { stdout: file === "gh" ? "https://github.com/o/r/pull/9\n" : "" };
      },
    });
    expect(calls.map(([f, a]) => `${f} ${a[0]} ${a[1] ?? ""}`.trim())).toEqual([
      "git fetch origin",
      "git worktree add",
      "git add --",
      "git commit -m",
      "git push -u",
      "gh pr create",
      "git worktree remove",
    ]);
    expect(calls[1][1].at(-1)).toBe("origin/main");
    expect(calls[5][1]).toEqual(expect.arrayContaining(["--base", "main", "--draft"]));
    expect(written).toBe("post\n");
    expect(res.url).toBe("https://github.com/o/r/pull/9");
  });
});
