import { NextRequest, NextResponse } from "next/server";
import { ownerOnly, resolveUser } from "@/lib/auth/current-user";
import { STRENGTH_PERIODS, type StrengthPeriod } from "@/lib/market/currency-strength";
import { loadStrength, marketBrokerZone } from "@/lib/market/market-feed";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * GET /api/market/strength?period=D|W|M|all — currency strength and pair scores from the server MT5 feed (ADR 0030).
 * Owner only during the closed beta (the feed is licensed for private use); reads with the user's token (RLS).
 */
export async function GET(request: NextRequest) {
  const context = await resolveUser(request);
  if (context instanceof Response) return context;
  const closed = ownerOnly(context);
  if (closed) return closed;
  const raw = (request.nextUrl.searchParams.get("period") ?? "all").trim().toUpperCase();
  const periods: StrengthPeriod[] | null = raw === "ALL" ? [...STRENGTH_PERIODS] : STRENGTH_PERIODS.includes(raw as StrengthPeriod) ? [raw as StrengthPeriod] : null;
  if (!periods) return NextResponse.json({ error: "period must be D, W, M or all" }, { status: 400 });
  const zone = marketBrokerZone();
  if (!zone) return NextResponse.json({ error: "Market feed is not configured" }, { status: 503 });
  try {
    const payload = await loadStrength(context.db, periods, zone);
    return NextResponse.json(payload, { headers: { "Cache-Control": "no-store, max-age=0" } });
  } catch (error) {
    console.error("GET /api/market/strength error:", error);
    return NextResponse.json({ error: "Failed to load the market feed" }, { status: 500 });
  }
}
