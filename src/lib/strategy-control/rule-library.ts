import { MARKET_INSTRUMENTS } from "../market/instruments";
import { matchesSessionSelection, SESSION_RULE_OPTIONS } from "../time/session-selection";
import type { RuleDefinition, RuleType, Trade } from "./types";
import { msg } from "../i18n/core";
import { lossesBefore, overDailyLimit } from "./violation-cost";
import { DEFAULT_BREAKEVEN_R } from "../journal/trade-outcome";

/** `breakevenR`: |R| below it is break-even, not a loss (ADR 0023); the Playbook threshold. */
type EvaluationInput = { trades: Trade[]; params: Record<string, unknown>; breakevenR?: number };
/**
 * `checkedTradeIds`: every trade the rule could actually check (had the data it needs), broken or not.
 * `violatedTradeIds`: every trade that broke it, including ones without a known R (left out of R averages).
 */
export type EvaluationOutput = { violations: number; affectedTrades: number; impactR: number; sampleSize: number; compliantImpactR: number; compliantCount: number; evidenceTrades: Trade[]; checkedTradeIds: string[]; violatedTradeIds: string[] };
const round = (value: number, digits = 2) => Number(value.toFixed(digits));
const sumR = (trades: Trade[]) => round(trades.reduce((sum, trade) => sum + (typeof trade.resultR === "number" ? trade.resultR : 0), 0));
const result = (violations: number, affected: Trade[], compliant: Trade[], sampleSize = affected.length, checked: Trade[] = [...affected, ...compliant], violated: Trade[] = affected): EvaluationOutput => ({ violations, affectedTrades: affected.length, impactR: sumR(affected), sampleSize, compliantImpactR: sumR(compliant), compliantCount: compliant.length, evidenceTrades: affected, checkedTradeIds: checked.map(trade => trade.id), violatedTradeIds: violated.map(trade => trade.id) });
const INSTRUMENT_OPTIONS = Array.from(new Set(MARKET_INSTRUMENTS.filter(item => item.isActive).map(item => item.displaySymbol))).sort((a, b) => a.localeCompare(b));
const DEFAULT_CORE_INSTRUMENTS = ["EUR/USD", "XAU/USD", "BTC/USDT"];
const SESSION_OPTIONS = SESSION_RULE_OPTIONS.map(option => option.label);
function groupByDay(trades: Trade[]) { const map = new Map<string, Trade[]>(); trades.forEach(trade => map.set(trade.date, [...(map.get(trade.date) ?? []), trade])); return map; }
/**
 * Daily limits: only trades opened after the limit was reached break the rule; the first N trades of
 * that day were allowed and count as compliant. `violations` is the number of days over the limit.
 */
function evaluateDailyLimit(ruleType: "max_trades_per_day" | "max_losses_per_day", trades: Trade[], limit: number, breakevenR = DEFAULT_BREAKEVEN_R) {
  // Every trade counts towards the daily limit; averages use only trades with a known R.
  const over = overDailyLimit(ruleType, trades, limit, breakevenR);
  const overIds = new Set(over.map(trade => trade.id));
  const days = new Set(over.map(trade => trade.date));
  const known = (trade: Trade) => typeof trade.resultR === "number";
  // Every trade is checked against the daily count, with or without a known R.
  return result(days.size, over.filter(known), trades.filter(trade => known(trade) && !overIds.has(trade.id)), groupByDay(trades).size, trades, over);
}
function evaluateMaxTradesPerDay({ trades, params }: EvaluationInput) { return evaluateDailyLimit("max_trades_per_day", trades, Number(params.limit ?? 3)); }
function evaluateMaxLossesPerDay({ trades, params, breakevenR }: EvaluationInput) { return evaluateDailyLimit("max_losses_per_day", trades, Number(params.limit ?? 2), breakevenR); }
function evaluateAllowedSessions({ trades, params }: EvaluationInput) {
  const allowed = (params.sessions as string[]) ?? ["London", "New York"];
  const known = trades.filter(trade => !!trade.session || !!trade.sessionKey || !!trade.sessionGroup);
  const affected = known.filter(trade => !matchesSessionSelection(trade, allowed));
  const compliant = known.filter(trade => matchesSessionSelection(trade, allowed));
  return result(affected.length, affected, compliant, known.length);
}
function evaluateCoreInstruments({ trades, params }: EvaluationInput) { const core = (params.pairs as string[]) ?? DEFAULT_CORE_INSTRUMENTS; const known = trades.filter(trade => !!trade.pair); const affected = known.filter(trade => !core.includes(trade.pair)); const compliant = known.filter(trade => core.includes(trade.pair)); return result(affected.length, affected, compliant, known.length); }
function evaluateModelConfirmation({ trades }: EvaluationInput) { const known = trades.filter(trade => typeof trade.modelConfirmed === "boolean"); const affected = known.filter(trade => trade.modelConfirmed === false); const compliant = known.filter(trade => trade.modelConfirmed === true); return result(affected.length, affected, compliant, known.length); }
function evaluateEmotionFilter({ trades, params }: EvaluationInput) { const badStates = (params.states as string[]) ?? ["Angry"]; const known = trades.filter(trade => !!trade.emotion); const affected = known.filter(trade => badStates.includes(trade.emotion as string)); const compliant = known.filter(trade => !badStates.includes(trade.emotion as string)); return result(affected.length, affected, compliant, known.length); }
/** Risk compared as shown (2 decimals): 0.2965% is "0.30%" on screen and must not break a 0.3% minimum. */
function evaluateRiskRange({ trades, params }: EvaluationInput) { const minPct = Number(params.min_pct ?? 0.5), maxPct = Number(params.max_pct ?? 2); const shown = (trade: Trade) => round(trade.riskPct as number); const known = trades.filter(trade => typeof trade.riskPct === "number"); const inRange = (trade: Trade) => shown(trade) >= minPct && shown(trade) <= maxPct; const affected = known.filter(trade => !inRange(trade)); const compliant = known.filter(inRange); return result(affected.length, affected, compliant, known.length); }
function evaluateMinPlannedRR({ trades, params }: EvaluationInput) { const minRR = Number(params.min_rr ?? 2); const known = trades.filter(trade => typeof trade.plannedRR === "number"); const affected = known.filter(trade => (trade.plannedRR as number) < minRR); const compliant = known.filter(trade => (trade.plannedRR as number) >= minRR); return result(affected.length, affected, compliant, known.length); }
function evaluateHighRiskRequiresRR({ trades, params }: EvaluationInput) { const threshold = Number(params.risk_threshold_pct ?? 1), minRR = Number(params.min_rr ?? 2.5); const eligible = trades.filter(trade => typeof trade.riskPct === "number" && typeof trade.plannedRR === "number"); const known = eligible.filter(trade => (trade.riskPct as number) > threshold); const affected = known.filter(trade => (trade.plannedRR as number) < minRR); const compliant = known.filter(trade => (trade.plannedRR as number) >= minRR); return result(affected.length, affected, compliant, known.length); }
/**
 * Risk raised after a loss: an entry whose risk is above `factor` × the risk of the last loss that had already
 * CLOSED that day before the entry. A trade opened while the earlier one was still running is not "after a loss".
 */
function evaluateRiskEscalationAfterLoss({ trades, params, breakevenR }: EvaluationInput) {
  const factor = Number(params.escalation_factor ?? 1.2);
  const withRisk = trades.filter(trade => typeof trade.riskPct === "number");
  const affected: Trade[] = [], compliant: Trade[] = [];
  for (const current of withRisk) {
    const losses = lossesBefore(current, withRisk, breakevenR).sort((a, b) => (a.closedAt as string).localeCompare(b.closedAt as string) || (a.openedAt ?? "").localeCompare(b.openedAt ?? ""));
    const last = losses[losses.length - 1];
    if (!last) continue;
    if ((current.riskPct as number) > (last.riskPct as number) * factor) affected.push(current); else compliant.push(current);
  }
  // Averages use trades with a known R; every trade after a loss is checked.
  const known = (trade: Trade) => typeof trade.resultR === "number";
  return result(affected.length, affected.filter(known), compliant.filter(known), affected.length + compliant.length, [...affected, ...compliant], affected);
}
/**
 * Red news: a trade opened within ±N minutes of a high-impact release of its currencies breaks the rule.
 * Only trades checked against the calendar count (nearestHighNewsMinutes !== undefined).
 */
function evaluateNewsBlackout({ trades, params }: EvaluationInput) {
  const minutes = Number(params.minutes ?? 15);
  const known = trades.filter(trade => trade.nearestHighNewsMinutes !== undefined);
  const inside = (trade: Trade) => typeof trade.nearestHighNewsMinutes === "number" && Math.abs(trade.nearestHighNewsMinutes) <= minutes;
  const affected = known.filter(inside);
  const compliant = known.filter(trade => !inside(trade));
  return result(affected.length, affected, compliant, known.length);
}
/**
 * Trading-system rules (ADR 0033): the Playbook engine decides each trade (`trade.system`, from `assessTrades`
 * with the account's trading-system settings); the rule only counts. Settings live in `definition.system`.
 */
function evaluateSystemCode(code: string) {
  return ({ trades }: EvaluationInput) => {
    const known = trades.filter(trade => trade.system?.checked.includes(code));
    const broken = (trade: Trade) => trade.system?.violated.includes(code) === true;
    const affected = known.filter(broken), compliant = known.filter(trade => !broken(trade));
    const withR = (trade: Trade) => typeof trade.resultR === "number";
    return result(affected.length, affected.filter(withR), compliant.filter(withR), known.length, known, affected);
  };
}
/** Playbook violation code each trading-system rule counts. */
export const SYSTEM_RULE_CODES = { trading_windows: "outside_window", plan_required: "no_plan", risk_ladder: "risk_rule", target_kept: "moved_target", no_manual_breakeven_close: "manual_close_be" } as const;
export const ruleEvaluators: Record<RuleType, (input: EvaluationInput) => EvaluationOutput> = { max_trades_per_day: evaluateMaxTradesPerDay, max_losses_per_day: evaluateMaxLossesPerDay, allowed_sessions: evaluateAllowedSessions, core_instruments: evaluateCoreInstruments, model_confirmation: evaluateModelConfirmation, emotion_filter: evaluateEmotionFilter, risk_range: evaluateRiskRange, min_planned_rr: evaluateMinPlannedRR, high_risk_requires_rr: evaluateHighRiskRequiresRR, risk_escalation_after_loss: evaluateRiskEscalationAfterLoss, news_blackout: evaluateNewsBlackout, trading_windows: evaluateSystemCode(SYSTEM_RULE_CODES.trading_windows), plan_required: evaluateSystemCode(SYSTEM_RULE_CODES.plan_required), risk_ladder: evaluateSystemCode(SYSTEM_RULE_CODES.risk_ladder), target_kept: evaluateSystemCode(SYSTEM_RULE_CODES.target_kept), no_manual_breakeven_close: evaluateSystemCode(SYSTEM_RULE_CODES.no_manual_breakeven_close) };
export const ruleLibrary: Record<RuleType, RuleDefinition> = {
  max_trades_per_day: { ruleType: "max_trades_per_day", title: msg("Max trades per day"), category: "discipline", needs: msg("at least one trade"), description: msg("Checks that the daily entry limit was not exceeded."), paramsSchema: [{ key: "limit", label: msg("Maximum number of trades"), type: "number", min: 1, max: 50, step: 1 }], defaultParams: { limit: 3 } },
  max_losses_per_day: { ruleType: "max_losses_per_day", title: msg("Stop after losing trades"), category: "risk", needs: msg("at least one trade"), description: msg("Checks that trading stopped after the set number of losses in a day."), paramsSchema: [{ key: "limit", label: msg("Maximum losses per day"), type: "number", min: 1, max: 20, step: 1 }], defaultParams: { limit: 2 } },
  allowed_sessions: { ruleType: "allowed_sessions", title: msg("Allowed sessions"), category: "session", needs: msg("a trading session"), description: msg("London means the whole group; London (session) means only the sub-session. Hours follow the markets' own clocks."), paramsSchema: [{ key: "sessions", label: msg("Allowed sessions"), type: "session_list", options: SESSION_OPTIONS }], defaultParams: { sessions: ["London", "New York"] } },
  core_instruments: { ruleType: "core_instruments", title: msg("Core instruments"), category: "session", needs: msg("an instrument"), description: msg("Checks that only the selected instruments were traded."), paramsSchema: [{ key: "pairs", label: msg("Allowed instruments"), type: "pair_list", options: INSTRUMENT_OPTIONS }], defaultParams: { pairs: DEFAULT_CORE_INSTRUMENTS } },
  model_confirmation: { ruleType: "model_confirmation", title: msg("Confirmed entry model"), category: "setup", needs: msg("the entry model marked as followed or not"), description: msg("Checks trades marked as not following a clear entry model."), paramsSchema: [], defaultParams: {} },
  emotion_filter: { ruleType: "emotion_filter", title: msg("Emotional state"), category: "psychology", needs: msg("an emotional state"), description: msg("Tracks trades opened in the selected emotional states."), paramsSchema: [{ key: "states", label: msg("States to watch"), type: "session_list", options: ["Angry", "Neutral", "Tired"] }], defaultParams: { states: ["Angry"] } },
  risk_range: { ruleType: "risk_range", title: msg("Risk range per trade"), category: "risk", needs: msg("risk %"), description: msg("Checks that risk per trade stays within the allowed range."), paramsSchema: [{ key: "min_pct", label: msg("Minimum risk %"), type: "number", min: 0.1, max: 5, step: 0.1 }, { key: "max_pct", label: msg("Maximum risk %"), type: "number", min: 0.5, max: 10, step: 0.1 }], defaultParams: { min_pct: 0.5, max_pct: 2 } },
  min_planned_rr: { ruleType: "min_planned_rr", title: msg("Minimum planned RR"), category: "setup", needs: msg("a planned RR"), description: msg("Checks that the planned RR is not below the set minimum."), paramsSchema: [{ key: "min_rr", label: msg("Minimum RR"), type: "number", min: 0.5, max: 10, step: 0.1 }], defaultParams: { min_rr: 2 } },
  high_risk_requires_rr: { ruleType: "high_risk_requires_rr", title: msg("High risk requires RR"), category: "risk", needs: msg("risk % above the threshold together with a planned RR"), description: msg("Checks that risk above the threshold is only used with an adequate RR."), paramsSchema: [{ key: "risk_threshold_pct", label: msg("Risk threshold %"), type: "number", min: 0.1, max: 5, step: 0.1 }, { key: "min_rr", label: msg("Minimum RR"), type: "number", min: 0.5, max: 10, step: 0.1 }], defaultParams: { risk_threshold_pct: 1, min_rr: 2.5 } },
  risk_escalation_after_loss: { ruleType: "risk_escalation_after_loss", title: msg("Risk escalation after a loss"), category: "psychology", needs: msg("a trade after a loss on the same day, both with risk %"), description: msg("Detects increased risk after a losing trade on the same day."), paramsSchema: [{ key: "escalation_factor", label: msg("Growth factor"), type: "number", min: 1, max: 3, step: 0.1 }], defaultParams: { escalation_factor: 1.2 } },
  news_blackout: { ruleType: "news_blackout", title: msg("No trading around red news"), category: "risk", needs: msg("a check against the economic calendar"), description: msg("Checks that no trade was opened within ±N minutes of a high-impact release for the instrument's currencies (MetaTrader 5 calendar)."), paramsSchema: [{ key: "minutes", label: msg("Minutes before and after the release"), type: "number", min: 1, max: 240, step: 1 }], defaultParams: { minutes: 15 } },
  trading_windows: { ruleType: "trading_windows", title: msg("Trading windows"), category: "session", needs: msg("an entry time and the trading-system windows"), description: msg("Checks that every entry falls inside a trading window of the system, on the system's clock. Windows and days are set in the trading-system settings."), paramsSchema: [], defaultParams: {} },
  plan_required: { ruleType: "plan_required", title: msg("Plan before every entry"), category: "setup", needs: msg("trade plans"), description: msg("Checks that a saved trade plan matches every entry."), paramsSchema: [], defaultParams: {} },
  risk_ladder: { ruleType: "risk_ladder", title: msg("Risk by the ladder"), category: "risk", needs: msg("risk % and the trading-system risk ladder"), description: msg("Checks that the risk taken matches the ladder: base risk, reduced after a losing streak, back to base after wins."), paramsSchema: [], defaultParams: {} },
  target_kept: { ruleType: "target_kept", title: msg("Target not moved further"), category: "discipline", needs: msg("a plan and a take profit"), description: msg("Checks that the take profit was not moved beyond the plan's target."), paramsSchema: [], defaultParams: {} },
  no_manual_breakeven_close: { ruleType: "no_manual_breakeven_close", title: msg("No manual close at break-even"), category: "discipline", needs: msg("a close reason and a result in R"), description: msg("Checks that trades were not closed by hand at about zero."), paramsSchema: [], defaultParams: {} },
};
