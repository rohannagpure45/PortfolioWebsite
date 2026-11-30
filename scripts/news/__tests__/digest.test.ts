import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { DIGEST_HEADER, applyTakes, createDigest, formatDigest, loadDigest, localDate, saveDigest } from "../lib/digest.mjs";
import { parseTakes } from "../lib/imessage.mjs";
import { nvidiaStory } from "./helpers";

const relevance = { tickers: ["NVDA"], themes: ["ai", "semis"], score: 5, hits: [] };

describe("formatDigest", () => {
  const state = createDigest("2026-11-30", [{ story: nvidiaStory(), relevance }], "/tmp/op.json");
  const text = formatDigest("2026-11-30", state.items);

  it("lists numbered stories with sources, tags and the verification note", () => {
    expect(text.startsWith(`${DIGEST_HEADER} · Mon, Nov 30`)).toBe(true);
    expect(text).toContain('Reply "<number>: <your take>"');
    expect(text).toMatch(/\n\[1\] After Gobbling Up DRAM.*\(Wccftech\) · NVDA ai semis\n/);
    expect(text).toContain("Note: 5 key claims not independently verified.");
  });

  it("is never parsed as replies to itself", () => {
    expect(parseTakes([{ text }])).toEqual([]);
    expect(parseTakes([{ text: text.replace(`${DIGEST_HEADER} · `, "Fwd: ") }])).toEqual([]);
  });

  it("says so when nothing matched", () => {
    expect(formatDigest("2026-11-30", [])).toContain("Nothing matched");
  });
});

describe("digest state", () => {
  it("round-trips through .news/digests and records takes", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "digest-"));
    try {
      const state = createDigest("2026-11-30", [{ story: nvidiaStory(), relevance }], null);
      saveDigest(root, state);
      const loaded = loadDigest(root, "2026-11-30");
      const { accepted, rejected } = applyTakes(loaded, [{ n: 1, take: "Picks and shovels win." }, { n: 4, take: "nope" }], "cli");
      expect(accepted).toHaveLength(1);
      expect(rejected[0].reason).toMatch(/no story \[4\]/);
      applyTakes(loaded, [{ n: 1, take: "Changed my mind." }], "imessage");
      expect(loaded.takes["1"]).toMatchObject({ take: "Changed my mind.", via: "imessage" });
      expect(() => loadDigest(root, "2026-12-01")).toThrow(/No digest for 2026-12-01/);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("uses the local calendar date", () => {
    expect(localDate(new Date(2026, 10, 30, 23, 59))).toBe("2026-11-30");
  });
});
