import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { parseSystemSettings, tradingSystemConfig, migratePlaybookToStrategy } = require("../.tmp-trading-system-tests/lib/strategy-control/trading-system.js");
const { DEFAULT_PLAYBOOK } = require("../.tmp-trading-system-tests/lib/playbook/config.js");
const { toStrategyProfile, parseSystemInput, StrategyInputError } = require("../.tmp-trading-system-tests/lib/strategy-control/strategy-storage.js");

const rule = (ruleType, params, enabled = true) => ({ ruleType, enabled, params });

test("system settings never store the rule-owned numbers and fall back field by field", () => {
  const system = parseSystemSettings({ timezone: "Europe/Warsaw", maxTradesPerDay: 9, minRR: 5, baseRiskPct: "x" });
  assert.equal(system.timezone, "Europe/Warsaw");
  assert.equal(system.baseRiskPct, DEFAULT_PLAYBOOK.baseRiskPct);
  assert.ok(!("maxTradesPerDay" in system) && !("maxLossesPerDay" in system) && !("minRR" in system));
  assert.equal(parseSystemSettings(undefined), null);
  assert.equal(parseSystemSettings([1, 2]), null);
});

test("the strategy wins: enabled rules give the limits, system the rest, the fallback fills the gaps", () => {
  const fallback = { ...DEFAULT_PLAYBOOK, maxTradesPerDay: 3, maxLossesPerDay: 2, minRR: 2, baseRiskPct: 1 };
  const strategy = {
    rules: [rule("max_trades_per_day", { limit: 4 }), rule("max_losses_per_day", { limit: 1 }, false), rule("min_planned_rr", { min_rr: 2.5 })],
    system: { ...parseSystemSettings({}), timezone: "Europe/London", baseRiskPct: 0.75 },
  };
  const config = tradingSystemConfig(strategy, fallback);
  assert.equal(config.maxTradesPerDay, 4);
  assert.equal(config.maxLossesPerDay, 2, "a disabled rule does not set the limit");
  assert.equal(config.minRR, 2.5);
  assert.equal(config.timezone, "Europe/London");
  assert.equal(config.baseRiskPct, 0.75);
  assert.equal(tradingSystemConfig(null, fallback), fallback);
  assert.equal(tradingSystemConfig({ rules: [] }, fallback).timezone, fallback.timezone, "no system yet = old Playbook");
});

test("migration adds missing rules, keeps the strategy's values and reports conflicts", () => {
  const playbook = { ...DEFAULT_PLAYBOOK, maxTradesPerDay: 3, maxLossesPerDay: 2, minRR: 2, timezone: "Europe/Kyiv" };
  const strategy = { rules: [rule("max_trades_per_day", { limit: 5 }), rule("max_losses_per_day", { limit: 2 }, false), rule("risk_range", { min_pct: 0.5, max_pct: 2 })] };
  const out = migratePlaybookToStrategy(playbook, strategy);
  assert.deepEqual(out.conflicts, [{ key: "maxTradesPerDay", ruleType: "max_trades_per_day", strategy: 5, playbook: 3 }]);
  const byType = Object.fromEntries(out.rules.map(item => [item.ruleType, item]));
  assert.deepEqual(byType.max_trades_per_day, rule("max_trades_per_day", { limit: 5 }), "strategy value kept");
  assert.deepEqual(byType.max_losses_per_day, rule("max_losses_per_day", { limit: 2 }), "disabled rule turned on with the Playbook value");
  assert.deepEqual(byType.min_planned_rr, rule("min_planned_rr", { min_rr: 2 }), "missing rule added");
  assert.ok(byType.risk_range, "other rules untouched");
  assert.equal(out.system.timezone, "Europe/Kyiv");
  assert.ok(!("minRR" in out.system));
  assert.equal(out.changed, true);
  assert.equal(strategy.rules[1].enabled, false, "input not mutated");
});

test("migration clamps values the rule library cannot hold and keeps an existing system", () => {
  const existing = { ...parseSystemSettings({}), timezone: "America/New_York" };
  const out = migratePlaybookToStrategy({ ...DEFAULT_PLAYBOOK, minRR: 15 }, { rules: [], system: existing });
  assert.deepEqual(out.clamped, ["minRR"]);
  assert.equal(out.rules.find(item => item.ruleType === "min_planned_rr").params.min_rr, 10);
  assert.equal(out.system, existing);
  const again = migratePlaybookToStrategy({ ...DEFAULT_PLAYBOOK }, { rules: out.rules.map(item => item.ruleType === "min_planned_rr" ? rule("min_planned_rr", { min_rr: 2 }) : item), system: existing });
  assert.equal(again.changed, false, "a second run changes nothing");
  assert.deepEqual(again.conflicts, []);
});

test("stored strategies expose system; requests may set, clear or omit it", () => {
  const row = { id: "11111111-2222-4333-8444-555555555555", account_id: "a", name: "S", description: null, created_at: "2026-12-06T00:00:00Z", definition: { rules: [], system: { timezone: "Europe/Kyiv", maxTradesPerDay: 7 } } };
  const profile = toStrategyProfile(row);
  assert.equal(profile.system.timezone, "Europe/Kyiv");
  assert.equal(toStrategyProfile({ ...row, definition: { rules: [] } }).system, null);
  assert.equal(parseSystemInput(undefined), undefined);
  assert.equal(parseSystemInput(null), null);
  assert.throws(() => parseSystemInput("x"), StrategyInputError);
});

const { withSystemFacts, assessmentsFromAnalysis, SYSTEM_RULES } = require("../.tmp-trading-system-tests/lib/strategy-control/trading-system.js");
const { analyzeTrades } = require("../.tmp-trading-system-tests/lib/strategy-control/engine.js");

const engineTrade = (id, extra = {}) => ({ id, accountId: "a", date: "2026-12-01", openedAt: "2026-12-01T08:00:00Z", closedAt: "2026-12-01T09:00:00Z", closedDate: "2026-12-01", pair: "EUR/USD", direction: "Long", resultR: 1, ...extra });
const mark = (id, { planId = "p", checked = ["no_plan", "outside_window", "moved_target"], auto = [], manual = [] } = {}) =>
  ({ tradeId: id, planId, onPlan: false, stagnation: false, expectedRiskPct: null, checked, violations: [...auto.map(code => ({ code, auto: true })), ...manual.map(code => ({ code, auto: false }))] });

test("migration turns on the trading-system rules the Playbook always ran, but keeps the strategy's choice", () => {
  const out = migratePlaybookToStrategy(DEFAULT_PLAYBOOK, { rules: [rule("plan_required", {}, false)] });
  for (const type of SYSTEM_RULES) assert.ok(out.rules.some(item => item.ruleType === type), type);
  assert.equal(out.rules.find(item => item.ruleType === "plan_required").enabled, false, "a disabled rule stays disabled");
  assert.equal(out.rules.find(item => item.ruleType === "trading_windows").enabled, true);
});

test("one engine: Playbook checks become strategy findings and the marks come back from them", () => {
  const trades = [engineTrade("ok"), engineTrade("late", { resultR: -1 }), engineTrade("unassessed")];
  const assessed = new Map([
    ["ok", mark("ok")],
    ["late", mark("late", { planId: null, auto: ["outside_window", "no_plan"], manual: ["partial_close"] })],
  ]);
  const withFacts = withSystemFacts(trades, assessed);
  assert.equal(withFacts[2].system, undefined, "a trade the Playbook did not assess has no facts");
  const strategy = { id: "s", name: "S", createdAt: "2026-12-01", rules: [rule("trading_windows", {}), rule("plan_required", {}), rule("target_kept", {})] };
  const analysis = analyzeTrades(withFacts, strategy, { start: "2026-12-01", end: "2026-12-31" });
  const finding = key => analysis.findings.find(item => item.key === key);
  assert.deepEqual([finding("trading_windows").sampleSize, finding("trading_windows").violations, finding("trading_windows").violatedTradeIds], [2, 1, ["late"]]);
  assert.equal(finding("target_kept").violations, 0);
  assert.equal(analysis.checkedTrades, 2, "the unassessed trade is neither clean nor broken");

  const marks = assessmentsFromAnalysis(analysis, assessed);
  assert.equal(marks.get("ok").onPlan, true);
  const late = marks.get("late");
  assert.equal(late.onPlan, false);
  assert.deepEqual(late.violations.map(item => `${item.code}:${item.auto}:${item.ruleKey ?? ""}`).sort(), ["no_plan:true:plan_required", "outside_window:true:trading_windows", "partial_close:false:"]);
});

test("a disabled trading-system rule no longer marks the trade", () => {
  const trades = [engineTrade("late")];
  const assessed = new Map([["late", mark("late", { auto: ["outside_window"] })]]);
  const strategy = { id: "s", name: "S", createdAt: "2026-12-01", rules: [rule("trading_windows", {}, false), rule("plan_required", {})] };
  const marks = assessmentsFromAnalysis(analyzeTrades(withSystemFacts(trades, assessed), strategy, { start: "2026-12-01", end: "2026-12-31" }), assessed);
  assert.deepEqual(marks.get("late").violations, []);
  assert.equal(marks.get("late").onPlan, true);
});

const { parseConflictChoices, applyConflictChoices } = require("../.tmp-trading-system-tests/lib/strategy-control/trading-system.js");

test("the owner picks per conflict; nothing picked keeps the strategy", () => {
  assert.deepEqual(parseConflictChoices(undefined), {});
  assert.deepEqual(parseConflictChoices({ minRR: "playbook" }), { minRR: "playbook" });
  assert.equal(parseConflictChoices({ minRR: "both" }), null);
  assert.equal(parseConflictChoices({ timezone: "playbook" }), null);
  const migration = migratePlaybookToStrategy({ ...DEFAULT_PLAYBOOK, maxTradesPerDay: 3, minRR: 2 }, { rules: [rule("max_trades_per_day", { limit: 5 }), rule("min_planned_rr", { min_rr: 3 })] });
  const rules = applyConflictChoices(migration, { maxTradesPerDay: "playbook" });
  assert.equal(rules.find(item => item.ruleType === "max_trades_per_day").params.limit, 3);
  assert.equal(rules.find(item => item.ruleType === "min_planned_rr").params.min_rr, 3);
});

const { systemPatch, systemsByAccount } = require("../.tmp-trading-system-tests/lib/strategy-control/trading-system.js");

test("saving the rules form writes the limits into rules and the rest into system", () => {
  const strategy = { rules: [rule("max_trades_per_day", { limit: 5 }, false), rule("risk_range", { min_pct: 0.5, max_pct: 2 })] };
  const { rules, system } = systemPatch(strategy, { ...DEFAULT_PLAYBOOK, maxTradesPerDay: 2, maxLossesPerDay: 1, minRR: 3, timezone: "Europe/London" });
  const byType = Object.fromEntries(rules.map(item => [item.ruleType, item]));
  assert.deepEqual(byType.max_trades_per_day, rule("max_trades_per_day", { limit: 2 }));
  assert.deepEqual(byType.max_losses_per_day, rule("max_losses_per_day", { limit: 1 }));
  assert.deepEqual(byType.min_planned_rr, rule("min_planned_rr", { min_rr: 3 }));
  assert.ok(byType.risk_range);
  assert.equal(system.timezone, "Europe/London");
  assert.equal(tradingSystemConfig({ rules, system }).maxTradesPerDay, 2, "round trip");
});

test("each account's trading system is its newest strategy", () => {
  const list = [{ id: "new", accountId: "a", rules: [] }, { id: "b1", accountId: "b", rules: [] }, { id: "old", accountId: "a", rules: [] }];
  const map = systemsByAccount(list);
  assert.equal(map.get("a").id, "new");
  assert.equal(map.get("b").id, "b1");
});
