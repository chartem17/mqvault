/**
 * One rule for the result of a closed trade, used by every statistic on the site (ADR 0023).
 *
 * - R decides when it is known: |R| < breakevenR is break-even, otherwise the sign of R.
 *   A stop moved to entry that closes at +0.03R is break-even, not a win.
 * - Without R the sign of net P&L decides (net = 0 is break-even).
 * - Win rate = wins / (wins + losses): break-even trades are neither and are shown as their own share.
 *
 * The threshold is the Playbook setting "Break-even below |R|" (default 0.1), so the Playbook
 * and the statistics always agree.
 */
export const DEFAULT_BREAKEVEN_R = 0.1;

export type TradeOutcome = "win" | "loss" | "breakeven";
export type OutcomeTrade = { closed_at?: string | null; net_pnl?: number | null; result_r?: number | null };

const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);

/** A valid threshold, or the default. */
export function breakevenThreshold(value: unknown): number {
  return finite(value) && value >= 0 && value <= 1 ? value : DEFAULT_BREAKEVEN_R;
}

/** Result of a closed trade; null for an open trade or one with neither R nor net P&L. */
export function tradeOutcome(trade: OutcomeTrade, breakevenR: number = DEFAULT_BREAKEVEN_R): TradeOutcome | null {
  if ("closed_at" in trade && !trade.closed_at) return null;
  if (finite(trade.result_r)) {
    if (Math.abs(trade.result_r) < breakevenR) return "breakeven";
    return trade.result_r > 0 ? "win" : "loss";
  }
  if (finite(trade.net_pnl)) return trade.net_pnl > 0 ? "win" : trade.net_pnl < 0 ? "loss" : "breakeven";
  return null;
}

export type OutcomeCounts = {
  /** Trades with a result (wins + losses + break-even). */
  counted: number;
  wins: number;
  losses: number;
  breakeven: number;
  /** wins / (wins + losses) × 100; null when there is no win or loss yet. */
  winRate: number | null;
  /** break-even / counted × 100; null when nothing is counted. */
  breakevenRate: number | null;
};

const pct = (part: number, whole: number) => Math.round((part / whole) * 10000) / 100;

export function outcomeCounts(trades: readonly OutcomeTrade[], breakevenR: number = DEFAULT_BREAKEVEN_R): OutcomeCounts {
  let wins = 0, losses = 0, breakeven = 0;
  for (const trade of trades) {
    const outcome = tradeOutcome(trade, breakevenR);
    if (outcome === "win") wins++;
    else if (outcome === "loss") losses++;
    else if (outcome === "breakeven") breakeven++;
  }
  const counted = wins + losses + breakeven, decided = wins + losses;
  return {
    counted, wins, losses, breakeven,
    winRate: decided ? pct(wins, decided) : null,
    breakevenRate: counted ? pct(breakeven, counted) : null,
  };
}
