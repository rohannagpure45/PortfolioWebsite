import { describe, expect, it } from "vitest";
import { loadOperatorOutput, normalizeOperatorOutput } from "../lib/operator.mjs";
import { FIXTURE, SOURCE_URL } from "./helpers";

describe("loadOperatorOutput (AggregatedResultSet)", () => {
  const { stories, skipped } = loadOperatorOutput(FIXTURE);

  it("keeps completed stories and reports the rest", () => {
    expect(stories).toHaveLength(1);
    expect(skipped).toEqual([{ title: "Broken story", reason: "status failed" }]);
  });

  it("normalizes sources, summary and fact-check", () => {
    const s = stories[0];
    expect(s.title).toMatch(/^After Gobbling Up DRAM, NVIDIA & SK hynix/);
    expect(s.sources).toEqual([
      expect.objectContaining({ id: 1, url: SOURCE_URL, site: "Wccftech", author: "Muhammad Zuhair", published: "2025-12-16" }),
    ]);
    expect(s.keyPoints).toHaveLength(7);
    expect(s.quotes[0]).toEqual({ text: "100 million IOPS", context: expect.any(String) });
    expect(s.factCheck.analyzed).toBe(5);
    expect(s.factCheck.verified).toEqual([]);
    expect(s.factCheck.unverified).toContain("SK hynix plans to present a prototype of its AI SSD by the end of 2025.");
    expect(s.id).toMatch(/^[0-9a-f]{10}$/);
  });

  it("drops Operator's own opinions (implications)", () => {
    const text = JSON.stringify(stories[0]);
    expect(text).not.toContain("Democratization of large model handling");
    expect(stories[0]).not.toHaveProperty("implications");
  });
});

describe("normalizeOperatorOutput (ProcessedResult)", () => {
  const processed = {
    url: "https://www.example.com/post",
    source_type: "blog",
    status: "completed",
    content: { title: "Untitled", site_name: null, published_date: "2026-11-29T08:00:00Z" },
    summary: { executive_summary: "Acme shipped a chip. It is fast.", key_points: ["Acme shipped"], entities: [{ text: "Acme", type: "ORG" }] },
    fact_check: {
      claims_analyzed: 1,
      verified_claims: [{ claim: "Acme shipped", rating: "mostly_false", source: "PolitiFact", source_url: "https://p.example/1" }],
      unverified_claims: [],
    },
  };

  it("accepts a list, a single result, or a JobStatus", () => {
    for (const json of [[processed], processed, { job_id: "j", results: [processed] }]) {
      const { stories } = normalizeOperatorOutput(json);
      expect(stories).toHaveLength(1);
    }
  });

  it("falls back to the first sentence for untitled items and the hostname for the site", () => {
    const [s] = normalizeOperatorOutput([processed]).stories;
    expect(s.title).toBe("Acme shipped a chip.");
    expect(s.sources[0]).toMatchObject({ site: "example.com", published: "2026-11-29", type: "blog" });
    expect(s.factCheck.verified[0]).toMatchObject({ rating: "mostly_false", url: "https://p.example/1" });
  });

  it("skips failed and summary-less results and de-duplicates by URL", () => {
    const { stories, skipped } = normalizeOperatorOutput([
      processed,
      processed,
      { ...processed, url: "https://e.com/2", status: "failed", error: "paywall" },
      { ...processed, url: "https://e.com/3", summary: null },
    ]);
    expect(stories).toHaveLength(1);
    expect(skipped.map((s) => s.reason)).toEqual(["status failed: paywall", "no summary"]);
  });

  it("rejects unknown shapes", () => {
    expect(() => normalizeOperatorOutput({ hello: 1 })).toThrow(/Unrecognized Operator output/);
  });
});
