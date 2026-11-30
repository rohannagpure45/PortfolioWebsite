import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import {
  fetchAlphaVantageQuote,
  fetchCnbcQuotes,
  fetchLiveQuotes,
  fetchNasdaqQuote,
  parseNumber,
  RateLimitError,
} from "@/lib/stockQuotes"

const mockFetch = vi.fn()

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } })
}

function cnbcBody(items: Record<string, unknown>[] | Record<string, unknown>) {
  return { FormattedQuoteResult: { FormattedQuote: items } }
}

function cnbcItem(symbol: string, last: string, changePct: string) {
  return { symbol, code: 0, last, change_pct: changePct }
}

function nasdaqBody(price: string, pct: string) {
  return { data: { primaryData: { lastSalePrice: price, percentageChange: pct } } }
}

const isCnbc = (url: string) => url.includes("quote.cnbc.com")
const isNasdaq = (url: string) => url.includes("api.nasdaq.com")
const isAlphaVantage = (url: string) => url.includes("alphavantage.co")
const nasdaqSymbol = (url: string) => decodeURIComponent(url.split("/api/quote/")[1].split("/")[0])
const calls = (match: (url: string) => boolean) =>
  mockFetch.mock.calls.map(([url]) => String(url)).filter(match)

beforeEach(() => {
  mockFetch.mockReset()
  vi.stubGlobal("fetch", mockFetch)
  vi.spyOn(console, "warn").mockImplementation(() => {})
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe("parseNumber", () => {
  it.each([
    ["354.56", 354.56],
    ["$1,234.50", 1234.5],
    ["+5.03%", 5.03],
    ["-1.11%", -1.11],
    [" 42 ", 42],
    [12.5, 12.5],
  ])("parses %j", (input, expected) => {
    expect(parseNumber(input)).toBe(expected)
  })

  it.each([["", null], ["N/A", null], [null, null], [undefined, null], [Number.NaN, null], [{}, null]])(
    "returns null for %j",
    (input, expected) => {
      expect(parseNumber(input)).toBe(expected)
    },
  )
})

describe("fetchCnbcQuotes", () => {
  it("requests every symbol in one call and parses the quotes", async () => {
    mockFetch.mockResolvedValueOnce(
      jsonResponse(cnbcBody([cnbcItem("AAPL", "354.56", "-1.11%"), cnbcItem("GS", "1,031.11", "+2.24%")])),
    )

    const quotes = await fetchCnbcQuotes(["AAPL", "GS"])

    expect(mockFetch).toHaveBeenCalledTimes(1)
    expect(String(mockFetch.mock.calls[0][0])).toContain("symbols=AAPL%7CGS")
    expect(quotes).toEqual([
      { symbol: "AAPL", price: 354.56, change: -1.11 },
      { symbol: "GS", price: 1031.11, change: 2.24 },
    ])
  })

  it("accepts a single quote returned as an object", async () => {
    mockFetch.mockResolvedValueOnce(jsonResponse(cnbcBody(cnbcItem("MSFT", "493.02", "+0.03%"))))
    expect(await fetchCnbcQuotes(["MSFT"])).toEqual([{ symbol: "MSFT", price: 493.02, change: 0.03 }])
  })

  it("skips unknown symbols and unparseable prices", async () => {
    mockFetch.mockResolvedValueOnce(
      jsonResponse(
        cnbcBody([
          cnbcItem("AAPL", "354.56", "-1.11%"),
          { symbol: "ZZZZQ", code: 1 },
          cnbcItem("META", "N/A", "+1%"),
          cnbcItem("NVDA", "0", "+1%"),
        ]),
      ),
    )
    expect(await fetchCnbcQuotes(["AAPL", "ZZZZQ", "META", "NVDA"])).toEqual([
      { symbol: "AAPL", price: 354.56, change: -1.11 },
    ])
  })

  it("throws on an HTTP error", async () => {
    mockFetch.mockResolvedValueOnce(new Response("nope", { status: 503 }))
    await expect(fetchCnbcQuotes(["AAPL"])).rejects.toThrow("503")
  })

  it("makes no request for an empty list", async () => {
    expect(await fetchCnbcQuotes([])).toEqual([])
    expect(mockFetch).not.toHaveBeenCalled()
  })
})

describe("fetchNasdaqQuote", () => {
  it("parses the primary quote", async () => {
    mockFetch.mockResolvedValueOnce(jsonResponse(nasdaqBody("$831.105", "+2.24%")))
    expect(await fetchNasdaqQuote("GS")).toEqual({ symbol: "GS", price: 831.105, change: 2.24 })
    expect(String(mockFetch.mock.calls[0][0])).toContain("/api/quote/GS/info")
  })

  it("asks for an ETF with assetclass=etf", async () => {
    mockFetch.mockResolvedValueOnce(jsonResponse(nasdaqBody("$673.7396", "+0.59%")))
    expect(await fetchNasdaqQuote("VOO", "etf")).toEqual({ symbol: "VOO", price: 673.7396, change: 0.59 })
    expect(String(mockFetch.mock.calls[0][0])).toContain("/api/quote/VOO/info?assetclass=etf")
  })

  it("reads UNCH as no change", async () => {
    mockFetch.mockResolvedValueOnce(jsonResponse(nasdaqBody("$10.00", "UNCH")))
    expect(await fetchNasdaqQuote("ASTS")).toEqual({ symbol: "ASTS", price: 10, change: 0 })
  })

  it("returns null when Nasdaq has no data for the symbol", async () => {
    mockFetch.mockResolvedValueOnce(jsonResponse({ data: null, status: { rCode: 400 } }))
    expect(await fetchNasdaqQuote("ZZZZQ")).toBeNull()
  })
})

describe("fetchAlphaVantageQuote", () => {
  it("parses a global quote", async () => {
    mockFetch.mockResolvedValueOnce(
      jsonResponse({ "Global Quote": { "05. price": "200.00", "10. change percent": "2.50%" } }),
    )
    expect(await fetchAlphaVantageQuote("GOOGL", "key")).toEqual({ symbol: "GOOGL", price: 200, change: 2.5 })
  })

  it.each([
    [{ Note: "Thank you for using Alpha Vantage! Our standard API call frequency is..." }],
    [{ Information: "We have detected your API key as... 25 requests per day." }],
    [{ "Error Message": "the parameter apikey is invalid or missing." }],
  ])("throws RateLimitError for %j", async (body) => {
    mockFetch.mockResolvedValueOnce(jsonResponse(body))
    await expect(fetchAlphaVantageQuote("GOOGL", "key")).rejects.toBeInstanceOf(RateLimitError)
  })
})

describe("fetchLiveQuotes", () => {
  const symbols = ["AAPL", "GS", "TSM"]
  const noSleep = vi.fn(async () => {})

  beforeEach(() => noSleep.mockClear())

  it("uses only CNBC when it prices every symbol", async () => {
    mockFetch.mockResolvedValueOnce(
      jsonResponse(
        cnbcBody([
          cnbcItem("AAPL", "354.56", "-1.11%"),
          cnbcItem("GS", "831.11", "+2.24%"),
          cnbcItem("TSM", "367.56", "+4.02%"),
        ]),
      ),
    )

    const quotes = await fetchLiveQuotes(symbols, { alphaVantageKey: "key", sleep: noSleep })

    expect(mockFetch).toHaveBeenCalledTimes(1)
    expect(Object.keys(quotes).sort()).toEqual(["AAPL", "GS", "TSM"])
    expect(quotes.GS).toEqual({ symbol: "GS", price: 831.11, change: 2.24, provider: "cnbc" })
  })

  it("asks Nasdaq only for the symbols CNBC missed", async () => {
    mockFetch.mockImplementation(async (url: string) => {
      if (isCnbc(url)) return jsonResponse(cnbcBody([cnbcItem("AAPL", "354.56", "-1.11%")]))
      if (isNasdaq(url)) return jsonResponse(nasdaqBody("$100.00", "+1.00%"))
      throw new Error(`unexpected ${url}`)
    })

    const quotes = await fetchLiveQuotes(symbols)

    expect(calls(isNasdaq).map(nasdaqSymbol).sort()).toEqual(["GS", "TSM"])
    expect(quotes.AAPL.provider).toBe("cnbc")
    expect(quotes.GS).toEqual({ symbol: "GS", price: 100, change: 1, provider: "nasdaq" })
    expect(quotes.TSM.provider).toBe("nasdaq")
  })

  it("falls back to Nasdaq when CNBC is down", async () => {
    mockFetch.mockImplementation(async (url: string) => {
      if (isCnbc(url)) throw new TypeError("fetch failed")
      if (isNasdaq(url)) return jsonResponse(nasdaqBody("$50.00", "-0.50%"))
      throw new Error(`unexpected ${url}`)
    })

    const quotes = await fetchLiveQuotes(symbols)

    expect(Object.values(quotes).map((q) => q.provider)).toEqual(["nasdaq", "nasdaq", "nasdaq"])
  })

  it("passes each symbol's Nasdaq asset class, defaulting to stocks", async () => {
    mockFetch.mockImplementation(async (url: string) => {
      if (isCnbc(url)) return new Response("down", { status: 502 })
      if (isNasdaq(url)) return jsonResponse(nasdaqBody("$100.00", "+1.00%"))
      throw new Error(`unexpected ${url}`)
    })

    await fetchLiveQuotes(["AAPL", "VOO"], { nasdaqAssetClasses: { VOO: "etf" } })

    expect(calls(isNasdaq).sort()).toEqual([
      expect.stringContaining("/api/quote/AAPL/info?assetclass=stocks"),
      expect.stringContaining("/api/quote/VOO/info?assetclass=etf"),
    ])
  })

  it("tries Alpha Vantage one symbol at a time when a key is set", async () => {
    mockFetch.mockImplementation(async (url: string) => {
      if (isCnbc(url)) return new Response("down", { status: 502 })
      if (isNasdaq(url)) return new Response("down", { status: 403 })
      if (isAlphaVantage(url)) {
        return jsonResponse({ "Global Quote": { "05. price": "10.00", "10. change percent": "1.00%" } })
      }
      throw new Error(`unexpected ${url}`)
    })

    const quotes = await fetchLiveQuotes(symbols, { alphaVantageKey: "key", sleep: noSleep })

    expect(calls(isAlphaVantage)).toHaveLength(3)
    expect(noSleep).toHaveBeenCalledTimes(2)
    expect(Object.values(quotes).every((q) => q.provider === "alphavantage")).toBe(true)
  })

  it("stops calling Alpha Vantage after its first rate-limit reply", async () => {
    mockFetch.mockImplementation(async (url: string) => {
      if (isCnbc(url) || isNasdaq(url)) return new Response("down", { status: 500 })
      if (isAlphaVantage(url)) return jsonResponse({ Information: "25 requests per day" })
      throw new Error(`unexpected ${url}`)
    })

    const quotes = await fetchLiveQuotes(symbols, { alphaVantageKey: "key", sleep: noSleep })

    expect(calls(isAlphaVantage)).toHaveLength(1)
    expect(quotes).toEqual({})
  })

  it("skips Alpha Vantage without a key and returns what it has", async () => {
    mockFetch.mockImplementation(async (url: string) => {
      if (isCnbc(url)) return jsonResponse(cnbcBody([cnbcItem("AAPL", "354.56", "-1.11%")]))
      if (isNasdaq(url)) return jsonResponse({ data: null })
      throw new Error(`unexpected ${url}`)
    })

    const quotes = await fetchLiveQuotes(symbols)

    expect(calls(isAlphaVantage)).toHaveLength(0)
    expect(Object.keys(quotes)).toEqual(["AAPL"])
  })

  it("ignores symbols it was not asked for", async () => {
    mockFetch.mockResolvedValueOnce(
      jsonResponse(cnbcBody([cnbcItem("AAPL", "354.56", "-1.11%"), cnbcItem("IBM", "250.00", "+1%")])),
    )

    const quotes = await fetchLiveQuotes(["AAPL"])

    expect(Object.keys(quotes)).toEqual(["AAPL"])
  })
})
