import { NextResponse } from "next/server";
import { createServerSupabase } from "@/lib/supabase/server";
import { safeEqual } from "@/lib/auth/safe-equal";
import { HISTORY_DAYS } from "@/lib/market/currency-strength";
import { marketBrokerZone } from "@/lib/market/market-feed";
import { NEWS_BARS_DAYS, parseMarketSync } from "@/lib/market/market-sync";

export const dynamic = "force-dynamic";
const MAX_BYTES = 1_000_000;
const MIN_TOKEN_LENGTH = 32;
const UPSERT_BATCH = 1000;
const DAY_MS = 86_400_000;
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

/**
 * POST /api/market/sync — the MT5 EA on the owner's server (tools/mt5/MQVault_MarketSync.mq5) pushes live quotes of
 * the 28 pairs + XAUUSD every ~10 s and H1/D1 candles of the USD legs when a candle opens (ADR 0030).
 * Auth: `Authorization: Bearer <MARKET_SYNC_TOKEN>`, no session — the same scheme as the calendar sync (ADR 0015).
 * Body: { offset_min: server UTC offset in minutes, quotes: [{symbol, bid, ask, time}], bars: [{symbol, tf, time, open, high, low, close}],
 * window_bars: [{symbol, tf: "M5", time, open, high, low, close}] } — window_bars are M5 candles around releases (ADR 0032),
 * canonical symbols, written to market_news_bars and kept NEWS_BARS_DAYS; the EA sends them in their own requests.
 * times as the server's wall clock "YYYY-MM-DD HH:MM:SS". Writes with the service key; candles older than the
 * history the indicator reads are pruned whenever new candles arrive.
 */
export async function POST(request: Request) {
  const token = process.env.MARKET_SYNC_TOKEN ?? "";
  if (token.length < MIN_TOKEN_LENGTH) return json({ error: "Market sync is not configured" }, 503);
  const header = request.headers.get("authorization") ?? "";
  const provided = header.length <= 512 && header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!(await safeEqual(provided, token))) {
    await new Promise(resolve => setTimeout(resolve, 500));
    return json({ error: "Invalid token" }, 401);
  }
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BYTES) return json({ error: "Payload too large" }, 413);
  const text = await request.text();
  if (text.length > MAX_BYTES) return json({ error: "Payload too large" }, 413);
  let body: unknown;
  try { body = JSON.parse(text); } catch { return json({ error: "Invalid JSON" }, 400); }

  const zone = marketBrokerZone();
  if (!zone) return json({ error: "MARKET_BROKER_ZONE is not a valid zone" }, 503);
  const now = Date.now();
  const parsed = parseMarketSync(body, zone, now);
  if ("error" in parsed) return json({ error: parsed.error }, parsed.status);

  const db = createServerSupabase();
  if (parsed.quotes.length) {
    const received = new Date(now).toISOString();
    const { error } = await db.from("market_quotes").upsert(parsed.quotes.map(row => ({ ...row, received_at: received })), { onConflict: "symbol" });
    if (error) {
      console.error("POST /api/market/sync quotes error:", error);
      return json({ error: "Failed to write quotes" }, 500);
    }
  }
  let bars = 0;
  for (let i = 0; i < parsed.bars.length; i += UPSERT_BATCH) {
    const batch = parsed.bars.slice(i, i + UPSERT_BATCH).map(row => ({ ...row, updated_at: new Date(now).toISOString() }));
    const { error } = await db.from("market_bars").upsert(batch, { onConflict: "symbol,timeframe,open_time" });
    if (error) {
      console.error("POST /api/market/sync bars error:", error);
      return json({ error: "Failed to write bars", quotes: parsed.quotes.length, bars }, 500);
    }
    bars += batch.length;
  }
  if (bars) {
    for (const timeframe of ["H1", "D1"] as const) {
      const before = new Date(now - (HISTORY_DAYS[timeframe] + 7) * DAY_MS).toISOString();
      const { error } = await db.from("market_bars").delete().eq("timeframe", timeframe).lt("open_time", before);
      if (error) console.error("POST /api/market/sync prune error:", error);
    }
  }
  let windowBars = 0;
  for (let i = 0; i < parsed.windowBars.length; i += UPSERT_BATCH) {
    const batch = parsed.windowBars.slice(i, i + UPSERT_BATCH).map(row => ({ ...row, updated_at: new Date(now).toISOString() }));
    const { error } = await db.from("market_news_bars").upsert(batch, { onConflict: "symbol,timeframe,open_time" });
    if (error) {
      console.error("POST /api/market/sync window bars error:", error);
      return json({ error: "Failed to write window bars", quotes: parsed.quotes.length, bars, window_bars: windowBars }, 500);
    }
    windowBars += batch.length;
  }
  if (windowBars) {
    const before = new Date(now - NEWS_BARS_DAYS * DAY_MS).toISOString();
    const { error } = await db.from("market_news_bars").delete().lt("open_time", before);
    if (error) console.error("POST /api/market/sync window prune error:", error);
  }
  return json({ quotes: parsed.quotes.length, bars, window_bars: windowBars, invalid: parsed.invalid });
}
