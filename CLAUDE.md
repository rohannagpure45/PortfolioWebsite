# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

Portfolio website for Rohan Nagpure built with Next.js 15 (App Router), TypeScript, Tailwind CSS, and shadcn/ui. Deployed on Vercel. Visual identity is the **Chrome Noir** design — animated canvas chrome shader background, pearl-bordered glass cards, chrome-pill buttons, letter-by-letter hero text streaming. Features: project showcases, blog with Supabase backend, stock portfolio page, and RSS feed.

## Development Commands

```bash
npm run dev          # Start dev server (http://localhost:3000)
npm run build        # Production build (TS and ESLint errors are IGNORED via next.config.mjs)
npm run lint         # ESLint
npm run test         # Vitest in watch mode
npm run test:run     # Vitest single run (CI)
```

Add shadcn/ui components: `npx shadcn@latest add <component-name>`

## Architecture

### Data Flow: Blog Posts (Dual-Source with Fallback)

Blog data comes from two sources merged together in `lib/supabaseClient.ts`:
1. **Supabase** (`blog_posts` table) - primary source, fetched first
2. **Local backup** (`localBackupPosts` array in `lib/supabaseClient.ts`) - hardcoded posts with negative IDs to avoid DB conflicts

`getBlogPosts()` merges both: DB posts take priority by slug, unique local posts are appended, all sorted by date descending. `getBlogPostBySlug()` tries Supabase first, falls back to local. This means the site works without Supabase credentials.

Blog post detail pages (`app/blog/[slug]/page.tsx`) use `generateStaticParams` for SSG and have custom markdown-like rendering (bold headers, lists) in `renderContent()` -- not a standard markdown library.

### Data Flow: Stock API (Live Quotes with Snapshot Fallback)

Holdings live in `lib/portfolio.ts` (symbol, company, exchange, logo, and a dated `snapshot` price; index funds like VOO/QQQ also set `assetClass: "etf"` so the Nasdaq fallback can find them). Edit that one list to change the portfolio; the API route and `/portfolio` page both read it.

`app/api/stocks/route.ts` always answers 200 with `{ quotes, status, updatedAt, snapshotAsOf }`:
1. `fetchLiveQuotes` in `lib/stockQuotes.ts` tries providers in order, each filling only the symbols the earlier ones missed: CNBC's quote service (keyless, all symbols in one call), then Nasdaq's quote API (keyless, per symbol), then Alpha Vantage (only if `ALPHA_VANTAGE_API_KEY` is set; one call per second, stops at the first rate-limit reply because the free tier allows 25/day).
2. The result is wrapped in `unstable_cache` for 10 minutes (Next data cache, shared across Vercel invocations, served stale while one background refresh runs). If no provider returns anything, the function throws so a failed refresh never overwrites good prices.
3. Any holding with no live quote gets its `snapshot` price with `live: false`; `status` is `live`, `partial` or `snapshot`, and the page labels fallback prices with `SNAPSHOT_AS_OF`. Refresh the snapshot numbers and date occasionally.

The old Supabase `stock_cache` table is no longer used (its Supabase project no longer resolves).

### Data Flow: Portfolio News (Headlines, Filings, "My take")

Each holding in `lib/portfolio.ts` may also carry a `cik` (SEC Central Index Key; index funds have none) and `aliases` (other names headlines use, e.g. "Alphabet" for GOOGL).

`fetchStockNews` in `lib/stockNews.ts` normalizes everything to `{ symbol, title, source, url, publishedAt }` (headline metadata only, never article text):
1. **Headlines**: Massive (formerly Polygon) `/v2/reference/news?ticker=` only if `MASSIVE_API_KEY` is set (`POLYGON_API_KEY` also works); one call per symbol with the key as a Bearer header, stopping at the first 429/401/403 (free tier is 5 calls/min). Yahoo Finance's per-ticker headline RSS (keyless) fills every symbol Massive didn't cover, keeping only headlines whose title names the holding (`mentions`: symbol, company or alias, whole word).
2. **Filings**: SEC EDGAR `data.sec.gov/submissions` (keyless, generic User-Agent `PortfolioNewsFeed/1.0`) for each holding with a `cik`: latest 8-K/10-Q/10-K (6-K/20-F for foreign issuers like TSMC), one company at a time 150ms apart. 8-K titles describe the items ("Apple 8-K: Results of operations").
3. Items are deduped per symbol by canonical URL (tracking params stripped) and normalized title, newest first.

`lib/portfolioNewsCache.ts` (server only) wraps that in `unstable_cache` for 20 minutes. A refresh where no headline provider returned anything throws, so a failed refresh (or filings alone) never overwrites good cached news. Blog takes are read outside the cache. `buildNewsResponse` in `lib/portfolioNews.ts` shapes `/api/portfolio-news` (always 200): `{ bySymbol (3 latest per holding), wire (25 newest, deduped across symbols, at most 3 per holding), takes, status: "live" | "unavailable", updatedAt }`.

**My take**: blog posts carry an optional `tickers?: string[]`. A post tagged with a holding's ticker is pinned above that holding's headlines on `/portfolio` and links to `/blog/<slug>`.

### RSS Feed

`app/api/rss/route.ts` generates an RSS feed from `getBlogPosts()`. Linked in the root layout metadata and the blog page.

`app/portfolio/rss/route.ts` serves the portfolio Wire as RSS 2.0 (`buildNewsRss`: headline, link, source, symbol, date; links use `SITE_URL` from `lib/site.ts`). Linked from the Wire card on `/portfolio`.

### Routing

- `/` - Home: spotlight hero with `<StreamText>` + consulting card + 3 featured projects + 2 recent blog posts (client component)
- `/blog` - Blog listing (client component, calls `getBlogPosts()` directly)
- `/blog/[slug]` - Blog post detail (server component with SSG)
- `/projects` - Project grid with Newest/Oldest sort (reads from `lib/projects.ts`)
- `/projects/*` - Individual project demo pages (stock-analyzer, movie-recommendations, healthcare-chatbot)
- `/portfolio` - Stock portfolio table; fetches `/api/stocks` and `/api/portfolio-news`. Tapping a row expands its headlines (`components/portfolio/NewsList.tsx`); `/portfolio#NVDA` opens that row. The "Wire" card below lists every holding's news.
- `/portfolio/rss` - RSS feed of the Wire
- `/about` - About page with Education, Skills, Coursework, Experience timeline, Activities

### Styling (Chrome Noir)

- **Fonts**: Poppins (UI/headings), Lora (body prose), JetBrains Mono (date badges) — all loaded via `next/font/google` in `app/layout.tsx`. CSS vars: `--font-poppins`, `--font-lora`, `--font-mono`.
- **Theme**: deep black bg (`#080807`), light text (`#faf9f5`), muted (`#b0aea5`), accent terracotta (`#d97757`).
- **Background**: `<ChromeShader />` (canvas + RAF) is mounted globally in the root layout — fixed `inset:0`, `z-index:0`, draws fluid blobs + warm glow + specular hot-spots + edge vignette. Stops while `document.hidden`; draws one still frame under `prefers-reduced-motion`; on touch devices (`pointer: coarse`) renders at 1x and 30fps (`components/chrome/shaderSettings.ts`), with motion speed tied to elapsed time so it looks the same at any frame rate.
- **Phones** (`max-width: 640px` block at the end of `app/globals.css`): small labels and badges grow to 11px+, nav/footer/section links and sort buttons get ~40px+ tap targets, and glass blur drops from 22px to 12px. Put new small text sizes in classes (`.ba-sm`, `.label-sm`) rather than inline `fontSize`, so this block can enlarge them. The home hero uses `.hero-full` (`100svh`).
- **Glass card** (`.gc`): `rgba(255,255,255,.038)` + 22px backdrop-blur + animated conic-gradient pearl border that spins on hover.
- **Buttons** (`.btn-p` primary, `.btn-o` outline): chrome-pill with inset specular highlights and warm halo glow.
- **Badges**: `.ba` accent, `.bn` neutral, `.bd` mono date.
- **Animations**: `wordStream` (letter-by-letter), `fadeUp`, `pearl-spin`. Defined in `app/globals.css`.
- Legacy aliases (`.card`, `.card-elevated`, `.btn-primary`, `.btn-outline`, `.glass-card`, `.hero-gradient`) are mapped to the new classes so subpages inherit cleanly.
- shadcn/ui components in `components/ui/` use Radix UI + Tailwind CSS variables.

### Chrome Noir components (`components/chrome/`)

- `ChromeShader.tsx` — canvas-based animated background.
- `StreamText.tsx` — letter-by-letter text reveal with `wordStream` keyframe.
- `PageHero.tsx` — eyebrow / title / subtitle hero shell used by Projects, Blog, About, Portfolio.
- `GlassCard.tsx` — thin wrapper that emits `<div className="gc ...">`.

### Project data

Projects are defined in `lib/projects.ts` and consumed by both the home page (top 3 as "Selected Work") and `/projects` (full grid). The `Project` type lives there too — add new entries to that file and both pages pick them up automatically.

### Legacy Code

`lib/api.ts` contains fetch wrappers for an external API (`localhost:5000`) that is not actively used. Blog data is served through Supabase (with local backup); project data is in `lib/projects.ts`.

## Environment Variables

```
ALPHA_VANTAGE_API_KEY           # Optional last-resort stock quote source (CNBC/Nasdaq need no key)
MASSIVE_API_KEY                 # Optional headline source for /portfolio news (Yahoo RSS and SEC EDGAR need no key)
NEXT_PUBLIC_SUPABASE_URL        # Supabase project URL
NEXT_PUBLIC_SUPABASE_ANON_KEY   # Supabase anonymous key
```

All are optional for local dev -- the site degrades gracefully (local backup posts, stock API serves snapshot prices if no live source answers).

## Testing

Tests use Vitest with jsdom environment. Config in `vitest.config.ts`, setup in `vitest.setup.ts`. Path alias `@/` is configured in the Vitest resolve config.

Test files live in `__tests__/` next to the source (e.g. `app/api/stocks/__tests__/route.test.ts`, `lib/__tests__/stockQuotes.test.ts`). Tests stub global fetch with `vi.stubGlobal('fetch', ...)` and route by URL; the stocks route test mocks `next/cache` so `unstable_cache` calls straight through, and dynamically imports the handler (`await import('../route')`) after `vi.resetModules()`.

## Key Conventions

- All imports use `@/*` path alias (maps to repo root)
- Pages are mix of client (`"use client"`) and server components -- check the top of each file
- Images use `unoptimized: true` in Next.js config (external blob URLs)
- Build ignores TypeScript and ESLint errors (`ignoreBuildErrors: true`)
