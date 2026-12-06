import { NextResponse } from "next/server";
import { featureGuard } from "@/lib/billing/server";
import { fetchAllPages } from "@/lib/supabase/fetch-all";
import { resolveUser } from "@/lib/auth/current-user";
import { newsCurrenciesForSymbol, newsImpactReport, summarizeTradesNews, NEWS_NEAR_MINUTES, NEWS_RULE_HORIZON_MINUTES, NEWS_WIDE_MINUTES, type NewsEventInput, type NewsTradeInput, type TradeNewsSummary } from "@/lib/news/news-trades";
import { newsPriceMove, newsPriceStats, NEWS_PRICE_WINDOW_MINUTES, type NewsPriceMove, type NewsPriceTrade, type PriceBar } from "@/lib/news/news-price";
import { canonicalSymbol, NEWS_PRICE_SYMBOLS } from "@/lib/market/symbols";
import type { SupabaseClient } from "@supabase/supabase-js";

export const dynamic = "force-dynamic";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PAGE = 1000;
const MAX_EVENTS = 50_000;
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

/**
 * GET /api/news-impact?account_id=<uuid>&from=<ISO>&to=<ISO>
 * Links the owner's trades (opened in [from, to), optional account) to high/medium MT5 calendar
 * releases of their currencies, on the fly (ADR 0014). Returns per-trade buckets, tags and the nearest
 * red release (for the Strategy Control rule), plus near/around/clear statistics with n.
 * Stage 2 (ADR 0032): for red releases near the trade, how its price moved (before/after, MFE/MAE in R) from the M5
 * candles in market_news_bars; `price` is empty while those candles are missing.
 */
export async function GET(request: Request) {
  const context = await resolveUser(request);
  if (context instanceof Response) return context;
  const billing = await featureGuard(context, "newsImpact");
  if (billing) return billing;
  // Closed beta: the calendar is licensed for the owner's private use (ADR 0013), so other users get
  // "not checked" (no coverage) — the same shape the client already handles when the calendar is empty.
  if (!context.isOwner) return json({ trades: [], coverage: null });
  const { db, ownerId } = context;

  const params = new URL(request.url).searchParams;
  const accountId = params.get("account_id");
  if (accountId && !UUID.test(accountId)) return json({ error: "Invalid account_id" }, 400);
  const from = params.get("from") ? new Date(params.get("from") as string) : null;
  const to = params.get("to") ? new Date(params.get("to") as string) : null;
  if ((from && Number.isNaN(from.getTime())) || (to && Number.isNaN(to.getTime()))) return json({ error: "Invalid date range" }, 400);

  // Page by page: one request returns at most 1000 rows.
  const { data: tradeRows, error: tradesError } = await fetchAllPages((start, end) => {
    let tradesQuery = db
      .from("journal_trades")
      .select("id, account_id, symbol, base_asset, quote_asset, opened_at, closed_at, net_pnl, result_r, direction, entry_price, initial_stop_loss, stop_loss")
      .eq("user_id", ownerId);
    if (accountId) tradesQuery = tradesQuery.eq("account_id", accountId);
    if (from) tradesQuery = tradesQuery.gte("opened_at", from.toISOString());
    if (to) tradesQuery = tradesQuery.lt("opened_at", to.toISOString());
    return tradesQuery.order("opened_at", { ascending: true }).order("id", { ascending: true }).range(start, end);
  }, { maxRows: 20000 });
  if (tradesError) return json({ error: "Failed to read trades" }, 500);
  const trades = (tradeRows ?? []) as (NewsTradeInput & NewsPriceTrade & { account_id: string })[];

  const windows = { nearMinutes: NEWS_NEAR_MINUTES, wideMinutes: NEWS_WIDE_MINUTES, ruleHorizonMinutes: NEWS_RULE_HORIZON_MINUTES };
  const currencies = [...new Set(trades.flatMap(t => newsCurrenciesForSymbol(t.symbol, t.base_asset, t.quote_asset)))];
  const times = trades.flatMap(t => [Date.parse(t.opened_at), t.closed_at ? Date.parse(t.closed_at) : NaN]).filter(Number.isFinite);

  const events: NewsEventInput[] = [];
  if (currencies.length && times.length) {
    const pad = Math.max(NEWS_WIDE_MINUTES, NEWS_RULE_HORIZON_MINUTES) * 60_000;
    const start = new Date(Math.min(...times) - pad).toISOString();
    const end = new Date(Math.max(...times) + pad).toISOString();
    for (let offset = 0; offset < MAX_EVENTS; offset += PAGE) {
      const { data, error } = await db
        .from("news_events")
        .select("id, title, event_code, currency, impact, event_time, all_day, event_type, actual, forecast")
        .eq("source", "mt5")
        .in("impact", ["high", "medium"])
        .in("currency", currencies)
        .eq("all_day", false)
        .gte("event_time", start)
        .lte("event_time", end)
        .order("event_time", { ascending: true })
        .order("id", { ascending: true })
        .range(offset, offset + PAGE - 1);
      if (error) {
        console.error("GET /api/news-impact events error:", error);
        return json({ error: "Failed to read calendar" }, 500);
      }
      events.push(...((data ?? []) as NewsEventInput[]));
      if (!data || data.length < PAGE) break;
    }
  }

  const summaries = summarizeTradesNews(trades, events);
  const price = await priceMoves(db, trades, summaries);
  const coverage = events.length ? { from: events[0].event_time, to: events[events.length - 1].event_time, events: events.length } : null;
  return json({
    windows,
    coverage,
    report: { ...newsImpactReport(trades, summaries), price: newsPriceStats([...price.values()].flat()) },
    trades: summaries.map(s => ({ ...s, links: s.links.filter(l => l.relation !== "within_2h" || l.impact === "high"), price: price.get(s.tradeId) ?? [] })),
  });
}

const PRICE_RELATIONS = new Set(["open_at_release", "opened_near", "closed_near"]);

/**
 * Price moves of every trade around its red releases (entry/exit within 30 min or open at the release), from the M5
 * candles of its instrument. Reads only the symbols and time span needed; any read error (e.g. the table is not
 * there yet) leaves the moves empty instead of failing the whole report.
 */
async function priceMoves(db: SupabaseClient, trades: (NewsTradeInput & NewsPriceTrade)[], summaries: TradeNewsSummary[]) {
  const out = new Map<string, NewsPriceMove[]>();
  const byId = new Map(trades.map(t => [t.id, t]));
  const wanted = new Map<string, { from: number; to: number }>();
  const jobs: { tradeId: string; symbol: string; eventId: string; eventMs: number }[] = [];
  for (const summary of summaries) {
    const trade = byId.get(summary.tradeId);
    const symbol = trade ? canonicalSymbol(trade.symbol) : null;
    if (!trade || !symbol || !NEWS_PRICE_SYMBOLS.includes(symbol)) continue;
    for (const link of summary.links) {
      if (link.impact !== "high" || !PRICE_RELATIONS.has(link.relation)) continue;
      const eventMs = Date.parse(link.eventTime);
      const span = wanted.get(symbol) ?? { from: Infinity, to: -Infinity };
      const pad = NEWS_PRICE_WINDOW_MINUTES * 60_000;
      span.from = Math.min(span.from, eventMs - pad, Date.parse(trade.opened_at));
      span.to = Math.max(span.to, eventMs + pad);
      wanted.set(symbol, span);
      jobs.push({ tradeId: trade.id, symbol, eventId: link.eventId, eventMs });
    }
  }
  if (!jobs.length) return out;
  const bars = new Map<string, PriceBar[]>();
  for (const [symbol, span] of wanted) {
    const { data, error } = await fetchAllPages<{ open_time: string; open: number | string; high: number | string; low: number | string; close: number | string }>((start, end) => db
      .from("market_news_bars")
      .select("open_time, open, high, low, close")
      .eq("symbol", symbol)
      .eq("timeframe", "M5")
      .gte("open_time", new Date(span.from).toISOString())
      .lte("open_time", new Date(span.to).toISOString())
      .order("open_time", { ascending: true })
      .range(start, end), { maxRows: 60_000 });
    if (error) {
      console.error("GET /api/news-impact price bars error:", error);
      return out;
    }
    bars.set(symbol, data.map(row => ({ openTime: Date.parse(row.open_time), open: Number(row.open), high: Number(row.high), low: Number(row.low), close: Number(row.close) })));
  }
  for (const job of jobs) {
    const series = bars.get(job.symbol) ?? [];
    const move = newsPriceMove(byId.get(job.tradeId) as NewsPriceTrade, job.eventId, job.eventMs, series);
    if (!move.bars) continue;
    out.set(job.tradeId, [...(out.get(job.tradeId) ?? []), move]);
  }
  return out;
}
