import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getAllPosts } from "@/lib/posts";

const mockFrom = vi.fn();

vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({ from: (table: string) => mockFrom(table) }),
}));

function listChain(result: { data: unknown; error: unknown }) {
  return { select: () => ({ order: vi.fn().mockResolvedValue(result) }) };
}

function singleChain(result: { data: unknown; error: unknown }) {
  return { select: () => ({ eq: () => ({ single: vi.fn().mockResolvedValue(result) }) }) };
}

async function loadClient({ configured }: { configured: boolean }) {
  vi.resetModules();
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", configured ? "https://example.supabase.co" : "");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", configured ? "anon-key" : "");
  return import("@/lib/supabaseClient");
}

const filePosts = getAllPosts();

describe("lib/supabaseClient blog functions", () => {
  beforeEach(() => {
    mockFrom.mockReset();
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  describe("without Supabase configured", () => {
    it("getBlogPosts returns the markdown posts", async () => {
      const { supabase, getBlogPosts } = await loadClient({ configured: false });
      expect(supabase).toBeNull();
      expect(await getBlogPosts()).toEqual(filePosts);
      expect(mockFrom).not.toHaveBeenCalled();
    });

    it("getBlogPostBySlug finds a markdown post or returns null", async () => {
      const { getBlogPostBySlug } = await loadClient({ configured: false });
      expect((await getBlogPostBySlug("end-of-saas"))?.slug).toBe("end-of-saas");
      expect(await getBlogPostBySlug("nope")).toBeNull();
    });
  });

  describe("with Supabase configured but unreachable (today's production state)", () => {
    it("getBlogPosts falls back to the markdown posts", async () => {
      mockFrom.mockReturnValue(listChain({ data: null, error: { message: "fetch failed" } }));
      const { getBlogPosts } = await loadClient({ configured: true });
      expect(await getBlogPosts()).toEqual(filePosts);
      expect(mockFrom).toHaveBeenCalledWith("blog_posts");
    });

    it("getBlogPostBySlug falls back to the markdown post", async () => {
      mockFrom.mockReturnValue(singleChain({ data: null, error: { code: "ECONNREFUSED", message: "fetch failed" } }));
      const { getBlogPostBySlug } = await loadClient({ configured: true });
      expect((await getBlogPostBySlug("honor"))?.title).toBe("Honor");
    });
  });

  describe("with Supabase returning rows", () => {
    it("prefers database rows by slug and merges the rest by date", async () => {
      const dbRows = [
        { id: 1, slug: "end-of-saas", title: "DB version", excerpt: "x", content: "x", date: "2026-02-06" },
        { id: 2, slug: "db-only", title: "DB only", excerpt: "x", content: "x", date: "2099-01-01" },
      ];
      mockFrom.mockReturnValue(listChain({ data: dbRows, error: null }));
      const { getBlogPosts } = await loadClient({ configured: true });
      const merged = await getBlogPosts();

      expect(merged).toHaveLength(filePosts.length + 1);
      expect(merged[0].slug).toBe("db-only");
      expect(merged.filter((p) => p.slug === "end-of-saas")).toEqual([dbRows[0]]);
    });

    it("getBlogPostBySlug returns the database row", async () => {
      const row = { id: 9, slug: "honor", title: "DB Honor" };
      mockFrom.mockReturnValue(singleChain({ data: row, error: null }));
      const { getBlogPostBySlug } = await loadClient({ configured: true });
      expect(await getBlogPostBySlug("honor")).toEqual(row);
    });
  });
});
