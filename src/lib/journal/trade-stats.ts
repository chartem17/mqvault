/**
 * Dashboard aggregates over stored trades (ADR 0020, 0023). Pure; net and R are taken as stored (ADR 0003).
 *
 * - Only closed trades count: an open trade has no result yet.
 * - Win / loss / break-even follow `tradeOutcome` (|R| < break-even threshold is break-even); win rate is
 *   wins / (wins + losses) and the break-even share is reported on its own.
 * - Money figures (net, expectancy, profit factor, best/worst) use every closed trade with a net: money is money,
 *   so gross profit − gross loss always equals net P&L.
 * - R figures use only trades with a known R. A missing R is missing, never 0R.
 */
import { DEFAULT_BREAKEVEN_R, outcomeCounts, tradeOutcome } from "./trade-outcome";

export type StatsTrade = { opened_at?: string | null; closed_at?: string | null; net_pnl?: number | null; result_r?: number | null };

const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
export const isClosed = (trade: StatsTrade) => Boolean(trade.closed_at);

export function computeStats(trades: readonly StatsTrade[], breakevenR: number = DEFAULT_BREAKEVEN_R) {
  const closed = trades.filter(trade => isClosed(trade) && finite(trade.net_pnl));
  const nets = closed.map(trade => trade.net_pnl as number);
  const counts = outcomeCounts(closed, breakevenR);
  const winNets = closed.filter(trade => tradeOutcome(trade, breakevenR) === "win").map(trade => trade.net_pnl as number);
  const lossNets = closed.filter(trade => tradeOutcome(trade, breakevenR) === "loss").map(trade => trade.net_pnl as number);
  const rs = trades.filter(isClosed).map(trade => trade.result_r).filter(finite);
  const grossProfit = nets.filter(net => net > 0).reduce((sum, net) => sum + net, 0);
  const grossLoss = Math.abs(nets.filter(net => net < 0).reduce((sum, net) => sum + net, 0));
  const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
  return {
    total: closed.length,
    wins: counts.wins,
    losses: counts.losses,
    be: counts.breakeven,
    /** wins / (wins + losses) × 100; null without a decided trade. */
    winRate: counts.winRate,
    /** Share of break-even trades among closed trades, %; null without trades. */
    breakevenRate: counts.breakevenRate,
    totalPnl: sum(nets),
    /** Average net of winning / losing trades; null when there are none. */
    avgWin: winNets.length ? sum(winNets) / winNets.length : null,
    avgLoss: lossNets.length ? sum(lossNets) / lossNets.length : null,
    /** Average R per trade with a known R (= expectancy in R); null when no trade has R. */
    avgR: rs.length ? sum(rs) / rs.length : null,
    /** How many trades avgR is based on. */
    rCount: rs.length,
    /** Average net per closed trade (= expectancy in money). */
    expectancy: nets.length ? sum(nets) / nets.length : 0,
    /** Gross profit / gross loss; Infinity with profit and no loss, null with neither. */
    profitFactor: grossLoss > 0 ? grossProfit / grossLoss : grossProfit > 0 ? Infinity : null,
    bestTrade: nets.length ? Math.max(...nets) : null,
    worstTrade: nets.length ? Math.min(...nets) : null,
  };
}

export type RBucket = { key: string; range: string; count: number; tone: "loss" | "breakeven" | "win" };

/**
 * R outcomes in buckets a trader reads at a glance: full stop, partial loss, break-even, then wins up to and past
 * the usual targets. A trade at exactly −1R is a stop, at exactly +2R / +3R it reached that target (lower edge
 * inclusive for wins). Only closed trades with a known R.
 */
export function rDistribution(trades: readonly StatsTrade[], breakevenR: number = DEFAULT_BREAKEVEN_R): RBucket[] {
  const rs = trades.filter(isClosed).map(trade => trade.result_r).filter(finite);
  const be = breakevenR;
  const buckets: { key: string; range: string; tone: RBucket["tone"]; test: (r: number) => boolean }[] = [
    { key: "stop", range: "≤ −1R", tone: "loss", test: r => r <= -1 },
    { key: "partial-loss", range: "−1…0R", tone: "loss", test: r => r > -1 && r <= -be },
    { key: "breakeven", range: "BE", tone: "breakeven", test: r => Math.abs(r) < be },
    { key: "under-1", range: "0…1R", tone: "win", test: r => r >= be && r < 1 },
    { key: "1-2", range: "1…2R", tone: "win", test: r => r >= 1 && r < 2 },
    { key: "2-3", range: "2…3R", tone: "win", test: r => r >= 2 && r < 3 },
    { key: "3-plus", range: "≥ 3R", tone: "win", test: r => r >= 3 },
  ];
  return buckets.map(({ key, range, tone, test }) => ({ key, range, tone, count: rs.filter(test).length }));
}

/** Realised P&L belongs to the moment it was realised: closed trades in closing order. */
export function byClosing<T extends StatsTrade>(trades: readonly T[]): T[] {
  return trades.filter(isClosed).sort((a, b) => Date.parse(a.closed_at as string) - Date.parse(b.closed_at as string));
}

/**
 * Deepest fall from a running equity peak. Equity starts at `startBalance` (0 when unknown), so a losing start is a
 * drawdown too; the percentage is of the peak equity (balance + profit), not of the profit alone, and null without a
 * balance (a percentage of nothing would be made up).
 */
export function maxDrawdown(trades: readonly StatsTrade[], startBalance: number | null = null): { amount: number; pct: number | null } {
  const base = finite(startBalance) && startBalance > 0 ? startBalance : 0;
  let equity = base, peak = base, amount = 0, pct: number | null = base > 0 ? 0 : null;
  for (const trade of byClosing(trades)) {
    equity += finite(trade.net_pnl) ? trade.net_pnl : 0;
    peak = Math.max(peak, equity);
    amount = Math.min(amount, equity - peak);
    if (base > 0 && peak > 0) pct = Math.min(pct ?? 0, ((equity - peak) / peak) * 100);
  }
  return { amount: Math.round(amount * 100) / 100, pct: pct === null ? null : Math.round(pct * 100) / 100 };
}
