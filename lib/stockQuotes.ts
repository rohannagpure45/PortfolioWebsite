/**
 * Live stock quotes for the /portfolio page.
 *
 * Providers are tried in order and each later one only fills the symbols the
 * earlier ones missed:
 *   1. CNBC quote service: keyless, every symbol in one request.
 *   2. Nasdaq quote API: keyless, one request per symbol.
 *   3. Alpha Vantage: only when ALPHA_VANTAGE_API_KEY is set. The free tier
 *      allows about one request per second and 25 per day, so it is called one
 *      symbol at a time and abandoned at the first rate-limit reply.
 */

export interface Quote {
  symbol: string
  price: number
  /** Percent change on the day: -1.11 means -1.11%. */
  change: number
}

export type QuoteProvider = "cnbc" | "nasdaq" | "alphavantage"

export interface ProviderQuote extends Quote {
  provider: QuoteProvider
}

export type NasdaqAssetClass = "stocks" | "etf"

export interface FetchLiveQuotesOptions {
  alphaVantageKey?: string
  /** Nasdaq's API returns nothing for an ETF asked for as a stock; defaults to "stocks". */
  nasdaqAssetClasses?: Record<string, NasdaqAssetClass>
  /** Pause between Alpha Vantage calls; injectable so tests don't wait. */
  sleep?: (ms: number) => Promise<void>
}

const REQUEST_TIMEOUT_MS = 6000
const ALPHA_VANTAGE_SPACING_MS = 1100
const REQUEST_HEADERS = {
  "User-Agent": "rohannagpure-portfolio/1.0",
  Accept: "application/json",
}

export class RateLimitError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "RateLimitError"
  }
}

/** Parses "$1,234.50", "+5.03%", "-1.11" and plain numbers; null if not a finite number. */
export function parseNumber(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null
  if (typeof value !== "string") return null
  const cleaned = value.replace(/[$,%+\s]/g, "")
  if (cleaned === "") return null
  const parsed = Number(cleaned)
  return Number.isFinite(parsed) ? parsed : null
}

/** Percent change; "UNCH" (unchanged) reads as 0. */
function parseChange(value: unknown): number | null {
  if (typeof value === "string" && /^unch/i.test(value.trim())) return 0
  return parseNumber(value)
}

function toQuote(symbol: unknown, price: unknown, change: unknown): Quote | null {
  if (typeof symbol !== "string" || symbol.trim() === "") return null
  const parsedPrice = parseNumber(price)
  const parsedChange = parseChange(change)
  if (parsedPrice === null || parsedPrice <= 0 || parsedChange === null) return null
  return { symbol: symbol.trim().toUpperCase(), price: parsedPrice, change: parsedChange }
}

async function getJson(url: string): Promise<unknown> {
  const res = await fetch(url, {
    headers: REQUEST_HEADERS,
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  })
  if (!res.ok) throw new Error(`${new URL(url).host} responded ${res.status}`)
  return res.json()
}

export async function fetchCnbcQuotes(symbols: string[]): Promise<Quote[]> {
  if (symbols.length === 0) return []
  const url =
    "https://quote.cnbc.com/quote-html-webservice/restQuote/symbolType/symbol" +
    `?symbols=${encodeURIComponent(symbols.join("|"))}` +
    "&requestMethod=itv&noform=1&partnerId=2&fund=1&exthrs=1&output=json"
  const body = (await getJson(url)) as {
    FormattedQuoteResult?: { FormattedQuote?: unknown }
  }
  const raw = body?.FormattedQuoteResult?.FormattedQuote
  // A single-symbol request can come back as an object instead of an array.
  const items = Array.isArray(raw) ? raw : raw ? [raw] : []

  const quotes: Quote[] = []
  for (const item of items as Record<string, unknown>[]) {
    // code 0 is a real quote; unknown symbols come back with code 1 and no price.
    if (String(item?.code) !== "0") continue
    const quote = toQuote(item.symbol, item.last, item.change_pct)
    if (quote) quotes.push(quote)
  }
  return quotes
}

export async function fetchNasdaqQuote(
  symbol: string,
  assetClass: NasdaqAssetClass = "stocks",
): Promise<Quote | null> {
  const url = `https://api.nasdaq.com/api/quote/${encodeURIComponent(symbol)}/info?assetclass=${assetClass}`
  const body = (await getJson(url)) as {
    data?: { primaryData?: { lastSalePrice?: unknown; percentageChange?: unknown } } | null
  }
  const primary = body?.data?.primaryData
  if (!primary) return null
  return toQuote(symbol, primary.lastSalePrice, primary.percentageChange)
}

export async function fetchAlphaVantageQuote(symbol: string, apiKey: string): Promise<Quote | null> {
  const url =
    "https://www.alphavantage.co/query?function=GLOBAL_QUOTE" +
    `&symbol=${encodeURIComponent(symbol)}&apikey=${encodeURIComponent(apiKey)}`
  const body = (await getJson(url)) as Record<string, unknown>
  // Rate limits and bad keys come back as 200s with a message instead of data.
  if (body?.Note || body?.Information || body?.["Error Message"]) {
    throw new RateLimitError(`Alpha Vantage refused ${symbol}`)
  }
  const quote = body?.["Global Quote"] as Record<string, unknown> | undefined
  if (!quote) return null
  return toQuote(symbol, quote["05. price"], quote["10. change percent"])
}

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

/**
 * Returns a live quote for as many of `symbols` as the providers can supply,
 * keyed by symbol. Never throws; a symbol no provider could price is left out.
 */
export async function fetchLiveQuotes(
  symbols: string[],
  { alphaVantageKey, nasdaqAssetClasses = {}, sleep = defaultSleep }: FetchLiveQuotesOptions = {},
): Promise<Record<string, ProviderQuote>> {
  const wanted = new Set(symbols)
  const found: Record<string, ProviderQuote> = {}
  const record = (quote: Quote | null, provider: QuoteProvider) => {
    if (quote && wanted.has(quote.symbol) && !found[quote.symbol]) {
      found[quote.symbol] = { ...quote, provider }
    }
  }
  const missing = () => symbols.filter((symbol) => !found[symbol])

  try {
    for (const quote of await fetchCnbcQuotes(symbols)) record(quote, "cnbc")
  } catch (err) {
    console.warn("CNBC quotes failed:", err)
  }

  const afterCnbc = missing()
  if (afterCnbc.length > 0) {
    const results = await Promise.allSettled(
      afterCnbc.map((symbol) => fetchNasdaqQuote(symbol, nasdaqAssetClasses[symbol])),
    )
    results.forEach((result, i) => {
      if (result.status === "fulfilled") record(result.value, "nasdaq")
      else console.warn(`Nasdaq quote failed for ${afterCnbc[i]}:`, result.reason)
    })
  }

  const afterNasdaq = missing()
  if (alphaVantageKey && afterNasdaq.length > 0) {
    for (const [i, symbol] of afterNasdaq.entries()) {
      if (i > 0) await sleep(ALPHA_VANTAGE_SPACING_MS)
      try {
        record(await fetchAlphaVantageQuote(symbol, alphaVantageKey), "alphavantage")
      } catch (err) {
        console.warn(`Alpha Vantage quote failed for ${symbol}:`, err)
        if (err instanceof RateLimitError) break
      }
    }
  }

  return found
}
