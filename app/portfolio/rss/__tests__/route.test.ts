import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { SITE_URL } from "@/lib/site"

vi.mock("next/cache", () => ({
  unstable_cache: (fn: (...args: unknown[]) => unknown) => fn,
}))

const mockFetch = vi.fn()

async function callRoute() {
  const { GET } = await import("../route")
  // EDGAR calls are spaced out with setTimeout; skip the waits.
  vi.useFakeTimers({ toFake: ["setTimeout"] })
  try {
    const pending = GET()
    await vi.runAllTimersAsync()
    return await pending
  } finally {
    vi.useRealTimers()
  }
}

describe("GET /portfolio/rss", () => {
  beforeEach(() => {
    vi.resetModules()
    mockFetch.mockReset()
    vi.stubGlobal("fetch", mockFetch)
    vi.spyOn(console, "warn").mockImplementation(() => {})
    vi.spyOn(console, "error").mockImplementation(() => {})
    delete process.env.MASSIVE_API_KEY
    delete process.env.POLYGON_API_KEY
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it("serves the Wire as RSS 2.0", async () => {
    mockFetch.mockImplementation(async (url: string) => {
      if (url.includes("feeds.finance.yahoo.com") && new URL(url).searchParams.get("s") === "TSLA") {
        return new Response(
          `<rss version="2.0"><channel><item><title>Tesla &amp; the robotaxi</title>
            <link>https://www.reuters.com/tesla</link><pubDate>Mon, 30 Nov 2026 15:00:00 +0000</pubDate>
            <description>Body text</description></item></channel></rss>`,
          { status: 200 },
        )
      }
      return new Response("nope", { status: 404 })
    })

    const res = await callRoute()
    const body = await res.text()
    const doc = new DOMParser().parseFromString(body, "application/xml")

    expect(res.status).toBe(200)
    expect(res.headers.get("Content-Type")).toBe("application/rss+xml; charset=utf-8")
    expect(doc.getElementsByTagName("parsererror")).toHaveLength(0)
    expect(doc.getElementsByTagName("atom:link")[0].getAttribute("href")).toBe(`${SITE_URL}/portfolio/rss`)
    const items = [...doc.getElementsByTagName("item")]
    expect(items.map((i) => i.getElementsByTagName("title")[0].textContent)).toEqual(["[TSLA] Tesla & the robotaxi"])
    expect(body).not.toContain("Body text")
  })

  it("serves an empty but valid feed when news is unavailable", async () => {
    mockFetch.mockRejectedValue(new TypeError("fetch failed"))
    const res = await callRoute()
    const doc = new DOMParser().parseFromString(await res.text(), "application/xml")
    expect(res.status).toBe(200)
    expect(doc.getElementsByTagName("parsererror")).toHaveLength(0)
    expect(doc.getElementsByTagName("item")).toHaveLength(0)
  })
})
