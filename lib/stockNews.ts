/**
 * Headlines and SEC filings for the /portfolio page.
 *
 * Headlines come from the first provider that has them for a symbol:
 *   1. Massive (formerly Polygon) /v2/reference/news: only when MASSIVE_API_KEY
 *      is set. One call per symbol, in holdings order. The free tier allows 5
 *      calls a minute, so it stops at the first refusal (429, or 401/403 for a
 *      bad key) and leaves the remaining symbols to Yahoo.
 *   2. Yahoo Finance per-ticker headline RSS: keyless, fills every symbol
 *      Massive did not cover. Yahoo's feeds mix in general market stories, so
 *      only headlines that name the holding (see `mentions`) are kept.
 * Filings are always added on top:
 *   3. SEC EDGAR submissions: keyless, for every holding with a CIK. The latest
 *      8-K, 10-Q and 10-K (6-K and 20-F for foreign issuers such as TSMC). Called
 *      one company at a time to stay well under the SEC's 10 requests a second.
 *
 * Every item is normalized to NewsItem and deduped by URL and normalized title.
 * Only headline metadata is kept, never article text.
 */

import { RateLimitError } from "@/lib/stockQuotes"

export interface NewsItem {
  symbol: string
  title: string
  /** Publisher, e.g. "Reuters", or "SEC EDGAR" for filings. */
  source: string
  /** Always an http(s) URL. */
  url: string
  /** ISO 8601. */
  publishedAt: string
}

export type NewsProvider = "massive" | "yahoo" | "edgar"

export interface NewsTarget {
  symbol: string
  /** Short display name used in filing titles ("Apple 10-K: Annual report"). */
  company: string
  /** SEC Central Index Key; holdings without one (index funds) get no filings. */
  cik?: number
  /** Other names headlines use for it ("Alphabet" for GOOGL); see `mentions`. */
  aliases?: string[]
}

export interface FetchStockNewsOptions {
  /** Massive API key; Massive is skipped without one. */
  massiveKey?: string
  /** Most headlines kept per symbol. */
  perSymbol?: number
  /** Most filings kept per company. */
  filingsPerCompany?: number
  /** Pause between EDGAR calls; injectable so tests don't wait. */
  sleep?: (ms: number) => Promise<void>
}

export interface StockNewsResult {
  /** Deduped within each symbol, newest first. */
  items: NewsItem[]
  /** Items each provider returned before deduping. */
  counts: Record<NewsProvider, number>
}

const REQUEST_TIMEOUT_MS = 6000
const EDGAR_SPACING_MS = 150
const YAHOO_CONCURRENCY = 4
const DEFAULT_PER_SYMBOL = 8
const DEFAULT_FILINGS_PER_COMPANY = 3
// A generic client name: EDGAR wants a descriptive User-Agent, not a default library one.
const USER_AGENT = "PortfolioNewsFeed/1.0"

export const EDGAR_SOURCE = "SEC EDGAR"

// ── Text and URL helpers ────────────────────────────────────────────────────

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
}

function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, code: string) => {
    if (code[0] === "#") {
      const point = code[1].toLowerCase() === "x" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10)
      return Number.isInteger(point) && point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : match
    }
    return NAMED_ENTITIES[code.toLowerCase()] ?? match
  })
}

const stripTags = (text: string) => text.replace(/<[^>]*>/g, " ")

/** XML element text: CDATA kept verbatim, entities decoded elsewhere, tags dropped, whitespace collapsed. */
export function decodeXmlText(raw: string): string {
  let out = ""
  let last = 0
  const cdata = /<!\[CDATA\[([\s\S]*?)\]\]>/g
  for (let match = cdata.exec(raw); match; match = cdata.exec(raw)) {
    out += decodeEntities(stripTags(raw.slice(last, match.index)))
    out += stripTags(match[1])
    last = cdata.lastIndex
  }
  out += decodeEntities(stripTags(raw.slice(last)))
  return out.replace(/\s+/g, " ").trim()
}

const cleanText = (value: unknown) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "")

const TRACKING_PARAM = /^(\.?tsrc|utm_[a-z_]+|guccounter|guce_[a-z_]+|ncid|yptr|soc_src|soc_trk)$/i

/** The URL with tracking parameters and the fragment removed; null unless it is http(s). */
export function safeUrl(value: unknown): string | null {
  if (typeof value !== "string" || value.trim() === "") return null
  let url: URL
  try {
    url = new URL(value.trim())
  } catch {
    return null
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null
  for (const key of [...url.searchParams.keys()]) {
    if (TRACKING_PARAM.test(key)) url.searchParams.delete(key)
  }
  url.hash = ""
  return url.toString()
}

/** Dedupe key for a URL: no scheme, no www, no trailing slash, no tracking parameters. */
export function canonicalUrl(url: string): string {
  const cleaned = safeUrl(url)
  if (!cleaned) return url.trim().toLowerCase()
  const parsed = new URL(cleaned)
  const host = parsed.hostname.toLowerCase().replace(/^www\./, "")
  const path = parsed.pathname.replace(/\/+$/, "")
  return `${host}${path}${parsed.search}`
}

/** Dedupe key for a headline: lowercase letters and digits only. */
export function normalizeTitle(title: string): string {
  return title
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
}

const KNOWN_SOURCES: Record<string, string> = {
  "finance.yahoo.com": "Yahoo Finance",
  "yahoo.com": "Yahoo Finance",
  "fool.com": "Motley Fool",
  "reuters.com": "Reuters",
  "bloomberg.com": "Bloomberg",
  "cnbc.com": "CNBC",
  "wsj.com": "WSJ",
  "barrons.com": "Barron's",
  "marketwatch.com": "MarketWatch",
  "investors.com": "Investor's Business Daily",
  "benzinga.com": "Benzinga",
  "seekingalpha.com": "Seeking Alpha",
  "zacks.com": "Zacks",
  "ft.com": "Financial Times",
  "businessinsider.com": "Business Insider",
  "insidermonkey.com": "Insider Monkey",
  "gurufocus.com": "GuruFocus",
  "investopedia.com": "Investopedia",
  "tipranks.com": "TipRanks",
  "thestreet.com": "TheStreet",
  "globenewswire.com": "GlobeNewswire",
  "prnewswire.com": "PR Newswire",
  "businesswire.com": "Business Wire",
  "247wallst.com": "24/7 Wall St.",
  "tikr.com": "TIKR",
  "trefis.com": "Trefis",
  "stocktwits.com": "Stocktwits",
  "proactiveinvestors.com": "Proactive Investors",
  "marketbeat.com": "MarketBeat",
  "moby.co": "Moby",
  "usatoday.com": "USA Today",
  "nytimes.com": "New York Times",
  "apnews.com": "AP",
  "axios.com": "Axios",
  "forbes.com": "Forbes",
  "fortune.com": "Fortune",
  "techcrunch.com": "TechCrunch",
  "theverge.com": "The Verge",
  "foxbusiness.com": "Fox Business",
  "investing.com": "Investing.com",
  "nasdaq.com": "Nasdaq",
  "morningstar.com": "Morningstar",
  "kiplinger.com": "Kiplinger",
  "sec.gov": EDGAR_SOURCE,
}

/** Publisher name from a link: a known outlet's name, else its bare host. */
export function sourceFromUrl(url: string): string {
  let host: string
  try {
    host = new URL(url).hostname.toLowerCase().replace(/^www\./, "")
  } catch {
    return "Unknown"
  }
  if (KNOWN_SOURCES[host]) return KNOWN_SOURCES[host]
  // Fall back to the registrable part: "markets.businessinsider.com" -> "businessinsider.com".
  const parent = host.split(".").slice(-2).join(".")
  return KNOWN_SOURCES[parent] ?? host
}

/** ISO string for a parseable date, else null. */
export function toIsoDate(value: unknown): string | null {
  if (typeof value !== "string" && typeof value !== "number") return null
  if (typeof value === "string" && value.trim() === "") return null
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? null : date.toISOString()
}

/** "just now", "5m ago", "3h ago", "2d ago", then "Nov 3" (with the year once it is not this year). */
export function formatRelativeTime(iso: string, now: number = Date.now()): string {
  const then = new Date(iso).getTime()
  if (Number.isNaN(then)) return ""
  const minutes = Math.floor((now - then) / 60_000)
  if (minutes < 1) return "just now"
  if (minutes < 60) return `${minutes}m ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h ago`
  const days = Math.floor(hours / 24)
  if (days < 7) return `${days}d ago`
  const date = new Date(then)
  const sameYear = date.getUTCFullYear() === new Date(now).getUTCFullYear()
  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    ...(sameYear ? {} : { year: "numeric" }),
    timeZone: "UTC",
  })
}

// ── Merging ─────────────────────────────────────────────────────────────────

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

/**
 * True when `title` names the target: its symbol, its company name or an
 * alias, as a whole word and ignoring case ("Nvidia" matches NVIDIA, but
 * "Metaverse" does not match Meta).
 */
export function mentions(title: string, target: Pick<NewsTarget, "symbol" | "company" | "aliases">): boolean {
  const terms = [target.symbol, target.company, ...(target.aliases ?? [])].filter((term) => term.trim() !== "")
  return terms.some((term) =>
    new RegExp(`(^|[^a-z0-9])${escapeRegExp(term.trim())}($|[^a-z0-9])`, "i").test(title),
  )
}

/**
 * Drops any item whose URL or normalized title was already seen, keeping the
 * first. With `perSymbol`, the same story may appear once under each symbol.
 */
export function dedupeNews(items: NewsItem[], { perSymbol = false }: { perSymbol?: boolean } = {}): NewsItem[] {
  const seen = new Set<string>()
  return items.filter((item) => {
    const scope = perSymbol ? `${item.symbol}|` : ""
    const urlKey = `${scope}u:${canonicalUrl(item.url)}`
    const titleKey = `${scope}t:${normalizeTitle(item.title)}`
    if (seen.has(urlKey) || seen.has(titleKey)) return false
    seen.add(urlKey)
    seen.add(titleKey)
    return true
  })
}

/** Newest first; a stable sort, so equal times keep their order. */
export function sortNewsByDate(items: NewsItem[]): NewsItem[] {
  return [...items].sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt))
}

function toNewsItem(symbol: string, title: unknown, url: unknown, publishedAt: unknown, source?: unknown): NewsItem | null {
  const cleanTitle = cleanText(title)
  const cleanUrl = safeUrl(url)
  const iso = toIsoDate(publishedAt)
  if (!cleanTitle || !cleanUrl || !iso) return null
  return {
    symbol,
    title: cleanTitle,
    source: cleanText(source) || sourceFromUrl(cleanUrl),
    url: cleanUrl,
    publishedAt: iso,
  }
}

// ── Providers ───────────────────────────────────────────────────────────────

async function request(url: string, init: { headers?: Record<string, string> } = {}): Promise<Response> {
  return fetch(url, {
    headers: { "User-Agent": USER_AGENT, ...init.headers },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  })
}

/** Massive's /v2/reference/news body -> NewsItems for `symbol`. */
export function parseMassiveNews(symbol: string, body: unknown): NewsItem[] {
  const results = (body as { results?: unknown } | null)?.results
  if (!Array.isArray(results)) return []
  const items: NewsItem[] = []
  for (const result of results as Record<string, unknown>[]) {
    const publisher = result?.publisher as { name?: unknown } | undefined
    const item = toNewsItem(symbol, result?.title, result?.article_url, result?.published_utc, publisher?.name)
    if (item) items.push(item)
  }
  return items
}

export async function fetchMassiveNews(symbol: string, apiKey: string, limit = DEFAULT_PER_SYMBOL): Promise<NewsItem[]> {
  const url =
    "https://api.massive.com/v2/reference/news" +
    `?ticker=${encodeURIComponent(symbol)}&order=desc&sort=published_utc&limit=${limit}`
  // The key goes in a header, not the URL, so it never shows up in a logged error.
  const res = await request(url, { headers: { Authorization: `Bearer ${apiKey}`, Accept: "application/json" } })
  if (res.status === 429 || res.status === 401 || res.status === 403) {
    throw new RateLimitError(`Massive refused news for ${symbol} (${res.status})`)
  }
  if (!res.ok) throw new Error(`api.massive.com responded ${res.status}`)
  return parseMassiveNews(symbol, await res.json())
}

export interface RssItem {
  title: string
  link: string
  pubDate: string
  source: string
}

/** The <item>s of an RSS 2.0 document, with text decoded; fields that are missing come back "". */
export function parseRssItems(xml: string): RssItem[] {
  const items: RssItem[] = []
  const itemPattern = /<item\b[^>]*>([\s\S]*?)<\/item>/gi
  for (let match = itemPattern.exec(xml); match; match = itemPattern.exec(xml)) {
    const block = match[1]
    const field = (tag: string) => {
      const found = block.match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, "i"))
      return found ? decodeXmlText(found[1]) : ""
    }
    items.push({ title: field("title"), link: field("link"), pubDate: field("pubDate"), source: field("source") })
  }
  return items
}

/** Yahoo's headline RSS -> NewsItems for `symbol`. Yahoo names no publisher, so it comes from the link. */
export function parseYahooNews(symbol: string, xml: string): NewsItem[] {
  const items: NewsItem[] = []
  for (const rss of parseRssItems(xml)) {
    const item = toNewsItem(symbol, rss.title, rss.link, rss.pubDate, rss.source)
    if (item) items.push(item)
  }
  return items
}

export async function fetchYahooNews(symbol: string): Promise<NewsItem[]> {
  const url = `https://feeds.finance.yahoo.com/rss/2.0/headline?s=${encodeURIComponent(symbol)}&region=US&lang=en-US`
  const res = await request(url, { headers: { Accept: "application/rss+xml, application/xml" } })
  if (!res.ok) throw new Error(`feeds.finance.yahoo.com responded ${res.status}`)
  return parseYahooNews(symbol, await res.text())
}

/** Forms shown as filings: US current, quarterly and annual reports, plus their foreign-issuer equivalents. */
const FILING_FORMS: Record<string, string> = {
  "8-K": "Current report",
  "10-Q": "Quarterly report",
  "10-K": "Annual report",
  "6-K": "Foreign issuer report",
  "20-F": "Annual report",
}

const EIGHT_K_ITEMS: Record<string, string> = {
  "1.01": "material agreement",
  "1.02": "agreement terminated",
  "1.05": "cybersecurity incident",
  "2.01": "acquisition or sale completed",
  "2.02": "results of operations",
  "2.03": "new financial obligation",
  "2.05": "restructuring costs",
  "2.06": "material impairment",
  "3.01": "listing notice",
  "3.02": "unregistered share sale",
  "3.03": "shareholder rights change",
  "4.01": "auditor change",
  "4.02": "restatement",
  "5.01": "change in control",
  "5.02": "executive or director change",
  "5.03": "charter or bylaw amendment",
  "5.07": "shareholder vote results",
  "7.01": "Regulation FD disclosure",
  "8.01": "other events",
}

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

/** "Results of operations" for an 8-K with items 2.02,9.01; "Quarterly report" for a 10-Q. */
export function describeFiling(form: string, items = ""): string {
  if (form !== "8-K") return FILING_FORMS[form] ?? form
  // 9.01 (exhibits) rides along with almost every 8-K, so it says nothing on its own.
  const labels = items
    .split(",")
    .map((code) => code.trim())
    .filter((code) => code && code !== "9.01")
    .map((code) => EIGHT_K_ITEMS[code] ?? `item ${code}`)
  if (labels.length === 0) return FILING_FORMS["8-K"]
  const shown = capitalize(labels.slice(0, 2).join(", "))
  return labels.length > 2 ? `${shown} +${labels.length - 2} more` : shown
}

/** EDGAR's submissions JSON -> the company's latest `limit` filings of the forms above. */
export function parseEdgarFilings(target: NewsTarget, body: unknown, limit = DEFAULT_FILINGS_PER_COMPANY): NewsItem[] {
  if (!target.cik) return []
  const recent = (body as { filings?: { recent?: Record<string, unknown> } } | null)?.filings?.recent
  if (!recent) return []
  const column = (name: string): unknown[] => (Array.isArray(recent[name]) ? (recent[name] as unknown[]) : [])
  const forms = column("form")
  const accessions = column("accessionNumber")
  const documents = column("primaryDocument")
  const accepted = column("acceptanceDateTime")
  const filed = column("filingDate")
  const itemCodes = column("items")

  const filings: NewsItem[] = []
  forms.forEach((form, i) => {
    if (typeof form !== "string" || !FILING_FORMS[form]) return
    const accession = cleanText(accessions[i])
    if (!/^\d{10}-\d{2}-\d{6}$/.test(accession)) return
    const folder = `https://www.sec.gov/Archives/edgar/data/${target.cik}/${accession.replace(/-/g, "")}`
    const document = cleanText(documents[i])
    const url = document ? `${folder}/${encodeURI(document)}` : `${folder}/${accession}-index.htm`
    const filedDate = cleanText(filed[i])
    const publishedAt = toIsoDate(accepted[i]) ?? (filedDate ? toIsoDate(`${filedDate}T00:00:00Z`) : null)
    const title = `${target.company} ${form}: ${describeFiling(form, cleanText(itemCodes[i]))}`
    const item = toNewsItem(target.symbol, title, url, publishedAt, EDGAR_SOURCE)
    if (item) filings.push(item)
  })
  return sortNewsByDate(filings).slice(0, limit)
}

export async function fetchEdgarFilings(target: NewsTarget, limit = DEFAULT_FILINGS_PER_COMPANY): Promise<NewsItem[]> {
  if (!target.cik) return []
  const url = `https://data.sec.gov/submissions/CIK${String(target.cik).padStart(10, "0")}.json`
  const res = await request(url, { headers: { Accept: "application/json" } })
  if (!res.ok) throw new Error(`data.sec.gov responded ${res.status} for ${target.symbol}`)
  return parseEdgarFilings(target, await res.json(), limit)
}

// ── The chain ───────────────────────────────────────────────────────────────

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

const errorMessage = (err: unknown) => (err instanceof Error ? err.message : String(err))

/** Runs `fn` over `inputs` with at most `limit` calls in flight; results keep input order. */
async function settleWithLimit<T, R>(
  inputs: T[],
  limit: number,
  fn: (input: T) => Promise<R>,
): Promise<PromiseSettledResult<R>[]> {
  const results: PromiseSettledResult<R>[] = new Array(inputs.length)
  let next = 0
  const worker = async () => {
    while (next < inputs.length) {
      const i = next++
      try {
        results[i] = { status: "fulfilled", value: await fn(inputs[i]) }
      } catch (reason) {
        results[i] = { status: "rejected", reason }
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, inputs.length) }, worker))
  return results
}

/**
 * Headlines and filings for every target, deduped within each symbol and
 * newest first. Never throws: a provider that fails is logged and skipped, and
 * `counts` says what each one returned.
 */
export async function fetchStockNews(
  targets: NewsTarget[],
  {
    massiveKey,
    perSymbol = DEFAULT_PER_SYMBOL,
    filingsPerCompany = DEFAULT_FILINGS_PER_COMPANY,
    sleep = defaultSleep,
  }: FetchStockNewsOptions = {},
): Promise<StockNewsResult> {
  const counts: Record<NewsProvider, number> = { massive: 0, yahoo: 0, edgar: 0 }

  const headlines = async (): Promise<NewsItem[]> => {
    const found: NewsItem[] = []
    const covered = new Set<string>()

    if (massiveKey) {
      for (const target of targets) {
        try {
          const items = (await fetchMassiveNews(target.symbol, massiveKey, perSymbol)).slice(0, perSymbol)
          counts.massive += items.length
          if (items.length > 0) {
            found.push(...items)
            covered.add(target.symbol)
          }
        } catch (err) {
          console.warn(`Massive news failed for ${target.symbol}:`, errorMessage(err))
          if (err instanceof RateLimitError) break
        }
      }
    }

    const rest = targets.filter((target) => !covered.has(target.symbol))
    const results = await settleWithLimit(rest, YAHOO_CONCURRENCY, (target) => fetchYahooNews(target.symbol))
    results.forEach((result, i) => {
      if (result.status === "fulfilled") {
        const items = result.value.filter((item) => mentions(item.title, rest[i])).slice(0, perSymbol)
        counts.yahoo += items.length
        found.push(...items)
      } else {
        console.warn(`Yahoo news failed for ${rest[i].symbol}:`, errorMessage(result.reason))
      }
    })
    return found
  }

  const filings = async (): Promise<NewsItem[]> => {
    const found: NewsItem[] = []
    const companies = targets.filter((target) => target.cik)
    for (const [i, target] of companies.entries()) {
      if (i > 0) await sleep(EDGAR_SPACING_MS)
      try {
        const items = await fetchEdgarFilings(target, filingsPerCompany)
        counts.edgar += items.length
        found.push(...items)
      } catch (err) {
        console.warn(`EDGAR filings failed for ${target.symbol}:`, errorMessage(err))
      }
    }
    return found
  }

  const [headlineItems, filingItems] = await Promise.all([headlines(), filings()])
  // Headlines first, so a publisher's own copy wins over any duplicate after it.
  const items = sortNewsByDate(dedupeNews([...headlineItems, ...filingItems], { perSymbol: true }))
  return { items, counts }
}
