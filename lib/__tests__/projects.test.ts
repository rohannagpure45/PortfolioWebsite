import { describe, expect, it } from "vitest";
import { projectDateValue, projects, projectsByNewest, type Project } from "@/lib/projects";

const p = (id: number, date: string): Project => ({
  id,
  title: `P${id}`,
  date,
  description: "",
  image: "",
  link: "",
  tags: [],
});

describe("projectDateValue", () => {
  it("orders months within a year and years across", () => {
    expect(projectDateValue("Feb 2026")).toBeGreaterThan(projectDateValue("Jan 2026"));
    expect(projectDateValue("Jan 2026")).toBeGreaterThan(projectDateValue("Dec 2025"));
  });

  it("accepts full month names and extra spaces", () => {
    expect(projectDateValue("  September   2026 ")).toBe(projectDateValue("Sep 2026"));
  });

  it("sends unparseable dates to the bottom", () => {
    expect(projectDateValue("someday")).toBe(-Infinity);
    expect(projectDateValue("")).toBe(-Infinity);
  });
});

describe("projectsByNewest", () => {
  it("sorts newest first and keeps listed order on ties", () => {
    const list = [p(1, "Mar 2025"), p(2, "Oct 2026"), p(3, "Oct 2026"), p(4, "bad"), p(5, "Jan 2026")];
    expect(projectsByNewest(list).map((x) => x.id)).toEqual([2, 3, 5, 1, 4]);
  });

  it("does not mutate its input", () => {
    const list = [p(1, "Jan 2025"), p(2, "Jan 2026")];
    projectsByNewest(list);
    expect(list.map((x) => x.id)).toEqual([1, 2]);
  });

  it("gives every real project a parseable date", () => {
    for (const proj of projects) expect(projectDateValue(proj.date)).toBeGreaterThan(0);
  });
});
