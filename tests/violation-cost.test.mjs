import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { violationCost, overDailyLimit } = require("../.tmp-violation-cost-tests/lib/strategy-control/violation-cost.js");

const tr = (id, date, time, resultR, extra = {}) => ({ id, date, openedAt: `${date}T${time}:00Z`, pair: "EUR/USD", direction: "Long", resultR, ...extra });
const none = () => [];

test("daily trade limit drops only trades after the limit, in opening order", () => {
  const trades = [tr("c", "2026-08-18", "12:00", -1), tr("a", "2026-08-18", "08:00", 2), tr("b", "2026-08-18", "10:00", -1), tr("d", "2026-08-19", "09:00", 1)];
  assert.deepEqual(overDailyLimit("max_trades_per_day", trades, 2).map(t => t.id), ["c"]);
  const cost = violationCost(trades, [{ ruleType: "max_trades_per_day", enabled: true, params: { limit: 2 } }], none);
  assert.deepEqual(cost.points.map(p => [p.tradeId, p.actualR, p.cleanR, p.violated]), [["a", 2, 2, false], ["b", 1, 1, false], ["c", 0, 1, true], ["d", 1, 2, false]]);
  assert.equal(cost.actualR, 1); assert.equal(cost.cleanR, 2); assert.equal(cost.costR, 1);
  assert.deepEqual(cost.byRule, [{ key: "max_trades_per_day", ruleType: "max_trades_per_day", trades: 1, resultR: -1 }]);
});

// A closed trade: opened and closed on `date` at the given times.
const ct = (id, date, open, close, resultR, extra = {}) => ({ ...tr(id, date, open, resultR), closedAt: `${extra.closeDate ?? date}T${close}:00Z`, closedDate: extra.closeDate ?? date, ...extra });

test("daily loss limit counts entries made after the limit-th loss had closed", () => {
  const trades = [ct("1", "2026-08-18", "08:00", "08:30", -1), ct("2", "2026-08-18", "09:00", "09:30", 3), ct("3", "2026-08-18", "10:00", "10:30", -1), ct("4", "2026-08-18", "11:00", "11:30", -1), ct("5", "2026-08-18", "12:00", "12:30", 2)];
  assert.deepEqual(overDailyLimit("max_losses_per_day", trades, 2).map(t => t.id), ["4", "5"]);
});

test("a loss still open at the next entry is not a stop yet (real day: 2 Nov, ACG)", () => {
  // 13:19 → −0.45R closed 13:37; 13:39 → −1.2R closed 14:37; entries at 13:43 and 14:17 came after ONE closed loss.
  const trades = [ct("a", "2026-11-02", "13:19", "13:37", -0.45), ct("b", "2026-11-02", "13:39", "14:37", -1.2), ct("c", "2026-11-02", "13:43", "07:34", -0.18, { closeDate: "2026-11-03" }), ct("d", "2026-11-02", "14:17", "07:47", -0.32, { closeDate: "2026-11-03" })];
  assert.deepEqual(overDailyLimit("max_losses_per_day", trades, 2).map(t => t.id), []);
});

test("losses count on the day they CLOSE, also when opened the day before (real day: 3 Nov, ACG)", () => {
  const trades = [
    ct("c", "2026-11-02", "13:43", "07:34", -0.18, { closeDate: "2026-11-03" }), ct("d", "2026-11-02", "14:17", "07:47", -0.32, { closeDate: "2026-11-03" }),
    ct("e", "2026-11-03", "07:45", "11:16", -1.06), ct("f", "2026-11-03", "09:39", "11:16", -1.09), ct("g", "2026-11-03", "14:14", "14:48", -0.55),
  ];
  // 07:45: one loss closed today (07:34) → allowed; 09:39 and 14:14: two or more → over the limit.
  assert.deepEqual(overDailyLimit("max_losses_per_day", trades, 2).map(t => t.id), ["f", "g"]);
});

test("a break-even close is not a stop", () => {
  const trades = [ct("1", "2026-08-18", "08:00", "08:30", -0.05), ct("2", "2026-08-18", "09:00", "09:30", -1), ct("3", "2026-08-18", "10:00", "10:30", 1)];
  assert.deepEqual(overDailyLimit("max_losses_per_day", trades, 2, 0.1).map(t => t.id), []);
  assert.deepEqual(overDailyLimit("max_losses_per_day", trades, 2, 0.01).map(t => t.id), ["3"]);
});

test("a trade breaking two rules is removed once; per-rule totals may overlap", () => {
  const trades = [tr("x", "2026-08-18", "08:00", -2), tr("y", "2026-08-18", "09:00", 1)];
  const offenders = { emotion_filter: ["x"], allowed_sessions: ["x"] };
  const evaluate = (ruleType, list) => list.filter(t => (offenders[ruleType] ?? []).includes(t.id));
  const cost = violationCost(trades, [{ ruleType: "emotion_filter", enabled: true, params: {} }, { ruleType: "allowed_sessions", enabled: true, params: {} }, { ruleType: "risk_range", enabled: false, params: {} }], evaluate);
  assert.equal(cost.violatingTrades, 1); assert.equal(cost.costR, 2); assert.equal(cost.byRule.length, 2);
});

test("trades without R are left out and reported; sample size is flagged", () => {
  const trades = [tr("a", "2026-08-18", "08:00", 1), tr("b", "2026-08-18", "09:00", null)];
  const cost = violationCost(trades, [{ ruleType: "max_trades_per_day", enabled: true, params: { limit: 1 } }], none);
  assert.equal(cost.unknownR, 1); assert.equal(cost.points.length, 1); assert.equal(cost.violatingTrades, 0); assert.equal(cost.sample, "small");
  assert.equal(violationCost(trades, [], none).sample, "none");
  const many = Array.from({ length: 30 }, (_, i) => tr(`t${i}`, `2026-08-${String(10 + Math.floor(i / 3)).padStart(2, "0")}`, `0${i % 3 + 7}:00`, i % 2 ? 1 : -1));
  assert.equal(violationCost(many, [{ ruleType: "max_trades_per_day", enabled: true, params: { limit: 1 } }], none).sample, "ok");
});

test("displayed totals always add up after rounding", () => {
  const trades = [tr("a", "2026-08-18", "08:00", -2.0025), tr("b", "2026-08-18", "09:00", 1.3325), tr("c", "2026-08-18", "10:00", -2.1625), tr("d", "2026-08-19", "09:00", -4.0025)];
  const cost = violationCost(trades, [{ ruleType: "max_trades_per_day", enabled: true, params: { limit: 2 } }], none);
  assert.equal(Math.round((cost.cleanR - cost.actualR) * 100), Math.round(cost.costR * 100));
  assert.equal(cost.costR, -cost.byRule[0].resultR);
});

test("own rules take part in the price of violations under their own name", () => {
  const trades = [ct("loss", "2026-11-06", "10:00", "10:20", -1), ct("fast", "2026-11-06", "10:30", "11:00", -1), ct("ok", "2026-11-06", "12:00", "12:30", 2)];
  const custom = [{ id: "pause", name: "Pause after a stop", enabled: true, conditions: [{ fact: "minutesSinceLoss", op: "lt", value: 30 }] }];
  const cost = violationCost(trades, [], none, 0.1, custom);
  assert.equal(cost.costR, 1); assert.equal(cost.violatingTrades, 1);
  assert.deepEqual(cost.byRule, [{ key: "custom:pause", ruleType: "custom", title: "Pause after a stop", trades: 1, resultR: -1 }]);
});
