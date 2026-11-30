import { afterEach, describe, expect, it, vi } from "vitest";
import { getAllPosts } from "@/lib/posts";

const mockFrom = vi.fn();

vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({ from: (table: string) => mockFrom(table) }),
}));

async function loadClient({ configured }: { configured: boolean }) {
  vi.resetModules();
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", configured ? "https://example.supabase.co" : "");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", configured ? "anon-key" : "");
  return import("@/lib/supabaseClient");
}

describe("lib/supabaseClient blog re-exports", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    mockFrom.mockReset();
  });

  it.each([false, true])("serves markdown posts without touching Supabase (configured: %s)", async (configured) => {
    const { supabase, getBlogPosts, getBlogPostBySlug } = await loadClient({ configured });
    expect(supabase === null).toBe(!configured);

    expect(await getBlogPosts()).toEqual(getAllPosts());
    expect((await getBlogPostBySlug("end-of-saas"))?.title).toBe("The End of SaaS (I Told You So)");
    expect(await getBlogPostBySlug("nope")).toBeNull();
    expect(mockFrom).not.toHaveBeenCalled();
  });
});
