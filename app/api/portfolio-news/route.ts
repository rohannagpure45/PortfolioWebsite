import { NextResponse } from "next/server"
import { getPortfolioNews } from "@/lib/portfolioNewsCache"

// Always run per request; the news fetch itself is cached in lib/portfolioNewsCache.ts.
export const dynamic = "force-dynamic"

/** Always 200: { bySymbol, wire, takes, status, updatedAt }. */
export async function GET() {
  return NextResponse.json(await getPortfolioNews())
}
