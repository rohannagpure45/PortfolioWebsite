import { describe, it, expect } from "vitest"
import {
  buildNewsResponse,
  buildNewsRss,
  HEADLINES_PER_HOLDING,
  takesByTicker,
  WIRE_PER_SYMBOL,
  WIRE_SIZE,
} from "@/lib/portfolioNews"
import type { NewsItem } from "@/lib/stockNews"

const hour = (h: number) => new Date(Date.UTC(2026, 10, 30, h)).toISOString()

const news = (symbol: string, n: number, h: number, extra: Partial<NewsItem> = {}): NewsItem => ({
  symbol,
  title: `${symbol} story ${n}`,
  source: "Reuters",
  url: `https://www.reuters.com/${symbol}/${n}`,
  publishedAt: hour(h),
  ...extra,
})

const list = [{ symbol: "AAPL" }, { symbol: "NVDA" }, { symbol: "VOO" }]

describe("takesByTicker", () => {
  it("groups tagged posts by holding, newest first, ignoring case and unknown tickers", () => {
    const takes = takesByTicker(
      [
        { slug: "old-nvda", title: "Old", date: "2025-12-03", tickers: ["NVDA"] },
        { slug: "new-nvda", title: "New", date: "2026-01-09", tickers: ["mu", " nvda "] },
        { slug: "saas", title: "SaaS", date: "2026-02-01", tickers: ["CRM", "HUBS"] },
        { slug: "untagged", title: "Untagged", date: "2026-03-01" },
        { slug: "db-row", title: "DB row", date: "2026-03-02", tickers: "NVDA" },
      ],
      ["NVDA", "MU", "AAPL"],
    )
    expect(takes).toEqual({
      NVDA: [
        { slug: "new-nvda", title: "New", date: "2026-01-09" },
        { slug: "old-nvda", title: "Old", date: "2025-12-03" },
      ],
      MU: [{ slug: "new-nvda", title: "New", date: "2026-01-09" }],
    })
  })
})

describe("buildNewsResponse", () => {
  it("gives every holding its latest headlines and merges a Wire deduped across symbols", () => {
    const shared = { url: "https://www.reuters.com/chips", title: "Chips rally" }
    const items = [
      news("AAPL", 1, 1),
      news("AAPL", 2, 5),
      news("AAPL", 3, 3),
      news("AAPL", 4, 4),
      news("NVDA", 1, 6, shared),
      news("NVDA", 2, 2),
      news("AAPL", 5, 6, shared),
      news("MSFT", 1, 9), // not a holding in `list`
    ]

    const res = buildNewsResponse(list, { items, fetchedAt: "2026-11-30T10:00:00.000Z" }, [])

    expect(Object.keys(res.bySymbol)).toEqual(["AAPL", "NVDA", "VOO"])
    expect(res.bySymbol.AAPL.map((i) => i.title)).toEqual(["Chips rally", "AAPL story 2", "AAPL story 4"])
    expect(res.bySymbol.AAPL).toHaveLength(HEADLINES_PER_HOLDING)
    expect(res.bySymbol.NVDA.map((i) => i.title)).toEqual(["Chips rally", "NVDA story 2"])
    expect(res.bySymbol.VOO).toEqual([])
    // The shared story appears once in the Wire; MSFT is not a holding here.
    expect(res.wire.filter((i) => i.title === "Chips rally")).toHaveLength(1)
    expect(res.wire.some((i) => i.symbol === "MSFT")).toBe(false)
    expect(res.status).toBe("live")
    expect(res.updatedAt).toBe("2026-11-30T10:00:00.000Z")
  })

  it("caps the Wire per symbol and in total", () => {
    const symbols = Array.from({ length: 12 }, (_, i) => ({ symbol: `S${i}` }))
    const items = symbols.flatMap(({ symbol }, s) => Array.from({ length: 6 }, (_, n) => news(symbol, n, (s + n) % 23)))

    const { wire } = buildNewsResponse(symbols, { items, fetchedAt: hour(0) }, [])

    expect(wire).toHaveLength(WIRE_SIZE)
    const perSymbol = new Map<string, number>()
    for (const i of wire) perSymbol.set(i.symbol, (perSymbol.get(i.symbol) ?? 0) + 1)
    expect(Math.max(...perSymbol.values())).toBeLessThanOrEqual(WIRE_PER_SYMBOL)
    const times = wire.map((i) => Date.parse(i.publishedAt))
    expect([...times].sort((a, b) => b - a)).toEqual(times)
  })

  it("is unavailable with empty lists, but still has takes, when no fetch has succeeded", () => {
    const res = buildNewsResponse(list, null, [{ slug: "p", title: "P", date: "2026-01-01", tickers: ["VOO"] }])
    expect(res).toEqual({
      bySymbol: { AAPL: [], NVDA: [], VOO: [] },
      wire: [],
      takes: { VOO: [{ slug: "p", title: "P", date: "2026-01-01" }] },
      status: "unavailable",
      updatedAt: null,
    })
  })
})

describe("buildNewsRss", () => {
  const wire: NewsItem[] = [
    news("AAPL", 1, 15, {
      title: `Apple & "friends" <rally> 'today'`,
      url: "https://example.com/a?x=1&y=2",
      source: "Yahoo Finance",
    }),
    news("NVDA", 1, 14, { title: "Nvidia 8-K: Results of operations", source: "SEC EDGAR" }),
  ]

  const parse = (xml: string) => new DOMParser().parseFromString(xml, "application/xml")

  it("is well-formed RSS 2.0 with the site's links", () => {
    const xml = buildNewsRss(wire, { siteUrl: "https://site.test", updatedAt: hour(16) })
    const doc = parse(xml)

    expect(doc.getElementsByTagName("parsererror")).toHaveLength(0)
    expect(doc.documentElement.getAttribute("version")).toBe("2.0")
    const channel = doc.getElementsByTagName("channel")[0]
    expect(channel.getElementsByTagName("link")[0].textContent).toBe("https://site.test/portfolio")
    expect(channel.getElementsByTagName("atom:link")[0].getAttribute("href")).toBe("https://site.test/portfolio/rss")
    expect(channel.getElementsByTagName("lastBuildDate")[0].textContent).toBe("Mon, 30 Nov 2026 16:00:00 GMT")
  })

  it("escapes headline text and links, and carries only headline, source, symbol and date", () => {
    const doc = parse(buildNewsRss(wire, { siteUrl: "https://site.test", updatedAt: null }))
    const items = [...doc.getElementsByTagName("item")]

    expect(items).toHaveLength(2)
    const first = items[0]
    const text = (tag: string) => first.getElementsByTagName(tag)[0].textContent
    expect(text("title")).toBe(`[AAPL] Apple & "friends" <rally> 'today'`)
    expect(text("link")).toBe("https://example.com/a?x=1&y=2")
    expect(text("guid")).toBe("https://example.com/a?x=1&y=2")
    expect(text("pubDate")).toBe("Mon, 30 Nov 2026 15:00:00 GMT")
    expect(text("category")).toBe("AAPL")
    expect(text("description")).toBe("Yahoo Finance · AAPL")
    expect(items[1].getElementsByTagName("description")[0].textContent).toBe("SEC EDGAR · NVDA")
  })

  it("is still valid with no items", () => {
    const doc = parse(buildNewsRss([], { siteUrl: "https://site.test", updatedAt: null }))
    expect(doc.getElementsByTagName("parsererror")).toHaveLength(0)
    expect(doc.getElementsByTagName("item")).toHaveLength(0)
  })
})
