/**
 * Payload of POST /api/market/sync (tools/mt5/MQVault_MarketSync.mq5, ADR 0030): live quotes of the 28 pairs + XAUUSD
 * and H1/D1 candles of the USD legs. MT5 reports server wall-clock times; they are converted to UTC with the broker
 * zone (FX_NY7_ZONE by default), and the EA's current offset must agree with that zone, otherwise nothing is written.
 */
import { offsetDisagrees, serverWallToUtcMs } from "../bridge/broker-clock";
import { HISTORY_DAYS, LEG_SYMBOLS, STRENGTH_SYMBOLS, type Timeframe } from "./currency-strength";
import { NEWS_PRICE_SYMBOLS } from "./symbols";

export const MAX_SYNC_QUOTES = 100;
export const MAX_SYNC_BARS = 5000;
/** Candles around releases (ADR 0032) are kept this long, then pruned. */
export const NEWS_BARS_DAYS = 365;
export type WindowTimeframe = "M5" | "M1";
const WINDOW_TIMEFRAMES: readonly WindowTimeframe[] = ["M5", "M1"];
const TIMEFRAMES: readonly Timeframe[] = ["H1", "D1"];
const DAY_MS = 86_400_000;

export type QuoteRow = { symbol: string; bid: number; ask: number; quote_time: string };
export type BarRow = { symbol: string; timeframe: Timeframe; open_time: string; open: number; high: number; low: number; close: number };
export type WindowBarRow = { symbol: string; timeframe: WindowTimeframe; open_time: string; open: number; high: number; low: number; close: number };
export type MarketSyncParsed = { quotes: QuoteRow[]; bars: BarRow[]; windowBars: WindowBarRow[]; invalid: Record<string, number> };

const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
const price = (value: unknown) => {
  const number = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : Number.NaN;
  return Number.isFinite(number) && number > 0 && number < 1e7 ? number : null;
};

/** "YYYY-MM-DD HH:MM:SS" server wall clock → UTC ms; null when malformed. */
export function serverTimeToUtc(value: unknown, zone: string): number | null {
  if (typeof value !== "string") return null;
  const match = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})$/.exec(value.trim());
  if (!match) return null;
  const wall = Date.parse(`${match[1]}T${match[2]}.000Z`);
  if (!Number.isFinite(wall)) return null;
  try { return serverWallToUtcMs(wall, zone); } catch { return null; }
}

export function parseMarketSync(body: unknown, zone: string, now: number): MarketSyncParsed | { error: string; status: number } {
  if (!isObject(body)) return { error: "Body must be a JSON object", status: 400 };
  const offset = Number(body.offset_min);
  if (!Number.isInteger(offset) || Math.abs(offset) > 14 * 60) return { error: "offset_min must be whole minutes within ±14 h", status: 400 };
  if (offsetDisagrees(zone, offset, now)) return { error: `Server clock offset ${offset} min does not match the broker zone ${zone}`, status: 409 };
  const rawQuotes = body.quotes ?? [];
  const rawBars = body.bars ?? [];
  const rawWindow = body.window_bars ?? [];
  if (!Array.isArray(rawQuotes) || !Array.isArray(rawBars) || !Array.isArray(rawWindow)) return { error: "quotes, bars and window_bars must be arrays", status: 400 };
  if (rawQuotes.length > MAX_SYNC_QUOTES) return { error: `At most ${MAX_SYNC_QUOTES} quotes per request`, status: 413 };
  if (rawBars.length > MAX_SYNC_BARS || rawWindow.length > MAX_SYNC_BARS) return { error: `At most ${MAX_SYNC_BARS} bars per request`, status: 413 };

  const invalid = new Map<string, number>();
  const bad = (reason: string) => invalid.set(reason, (invalid.get(reason) ?? 0) + 1);
  const quotes = new Map<string, QuoteRow>();
  for (const raw of rawQuotes) {
    if (!isObject(raw)) { bad("quote is not an object"); continue; }
    const symbol = typeof raw.symbol === "string" ? raw.symbol.trim().toUpperCase() : "";
    if (!STRENGTH_SYMBOLS.includes(symbol)) { bad("unknown symbol"); continue; }
    const bid = price(raw.bid), ask = price(raw.ask);
    if (bid === null || ask === null || ask < bid) { bad("bad bid/ask"); continue; }
    const time = serverTimeToUtc(raw.time, zone);
    if (time === null || time > now + 5 * 60_000 || time < now - 14 * DAY_MS) { bad("bad quote time"); continue; }
    quotes.set(symbol, { symbol, bid, ask, quote_time: new Date(time).toISOString() });
  }

  const bars = new Map<string, BarRow>();
  for (const raw of rawBars) {
    if (!isObject(raw)) { bad("bar is not an object"); continue; }
    const symbol = typeof raw.symbol === "string" ? raw.symbol.trim().toUpperCase() : "";
    if (!LEG_SYMBOLS.includes(symbol)) { bad("unknown bar symbol"); continue; }
    const timeframe = raw.tf as Timeframe;
    if (!TIMEFRAMES.includes(timeframe)) { bad("bad timeframe"); continue; }
    const open = price(raw.open), high = price(raw.high), low = price(raw.low), close = price(raw.close);
    if (open === null || high === null || low === null || close === null || high < low || open > high || open < low || close > high || close < low) { bad("bad OHLC"); continue; }
    const time = serverTimeToUtc(raw.time, zone);
    if (time === null || time > now + DAY_MS || time < now - (HISTORY_DAYS[timeframe] + 7) * DAY_MS) { bad("bad bar time"); continue; }
    const row: BarRow = { symbol, timeframe, open_time: new Date(time).toISOString(), open, high, low, close };
    bars.set(`${symbol}|${timeframe}|${row.open_time}`, row);
  }

  // M5 candles around releases: canonical symbols from the catalogue (indices too), kept NEWS_BARS_DAYS.
  const windowBars = new Map<string, WindowBarRow>();
  for (const raw of rawWindow) {
    if (!isObject(raw)) { bad("bar is not an object"); continue; }
    const ohlc = parseOhlc(raw);
    if (!ohlc) { bad("bad OHLC"); continue; }
    const symbol = typeof raw.symbol === "string" ? raw.symbol.trim().toUpperCase() : "";
    if (!NEWS_PRICE_SYMBOLS.includes(symbol)) { bad("unknown window symbol"); continue; }
    const timeframe = raw.tf as WindowTimeframe;
    if (!WINDOW_TIMEFRAMES.includes(timeframe)) { bad("bad window timeframe"); continue; }
    const time = serverTimeToUtc(raw.time, zone);
    if (time === null || time > now + 60 * 60_000 || time < now - (NEWS_BARS_DAYS + 7) * DAY_MS) { bad("bad window bar time"); continue; }
    const item: WindowBarRow = { symbol, timeframe, open_time: new Date(time).toISOString(), ...ohlc };
    windowBars.set(`${symbol}|${timeframe}|${item.open_time}`, item);
  }
  return { quotes: [...quotes.values()], bars: [...bars.values()], windowBars: [...windowBars.values()], invalid: Object.fromEntries(invalid) };
}

/** Open/high/low/close of one candle object, or null when they do not make a valid candle. */
function parseOhlc(raw: Record<string, unknown>): { open: number; high: number; low: number; close: number } | null {
  const open = price(raw.open), high = price(raw.high), low = price(raw.low), close = price(raw.close);
  if (open === null || high === null || low === null || close === null || high < low || open > high || open < low || close > high || close < low) return null;
  return { open, high, low, close };
}
