"use client";

import { Fragment, useCallback, useEffect, useState, type MouseEvent } from "react";
import Image from "next/image";
import PageHero from "@/components/chrome/PageHero";
import GlassCard from "@/components/chrome/GlassCard";
import { HoldingNews, WireList } from "@/components/portfolio/NewsList";
import { formatPrice, holdings, type PortfolioResponse } from "@/lib/portfolio";
import type { PortfolioNewsResponse } from "@/lib/portfolioNews";

const holdingBySymbol = new Map(holdings.map((h) => [h.symbol, h]));

const formatUpdatedAt = (iso: string) =>
  new Date(iso).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });

// SNAPSHOT_AS_OF is a plain date; format it in UTC so it never shifts a day.
const formatSnapshotDate = (ymd: string) =>
  new Date(`${ymd}T12:00:00Z`).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });

function Chevron() {
  return (
    <svg className="pf-chev" width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M6 3.5 10.5 8 6 12.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export default function Portfolio() {
  const [data, setData] = useState<PortfolioResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [news, setNews] = useState<PortfolioNewsResponse | null>(null);
  const [newsLoading, setNewsLoading] = useState(true);
  const [open, setOpen] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch("/api/stocks");
        if (!res.ok) throw new Error(`Stock API responded ${res.status}`);
        const body: PortfolioResponse = await res.json();
        if (!Array.isArray(body?.quotes)) throw new Error("Unexpected stock API response");
        setData(body);
      } catch {
        setError("Failed to load stock data. Please try again later.");
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  // Headlines load on their own so a slow news refresh never holds up prices.
  useEffect(() => {
    (async () => {
      try {
        const res = await fetch("/api/portfolio-news");
        if (!res.ok) throw new Error(`News API responded ${res.status}`);
        const body: PortfolioNewsResponse = await res.json();
        if (typeof body?.bySymbol !== "object" || !Array.isArray(body?.wire)) {
          throw new Error("Unexpected news API response");
        }
        setNews(body);
      } catch {
        setNews(null);
      } finally {
        setNewsLoading(false);
      }
    })();
  }, []);

  // /portfolio#NVDA opens that holding's headlines once the table is on screen.
  useEffect(() => {
    if (!data) return;
    const symbol = decodeURIComponent(window.location.hash.slice(1)).toUpperCase();
    if (!holdingBySymbol.has(symbol)) return;
    setOpen((prev) => new Set(prev).add(symbol));
    document.getElementById(`holding-${symbol}`)?.scrollIntoView({ block: "center" });
  }, [data]);

  const toggle = useCallback((symbol: string) => {
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(symbol)) next.delete(symbol);
      else next.add(symbol);
      return next;
    });
  }, []);

  // A tap anywhere on the row toggles it; the button in the first cell handles keyboard and its own clicks.
  const onRowClick = (symbol: string) => (event: MouseEvent<HTMLTableRowElement>) => {
    if ((event.target as HTMLElement).closest("a, button")) return;
    toggle(symbol);
  };

  const positions = data?.quotes ?? [];
  const snapshotDate = data ? formatSnapshotDate(data.snapshotAsOf) : "";
  const newsUnavailable = !newsLoading && news?.status !== "live";
  const now = Date.now();
  let footnote = "Prices refresh every 10 minutes.";
  if (data?.status === "live" && data.updatedAt) {
    footnote = `Updated ${formatUpdatedAt(data.updatedAt)}. Prices refresh every 10 minutes.`;
  } else if (data?.status === "partial") {
    footnote = `* Live quote unavailable; showing the ${snapshotDate} price.`;
  } else if (data?.status === "snapshot") {
    footnote = `Live prices are unavailable right now. Showing prices from ${snapshotDate}.`;
  }

  return (
    <div>
      <PageHero
        eyebrow="Holdings"
        title="Investment Portfolio"
        subtitle="Long-term positions in the names I track most closely."
        minH="38vh"
      />

      <div className="pf-wrap">
        <GlassCard className="pf-card">
          {loading ? (
            <div style={{ textAlign: "center", padding: "32px 0" }}>
              <div
                style={{
                  display: "inline-block",
                  width: 28,
                  height: 28,
                  border: "2px solid #d97757",
                  borderTopColor: "transparent",
                  borderRadius: "50%",
                  animation: "spin 1s linear infinite",
                  marginBottom: 12,
                }}
              />
              <p
                style={{
                  color: "rgba(176,174,165,.7)",
                  fontFamily: "var(--font-lora), Georgia, serif",
                }}
              >
                Loading market data…
              </p>
            </div>
          ) : error ? (
            <div
              style={{
                textAlign: "center",
                padding: "20px 0",
                color: "#f87171",
              }}
            >
              {error}
            </div>
          ) : (
            <table className="pf-table">
              <thead>
                <tr style={{ borderBottom: "1px solid rgba(176,174,165,.12)" }}>
                  <th className="pf-th">Company</th>
                  <th className="pf-th pf-col-symbol">Symbol</th>
                  <th className="pf-th pf-num">Price</th>
                  <th className="pf-th pf-num">Change</th>
                </tr>
              </thead>
              <tbody>
                {positions.map((p) => {
                  const up = p.change >= 0;
                  const holding = holdingBySymbol.get(p.symbol);
                  const isOpen = open.has(p.symbol);
                  const panelId = `news-${p.symbol}`;
                  return (
                    <Fragment key={p.symbol}>
                      <tr
                        id={`holding-${p.symbol}`}
                        className={`table-row pf-row${isOpen ? " is-open" : ""}`}
                        onClick={onRowClick(p.symbol)}
                      >
                        <td className="pf-td">
                          <button
                            type="button"
                            className="pf-toggle"
                            aria-expanded={isOpen}
                            aria-controls={panelId}
                            onClick={() => toggle(p.symbol)}
                          >
                            <span className="pf-logo">
                              <Image
                                src={holding?.logo || "/placeholder.svg"}
                                alt=""
                                width={24}
                                height={24}
                                style={{ width: "auto", height: "auto", objectFit: "contain" }}
                              />
                            </span>
                            <span className="pf-name">
                              <span className="pf-company">{p.company}</span>
                              <span className="pf-sym-inline">{p.symbol}</span>
                            </span>
                            <Chevron />
                          </button>
                        </td>
                        <td
                          className="pf-td pf-col-symbol pf-mono"
                          style={{ color: "rgba(176,174,165,.8)", fontSize: ".85rem" }}
                        >
                          {p.symbol}
                        </td>
                        <td className="pf-td pf-num pf-mono" style={{ color: "#faf9f5", fontSize: ".88rem" }}>
                          {formatPrice(p.price)}
                          {!p.live && data?.status === "partial" && (
                            <span
                              title={`Live quote unavailable; ${snapshotDate} price`}
                              style={{ color: "rgba(176,174,165,.6)", marginLeft: 2 }}
                            >
                              *
                            </span>
                          )}
                        </td>
                        <td className="pf-td pf-num">
                          <span className={`pf-change ${up ? "is-up" : "is-down"}`}>
                            {up ? "↑" : "↓"} {Math.abs(p.change).toFixed(2)}%
                          </span>
                        </td>
                      </tr>
                      <tr className="pf-detail" hidden={!isOpen}>
                        <td colSpan={4} id={panelId}>
                          {isOpen && (
                            <HoldingNews
                              symbol={p.symbol}
                              company={p.company}
                              items={news?.bySymbol[p.symbol]}
                              takes={news?.takes[p.symbol]}
                              loading={newsLoading}
                              unavailable={newsUnavailable}
                              quoteUrl={`https://www.google.com/finance/quote/${p.symbol}:${holding?.exchange ?? "NASDAQ"}`}
                              now={now}
                            />
                          )}
                        </td>
                      </tr>
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          )}
        </GlassCard>

        <p className="pf-footnote">{loading || error ? "Prices refresh every 10 minutes." : footnote}</p>

        <GlassCard className="pf-card">
          <div className="pf-wire-head">
            <div>
              <h2 className="pf-h2">Wire</h2>
              <p className="pf-sub">Headlines and SEC filings across the portfolio. Tap a holding for its own.</p>
            </div>
            <a href="/portfolio/rss" className="bn" title="Subscribe to the Wire as RSS">
              RSS
            </a>
          </div>
          <WireList items={news?.wire ?? []} loading={newsLoading} unavailable={newsUnavailable} now={now} />
        </GlassCard>

        <p className="pf-footnote">
          {news?.updatedAt
            ? `Headlines updated ${formatUpdatedAt(news.updatedAt)}. They refresh every 20 minutes.`
            : "Headlines refresh every 20 minutes."}
        </p>
      </div>
    </div>
  );
}
