/**
 * One trading system per account (ADR 0033): the account strategy is the single source of the rules.
 * Numbers both the strategy and the old Playbook had (trades and stops per day, minimum RR) live only in
 * the strategy's library rules; what only the Playbook had (trading windows on the system clock, the risk
 * ladder, break-even, plan matching) lives in `strategy_rules.definition.system`.
 * Pure: no React, no `@/` imports (compiled alone by the unit tests).
 */
import { DEFAULT_PLAYBOOK, sanitizePlaybook, type PlaybookConfig } from "../playbook/config";
import type { RuleInstance, RuleType } from "./types";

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
  const system = strategy.system ?? withoutRuleOwned(playbook);
  if (!strategy.system) changed = true;
  return { rules, system, conflicts, clamped, changed };
}
