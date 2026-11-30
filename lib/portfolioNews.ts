import type { Holding } from "@/lib/portfolio"
import { dedupeNews, sortNewsByDate, type NewsItem } from "@/lib/stockNews"

/** Headlines sent per holding; the page shows them under the expanded row. */
export const HEADLINES_PER_HOLDING = 3
/** Items in the merged Wire list (and the RSS feed). */
export const WIRE_SIZE = 25
/** Most Wire items from any one holding, so a busy ticker can't crowd out the rest. */
export const WIRE_PER_SYMBOL = 3

/** The fields of a blog post the tie-in reads; `tickers` is optional on every post. */
export interface TaggedPost {
  slug: string
  title: string
  date: string
  tickers?: unknown
}

/** One of the user's blog posts tagged with a holding's ticker. */
export interface Take {
  slug: string
  title: string
  /** YYYY-MM-DD */
  date: string
}

export interface LiveNewsSet {
  items: NewsItem[]
  fetchedAt: string
}

export interface PortfolioNewsResponse {
  /** Latest headlines per holding symbol (every holding has a key, possibly empty). */
  bySymbol: Record<string, NewsItem[]>
  /** Every holding's news merged, deduped across symbols, newest first, at most WIRE_PER_SYMBOL per holding. */
  wire: NewsItem[]
  /** Blog posts tagged with each symbol, newest first; only symbols with posts appear. */
  takes: Record<string, Take[]>
  /** live: headlines are from a successful fetch. unavailable: no fetch has succeeded yet. */
  status: "live" | "unavailable"
  /** ISO time of the news fetch, or null when unavailable. */
  updatedAt: string | null
}

/** Blog posts grouped by the holding tickers they are tagged with. */
export function takesByTicker(
  posts: TaggedPost[],
  symbols: string[],
): Record<string, Take[]> {
  const wanted = new Set(symbols)
  const takes: Record<string, Take[]> = {}
  for (const post of posts) {
    // Supabase rows may not have the column at all.
    if (!Array.isArray(post.tickers)) continue
    const tagged = new Set(post.tickers.map((ticker) => String(ticker).trim().toUpperCase()))
    for (const symbol of tagged) {
      if (!wanted.has(symbol)) continue
      ;(takes[symbol] ??= []).push({ slug: post.slug, title: post.title, date: post.date })
    }
  }
  for (const list of Object.values(takes)) list.sort((a, b) => b.date.localeCompare(a.date))
  return takes
}

/** Splits the fetched news into per-holding lists and the merged Wire, and attaches the tagged posts. */
export function buildNewsResponse(
  list: Pick<Holding, "symbol">[],
  live: LiveNewsSet | null,
  posts: TaggedPost[],
): PortfolioNewsResponse {
  const symbols = list.map((holding) => holding.symbol)
  const items = sortNewsByDate((live?.items ?? []).filter((item) => symbols.includes(item.symbol)))

  const bySymbol: Record<string, NewsItem[]> = {}
  for (const symbol of symbols) {
    bySymbol[symbol] = dedupeNews(items.filter((item) => item.symbol === symbol)).slice(0, HEADLINES_PER_HOLDING)
  }

  const perSymbol = new Map<string, number>()
  const wire = dedupeNews(items)
    .filter((item) => {
      const count = perSymbol.get(item.symbol) ?? 0
      perSymbol.set(item.symbol, count + 1)
      return count < WIRE_PER_SYMBOL
    })
    .slice(0, WIRE_SIZE)

  return {
    bySymbol,
    wire,
    takes: takesByTicker(posts, symbols),
    status: live ? "live" : "unavailable",
    updatedAt: live?.fetchedAt ?? null,
  }
}

export function escapeXml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;")
}

/** RSS 2.0 for the Wire: each item is a headline, its source and a link out, never the article text. */
export function buildNewsRss(
  wire: NewsItem[],
  { siteUrl, updatedAt }: { siteUrl: string; updatedAt: string | null },
): string {
  const items = wire
    .map((item) => {
      const url = escapeXml(item.url)
      return `
    <item>
      <title>${escapeXml(`[${item.symbol}] ${item.title}`)}</title>
      <link>${url}</link>
      <guid isPermaLink="true">${url}</guid>
      <pubDate>${new Date(item.publishedAt).toUTCString()}</pubDate>
      <category>${escapeXml(item.symbol)}</category>
      <description>${escapeXml(`${item.source} · ${item.symbol}`)}</description>
    </item>`
    })
    .join("")

  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>Rohan Nagpure - Portfolio Wire</title>
    <link>${siteUrl}/portfolio</link>
    <description>Headlines and SEC filings for the stocks in my portfolio.</description>
    <language>en-us</language>
    <lastBuildDate>${new Date(updatedAt ?? Date.now()).toUTCString()}</lastBuildDate>
    <atom:link href="${siteUrl}/portfolio/rss" rel="self" type="application/rss+xml"/>
    ${items}
  </channel>
</rss>`
}
