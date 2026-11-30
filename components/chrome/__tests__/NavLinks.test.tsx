import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

let pathname: string | null = "/";
vi.mock("next/navigation", () => ({ usePathname: () => pathname }));

import NavLinks, { isCurrentSection } from "@/components/chrome/NavLinks";

describe("isCurrentSection", () => {
  it("matches a section's own page and pages under it", () => {
    expect(isCurrentSection("/blog", "/blog")).toBe(true);
    expect(isCurrentSection("/blog/clean-hub-tv-home-screen", "/blog")).toBe(true);
  });

  it("does not match a different section that shares a prefix", () => {
    expect(isCurrentSection("/projects-old", "/projects")).toBe(false);
    expect(isCurrentSection("/portfolio", "/projects")).toBe(false);
  });

  it("matches nothing on the home page or without a path", () => {
    expect(isCurrentSection("/", "/about")).toBe(false);
    expect(isCurrentSection(null, "/about")).toBe(false);
  });
});

describe("NavLinks", () => {
  it("marks only the current section with aria-current", () => {
    pathname = "/projects/stock-analyzer";
    render(<NavLinks />);
    expect(screen.getByRole("link", { name: "Projects" }).getAttribute("aria-current")).toBe("page");
    for (const name of ["Blog", "Portfolio", "About"]) {
      expect(screen.getByRole("link", { name }).hasAttribute("aria-current")).toBe(false);
    }
  });
});
