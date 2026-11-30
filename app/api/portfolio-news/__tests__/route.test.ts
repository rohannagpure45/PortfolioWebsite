import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { holdings } from "@/lib/portfolio"

/**
 * /api/portfolio-news always answers 200: live headlines and filings when a
 * headline provider answers, an "unavailable" response with the blog takes
 * when none does.
 */

// unstable_cache needs Next's incremental cache; in tests, call straight through.
vi.mock("next/cache", () => ({
  unstable_cache: (fn: (...args: unknown[]) => unknown) => fn,
}))

const mockFetch = vi.fn()

const companyOf = (symbol: string) => holdings.find((h) => h.symbol === symbol)!.company

function yahooFeed(symbol: string) {
  return `<?xml version="1.0"?><rss version="2.0"><channel>
    <item><title>${companyOf(symbol).replace(/&/g, "&amp;")} headline for ${symbol}</title>
      <link>https://finance.yahoo.com/news/${symbol}.html?.tsrc=rss</link>
      <pubDate>Mon, 30 Nov 2026 15:00:00 +0000</pubDate></item>
    <item><title>Unrelated market wrap</title>
      <link>https://finance.yahoo.com/news/wrap.html</link>
      <pubDate>Mon, 30 Nov 2026 16:00:00 +0000</pubDate></item>
  </channel></rss>`
}

const edgarFeed = {
  filings: {
    recent: {
      form: ["8-K"],
      accessionNumber: ["0000000001-26-000001"],
      primaryDocument: ["x8k.htm"],
      acceptanceDateTime: ["2026-11-20T21:30:00.000Z"],
      filingDate: ["2026-11-20"],
      items: ["2.02,9.01"],
    },
  },
}

const xml = (body: string) => new Response(body, { status: 200, headers: { "Content-Type": "application/xml" } })
const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } })

async function callRoute() {
  const { GET } = await import("../route")
  // EDGAR calls are spaced out with setTimeout; skip the waits.
  vi.useFakeTimers({ toFake: ["setTimeout"] })
  try {
    const pending = GET()
    await vi.runAllTimersAsync()
    const res = await pending
    return { status: res.status, body: await res.json() }
  } finally {
    vi.useRealTimers()
  }
}

describe("GET /api/portfolio-news", () => {
  beforeEach(() => {
    vi.resetModules()
    mockFetch.mockReset()
    vi.stubGlobal("fetch", mockFetch)
    vi.spyOn(console, "warn").mockImplementation(() => {})
    vi.spyOn(console, "error").mockImplementation(() => {})
    delete process.env.MASSIVE_API_KEY
    delete process.env.POLYGON_API_KEY
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it("returns headlines per holding, a Wire and the tagged blog posts", async () => {
    mockFetch.mockImplementation(async (url: string) => {
      if (url.includes("feeds.finance.yahoo.com")) return xml(yahooFeed(new URL(url).searchParams.get("s")!))
      if (url.includes("data.sec.gov")) return json(edgarFeed)
      throw new Error(`unexpected ${url}`)
    })

    const { status, body } = await callRoute()

    expect(status).toBe(200)
    expect(body.status).toBe("live")
    expect(typeof body.updatedAt).toBe("string")
    expect(Object.keys(body.bySymbol)).toEqual(holdings.map((h) => h.symbol))
    // The unrelated wrap is filtered out; the holding's own headline and its latest filing remain, newest first.
    expect(body.bySymbol.NVDA.map((i: { title: string }) => i.title)).toEqual([
      "NVIDIA headline for NVDA",
      "NVIDIA 8-K: Results of operations",
    ])
    expect(body.bySymbol.VOO.map((i: { source: string }) => i.source)).toEqual(["Yahoo Finance"])
    expect(body.wire.length).toBeGreaterThan(0)
    expect(body.wire.some((i: { title: string }) => i.title === "Unrelated market wrap")).toBe(false)
    expect(body.takes.NVDA.map((t: { slug: string }) => t.slug)).toContain("capital-flows-ai-infrastructure-foundation")
    // Index funds have no CIK, so EDGAR is asked only about companies.
    const edgarCalls = mockFetch.mock.calls.filter(([url]) => String(url).includes("data.sec.gov"))
    expect(edgarCalls).toHaveLength(holdings.filter((h) => h.cik).length)
  })

  it("reports unavailable (and keeps the takes) when every provider fails", async () => {
    mockFetch.mockRejectedValue(new TypeError("fetch failed"))

    const { status, body } = await callRoute()

    expect(status).toBe(200)
    expect(body.status).toBe("unavailable")
    expect(body.updatedAt).toBeNull()
    expect(body.wire).toEqual([])
    expect(body.bySymbol.AAPL).toEqual([])
    expect(body.takes.GOOGL.map((t: { slug: string }) => t.slug)).toEqual(["gemini-3-significance"])
  })

  it("treats a refresh with filings but no headlines as failed, so it never overwrites cached headlines", async () => {
    mockFetch.mockImplementation(async (url: string) => {
      if (url.includes("data.sec.gov")) return json(edgarFeed)
      return new Response("Too Many Requests", { status: 429 })
    })

    const { body } = await callRoute()

    expect(body.status).toBe("unavailable")
    expect(body.wire).toEqual([])
  })

  it("reads the Massive key from MASSIVE_API_KEY", async () => {
    process.env.MASSIVE_API_KEY = "test-key"
    mockFetch.mockImplementation(async (url: string, init: { headers: Record<string, string> }) => {
      if (url.includes("api.massive.com")) {
        expect(init.headers.Authorization).toBe("Bearer test-key")
        const ticker = new URL(url).searchParams.get("ticker")!
        return json({
          results: [
            {
              title: `Massive story for ${ticker}`,
              article_url: `https://www.reuters.com/${ticker}`,
              published_utc: "2026-11-30T14:00:00Z",
              publisher: { name: "Reuters" },
            },
          ],
        })
      }
      if (url.includes("data.sec.gov")) return json({})
      throw new Error(`unexpected ${url}`)
    })

    const { body } = await callRoute()

    expect(body.status).toBe("live")
    expect(body.bySymbol.TSLA).toEqual([
      {
        symbol: "TSLA",
        title: "Massive story for TSLA",
        source: "Reuters",
        url: "https://www.reuters.com/TSLA",
        publishedAt: "2026-11-30T14:00:00.000Z",
      },
    ])
    expect(mockFetch.mock.calls.some(([url]) => String(url).includes("feeds.finance.yahoo.com"))).toBe(false)
  })
})
