/**
 * Progress of a prop account against its own rules (ADR 0004, 0024): profit target, static max loss,
 * daily loss, minimum trading days, and the drawdown path. Pure; computed from the journal only.
 *
 * - Balance moves when a trade closes: closed trades in closing order, from the starting balance.
 *   Floating P&L of open positions is not known here and is not included.
 * - Max loss is static: the floor is starting balance − max loss %, it does not trail the peak.
 * - Days are read in `timezone` = the account's BROKER time zone: a firm resets its day on the server clock.
 * - Daily loss counts what was realised that day: trades CLOSED that day. This differs on purpose from the
 *   journal's "day of a trade = day it opened" (ADR 0022): a firm charges a loss to the day it happened.
 *   The limit is a % of the balance at the START of that day (closed trades before it), not of the starting balance.
 * - A trading day is a day with at least one trade opened.
 * - When any closed trade has no net P&L, money figures are null: a partial sum would look exact and be wrong.
 */
import { dayKeyOrNull, dayKey } from "../time/timezone";

export type PropRules = {
  initialBalance: number | null;
  targetPercent: number | null;
  maxLossPercent: number | null;
  dailyLossPercent: number | null;
  minTradingDays: number | null;
};
export type PropTrade = { opened_at: string; closed_at?: string | null; net_pnl?: number | null };

export type PropProgress = {
  /** Closed trades without a net P&L; when > 0 every money figure is null. */
  missingPnl: number;
  openTrades: number;
  closedNet: number | null;
  balance: number | null;
  target: { amount: number; remaining: number; progressPct: number; reached: boolean } | null;
  maxLoss: {
    limit: number;
    /** Balance at which the account fails. */
    floor: number;
    /** Balance − floor now. */
    room: number;
    /** Share of the limit used now and at the worst point, %. */
    usedPct: number;
    worstUsedPct: number;
    lowestBalance: number;
    lowestAt: string | null;
    /** First closing time at which the balance reached the floor; null if never. */
    breachedAt: string | null;
  } | null;
  daily: {
    /** Today's limit: % of today's start-of-day balance. */
    limit: number;
    today: { day: string; startBalance: number; net: number; room: number };
    worstDay: { day: string; net: number; limit: number } | null;
    /** Days whose realised loss reached that day's limit. */
    breachedDays: string[];
  } | null;
  tradingDays: { done: number; required: number | null; remaining: number | null };
  drawdown: { maxAmount: number; maxPct: number | null; currentAmount: number; peakBalance: number } | null;
};

const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const positive = (value: number | null) => finite(value) && value > 0 ? value : null;
const round = (value: number) => Math.round(value * 100) / 100;

export function propProgress(rules: PropRules, trades: readonly PropTrade[], timezone: string, now: Date = new Date()): PropProgress {
  const closed = trades.filter(trade => trade.closed_at);
  const missingPnl = closed.filter(trade => !finite(trade.net_pnl)).length;
  const openTrades = trades.length - closed.length;
  const openDays = new Set(trades.map(trade => dayKeyOrNull(trade.opened_at, timezone)).filter((day): day is string => day !== null));
  const required = finite(rules.minTradingDays) && rules.minTradingDays >= 0 ? rules.minTradingDays : null;
  const tradingDays = { done: openDays.size, required, remaining: required === null ? null : Math.max(0, required - openDays.size) };
  const empty: PropProgress = { missingPnl, openTrades, closedNet: null, balance: null, target: null, maxLoss: null, daily: null, tradingDays, drawdown: null };
  if (missingPnl > 0) return empty;

  const ordered = closed
    .filter(trade => Number.isFinite(Date.parse(trade.closed_at as string)))
    .sort((a, b) => Date.parse(a.closed_at as string) - Date.parse(b.closed_at as string));
  const closedNet = round(ordered.reduce((sum, trade) => sum + (trade.net_pnl as number), 0));
  const initial = positive(rules.initialBalance);

  // Daily realised P&L by closing day (needs no balance to be meaningful).
  const byDay = new Map<string, number>();
  for (const trade of ordered) {
    const day = dayKeyOrNull(trade.closed_at as string, timezone);
    if (day) byDay.set(day, (byDay.get(day) ?? 0) + (trade.net_pnl as number));
  }
  if (initial === null) return { ...empty, closedNet };

  // Balance path in closing order.
  let balance = initial, peak = initial, lowest = initial, lowestAt: string | null = null;
  let maxDd = 0, maxDdPct = 0, breachedAt: string | null = null;
  const maxLossPct = positive(rules.maxLossPercent);
  const floor = maxLossPct === null ? null : initial * (1 - maxLossPct / 100);
  for (const trade of ordered) {
    balance += trade.net_pnl as number;
    if (balance > peak) peak = balance;
    if (balance < lowest) { lowest = balance; lowestAt = trade.closed_at as string; }
    if (balance - peak < maxDd) maxDd = balance - peak;
    maxDdPct = Math.min(maxDdPct, (balance - peak) / peak * 100);
    if (floor !== null && breachedAt === null && balance <= floor + 1e-9) breachedAt = trade.closed_at as string;
  }

  const targetPct = positive(rules.targetPercent);
  const targetAmount = targetPct === null ? null : initial * targetPct / 100;
  const target = targetAmount === null ? null : {
    amount: round(targetAmount),
    remaining: round(Math.max(0, targetAmount - closedNet)),
    progressPct: round(Math.min(100, Math.max(0, closedNet / targetAmount * 100))),
    reached: closedNet >= targetAmount - 1e-9,
  };

  const maxLoss = floor === null || maxLossPct === null ? null : (() => {
    const limit = initial * maxLossPct / 100;
    return {
      limit: round(limit), floor: round(floor), room: round(balance - floor),
      usedPct: round(Math.max(0, (initial - balance) / limit * 100)),
      worstUsedPct: round(Math.max(0, (initial - lowest) / limit * 100)),
      lowestBalance: round(lowest), lowestAt, breachedAt,
    };
  })();

  const dailyPct = positive(rules.dailyLossPercent);
  const daily = dailyPct === null ? null : (() => {
    const today = dayKey(now, timezone);
    // Balance at the start of each day = starting balance + everything closed on earlier days.
    const days = [...byDay.entries()].sort((a, b) => a[0].localeCompare(b[0]));
    let running = initial;
    const perDay: { day: string; net: number; limit: number }[] = [];
    for (const [day, net] of days) {
      if (day > today) break;
      perDay.push({ day, net, limit: running * dailyPct / 100 });
      running += net;
    }
    const todayStart = initial + days.filter(([day]) => day < today).reduce((sum, [, net]) => sum + net, 0);
    const limit = todayStart * dailyPct / 100;
    const todayNet = byDay.get(today) ?? 0;
    const worst = perDay.reduce<{ day: string; net: number; limit: number } | null>((min, entry) => (min === null || entry.net < min.net ? entry : min), null);
    return {
      limit: round(limit),
      today: { day: today, startBalance: round(todayStart), net: round(todayNet), room: round(Math.max(0, limit + Math.min(0, todayNet))) },
      worstDay: worst && worst.net < 0 ? { day: worst.day, net: round(worst.net), limit: round(worst.limit) } : null,
      breachedDays: perDay.filter(entry => entry.net <= -entry.limit + 1e-9).map(entry => entry.day),
    };
  })();

  return {
    missingPnl, openTrades, closedNet, balance: round(balance), target, maxLoss, daily, tradingDays,
    drawdown: { maxAmount: round(maxDd), maxPct: round(maxDdPct), currentAmount: round(balance - peak), peakBalance: round(peak) },
  };
}
