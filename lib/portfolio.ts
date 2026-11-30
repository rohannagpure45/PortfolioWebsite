import type { Quote } from "@/lib/stockQuotes"

/**
 * The holdings shown on /portfolio. To change the portfolio, edit this list:
 * the API route and the page both read it.
 */
export interface Holding {
  symbol: string
  company: string
  exchange: "NASDAQ" | "NYSE"
  logo: string
  /** Last-resort price, shown (and labeled with SNAPSHOT_AS_OF) only when no live quote is available. */
  snapshot: { price: number; change: number }
}

/** When the `snapshot` prices below were taken (YYYY-MM-DD). */
export const SNAPSHOT_AS_OF = "2026-11-30"

const BLOB = "https://hebbkx1anhila5yf.public.blob.vercel-storage.com"

export const holdings: Holding[] = [
  { symbol: "GOOGL", company: "Google", exchange: "NASDAQ", logo: `${BLOB}/image-cKwxh8OtAJKFY2UDxguFqOXar91fjg.png`, snapshot: { price: 288.79, change: 5.03 } },
  { symbol: "META", company: "Meta", exchange: "NASDAQ", logo: `${BLOB}/image-QvD6XOlpB9hHngpego5rG0dJSGP0HM.png`, snapshot: { price: 628.01, change: -0.15 } },
  { symbol: "NVDA", company: "NVIDIA", exchange: "NASDAQ", logo: `${BLOB}/image-laVPhifxAT81gHioLgZ5mKcg8UX9j1.png`, snapshot: { price: 150.26, change: -0.15 } },
  { symbol: "ASTS", company: "AST SpaceMobile", exchange: "NASDAQ", logo: `${BLOB}/image-f0W38ZttIm7VGOckayQPDWYqijLUjU.png`, snapshot: { price: 29.14, change: 8.53 } },
  { symbol: "AAPL", company: "Apple", exchange: "NASDAQ", logo: `${BLOB}/image-PTbHxCoorWCEdRIugq8giGxLcEY1la.png`, snapshot: { price: 354.88, change: -1.02 } },
  { symbol: "GS", company: "Goldman Sachs", exchange: "NYSE", logo: `${BLOB}/image-1sQEFiRB5lCVSpicpMC50GJHqYUJOl.png`, snapshot: { price: 831.11, change: 2.24 } },
  { symbol: "TSLA", company: "Tesla", exchange: "NASDAQ", logo: `${BLOB}/image-fAxRCHCgOe5HdYrDoWc9ajj4iyqkw0.png`, snapshot: { price: 407.69, change: 1.92 } },
  { symbol: "MSFT", company: "Microsoft", exchange: "NASDAQ", logo: `${BLOB}/image-lNHdtVIvqEwMK5FMcACT56qa5yJyl5.png`, snapshot: { price: 493.02, change: 0.03 } },
  { symbol: "MU", company: "Micron Technology", exchange: "NASDAQ", logo: "https://cdn.freebiesupply.com/logos/thumbs/2x/micron-technology-logo.png", snapshot: { price: 690.18, change: 6.68 } },
  { symbol: "TSM", company: "TSMC", exchange: "NYSE", logo: "https://cdn.freebiesupply.com/logos/thumbs/2x/tsmc-logo.png", snapshot: { price: 367.56, change: 4.02 } },
]

export interface PortfolioQuote {
  symbol: string
  company: string
  price: number
  change: number
  /** false when this row is the snapshot price, not a live quote. */
  live: boolean
}

export interface PortfolioResponse {
  quotes: PortfolioQuote[]
  /** live: every row is live. partial: some rows are snapshot prices. snapshot: none are live. */
  status: "live" | "partial" | "snapshot"
  /** ISO time of the live fetch, or null when nothing is live. */
  updatedAt: string | null
  snapshotAsOf: string
}

export interface LiveQuoteSet {
  quotes: Record<string, Quote>
  fetchedAt: string
}

/** Merges live quotes over the holdings list, falling back to each holding's snapshot price. */
export function buildPortfolioResponse(list: Holding[], live: LiveQuoteSet | null): PortfolioResponse {
  const quotes = list.map((holding): PortfolioQuote => {
    const quote = live?.quotes[holding.symbol]
    return quote
      ? { symbol: holding.symbol, company: holding.company, price: quote.price, change: quote.change, live: true }
      : { symbol: holding.symbol, company: holding.company, ...holding.snapshot, live: false }
  })
  const liveCount = quotes.filter((q) => q.live).length
  const status = liveCount === 0 ? "snapshot" : liveCount === quotes.length ? "live" : "partial"
  return {
    quotes,
    status,
    updatedAt: liveCount > 0 && live ? live.fetchedAt : null,
    snapshotAsOf: SNAPSHOT_AS_OF,
  }
}
