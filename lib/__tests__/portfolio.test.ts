import { describe, it, expect } from "vitest"
import { buildPortfolioResponse, formatPrice, holdings, SNAPSHOT_AS_OF, type Holding } from "@/lib/portfolio"

const list: Holding[] = [
  { symbol: "AAPL", company: "Apple", exchange: "NASDAQ", logo: "/a.png", snapshot: { price: 100, change: 1 } },
  { symbol: "GS", company: "Goldman Sachs", exchange: "NYSE", logo: "/g.png", snapshot: { price: 200, change: -2 } },
]
const fetchedAt = "2026-11-30T16:13:00.000Z"

describe("holdings", () => {
  it("has unique symbols with usable snapshot prices", () => {
    const symbols = holdings.map((h) => h.symbol)
    expect(new Set(symbols).size).toBe(symbols.length)
    for (const h of holdings) {
      expect(h.snapshot.price).toBeGreaterThan(0)
      expect(Number.isFinite(h.snapshot.change)).toBe(true)
      expect(h.logo).toMatch(/^https:\/\//)
    }
  })

  it("gives every company (but no index fund) an SEC CIK for the filings feed", () => {
    for (const h of holdings) {
      if (h.assetClass === "etf") expect(h.cik).toBeUndefined()
      else expect(Number.isInteger(h.cik) && h.cik! > 0).toBe(true)
    }
    const ciks = holdings.flatMap((h) => (h.cik ? [h.cik] : []))
    expect(new Set(ciks).size).toBe(ciks.length)
  })

  it("dates the snapshot as YYYY-MM-DD", () => {
    expect(SNAPSHOT_AS_OF).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })
})

describe("formatPrice", () => {
  it.each([
    [354.56, "$354.56"],
    [1031.105, "$1,031.11"],
    [29, "$29.00"],
    [0.3875, "$0.3875"],
    [0.4, "$0.4000"],
  ])("formats %d as %s", (price, expected) => {
    expect(formatPrice(price)).toBe(expected)
  })
})

describe("buildPortfolioResponse", () => {
  it("is live when every holding has a live quote", () => {
    const res = buildPortfolioResponse(list, {
      fetchedAt,
      quotes: {
        AAPL: { symbol: "AAPL", price: 354.56, change: -1.11 },
        GS: { symbol: "GS", price: 831.11, change: 2.24 },
      },
    })

    expect(res.status).toBe("live")
    expect(res.updatedAt).toBe(fetchedAt)
    expect(res.quotes).toEqual([
      { symbol: "AAPL", company: "Apple", price: 354.56, change: -1.11, live: true },
      { symbol: "GS", company: "Goldman Sachs", price: 831.11, change: 2.24, live: true },
    ])
  })

  it("is partial and fills gaps from the snapshot, keeping holdings order", () => {
    const res = buildPortfolioResponse(list, {
      fetchedAt,
      quotes: { GS: { symbol: "GS", price: 831.11, change: 2.24 } },
    })

    expect(res.status).toBe("partial")
    expect(res.updatedAt).toBe(fetchedAt)
    expect(res.quotes.map((q) => [q.symbol, q.live, q.price])).toEqual([
      ["AAPL", false, 100],
      ["GS", true, 831.11],
    ])
  })

  it("is snapshot with no update time when nothing is live", () => {
    const res = buildPortfolioResponse(list, null)

    expect(res.status).toBe("snapshot")
    expect(res.updatedAt).toBeNull()
    expect(res.snapshotAsOf).toBe(SNAPSHOT_AS_OF)
    expect(res.quotes).toEqual([
      { symbol: "AAPL", company: "Apple", price: 100, change: 1, live: false },
      { symbol: "GS", company: "Goldman Sachs", price: 200, change: -2, live: false },
    ])
  })
})
