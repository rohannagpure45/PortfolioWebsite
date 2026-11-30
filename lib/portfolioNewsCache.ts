import { unstable_cache } from "next/cache"
import { holdings } from "@/lib/portfolio"
import { buildNewsResponse, type LiveNewsSet, type PortfolioNewsResponse, type TaggedPost } from "@/lib/portfolioNews"
import { fetchStockNews } from "@/lib/stockNews"
import { getBlogPosts } from "@/lib/supabaseClient"

/**
 * Server-only: the portfolio news, shared by /api/portfolio-news and the
 * /portfolio/rss feed so both read one cache entry.
 */

const REFRESH_SECONDS = 20 * 60
const targets = holdings.map(({ symbol, company, cik, aliases }) => ({ symbol, company, cik, aliases }))

// Cached in Next's data cache (shared across Vercel invocations) for 20 minutes,
// then served stale while one background refresh runs. A refresh with no
// headlines at all (every headline provider failed) throws, which skips the
// cache write, so a failed refresh never replaces good news. Filings alone
// don't count: they would wipe out the headlines.
const getLiveNews = unstable_cache(
  async (): Promise<LiveNewsSet> => {
    const { items, counts } = await fetchStockNews(targets, {
      massiveKey: process.env.MASSIVE_API_KEY || process.env.POLYGON_API_KEY,
    })
    if (counts.massive + counts.yahoo === 0) {
      throw new Error("No headline provider returned any news")
    }
    return { items, fetchedAt: new Date().toISOString() }
  },
  ["portfolio-news", ...targets.map((target) => target.symbol)],
  { revalidate: REFRESH_SECONDS },
)

export async function getPortfolioNews(): Promise<PortfolioNewsResponse> {
  let live: LiveNewsSet | null = null
  try {
    live = await getLiveNews()
  } catch (err) {
    console.error("Portfolio news unavailable:", err)
  }

  // Read outside the news cache so a newly tagged post shows up on the next deploy.
  let posts: TaggedPost[] = []
  try {
    posts = await getBlogPosts()
  } catch (err) {
    console.error("Blog posts unavailable for portfolio takes:", err)
  }

  return buildNewsResponse(holdings, live, posts)
}
