import { describe, it, expect, afterEach } from "vitest"
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { HoldingNews, WireList } from "@/components/portfolio/NewsList"
import type { NewsItem } from "@/lib/stockNews"

const now = Date.parse("2026-11-30T12:00:00Z")

const item = (n: number, symbol = "NVDA"): NewsItem => ({
  symbol,
  title: `Headline ${n}`,
  source: n % 2 ? "Reuters" : "SEC EDGAR",
  url: `https://www.reuters.com/${symbol}/${n}`,
  publishedAt: new Date(now - n * 60 * 60_000).toISOString(),
})

afterEach(cleanup)

describe("HoldingNews", () => {
  const base = {
    symbol: "NVDA",
    company: "NVIDIA",
    loading: false,
    unavailable: false,
    quoteUrl: "https://www.google.com/finance/quote/NVDA:NASDAQ",
    now,
  }

  it("pins the user's takes above the headlines, each headline with source, time and an external link", () => {
    render(
      <HoldingNews
        {...base}
        items={[item(1), item(2), item(3)]}
        takes={[{ slug: "capital-flows", title: "Capital Flows Tell the Story", date: "2025-12-03" }]}
      />,
    )

    const entries = within(screen.getByRole("list", { name: "NVIDIA (NVDA) headlines" })).getAllByRole("listitem")
    expect(entries).toHaveLength(4)
    expect(entries[0].textContent).toContain("My take")
    expect(within(entries[0]).getByRole("link").getAttribute("href")).toBe("/blog/capital-flows")
    expect(entries[1].textContent).toContain("Headline 1")
    expect(entries[1].textContent).toContain("Reuters")
    expect(entries[1].textContent).toContain("1h ago")
    const link = within(entries[1]).getByRole("link")
    expect(link.getAttribute("href")).toBe("https://www.reuters.com/NVDA/1")
    expect(link.getAttribute("target")).toBe("_blank")
    expect(link.getAttribute("rel")).toBe("noopener noreferrer")
  })

  it("explains an empty or unavailable list", () => {
    const { rerender } = render(<HoldingNews {...base} items={[]} takes={[]} />)
    expect(screen.getByText("No recent headlines.")).toBeTruthy()
    rerender(<HoldingNews {...base} items={[]} takes={[]} unavailable />)
    expect(screen.getByText("Headlines are unavailable right now.")).toBeTruthy()
    rerender(<HoldingNews {...base} items={undefined} takes={undefined} loading />)
    expect(screen.getByText("Loading headlines…")).toBeTruthy()
  })
})

describe("WireList", () => {
  it("shows the first items with their symbol and expands to all of them", () => {
    const items = Array.from({ length: 12 }, (_, i) => item(i + 1, i % 2 ? "TSLA" : "NVDA"))
    render(<WireList items={items} loading={false} unavailable={false} initial={10} now={now} />)

    const list = screen.getByRole("list", { name: "Portfolio headlines" })
    expect(within(list).getAllByRole("listitem")).toHaveLength(10)
    expect(within(list).getAllByRole("listitem")[1].textContent).toContain("TSLA")

    fireEvent.click(screen.getByRole("button", { name: "Show all 12" }))
    expect(within(list).getAllByRole("listitem")).toHaveLength(12)
    expect(screen.getByRole("button", { name: "Show fewer" })).toBeTruthy()
  })
})
