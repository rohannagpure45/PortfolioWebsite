import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { holdings } from "@/lib/portfolio"

/**
 * /api/stocks must always answer 200 with every holding: live quotes where a
 * provider has them, the dated snapshot price where none does.
 */

// unstable_cache needs Next's incremental cache; in tests, call straight through.
vi.mock("next/cache", () => ({
  unstable_cache: (fn: (...args: unknown[]) => unknown) => fn,
}))

const mockFetch = vi.fn()

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } })
}

const allCnbcQuotes = () => ({
  FormattedQuoteResult: {
    FormattedQuote: holdings.map((h, i) => ({
      symbol: h.symbol,
      code: 0,
      last: String(100 + i),
      change_pct: i % 2 ? "-1.00%" : "+1.00%",
    })),
  },
})

async function callRoute() {
  const { GET } = await import("../route")
  const res = await GET()
  return { status: res.status, body: await res.json() }
}

describe("GET /api/stocks", () => {
  beforeEach(() => {
    vi.resetModules()
    mockFetch.mockReset()
    vi.stubGlobal("fetch", mockFetch)
    vi.spyOn(console, "warn").mockImplementation(() => {})
    vi.spyOn(console, "error").mockImplementation(() => {})
    delete process.env.ALPHA_VANTAGE_API_KEY
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it("returns live quotes for every holding in holdings order", async () => {
    mockFetch.mockImplementation(async (url: string) => {
      if (url.includes("quote.cnbc.com")) return jsonResponse(allCnbcQuotes())
      throw new Error(`unexpected ${url}`)
    })

    const { status, body } = await callRoute()

    expect(status).toBe(200)
    expect(body.status).toBe("live")
    expect(typeof body.updatedAt).toBe("string")
    expect(body.quotes.map((q: { symbol: string }) => q.symbol)).toEqual(holdings.map((h) => h.symbol))
    expect(body.quotes[0]).toEqual({
      symbol: holdings[0].symbol,
      company: holdings[0].company,
      price: 100,
      change: 1,
      live: true,
    })
    expect(mockFetch).toHaveBeenCalledTimes(1)
  })

  it("serves snapshot prices with a 200 when every provider fails", async () => {
    mockFetch.mockRejectedValue(new TypeError("fetch failed"))

    const { status, body } = await callRoute()

    expect(status).toBe(200)
    expect(body.status).toBe("snapshot")
    expect(body.updatedAt).toBeNull()
    expect(body.quotes).toHaveLength(holdings.length)
    expect(body.quotes.every((q: { live: boolean }) => q.live === false)).toBe(true)
    expect(body.quotes[0].price).toBe(holdings[0].snapshot.price)
  })

  it("marks the response partial when only some holdings are priced", async () => {
    const [first, ...rest] = holdings
    mockFetch.mockImplementation(async (url: string) => {
      if (url.includes("quote.cnbc.com")) {
        return jsonResponse({
          FormattedQuoteResult: { FormattedQuote: [{ symbol: first.symbol, code: 0, last: "123.45", change_pct: "+2.00%" }] },
        })
      }
      if (url.includes("api.nasdaq.com")) return new Response("blocked", { status: 403 })
      throw new Error(`unexpected ${url}`)
    })

    const { status, body } = await callRoute()

    expect(status).toBe(200)
    expect(body.status).toBe("partial")
    expect(body.quotes[0]).toMatchObject({ symbol: first.symbol, price: 123.45, live: true })
    expect(body.quotes.slice(1).every((q: { live: boolean }) => !q.live)).toBe(true)
    expect(body.quotes).toHaveLength(rest.length + 1)
  })

  it("asks Nasdaq for index funds as ETFs when CNBC is down", async () => {
    mockFetch.mockImplementation(async (url: string) => {
      if (url.includes("quote.cnbc.com")) return new Response("down", { status: 502 })
      if (url.includes("api.nasdaq.com")) {
        return jsonResponse({ data: { primaryData: { lastSalePrice: "$10.00", percentageChange: "+1.00%" } } })
      }
      throw new Error(`unexpected ${url}`)
    })

    const { body } = await callRoute()

    const nasdaqUrls = mockFetch.mock.calls.map(([url]) => String(url)).filter((url) => url.includes("api.nasdaq.com"))
    for (const h of holdings) {
      expect(nasdaqUrls).toContainEqual(
        expect.stringContaining(`/api/quote/${h.symbol}/info?assetclass=${h.assetClass ?? "stocks"}`),
      )
    }
    expect(body.status).toBe("live")
  })

  it("uses Alpha Vantage as the last live source when its key is set", async () => {
    process.env.ALPHA_VANTAGE_API_KEY = "test-key"
    vi.useFakeTimers()
    mockFetch.mockImplementation(async (url: string) => {
      if (url.includes("quote.cnbc.com") || url.includes("api.nasdaq.com")) {
        return new Response("down", { status: 500 })
      }
      if (url.includes("alphavantage.co")) {
        return jsonResponse({ "Global Quote": { "05. price": "42.00", "10. change percent": "0.50%" } })
      }
      throw new Error(`unexpected ${url}`)
    })

    const pending = callRoute()
    await vi.runAllTimersAsync()
    const { body } = await pending
    vi.useRealTimers()

    expect(body.status).toBe("live")
    expect(body.quotes.every((q: { price: number }) => q.price === 42)).toBe(true)
  })
})
