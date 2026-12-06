/**
 * News ↔ price (ADR 0032, stage 2 of ADR 0014): how a position's price moved around a red release.
 *
 * Candles come from the server MT5 (demo broker), trades from the owner's prop broker: price LEVELS differ a little
 * (indices, gold), so moves are measured on the demo candles relative to the demo price at the trade's own moments and
 * scaled by the trade's own risk (R = move ÷ |entry − initial stop|). Without a stop the unit is price points.
 * Money is never computed here (net is server-only, ADR 0003).
 *
 *  - before: entry → release (only when the entry came first);
 *  - after: release → exit (an open trade: release → release + 2 h, or the last candle);
 *  - MFE / MAE: best and worst excursion between max(entry, T − 2 h) and min(exit, T + 2 h), from candle highs/lows;
 *  - spike: high − low of the first 15 minutes after the release;
 *  - verdict (only when the position was open at the release): helped ≥ +0.1 R, hurt ≤ −0.1 R, otherwise neutral.
 * Precision is one candle (M5). Missing candles give null, never an invented number.
 *
 * Pure, no React, no database.
 */
import { riskDistance } from "../journal/trade-financials";

const MIN = 60_000;
export const NEWS_PRICE_WINDOW_MINUTES = 120;
export const NEWS_SPIKE_MINUTES = 15;
/** |after| below this many R counts as "neutral" (temporary, ADR 0032). */
export const NEWS_VERDICT_R = 0.1;

export type PriceBar = { openTime: number; open: number; high: number; low: number; close: number };
export type NewsPriceTrade = {
  direction: unknown;
  entry_price?: number | string | null;
  initial_stop_loss?: number | string | null;
  stop_loss?: number | string | null;
  opened_at: string;
  closed_at?: string | null;
};
export type NewsVerdict = "helped" | "hurt" | "neutral";
export type NewsPriceMove = {
  eventId: string;
  /** "R" when the trade has a stop on the losing side, otherwise "points" (price units). */
  unit: "R" | "points";
  before: number | null;
  after: number | null;
  mfe: number | null;
  mae: number | null;
  spike: number | null;
  verdict: NewsVerdict | null;
  /** Candles used (0 = no prices for this window). */
  bars: number;
};

const num = (value: unknown) => {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
};
const sideOf = (direction: unknown): 1 | -1 | null => (direction === "Long" ? 1 : direction === "Short" ? -1 : null);
const round = (value: number) => Math.round(value * 100) / 100;

/** Index of the candle that contains `ms` (openTime ≤ ms < openTime + step), or −1. Bars sorted by openTime. */
function barAt(bars: readonly PriceBar[], ms: number, stepMs: number) {
  let lo = 0, hi = bars.length - 1, found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (bars[mid].openTime <= ms) { found = mid; lo = mid + 1; } else hi = mid - 1;
  }
  return found >= 0 && ms < bars[found].openTime + stepMs ? found : -1;
}

/** Demo price at a moment: the open of its candle in the first half of the candle, the close in the second half. */
export function priceAt(bars: readonly PriceBar[], ms: number, stepMs = 5 * MIN): number | null {
  const i = barAt(bars, ms, stepMs);
  if (i < 0) return null;
  return ms - bars[i].openTime < stepMs / 2 ? bars[i].open : bars[i].close;
}

/** Price move of one trade around one release. `bars`: the trade's instrument, sorted, M5 by default. */
export function newsPriceMove(trade: NewsPriceTrade, eventId: string, eventMs: number, bars: readonly PriceBar[], stepMs = 5 * MIN): NewsPriceMove {
  const side = sideOf(trade.direction);
  const openMs = Date.parse(trade.opened_at);
  const closeParsed = trade.closed_at ? Date.parse(trade.closed_at) : NaN;
  const closeMs = Number.isFinite(closeParsed) && closeParsed >= openMs ? closeParsed : null;
  const entry = num(trade.entry_price);
  const risk = riskDistance(trade.direction, entry, num(trade.initial_stop_loss) ?? num(trade.stop_loss));
  const unit: NewsPriceMove["unit"] = risk ? "R" : "points";
  const empty: NewsPriceMove = { eventId, unit, before: null, after: null, mfe: null, mae: null, spike: null, verdict: null, bars: 0 };
  if (side === null || !Number.isFinite(openMs) || !bars.length) return empty;
  const scale = (move: number) => round(risk ? move / risk : move);

  const windowStart = eventMs - NEWS_PRICE_WINDOW_MINUTES * MIN;
  const windowEnd = eventMs + NEWS_PRICE_WINDOW_MINUTES * MIN;
  const lastBarEnd = bars[bars.length - 1].openTime + stepMs;
  const from = Math.max(openMs, windowStart);
  const to = Math.min(closeMs ?? Math.min(windowEnd, lastBarEnd - 1), windowEnd);

  const atEntry = priceAt(bars, openMs, stepMs);
  const atEvent = priceAt(bars, eventMs, stepMs);
  const afterEndMs = closeMs ?? Math.min(windowEnd, lastBarEnd - 1);
  const atAfterEnd = priceAt(bars, afterEndMs, stepMs);

  const before = openMs < eventMs && atEntry !== null && atEvent !== null ? scale(side * (atEvent - atEntry)) : null;
  // "After" starts at the release, or at the entry when the trade opened after it.
  const afterStart = openMs > eventMs ? atEntry : atEvent;
  const after = afterEndMs > eventMs && afterStart !== null && atAfterEnd !== null ? scale(side * (atAfterEnd - afterStart)) : null;

  // Excursions from the demo price at entry (or at the window start when the trade began earlier).
  const anchor = openMs >= windowStart ? atEntry : priceAt(bars, windowStart, stepMs);
  let mfe: number | null = null, mae: number | null = null, used = 0;
  if (anchor !== null && to > from) {
    let best = -Infinity, worst = Infinity;
    for (const bar of bars) {
      if (bar.openTime + stepMs <= from || bar.openTime > to) continue;
      used++;
      const up = side * ((side === 1 ? bar.high : bar.low) - anchor);
      const down = side * ((side === 1 ? bar.low : bar.high) - anchor);
      best = Math.max(best, up);
      worst = Math.min(worst, down);
    }
    if (used) { mfe = scale(Math.max(0, best)); mae = scale(Math.min(0, worst)); }
  }

  let spike: number | null = null;
  const spikeBars = bars.filter(bar => bar.openTime >= eventMs - stepMs + 1 && bar.openTime < eventMs + NEWS_SPIKE_MINUTES * MIN);
  if (spikeBars.length) spike = scale(Math.max(...spikeBars.map(b => b.high)) - Math.min(...spikeBars.map(b => b.low)));

  const openAtRelease = openMs <= eventMs && (closeMs === null || eventMs <= closeMs);
  const verdict: NewsVerdict | null = !openAtRelease || after === null || unit !== "R" ? null
    : after >= NEWS_VERDICT_R ? "helped" : after <= -NEWS_VERDICT_R ? "hurt" : "neutral";
  return { eventId, unit, before, after, mfe, mae, spike, verdict, bars: used };
}

export type NewsPriceStats = {
  /** Positions open at a red release with an R verdict. */
  trades: number;
  helped: number;
  hurt: number;
  neutral: number;
  avgAfterR: number | null;
  avgMfeR: number | null;
  avgMaeR: number | null;
};

/** Helped / hurt / neutral and averages in R over the moves that have a verdict. */
export function newsPriceStats(moves: readonly NewsPriceMove[]): NewsPriceStats {
  const rated = moves.filter(m => m.verdict !== null && m.unit === "R");
  const avg = (values: (number | null)[]) => {
    const list = values.filter((v): v is number => v !== null);
    return list.length ? round(list.reduce((a, b) => a + b, 0) / list.length) : null;
  };
  return {
    trades: rated.length,
    helped: rated.filter(m => m.verdict === "helped").length,
    hurt: rated.filter(m => m.verdict === "hurt").length,
    neutral: rated.filter(m => m.verdict === "neutral").length,
    avgAfterR: avg(rated.map(m => m.after)),
    avgMfeR: avg(rated.map(m => m.mfe)),
    avgMaeR: avg(rated.map(m => m.mae)),
  };
}
