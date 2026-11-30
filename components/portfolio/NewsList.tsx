"use client";

import { useState } from "react";
import Link from "next/link";
import type { Take } from "@/lib/portfolioNews";
import { formatRelativeTime, type NewsItem } from "@/lib/stockNews";

/** Takes pinned above a holding's headlines; more than this links to the blog instead. */
const TAKES_SHOWN = 2;

// Post dates are plain YYYY-MM-DD; format in UTC so they never shift a day.
const formatPostDate = (ymd: string) =>
  new Date(`${ymd}T12:00:00Z`).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });

function Headline({ item }: { item: NewsItem }) {
  return (
    <a href={item.url} target="_blank" rel="noopener noreferrer" className="pf-headline">
      {item.title}
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  );
}

function Meta({ item, now, showSymbol = false }: { item: NewsItem; now: number; showSymbol?: boolean }) {
  return (
    <div className="pf-meta">
      {showSymbol && <span className="bd">{item.symbol}</span>}
      <span>{item.source}</span>
      <span aria-hidden="true">·</span>
      <time dateTime={item.publishedAt}>{formatRelativeTime(item.publishedAt, now)}</time>
      <span aria-hidden="true" className="pf-ext">
        ↗
      </span>
    </div>
  );
}

interface HoldingNewsProps {
  symbol: string;
  company: string;
  /** Latest headlines for the holding, newest first (the page shows all it is given). */
  items: NewsItem[] | undefined;
  /** Blog posts tagged with the holding, newest first. */
  takes: Take[] | undefined;
  loading: boolean;
  /** True when the news API had nothing live to give. */
  unavailable: boolean;
  quoteUrl: string;
  now?: number;
}

/** The panel under an expanded holding row: pinned takes, then the latest headlines. */
export function HoldingNews({
  symbol,
  company,
  items = [],
  takes = [],
  loading,
  unavailable,
  quoteUrl,
  now = Date.now(),
}: HoldingNewsProps) {
  return (
    <div className="pf-panel">
      <ul className="pf-news" aria-label={`${company} (${symbol}) headlines`}>
        {takes.slice(0, TAKES_SHOWN).map((take) => (
          <li key={`take-${take.slug}`} className="pf-take">
            <div className="pf-meta">
              <span className="ba">My take</span>
              <time dateTime={take.date}>{formatPostDate(take.date)}</time>
            </div>
            <Link href={`/blog/${encodeURIComponent(take.slug)}`} className="pf-headline">
              {take.title}
            </Link>
          </li>
        ))}
        {loading ? (
          <li className="pf-note">Loading headlines…</li>
        ) : items.length > 0 ? (
          items.map((item) => (
            <li key={item.url}>
              <Headline item={item} />
              <Meta item={item} now={now} />
            </li>
          ))
        ) : (
          <li className="pf-note">
            {unavailable ? "Headlines are unavailable right now." : "No recent headlines."}
          </li>
        )}
      </ul>
      <a href={quoteUrl} target="_blank" rel="noopener noreferrer" className="pf-quote-link">
        Full {symbol} quote on Google Finance ↗
      </a>
    </div>
  );
}

interface WireListProps {
  items: NewsItem[];
  loading: boolean;
  unavailable: boolean;
  /** Items shown before "Show all". */
  initial?: number;
  now?: number;
}

/** Every holding's headlines and filings, merged and newest first. */
export function WireList({ items, loading, unavailable, initial = 10, now = Date.now() }: WireListProps) {
  const [showAll, setShowAll] = useState(false);

  if (loading) return <p className="pf-note">Loading headlines…</p>;
  if (items.length === 0) {
    return (
      <p className="pf-note">{unavailable ? "Headlines are unavailable right now." : "No recent headlines."}</p>
    );
  }

  const visible = showAll ? items : items.slice(0, initial);
  return (
    <>
      <ul className="pf-wire" aria-label="Portfolio headlines">
        {visible.map((item) => (
          <li key={`${item.symbol}-${item.url}`}>
            <Meta item={item} now={now} showSymbol />
            <Headline item={item} />
          </li>
        ))}
      </ul>
      {items.length > initial && (
        <button type="button" className="btn-o pf-more" onClick={() => setShowAll((value) => !value)}>
          {showAll ? "Show fewer" : `Show all ${items.length}`}
        </button>
      )}
    </>
  );
}
