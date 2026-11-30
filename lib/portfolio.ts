import type { Quote } from "@/lib/stockQuotes"

/**
 * The holdings shown on /portfolio. To change the portfolio, edit this list:
 * the API route and the page both read it.
 */
export interface Holding {
  symbol: string
  company: string
  /** Exchange code as Google Finance spells it, for the quote link. */
  exchange: "NASDAQ" | "NYSE" | "NYSEARCA"
  /** Index funds need assetclass=etf on Nasdaq's quote API; everything else is a stock. */
  assetClass?: "stocks" | "etf"
  logo: string
  /** SEC Central Index Key, for the filings in the news feed. Index funds have none. */
  cik?: number
  /** Other names headlines use, besides the symbol and `company`; keyless headlines must mention one. */
  aliases?: string[]
  /** Last-resort price, shown (and labeled with SNAPSHOT_AS_OF) only when no live quote is available. */
  snapshot: { price: number; change: number }
}

/** When the `snapshot` prices below were taken (YYYY-MM-DD). */
export const SNAPSHOT_AS_OF = "2026-11-30"

const BLOB = "https://hebbkx1anhila5yf.public.blob.vercel-storage.com"
const favicon = (domain: string) => `https://www.google.com/s2/favicons?domain=${domain}&sz=128`

export const holdings: Holding[] = [
  { symbol: "GOOGL", company: "Google", exchange: "NASDAQ", logo: `${BLOB}/image-cKwxh8OtAJKFY2UDxguFqOXar91fjg.png`, cik: 1652044, aliases: ["Alphabet", "GOOG"], snapshot: { price: 288.79, change: 5.03 } },
  { symbol: "META", company: "Meta", exchange: "NASDAQ", logo: `${BLOB}/image-QvD6XOlpB9hHngpego5rG0dJSGP0HM.png`, cik: 1326801, aliases: ["Facebook", "Instagram", "WhatsApp"], snapshot: { price: 628.01, change: -0.15 } },
  { symbol: "NVDA", company: "NVIDIA", exchange: "NASDAQ", logo: `${BLOB}/image-laVPhifxAT81gHioLgZ5mKcg8UX9j1.png`, cik: 1045810, snapshot: { price: 150.26, change: -0.15 } },
  { symbol: "ASTS", company: "AST SpaceMobile", exchange: "NASDAQ", logo: `${BLOB}/image-f0W38ZttIm7VGOckayQPDWYqijLUjU.png`, cik: 1780312, aliases: ["SpaceMobile"], snapshot: { price: 29.14, change: 8.53 } },
  { symbol: "AAPL", company: "Apple", exchange: "NASDAQ", logo: `${BLOB}/image-PTbHxCoorWCEdRIugq8giGxLcEY1la.png`, cik: 320193, snapshot: { price: 354.88, change: -1.02 } },
  { symbol: "GS", company: "Goldman Sachs", exchange: "NYSE", logo: `${BLOB}/image-1sQEFiRB5lCVSpicpMC50GJHqYUJOl.png`, cik: 886982, aliases: ["Goldman"], snapshot: { price: 831.11, change: 2.24 } },
  { symbol: "TSLA", company: "Tesla", exchange: "NASDAQ", logo: `${BLOB}/image-fAxRCHCgOe5HdYrDoWc9ajj4iyqkw0.png`, cik: 1318605, snapshot: { price: 407.69, change: 1.92 } },
  { symbol: "MSFT", company: "Microsoft", exchange: "NASDAQ", logo: `${BLOB}/image-lNHdtVIvqEwMK5FMcACT56qa5yJyl5.png`, cik: 789019, snapshot: { price: 493.02, change: 0.03 } },
  { symbol: "MU", company: "Micron Technology", exchange: "NASDAQ", logo: "https://cdn.freebiesupply.com/logos/thumbs/2x/micron-technology-logo.png", cik: 723125, aliases: ["Micron"], snapshot: { price: 690.18, change: 6.68 } },
  { symbol: "TSM", company: "TSMC", exchange: "NYSE", logo: "https://cdn.freebiesupply.com/logos/thumbs/2x/tsmc-logo.png", cik: 1046179, aliases: ["Taiwan Semiconductor"], snapshot: { price: 367.56, change: 4.02 } },
  { symbol: "ANT", company: "Anthropic", exchange: "NASDAQ", logo: favicon("anthropic.com"), cik: 2130357, snapshot: { price: 99.72, change: 8.53 } },
  { symbol: "SPCX", company: "SpaceX", exchange: "NASDAQ", logo: favicon("spacex.com"), cik: 1181412, snapshot: { price: 136.14, change: 1.91 } },
  { symbol: "VOO", company: "S&P 500 (Vanguard ETF)", exchange: "NYSEARCA", assetClass: "etf", logo: favicon("vanguard.com"), aliases: ["S&P 500", "Vanguard"], snapshot: { price: 673.77, change: 0.59 } },
  { symbol: "QQQ", company: "Nasdaq-100 (Invesco ETF)", exchange: "NASDAQ", assetClass: "etf", logo: favicon("invesco.com"), aliases: ["Nasdaq-100", "Nasdaq 100", "Invesco"], snapshot: { price: 658.72, change: 1.19 } },
  { symbol: "SRFM", company: "Surf Air Mobility", exchange: "NYSE", logo: favicon("surfair.com"), cik: 1936224, aliases: ["Surf Air"], snapshot: { price: 0.3875, change: 2.46 } },
]

/** "$1,031.11"; sub-dollar prices keep four decimals ("$0.3875") so they don't round to cents. */
export function formatPrice(price: number): string {
  const digits = price < 1 ? 4 : 2
  return `$${price.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits })}`
}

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
