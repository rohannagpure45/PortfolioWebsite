import { NextResponse } from "next/server"
import { unstable_cache } from "next/cache"
import { buildPortfolioResponse, holdings, type LiveQuoteSet } from "@/lib/portfolio"
import { fetchLiveQuotes } from "@/lib/stockQuotes"

// Always run per request; the quote fetch itself is cached below.
export const dynamic = "force-dynamic"

const REFRESH_SECONDS = 600
const symbols = holdings.map((holding) => holding.symbol)
const nasdaqAssetClasses = Object.fromEntries(
  holdings.map((holding) => [holding.symbol, holding.assetClass ?? "stocks"]),
)

// Cached in Next's data cache (shared across Vercel invocations) for 10 minutes,
// then served stale while one background refresh runs. Throwing skips the cache
// write, so a failed refresh never replaces good prices.
const getLiveQuotes = unstable_cache(
  async (): Promise<LiveQuoteSet> => {
    const quotes = await fetchLiveQuotes(symbols, {
      alphaVantageKey: process.env.ALPHA_VANTAGE_API_KEY,
      nasdaqAssetClasses,
    })
    if (Object.keys(quotes).length === 0) {
      throw new Error("No quote provider returned any prices")
    }
    return { quotes, fetchedAt: new Date().toISOString() }
  },
  ["portfolio-live-quotes", ...symbols],
  { revalidate: REFRESH_SECONDS },
)

export async function GET() {
  let live: LiveQuoteSet | null = null
  try {
    live = await getLiveQuotes()
  } catch (err) {
    console.error("Live stock quotes unavailable, serving snapshot prices:", err)
  }
  return NextResponse.json(buildPortfolioResponse(holdings, live))
}
