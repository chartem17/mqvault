import type { JournalTrade } from "@/hooks/use-trades";
import { DEFAULT_TIMEZONE, dayKey, monthKey, timeLabel } from "@/lib/time/timezone";
import { DEFAULT_BREAKEVEN_R, tradeOutcome } from "./trade-outcome";

function toNumber(value: unknown, fallback = 0) {
  if (typeof value === "number")
    return Number.isFinite(value) ? value : fallback;
  if (typeof value === "string" && value.trim() !== "") {
    const n = Number(value);
    return Number.isFinite(n) ? n : fallback;
  }
  return fallback;
}

function toDate(value: string | null | undefined) {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

function toMonthKey(value: string | null | undefined, tz: string) {
  const d = toDate(value);
  if (!d) return null;
  try { return monthKey(d, tz); } catch { return null; }
}

function toDateLabel(value: string | null | undefined, tz: string) {
  const d = toDate(value);
  if (!d) return "";
  try { return dayKey(d, tz); } catch { return ""; }
}

function toTimeLabel(value: string | null | undefined, tz: string) {
  const d = toDate(value);
  if (!d) return "";
  try { return timeLabel(d, tz); } catch { return ""; }
}

/** Realised equity moves when a trade closes. */
function sortByClosedAt(a: JournalTrade, b: JournalTrade) {
  return (a.closed_at ?? "").localeCompare(b.closed_at ?? "");
}

/** Stats of the metric widgets: closed trades only, R averaged over trades with a known R (lib/journal/trade-stats.ts). */
export { computeStats } from "./trade-stats";

/** @param tz zone used for the date/time labels of each point (the user's zone). */
export function computeEquity(trades: JournalTrade[], tz: string = DEFAULT_TIMEZONE) {
  const sorted = trades.filter(t => t.closed_at).sort(sortByClosedAt);

  let cum = 0;

  return sorted.map((t, index) => {
    const tradePnl = toNumber(t.net_pnl);
    cum += tradePnl;

    return {
      index,
      date: toDateLabel(t.closed_at, tz),
      time: toTimeLabel(t.closed_at, tz),
      pair: t.symbol ?? "",
      session: t.session ?? "",
      emotion: t.emotion ?? "",
      tradePnl,
      resultR: typeof t.result_r === "number" && Number.isFinite(t.result_r) ? t.result_r : null,
      pnl: +cum.toFixed(2),
    };
  });
}

export function groupByKey<K extends keyof JournalTrade>(
  trades: JournalTrade[],
  key: K,
  breakevenR: number = DEFAULT_BREAKEVEN_R,
) {
  const m: Record<
    string,
    { name: string; trades: number; pnl: number; wins: number; losses: number }
  > = {};

  // Closed trades only: an open trade has no result yet and would pull the win rate down.
  trades.filter((t) => t.closed_at).forEach((t) => {
    const raw = t[key];
    const k = typeof raw === "string" && raw.trim() ? raw : "—";

    if (!m[k]) m[k] = { name: k, trades: 0, pnl: 0, wins: 0, losses: 0 };

    const pnl = toNumber(t.net_pnl);

    m[k].trades++;
    m[k].pnl += pnl;
    const outcome = tradeOutcome(t, breakevenR);
    if (outcome === "win") m[k].wins++;
    else if (outcome === "loss") m[k].losses++;
  });

  return Object.values(m).map((x) => ({
    name: x.name,
    trades: x.trades,
    pnl: +x.pnl.toFixed(2),
    wins: x.wins,
    /** wins / (wins + losses), ADR 0023; null when every trade was break-even. */
    winRate: x.wins + x.losses ? +((x.wins / (x.wins + x.losses)) * 100).toFixed(1) : null,
  }));
}

/** Monthly net P&L; a trade belongs to the month of its open time in `tz` (the user's zone). */
export function computeMonthly(trades: JournalTrade[], tz: string = DEFAULT_TIMEZONE) {
  const m: Record<string, number> = {};

  trades.forEach((t) => {
    const mo = toMonthKey(t.opened_at, tz);
    if (!mo) return;
    m[mo] = (m[mo] || 0) + toNumber(t.net_pnl);
  });

  return Object.entries(m)
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([month, pnl]) => ({ month, pnl: +pnl.toFixed(2) }));
}

import { HIDDEN_AMOUNT, formatNumber, isPrivacyOn } from "./number-format";
export { HIDDEN_AMOUNT, formatNumber, setDisplayOptions, type DisplayOptions } from "./number-format";

export const fmt = {
  /** Money with sign and $; hidden in privacy mode. */
  usd: (v: number) => isPrivacyOn() ? HIDDEN_AMOUNT : `${v > 0 ? "+" : ""}${formatNumber(v, 2)}$`,
  pct: (v: number) => `${formatNumber(v, 1)}%`,
  r: (v: number) => `${v > 0 ? "+" : ""}${formatNumber(v, 2)}R`,
  /** Any number (prices, ratios); never hidden. */
  num: (v: number, d = 2) => formatNumber(v, d),
  /** A money amount without sign or currency; hidden in privacy mode. */
  money: (v: number, d = 2) => isPrivacyOn() ? HIDDEN_AMOUNT : formatNumber(v, d),
};
