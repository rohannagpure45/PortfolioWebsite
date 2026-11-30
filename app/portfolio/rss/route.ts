import { SITE_URL } from "@/lib/site"
import { buildNewsRss } from "@/lib/portfolioNews"
import { getPortfolioNews } from "@/lib/portfolioNewsCache"

// Always run per request; the news fetch itself is cached in lib/portfolioNewsCache.ts.
export const dynamic = "force-dynamic"

/** RSS 2.0 feed of the /portfolio Wire: headlines and filings across every holding. */
export async function GET() {
  const news = await getPortfolioNews()
  return new Response(buildNewsRss(news.wire, { siteUrl: SITE_URL, updatedAt: news.updatedAt }), {
    headers: {
      "Content-Type": "application/rss+xml; charset=utf-8",
      "Cache-Control": "public, max-age=900",
    },
  })
}
