import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import {
  canonicalUrl,
  decodeXmlText,
  dedupeNews,
  describeFiling,
  EDGAR_SOURCE,
  fetchMassiveNews,
  fetchStockNews,
  formatRelativeTime,
  mentions,
  normalizeTitle,
  parseEdgarFilings,
  parseMassiveNews,
  parseRssItems,
  parseYahooNews,
  safeUrl,
  sortNewsByDate,
  sourceFromUrl,
  type NewsItem,
  type NewsTarget,
} from "@/lib/stockNews"
import { RateLimitError } from "@/lib/stockQuotes"

const mockFetch = vi.fn()

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } })
}

function xmlResponse(body: string, status = 200) {
  return new Response(body, { status, headers: { "Content-Type": "application/xml" } })
}

interface RssFixture {
  title: string
  link: string
  pubDate?: string
}

function yahooXml(items: RssFixture[]) {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<rss version="2.0">
  <channel>
    <description>Latest Financial News</description>
    ${items
      .map(
        (item) => `<item>
      <description>Article text that must never be shown.</description>
      <guid isPermaLink="false">${Math.random()}</guid>
      <link>${item.link}</link>
      ${item.pubDate === undefined ? "" : `<pubDate>${item.pubDate}</pubDate>`}
      <title>${item.title}</title>
    </item>`,
      )
      .join("\n")}
  </channel>
</rss>`
}

function massiveBody(results: Record<string, unknown>[]) {
  return { status: "OK", count: results.length, results }
}

function massiveResult(title: string, url: string, published: string, publisher = "Reuters") {
  return {
    id: url,
    title,
    article_url: url,
    published_utc: published,
    publisher: { name: publisher, homepage_url: "https://example.com" },
    description: "Article text that must never be shown.",
    tickers: ["NVDA"],
  }
}

interface FilingFixture {
  form: string
  accession: string
  doc?: string
  accepted?: string
  filed?: string
  items?: string
}

function edgarBody(filings: FilingFixture[]) {
  return {
    cik: "0000320193",
    name: "Apple Inc.",
    filings: {
      recent: {
        form: filings.map((f) => f.form),
        accessionNumber: filings.map((f) => f.accession),
        primaryDocument: filings.map((f) => f.doc ?? ""),
        acceptanceDateTime: filings.map((f) => f.accepted ?? ""),
        filingDate: filings.map((f) => f.filed ?? "2026-11-02"),
        items: filings.map((f) => f.items ?? ""),
      },
    },
  }
}

const isMassive = (url: string) => url.includes("api.massive.com")
const isYahoo = (url: string) => url.includes("feeds.finance.yahoo.com")
const isEdgar = (url: string) => url.includes("data.sec.gov")
const yahooSymbol = (url: string) => new URL(url).searchParams.get("s")
const massiveSymbol = (url: string) => new URL(url).searchParams.get("ticker")
const calls = (match: (url: string) => boolean) =>
  mockFetch.mock.calls.map(([url]) => String(url)).filter(match)

const apple: NewsTarget = { symbol: "AAPL", company: "Apple", cik: 320193 }
const nvidia: NewsTarget = { symbol: "NVDA", company: "NVIDIA", cik: 1045810 }
const voo: NewsTarget = { symbol: "VOO", company: "S&P 500 (Vanguard ETF)", aliases: ["S&P 500"] }

const item = (overrides: Partial<NewsItem>): NewsItem => ({
  symbol: "AAPL",
  title: "Apple ships a thing",
  source: "Reuters",
  url: "https://www.reuters.com/a",
  publishedAt: "2026-11-30T12:00:00.000Z",
  ...overrides,
})

beforeEach(() => {
  mockFetch.mockReset()
  vi.stubGlobal("fetch", mockFetch)
  vi.spyOn(console, "warn").mockImplementation(() => {})
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe("decodeXmlText", () => {
  it("keeps CDATA verbatim and decodes entities outside it", () => {
    expect(decodeXmlText("<![CDATA[S&P 500 <b>rally</b>]]>")).toBe("S&P 500 rally")
    expect(decodeXmlText("S&amp;P &lt;3 &#8217;s &#x2014; &quot;ok&quot;")).toBe("S&P <3 ’s — \"ok\"")
  })

  it("collapses whitespace and leaves unknown entities alone", () => {
    expect(decodeXmlText("  two\n   lines &bogus; ")).toBe("two lines &bogus;")
  })
})

describe("safeUrl and canonicalUrl", () => {
  it("strips tracking parameters and the fragment", () => {
    expect(safeUrl("https://finance.yahoo.com/a.html?.tsrc=rss&utm_source=x&id=7#top")).toBe(
      "https://finance.yahoo.com/a.html?id=7",
    )
  })

  it.each(["javascript:alert(1)", "data:text/html,hi", "ftp://x.com/a", "not a url", "", null, 42])(
    "rejects %j",
    (value) => {
      expect(safeUrl(value)).toBeNull()
    },
  )

  it("treats www, scheme, trailing slash and tracking as the same URL", () => {
    expect(canonicalUrl("https://www.fool.com/a/b/?.tsrc=rss")).toBe(canonicalUrl("http://fool.com/a/b"))
  })
})

describe("normalizeTitle", () => {
  it("ignores case, punctuation, quotes and accents", () => {
    expect(normalizeTitle("Nvidia’s Café: “Up 5%!”")).toBe(normalizeTitle("NVIDIA's cafe - up 5%"))
  })
})

describe("sourceFromUrl", () => {
  it.each([
    ["https://finance.yahoo.com/news/x.html", "Yahoo Finance"],
    ["https://www.fool.com/investing/x/", "Motley Fool"],
    ["https://markets.businessinsider.com/news/x", "Business Insider"],
    ["https://www.sec.gov/Archives/edgar/data/1/2/x.htm", EDGAR_SOURCE],
    ["https://www.smallblog.io/post", "smallblog.io"],
  ])("%s -> %s", (url, source) => {
    expect(sourceFromUrl(url)).toBe(source)
  })
})

describe("mentions", () => {
  it("matches the symbol, company or an alias as a whole word, ignoring case", () => {
    expect(mentions("Nvidia beats estimates", nvidia)).toBe(true)
    expect(mentions("Why NVDA could double", nvidia)).toBe(true)
    expect(mentions("The S&P 500 just did something rare", voo)).toBe(true)
  })

  it("rejects unrelated headlines and partial words", () => {
    expect(mentions("Spain's election rally comes with an asterisk", nvidia)).toBe(false)
    expect(mentions("Metaverse spending slows", { symbol: "META", company: "Meta" })).toBe(false)
    expect(mentions("Pineapple prices jump", apple)).toBe(false)
  })
})

describe("formatRelativeTime", () => {
  const now = Date.parse("2026-11-30T12:00:00Z")
  it.each([
    ["2026-11-30T11:59:40Z", "just now"],
    ["2026-11-30T11:55:00Z", "5m ago"],
    ["2026-11-30T09:00:00Z", "3h ago"],
    ["2026-11-28T12:00:00Z", "2d ago"],
    ["2026-11-03T12:00:00Z", "Nov 3"],
    ["2025-12-03T12:00:00Z", "Dec 3, 2025"],
    ["garbage", ""],
  ])("%s -> %s", (iso, expected) => {
    expect(formatRelativeTime(iso, now)).toBe(expected)
  })
})

describe("parseRssItems / parseYahooNews", () => {
  it("parses items, decodes text and drops the article description", () => {
    const xml = yahooXml([
      {
        title: "<![CDATA[Apple & the AI race]]>",
        link: "https://finance.yahoo.com/news/apple-ai.html?.tsrc=rss",
        pubDate: "Mon, 30 Nov 2026 16:05:38 +0000",
      },
      { title: "Apple&apos;s &quot;quiet&quot; quarter", link: "https://www.fool.com/a/", pubDate: "Mon, 30 Nov 2026 15:00:00 +0000" },
    ])

    expect(parseRssItems(xml)).toHaveLength(2)
    expect(parseYahooNews("AAPL", xml)).toEqual([
      {
        symbol: "AAPL",
        title: "Apple & the AI race",
        source: "Yahoo Finance",
        url: "https://finance.yahoo.com/news/apple-ai.html",
        publishedAt: "2026-11-30T16:05:38.000Z",
      },
      {
        symbol: "AAPL",
        title: "Apple's \"quiet\" quarter",
        source: "Motley Fool",
        url: "https://www.fool.com/a/",
        publishedAt: "2026-11-30T15:00:00.000Z",
      },
    ])
  })

  it("skips items with an unsafe link, no title or no usable date", () => {
    const xml = yahooXml([
      { title: "Bad link", link: "javascript:alert(1)", pubDate: "Mon, 30 Nov 2026 16:05:38 +0000" },
      { title: "", link: "https://a.com/1", pubDate: "Mon, 30 Nov 2026 16:05:38 +0000" },
      { title: "No date", link: "https://a.com/2" },
      { title: "Bad date", link: "https://a.com/3", pubDate: "someday" },
      { title: "Good", link: "https://a.com/4", pubDate: "Mon, 30 Nov 2026 16:05:38 +0000" },
    ])
    expect(parseYahooNews("AAPL", xml).map((i) => i.title)).toEqual(["Good"])
  })

  it("returns nothing for a body with no items", () => {
    expect(parseYahooNews("AAPL", "<html>rate limited</html>")).toEqual([])
  })
})

describe("parseMassiveNews", () => {
  it("normalizes results and keeps the publisher name", () => {
    const body = massiveBody([
      massiveResult("Nvidia unveils a chip", "https://www.reuters.com/n1?utm_source=massive", "2026-11-30T14:00:00Z"),
      { title: "No URL", published_utc: "2026-11-30T14:00:00Z" },
      { ...massiveResult("No publisher", "https://www.cnbc.com/n2", "2026-11-30T13:00:00Z"), publisher: undefined },
    ])
    expect(parseMassiveNews("NVDA", body)).toEqual([
      {
        symbol: "NVDA",
        title: "Nvidia unveils a chip",
        source: "Reuters",
        url: "https://www.reuters.com/n1",
        publishedAt: "2026-11-30T14:00:00.000Z",
      },
      {
        symbol: "NVDA",
        title: "No publisher",
        source: "CNBC",
        url: "https://www.cnbc.com/n2",
        publishedAt: "2026-11-30T13:00:00.000Z",
      },
    ])
  })

  it.each([null, {}, { results: "nope" }])("returns nothing for %j", (body) => {
    expect(parseMassiveNews("NVDA", body)).toEqual([])
  })
})

describe("fetchMassiveNews", () => {
  it("sends the key as a bearer token, never in the URL", async () => {
    mockFetch.mockResolvedValueOnce(jsonResponse(massiveBody([])))
    await fetchMassiveNews("NVDA", "secret-key", 5)
    const [url, init] = mockFetch.mock.calls[0]
    expect(String(url)).toContain("/v2/reference/news?ticker=NVDA")
    expect(String(url)).toContain("limit=5")
    expect(String(url)).not.toContain("secret-key")
    expect(init.headers.Authorization).toBe("Bearer secret-key")
  })

  it.each([429, 401, 403])("throws RateLimitError on %i", async (status) => {
    mockFetch.mockResolvedValueOnce(jsonResponse({ status: "ERROR" }, status))
    await expect(fetchMassiveNews("NVDA", "k")).rejects.toBeInstanceOf(RateLimitError)
  })
})

describe("describeFiling", () => {
  it.each([
    ["10-K", "", "Annual report"],
    ["10-Q", "", "Quarterly report"],
    ["20-F", "", "Annual report"],
    ["6-K", "", "Foreign issuer report"],
    ["8-K", "2.02,9.01", "Results of operations"],
    ["8-K", "9.01", "Current report"],
    ["8-K", "", "Current report"],
    ["8-K", "5.02,8.01", "Executive or director change, other events"],
    ["8-K", "1.01,3.02,3.03,5.03,7.01,8.01,9.01", "Material agreement, unregistered share sale +4 more"],
    ["8-K", "6.10", "Item 6.10"],
  ])("%s %s -> %s", (form, items, expected) => {
    expect(describeFiling(form, items)).toBe(expected)
  })
})

describe("parseEdgarFilings", () => {
  const body = edgarBody([
    { form: "4", accession: "0001140361-26-045775", doc: "xslF345X06/form4.xml", accepted: "2026-11-25T23:30:25.000Z" },
    { form: "8-K", accession: "0001140361-26-042798", doc: "ef20085077_8k.htm", accepted: "2026-11-09T21:30:40.000Z", items: "8.01,9.01" },
    { form: "10-K", accession: "0000320193-26-000026", doc: "aapl-20260926.htm", accepted: "2026-11-03T13:05:15.000Z" },
    { form: "8-K/A", accession: "0000320193-26-000025", doc: "a.htm", accepted: "2026-11-02T22:00:00.000Z" },
    { form: "8-K", accession: "0000320193-26-000024", doc: "aapl-20261102.htm", accepted: "2026-11-02T21:30:23.000Z", items: "2.02,9.01" },
    { form: "10-Q", accession: "0000320193-26-000020", filed: "2026-07-31" },
  ])

  it("keeps the latest 8-K, 10-Q and 10-K filings with links into the archive", () => {
    expect(parseEdgarFilings(apple, body)).toEqual([
      {
        symbol: "AAPL",
        title: "Apple 8-K: Other events",
        source: EDGAR_SOURCE,
        url: "https://www.sec.gov/Archives/edgar/data/320193/000114036126042798/ef20085077_8k.htm",
        publishedAt: "2026-11-09T21:30:40.000Z",
      },
      {
        symbol: "AAPL",
        title: "Apple 10-K: Annual report",
        source: EDGAR_SOURCE,
        url: "https://www.sec.gov/Archives/edgar/data/320193/000032019326000026/aapl-20260926.htm",
        publishedAt: "2026-11-03T13:05:15.000Z",
      },
      {
        symbol: "AAPL",
        title: "Apple 8-K: Results of operations",
        source: EDGAR_SOURCE,
        url: "https://www.sec.gov/Archives/edgar/data/320193/000032019326000024/aapl-20261102.htm",
        publishedAt: "2026-11-02T21:30:23.000Z",
      },
    ])
  })

  it("falls back to the filing date and the index page when fields are missing", () => {
    const [tenQ] = parseEdgarFilings(apple, body, 10).filter((f) => f.title.includes("10-Q"))
    expect(tenQ.publishedAt).toBe("2026-07-31T00:00:00.000Z")
    expect(tenQ.url).toBe("https://www.sec.gov/Archives/edgar/data/320193/000032019326000020/0000320193-26-000020-index.htm")
  })

  it("returns nothing without a CIK or a filings list", () => {
    expect(parseEdgarFilings(voo, body)).toEqual([])
    expect(parseEdgarFilings(apple, { filings: {} })).toEqual([])
    expect(parseEdgarFilings(apple, null)).toEqual([])
  })
})

describe("dedupeNews", () => {
  it("drops repeats by URL (ignoring tracking) or by normalized title, keeping the first", () => {
    const items = [
      item({ title: "Apple ships a thing", url: "https://www.reuters.com/a", source: "Reuters" }),
      item({ title: "Totally different words", url: "https://reuters.com/a/?utm_source=x", source: "Yahoo Finance" }),
      item({ title: "APPLE ships a thing!", url: "https://other.com/b", source: "Other" }),
      item({ title: "Apple opens a store", url: "https://other.com/c" }),
    ]
    expect(dedupeNews(items).map((i) => i.source)).toEqual(["Reuters", "Reuters"])
    expect(dedupeNews(items).map((i) => i.url)).toEqual(["https://www.reuters.com/a", "https://other.com/c"])
  })

  it("lets the same story appear once per symbol with perSymbol", () => {
    const items = [
      item({ symbol: "NVDA", url: "https://x.com/story" }),
      item({ symbol: "TSM", url: "https://x.com/story" }),
      item({ symbol: "TSM", url: "https://x.com/story" }),
    ]
    expect(dedupeNews(items, { perSymbol: true }).map((i) => i.symbol)).toEqual(["NVDA", "TSM"])
    expect(dedupeNews(items).map((i) => i.symbol)).toEqual(["NVDA"])
  })
})

describe("sortNewsByDate", () => {
  it("orders newest first without mutating the input", () => {
    const items = [
      item({ url: "https://a.com/old", publishedAt: "2026-11-01T00:00:00Z" }),
      item({ url: "https://a.com/new", publishedAt: "2026-11-30T00:00:00Z" }),
    ]
    expect(sortNewsByDate(items).map((i) => i.url)).toEqual(["https://a.com/new", "https://a.com/old"])
    expect(items[0].url).toBe("https://a.com/old")
  })
})

describe("fetchStockNews", () => {
  const noSleep = vi.fn(async () => {})

  const yahooFor = (symbol: string, titles: string[]) =>
    yahooXml(
      titles.map((title, i) => ({
        title,
        link: `https://finance.yahoo.com/${symbol}/${i}.html`,
        pubDate: new Date(Date.UTC(2026, 10, 30, 12 - i)).toUTCString(),
      })),
    )

  const edgarFor = () =>
    edgarBody([
      { form: "8-K", accession: "0000000001-26-000001", doc: "a.htm", accepted: "2026-11-20T21:30:00.000Z", items: "2.02,9.01" },
    ])

  beforeEach(() => noSleep.mockClear())

  it("without a key uses Yahoo for every symbol and EDGAR only for companies with a CIK", async () => {
    mockFetch.mockImplementation(async (url: string) => {
      if (isYahoo(url)) {
        const symbol = yahooSymbol(url)!
        return xmlResponse(yahooFor(symbol, symbol === "VOO" ? ["S&P 500 hits a record"] : [`${symbol === "AAPL" ? "Apple" : "Nvidia"} rises`]))
      }
      if (isEdgar(url)) return jsonResponse(edgarFor())
      throw new Error(`unexpected ${url}`)
    })

    const { items, counts } = await fetchStockNews([apple, nvidia, voo], { sleep: noSleep })

    expect(calls(isMassive)).toHaveLength(0)
    expect(calls(isYahoo).map(yahooSymbol).sort()).toEqual(["AAPL", "NVDA", "VOO"])
    expect(calls(isEdgar)).toEqual([
      "https://data.sec.gov/submissions/CIK0000320193.json",
      "https://data.sec.gov/submissions/CIK0001045810.json",
    ])
    expect(noSleep).toHaveBeenCalledTimes(1)
    expect(counts).toEqual({ massive: 0, yahoo: 3, edgar: 2 })
    expect(items.map((i) => `${i.symbol}:${i.source}`)).toEqual([
      "AAPL:Yahoo Finance",
      "NVDA:Yahoo Finance",
      "VOO:Yahoo Finance",
      "AAPL:SEC EDGAR",
      "NVDA:SEC EDGAR",
    ])
    expect(items.find((i) => i.source === EDGAR_SOURCE)?.title).toBe("Apple 8-K: Results of operations")
  })

  it("uses Massive while it answers, stops at a 429 and lets Yahoo fill the rest", async () => {
    mockFetch.mockImplementation(async (url: string) => {
      if (isMassive(url)) {
        if (massiveSymbol(url) === "AAPL") {
          return jsonResponse(massiveBody([massiveResult("Apple beats", "https://www.reuters.com/apple", "2026-11-30T15:00:00Z")]))
        }
        return jsonResponse({ status: "ERROR" }, 429)
      }
      if (isYahoo(url)) return xmlResponse(yahooFor(yahooSymbol(url)!, ["Nvidia slips", "S&P 500 flat"]))
      if (isEdgar(url)) return jsonResponse(edgarBody([]))
      throw new Error(`unexpected ${url}`)
    })

    const { items, counts } = await fetchStockNews([apple, nvidia, voo], { massiveKey: "k", sleep: noSleep })

    // Called for AAPL and NVDA, then abandoned: VOO never reaches Massive.
    expect(calls(isMassive).map(massiveSymbol)).toEqual(["AAPL", "NVDA"])
    expect(calls(isYahoo).map(yahooSymbol).sort()).toEqual(["NVDA", "VOO"])
    expect(counts.massive).toBe(1)
    expect(items.filter((i) => i.symbol === "AAPL").map((i) => i.source)).toEqual(["Reuters"])
    expect(items.filter((i) => i.symbol === "NVDA").map((i) => i.title)).toEqual(["Nvidia slips"])
    expect(items.filter((i) => i.symbol === "VOO").map((i) => i.title)).toEqual(["S&P 500 flat"])
  })

  it("falls back to Yahoo for a symbol Massive has no news for, and keeps going after other errors", async () => {
    mockFetch.mockImplementation(async (url: string) => {
      if (isMassive(url)) {
        if (massiveSymbol(url) === "AAPL") return jsonResponse(massiveBody([]))
        if (massiveSymbol(url) === "NVDA") return jsonResponse({}, 500)
        return jsonResponse(massiveBody([massiveResult("S&P 500 record", "https://www.cnbc.com/spx", "2026-11-30T15:00:00Z")]))
      }
      if (isYahoo(url)) return xmlResponse(yahooFor(yahooSymbol(url)!, ["Apple and Nvidia move"]))
      if (isEdgar(url)) return jsonResponse(edgarBody([]))
      throw new Error(`unexpected ${url}`)
    })

    const { counts } = await fetchStockNews([apple, nvidia, voo], { massiveKey: "k", sleep: noSleep })

    expect(calls(isMassive).map(massiveSymbol)).toEqual(["AAPL", "NVDA", "VOO"])
    expect(calls(isYahoo).map(yahooSymbol).sort()).toEqual(["AAPL", "NVDA"])
    expect(counts).toEqual({ massive: 1, yahoo: 2, edgar: 0 })
  })

  it("keeps only Yahoo headlines that name the holding", async () => {
    mockFetch.mockImplementation(async (url: string) => {
      if (isYahoo(url)) {
        return xmlResponse(
          yahooFor("NVDA", ["Spain's election rally", "Nvidia's loss is the SOX's gain", "Chip stocks rally, just not NVDA"]),
        )
      }
      if (isEdgar(url)) return jsonResponse(edgarBody([]))
      throw new Error(`unexpected ${url}`)
    })

    const { items } = await fetchStockNews([nvidia], { sleep: noSleep })
    expect(items.map((i) => i.title)).toEqual(["Nvidia's loss is the SOX's gain", "Chip stocks rally, just not NVDA"])
  })

  it("dedupes within a symbol and caps headlines per symbol", async () => {
    const titles = ["Apple one", "Apple two", "Apple three", "Apple four"]
    mockFetch.mockImplementation(async (url: string) => {
      if (isYahoo(url)) {
        return xmlResponse(
          yahooXml([
            ...titles.map((title, i) => ({
              title,
              link: `https://finance.yahoo.com/a/${i}.html?.tsrc=rss`,
              pubDate: new Date(Date.UTC(2026, 10, 30, 12 - i)).toUTCString(),
            })),
            // The same story again, under a tracking link.
            { title: "APPLE ONE", link: "https://finance.yahoo.com/a/0.html?.tsrc=other", pubDate: "Mon, 30 Nov 2026 13:00:00 +0000" },
          ]),
        )
      }
      if (isEdgar(url)) return jsonResponse(edgarBody([]))
      throw new Error(`unexpected ${url}`)
    })

    const { items } = await fetchStockNews([apple], { perSymbol: 3, sleep: noSleep })
    expect(items.map((i) => i.title)).toEqual(["Apple one", "Apple two", "Apple three"])
  })

  it("never throws: failed providers are logged and the rest still return", async () => {
    mockFetch.mockImplementation(async (url: string) => {
      if (isYahoo(url)) {
        if (yahooSymbol(url) === "AAPL") throw new TypeError("fetch failed")
        return xmlResponse(yahooFor("NVDA", ["Nvidia rises"]))
      }
      if (isEdgar(url)) return new Response("Forbidden", { status: 403 })
      throw new Error(`unexpected ${url}`)
    })

    const { items, counts } = await fetchStockNews([apple, nvidia], { sleep: noSleep })
    expect(items.map((i) => `${i.symbol}:${i.title}`)).toEqual(["NVDA:Nvidia rises"])
    expect(counts).toEqual({ massive: 0, yahoo: 1, edgar: 0 })
    expect(console.warn).toHaveBeenCalled()
  })

  it("sends a generic User-Agent to every provider", async () => {
    mockFetch.mockImplementation(async (url: string) =>
      isEdgar(url) ? jsonResponse(edgarBody([])) : isMassive(url) ? jsonResponse(massiveBody([])) : xmlResponse(yahooXml([])),
    )
    await fetchStockNews([apple], { massiveKey: "k", sleep: noSleep })
    for (const [, init] of mockFetch.mock.calls) {
      expect(init.headers["User-Agent"]).toBe("PortfolioNewsFeed/1.0")
    }
  })
})
