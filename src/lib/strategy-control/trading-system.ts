/**
 * One trading system per account (ADR 0033): the account strategy is the single source of the rules.
 * Numbers both the strategy and the old Playbook had (trades and stops per day, minimum RR) live only in
 * the strategy's library rules; what only the Playbook had (trading windows on the system clock, the risk
 * ladder, break-even, plan matching) lives in `strategy_rules.definition.system`.
 * Pure: no React, no `@/` imports (compiled alone by the unit tests).
 */
import { DEFAULT_PLAYBOOK, sanitizePlaybook, type PlaybookConfig } from "../playbook/config";
import type { TradeAssessment, Violation, ViolationCode } from "../playbook/discipline";
import type { RuleInstance, RuleType, StrategyAnalysis, Trade } from "./types";

/** Numbers owned by library rules: the strategy's rule wins, `definition.system` never stores them. */
const RULE_OWNED = { maxTradesPerDay: "max_trades_per_day", maxLossesPerDay: "max_losses_per_day", minRR: "min_planned_rr" } as const;
type RuleOwnedKey = keyof typeof RULE_OWNED;
const PARAM: Record<RuleOwnedKey, string> = { maxTradesPerDay: "limit", maxLossesPerDay: "limit", minRR: "min_rr" };
/** Same bounds as the rule library (`rule-library.ts`), so a migrated value always passes `parseStrategyRules`. */
const BOUNDS: Record<RuleOwnedKey, { min: number; max: number; integer: boolean }> = {
  maxTradesPerDay: { min: 1, max: 50, integer: true },
  maxLossesPerDay: { min: 1, max: 20, integer: true },
  minRR: { min: 0.5, max: 10, integer: false },
};

/** Rules whose verdicts come from the Playbook engine (see `SYSTEM_RULE_CODES` in rule-library). */
export const SYSTEM_RULES = ["trading_windows", "plan_required", "risk_ladder", "target_kept", "no_manual_breakeven_close"] as const satisfies readonly RuleType[];
/** Playbook code each strategy rule stands for, for showing a finding as a discipline mark. */
const CODE_OF: Partial<Record<RuleType, ViolationCode>> = {
  max_trades_per_day: "trade_limit", max_losses_per_day: "loss_limit", min_planned_rr: "low_rr",
  trading_windows: "outside_window", plan_required: "no_plan", risk_ladder: "risk_rule", target_kept: "moved_target", no_manual_breakeven_close: "manual_close_be",
};

/** Settings of `definition.system`: the Playbook without the rule-owned numbers. */
export type SystemSettings = Omit<PlaybookConfig, RuleOwnedKey>;

const record = (value: unknown): Record<string, unknown> | null => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;

function withoutRuleOwned(config: PlaybookConfig): SystemSettings {
  const { maxTradesPerDay: _trades, maxLossesPerDay: _losses, minRR: _rr, ...rest } = config;
  void _trades; void _losses; void _rr;
  return rest;
}

/** `definition.system` → settings; null when the strategy has none (not migrated yet). Never throws: bad fields fall back to defaults. */
export function parseSystemSettings(value: unknown): SystemSettings | null {
  const input = record(value);
  if (!input) return null;
  const rest = { ...input };
  for (const key of Object.keys(RULE_OWNED)) delete rest[key];
  return withoutRuleOwned(sanitizePlaybook(rest));
}

const ruleOf = (rules: readonly RuleInstance[], type: RuleType) => rules.find(rule => rule.ruleType === type) ?? null;
function ruleValue(rules: readonly RuleInstance[], key: RuleOwnedKey): number | null {
  const rule = ruleOf(rules, RULE_OWNED[key]);
  const value = rule?.enabled ? rule.params[PARAM[key]] : undefined;
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export type SystemSource = { rules: readonly RuleInstance[]; system?: SystemSettings | null };

/**
 * The trading system of an account, in the shape the Playbook engine reads.
 * Strategy rules and `system` win; anything the strategy does not set comes from `fallback`
 * (the user's old `preferences.playbook` until it is migrated, then the defaults).
 */
export function tradingSystemConfig(strategy: SystemSource | null, fallback: PlaybookConfig = DEFAULT_PLAYBOOK): PlaybookConfig {
  if (!strategy) return fallback;
  const base: PlaybookConfig = { ...fallback, ...(strategy.system ?? {}) };
  for (const key of Object.keys(RULE_OWNED) as RuleOwnedKey[]) {
    const value = ruleValue(strategy.rules, key);
    if (value !== null) base[key] = value;
  }
  return base;
}

export type SystemConflict = { key: RuleOwnedKey; ruleType: RuleType; strategy: number; playbook: number };
export type SystemMigration = {
  /** The strategy's rules after the migration: missing or disabled rule-owned rules added with the Playbook value. */
  rules: RuleInstance[];
  system: SystemSettings;
  /** Enabled strategy rules whose value differs from the Playbook: the strategy value is kept, the owner picks. */
  conflicts: SystemConflict[];
  /** Playbook values outside the rule library bounds, clamped (e.g. a minimum RR above 10). */
  clamped: RuleOwnedKey[];
  changed: boolean;
};

function clamp(key: RuleOwnedKey, value: number): number {
  const { min, max, integer } = BOUNDS[key];
  const bounded = Math.min(max, Math.max(min, value));
  return integer ? Math.round(bounded) : Math.round(bounded * 100) / 100;
}

/**
 * Moves the old Playbook into one account strategy without overwriting anything the strategy already says.
 * An existing `system` is kept as is (the migration already ran or the user edited it).
 */
export function migratePlaybookToStrategy(playbook: PlaybookConfig, strategy: SystemSource): SystemMigration {
  const rules = strategy.rules.map(rule => ({ ...rule, params: { ...rule.params } }));
  const conflicts: SystemConflict[] = [];
  const clamped: RuleOwnedKey[] = [];
  let changed = false;
  for (const key of Object.keys(RULE_OWNED) as RuleOwnedKey[]) {
    const type = RULE_OWNED[key];
    const value = clamp(key, playbook[key]);
    if (value !== playbook[key]) clamped.push(key);
    const existing = rules.find(rule => rule.ruleType === type);
    const current = ruleValue(rules, key);
    if (current !== null) {
      if (current !== value) conflicts.push({ key, ruleType: type, strategy: current, playbook: value });
      continue;
    }
    if (existing) { existing.enabled = true; existing.params[PARAM[key]] = value; }
    else rules.push({ ruleType: type, enabled: true, params: { [PARAM[key]]: value } });
    changed = true;
  }
  // The Playbook ran every one of its checks: its rules start enabled, unless the strategy already decided.
  for (const type of SYSTEM_RULES) {
    if (rules.some(rule => rule.ruleType === type)) continue;
    rules.push({ ruleType: type, enabled: true, params: {} });
    changed = true;
  }
  const system = strategy.system ?? withoutRuleOwned(playbook);
  if (!strategy.system) changed = true;
  return { rules, system, conflicts, clamped, changed };
}

/** Attaches the Playbook engine's per-trade checks to the strategy engine's trades (one engine, ADR 0033). */
export function withSystemFacts(trades: readonly Trade[], assessed: ReadonlyMap<string, TradeAssessment>): Trade[] {
  return trades.map(trade => {
    const mark = assessed.get(trade.id);
    if (!mark) return trade;
    return { ...trade, system: { checked: [...mark.checked], violated: mark.violations.filter(item => item.auto).map(item => item.code) } };
  });
}

export type RuleViolation = Violation & { ruleKey: string };
/**
 * Discipline marks of every assessed trade from the strategy analysis — the one source of violations.
 * A finding becomes a mark with its Playbook code where one exists, `other` otherwise (own rules, sessions…);
 * hand-marked violations stay. "On plan" = a matched plan and nothing broken.
 */
export function assessmentsFromAnalysis(analysis: StrategyAnalysis, assessed: ReadonlyMap<string, TradeAssessment>): Map<string, TradeAssessment & { violations: (Violation & { ruleKey?: string })[] }> {
  const broken = new Map<string, RuleViolation[]>();
  for (const finding of analysis.findings) {
    const code: ViolationCode = finding.ruleType !== "custom" ? CODE_OF[finding.ruleType] ?? "other" : "other";
    for (const id of finding.violatedTradeIds) broken.set(id, [...(broken.get(id) ?? []), { code, auto: true, ruleKey: finding.key }]);
  }
  const out = new Map<string, TradeAssessment & { violations: (Violation & { ruleKey?: string })[] }>();
  for (const [id, mark] of assessed) {
    const rules = broken.get(id) ?? [];
    const codes = new Set(rules.map(item => item.code));
    const manual = mark.violations.filter(item => !item.auto && !codes.has(item.code));
    const violations = [...rules, ...manual];
    out.set(id, { ...mark, violations, onPlan: Boolean(mark.planId) && violations.length === 0 });
  }
  return out;
}

export type ConflictKey = RuleOwnedKey;
export const CONFLICT_KEYS = Object.keys(RULE_OWNED) as ConflictKey[];
/** The owner's pick for each conflict; a key left out keeps the strategy's value. */
export type ConflictChoices = Partial<Record<ConflictKey, "strategy" | "playbook">>;

/** Reads `{ maxTradesPerDay: "playbook", … }` from a request; unknown keys or values are an error (null). */
export function parseConflictChoices(value: unknown): ConflictChoices | null {
  if (value === undefined) return {};
  const input = record(value);
  if (!input) return null;
  const out: ConflictChoices = {};
  for (const [key, pick] of Object.entries(input)) {
    if (!(CONFLICT_KEYS as string[]).includes(key) || (pick !== "strategy" && pick !== "playbook")) return null;
    out[key as ConflictKey] = pick;
  }
  return out;
}

/** The migration's rules with the owner's picks applied: "playbook" replaces the strategy's value with the Playbook's. */
export function applyConflictChoices(migration: SystemMigration, choices: ConflictChoices): RuleInstance[] {
  return migration.rules.map(rule => {
    const conflict = migration.conflicts.find(item => item.ruleType === rule.ruleType);
    if (!conflict || choices[conflict.key] !== "playbook") return rule;
    return { ...rule, params: { ...rule.params, [PARAM[conflict.key]]: conflict.playbook } };
  });
}

/**
 * The Playbook rules form saved into a strategy: the rule-owned numbers go into (and turn on) their library
 * rules, everything else into `system`. The other rules of the strategy are left as they are.
 */
export function systemPatch(strategy: SystemSource, config: PlaybookConfig): { rules: RuleInstance[]; system: SystemSettings } {
  const rules = strategy.rules.map(rule => ({ ...rule, params: { ...rule.params } }));
  for (const key of Object.keys(RULE_OWNED) as RuleOwnedKey[]) {
    const value = clamp(key, config[key]);
    const existing = rules.find(rule => rule.ruleType === RULE_OWNED[key]);
    if (existing) { existing.enabled = true; existing.params[PARAM[key]] = value; }
    else rules.push({ ruleType: RULE_OWNED[key], enabled: true, params: { [PARAM[key]]: value } });
  }
  return { rules, system: withoutRuleOwned(config) };
}

/**
 * The trading system of each account: its newest strategy (the one the strategy list opens first and the
 * server checks plans against). `strategies` must be newest first, as `/api/strategies` returns them.
 */
export function systemsByAccount<T extends SystemSource & { accountId: string }>(strategies: readonly T[]): Map<string, T> {
  const out = new Map<string, T>();
  for (const strategy of strategies) if (!out.has(strategy.accountId)) out.set(strategy.accountId, strategy);
  return out;
}
