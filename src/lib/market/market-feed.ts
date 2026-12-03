/**
 * Server side of the currency strength indicator (ADR 0030): reads the market feed written by POST /api/market/sync
 * and runs the pure calculation from ./currency-strength. Used by GET /api/market/strength.
 */
import { FX_NY7_ZONE, isValidBrokerTimeZone } from "../time/timezone";
import { fetchAllPages } from "../supabase/fetch-all";
import {
  HISTORY_DAYS, LEG_SYMBOLS, PERIOD_CONFIG, STRENGTH_PERIODS, STRENGTH_SYMBOLS, computeStrength, strengthSync,
  type Bar, type Quote, type StrengthPeriod, type StrengthResult, type StrengthSync, type Timeframe,
} from "./currency-strength";

const DAY_MS = 86_400_000;
/** A quote older than this is shown as stale (the EA or the server MT5 stopped). */
export const QUOTE_STALE_MS = 2 * 60_000;

/** Broker clock of the feed: MARKET_BROKER_ZONE or FX_NY7_ZONE (MetaQuotes-Demo and most forex servers); null if invalid. */
export function marketBrokerZone(): string | null {
  const zone = (process.env.MARKET_BROKER_ZONE ?? "").trim() || FX_NY7_ZONE;
  return isValidBrokerTimeZone(zone) ? zone : null;
}

type Reader = {
  from: (table: string) => {
    select: (columns: string) => any; // eslint-disable-line @typescript-eslint/no-explicit-any -- supabase-js builder
  };
};

export type FeedQuote = Quote & { stale: boolean };
export type StrengthPayload = {
  zone: string;
  generatedAt: number;
  /** Latest quote time of any symbol (UTC ms) — the feed's heartbeat. */
  lastQuoteAt: number | null;
  quotes: FeedQuote[];
  periods: Partial<Record<StrengthPeriod, StrengthResult>>;
  /** Per pair, how many of D/W/M point the same way (only when all three periods were asked for). */
  sync: Record<string, StrengthSync> | null;
};

async function readBars(db: Reader, timeframe: Timeframe, now: number): Promise<Bar[]> {
  const since = new Date(now - HISTORY_DAYS[timeframe] * DAY_MS).toISOString();
  const rows = await fetchAllPages<{ symbol: string; open_time: string; open: number | string; close: number | string }>((from, to) =>
    db.from("market_bars").select("symbol, open_time, open, close")
      .eq("timeframe", timeframe).in("symbol", [...LEG_SYMBOLS]).gte("open_time", since)
      .order("open_time", { ascending: true }).order("symbol", { ascending: true }).range(from, to),
  { maxRows: 50_000 });
  if (rows.error) throw new Error(`market_bars ${timeframe}: ${String((rows.error as { message?: string }).message ?? rows.error)}`);
  return rows.data.map(row => ({ symbol: row.symbol, openTime: Date.parse(row.open_time), open: Number(row.open), close: Number(row.close) }));
}

export async function loadStrength(db: Reader, periods: readonly StrengthPeriod[], zone: string, now = Date.now()): Promise<StrengthPayload> {
  const { data: quoteRows, error } = await db.from("market_quotes").select("symbol, bid, ask, quote_time").in("symbol", [...STRENGTH_SYMBOLS]);
  if (error) throw new Error(`market_quotes: ${String(error.message ?? error)}`);
  const quotes: FeedQuote[] = ((quoteRows ?? []) as { symbol: string; bid: number | string; ask: number | string; quote_time: string }[]).map(row => {
    const time = Date.parse(row.quote_time);
    return { symbol: row.symbol, bid: Number(row.bid), ask: Number(row.ask), time, stale: now - time > QUOTE_STALE_MS };
  });
  const timeframes = [...new Set(periods.map(period => PERIOD_CONFIG[period].timeframe))];
  const bars = new Map<Timeframe, Bar[]>();
  for (const timeframe of timeframes) bars.set(timeframe, await readBars(db, timeframe, now));

  // Iterate the fixed list (not the request's) so object keys never come from user input.
  const results: Partial<Record<StrengthPeriod, StrengthResult>> = Object.fromEntries(
    STRENGTH_PERIODS.filter(period => periods.includes(period))
      .map(period => [period, computeStrength({ bars: bars.get(PERIOD_CONFIG[period].timeframe) ?? [], quotes, now, period, zone })]),
  );
  const sync: Record<string, StrengthSync> | null = STRENGTH_PERIODS.every(period => results[period])
    ? Object.fromEntries(STRENGTH_SYMBOLS.map(symbol => [symbol, strengthSync(STRENGTH_PERIODS.map(period => results[period]?.pairs.find(pair => pair.symbol === symbol)?.score ?? null))]))
    : null;
  const lastQuoteAt = quotes.length ? Math.max(...quotes.map(quote => quote.time)) : null;
  return { zone, generatedAt: now, lastQuoteAt, quotes, periods: results, sync };
}
