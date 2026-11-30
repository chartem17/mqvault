import type { RuleInstance, RuleType, Trade } from "./types";
import { DEFAULT_BREAKEVEN_R } from "../journal/trade-outcome";
import { evaluateCustom, tradeFacts, type CustomRule } from "./custom-rules";

/**
 * Price of violations: the period as it was traded versus the same period without the trades
 * that broke an enabled rule. Counterfactual is deliberately simple — a skipped trade is not
 * replaced by anything — and only trades with a known R take part.
 *
 * Daily limits count only the trades taken after the limit was reached (the first N trades of
 * a day were allowed). Every other rule uses its evaluator's per-trade verdict.
 */
export type ViolationPoint = { tradeId: string; date: string; actualR: number; cleanR: number; violated: boolean };
/** `key`: the rule type, or `custom:<id>` with the own rule's `title`. */
export type RuleCost = { key: string; ruleType: RuleType | "custom"; title?: string; trades: number; resultR: number };
export type ViolationCost = {
  /** Trades with a known R, in opening order. */
  points: ViolationPoint[];
  actualR: number;
  cleanR: number;
  /** cleanR − actualR: positive = violations cost R, negative = violating trades made money. */
  costR: number;
  violatingTrades: number;
  /** Trades of the period without R; they are left out of both curves. */
  unknownR: number;
  byRule: RuleCost[];
  sample: "none" | "small" | "ok";
};
/** Per-trade verdict of a rule: the trades that broke it. */
export type RuleViolations = (ruleType: RuleType, trades: Trade[], params: Record<string, unknown>) => Trade[];

export const MIN_TRADES = 20;
export const MIN_VIOLATIONS = 5;
const DAY_LIMIT_RULES: RuleType[] = ["max_trades_per_day", "max_losses_per_day"];
const round = (value: number) => Math.round(value * 100) / 100;
const order = (a: Trade, b: Trade) => (a.openedAt ?? a.date).localeCompare(b.openedAt ?? b.date) || a.id.localeCompare(b.id);

/** A loss by the site-wide rule (ADR 0023): R below −threshold; a break-even trade is not a stop. */
export const isLoss = (trade: Trade, breakevenR = DEFAULT_BREAKEVEN_R) => typeof trade.resultR === "number" && trade.resultR <= -breakevenR;
const closedBefore = (loss: Trade, trade: Trade) => !!loss.closedAt && !!trade.openedAt && loss.closedAt <= trade.openedAt;

/**
 * Losses already taken when `trade` was opened: closed that same day (the trade's opening day) before its entry.
 * A loss belongs to the day it CLOSED, also when it was opened the day before (owner's rule, ADR 0024);
 * a trade still open at the next entry is not a stop yet.
 */
export function lossesBefore(trade: Trade, trades: Trade[], breakevenR = DEFAULT_BREAKEVEN_R): Trade[] {
  return trades.filter(other => other.id !== trade.id && other.closedDate === trade.date && isLoss(other, breakevenR) && closedBefore(other, trade));
}

/**
 * Trades opened after the daily limit was reached: the (limit+1)-th ENTRY of a day (by opening day), or any entry
 * made when `limit` losses had already closed that day.
 */
export function overDailyLimit(ruleType: "max_trades_per_day" | "max_losses_per_day", trades: Trade[], limit: number, breakevenR = DEFAULT_BREAKEVEN_R): Trade[] {
  if (ruleType === "max_losses_per_day") return [...trades].sort(order).filter(trade => lossesBefore(trade, trades, breakevenR).length >= limit);
  const byDay = new Map<string, Trade[]>();
  for (const trade of [...trades].sort(order)) byDay.set(trade.date, [...(byDay.get(trade.date) ?? []), trade]);
  return [...byDay.values()].flatMap(list => list.slice(limit));
}

export function violationCost(trades: Trade[], rules: RuleInstance[], violations: RuleViolations, breakevenR = DEFAULT_BREAKEVEN_R, customRules: readonly CustomRule[] = []): ViolationCost {
  const enabled = rules.filter(rule => rule.enabled);
  const own = customRules.filter(rule => rule.enabled);
  const broken = new Map<string, Set<string>>();
  const mark = (key: string, offenders: Trade[]) => { for (const trade of offenders) broken.set(trade.id, (broken.get(trade.id) ?? new Set()).add(key)); };
  for (const rule of enabled) {
    mark(rule.ruleType, DAY_LIMIT_RULES.includes(rule.ruleType)
      ? overDailyLimit(rule.ruleType as "max_trades_per_day" | "max_losses_per_day", trades, Number(rule.params.limit), breakevenR)
      : violations(rule.ruleType, trades, rule.params));
  }
  if (own.length) {
    const facts = tradeFacts(trades, breakevenR);
    for (const rule of own) mark(`custom:${rule.id}`, evaluateCustom(rule, trades, facts).broken);
  }

  const known = trades.filter(trade => typeof trade.resultR === "number" && Number.isFinite(trade.resultR)).sort(order);
  let actual = 0, clean = 0;
  const points = known.map(trade => {
    const violated = broken.has(trade.id);
    actual += trade.resultR as number;
    if (!violated) clean += trade.resultR as number;
    return { tradeId: trade.id, date: trade.date, actualR: round(actual), cleanR: round(clean), violated };
  });

  const keys: { key: string; ruleType: RuleType | "custom"; title?: string }[] = [...enabled.map(rule => ({ key: rule.ruleType, ruleType: rule.ruleType })), ...own.map(rule => ({ key: `custom:${rule.id}`, ruleType: "custom" as const, title: rule.name }))];
  const byRule = keys.map(({ key, ruleType, title }) => {
    const list = known.filter(trade => broken.get(trade.id)?.has(key));
    return { key, ruleType, ...(title ? { title } : {}), trades: list.length, resultR: round(list.reduce((sum, trade) => sum + (trade.resultR as number), 0)) };
  }).filter(item => item.trades > 0).sort((a, b) => a.resultR - b.resultR);

  const violatingTrades = points.filter(point => point.violated).length;
  // Totals are derived from two rounded numbers so that actual − clean = −cost exactly as displayed.
  const actualR = round(actual), violatingR = round(actual - clean);
  return {
    points,
    actualR,
    cleanR: round(actualR - violatingR),
    costR: round(-violatingR),
    violatingTrades,
    unknownR: trades.length - known.length,
    byRule,
    sample: !(enabled.length + own.length) || !known.length ? "none" : known.length < MIN_TRADES || violatingTrades < MIN_VIOLATIONS ? "small" : "ok",
  };
}
