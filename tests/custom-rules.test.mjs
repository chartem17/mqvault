import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { tradeFacts, evaluateCustom, parseCustomRules, conditionHolds, CUSTOM_PRESETS, CustomRuleError } = require("../.tmp-custom-rules-tests/lib/strategy-control/custom-rules.js");
const { analyzeTrades } = require("../.tmp-strategy-engine-tests/lib/strategy-control/engine.js");

// A closed trade on one day (UTC times; the user's zone is taken as UTC here).
const tr = (id, date, open, close, resultR, extra = {}) => ({ id, date, openedAt: `${date}T${open}:00Z`, closedAt: close ? `${extra.closeDate ?? date}T${close}:00Z` : null, closedDate: close ? extra.closeDate ?? date : null, pair: "EUR/USD", direction: "Long", resultR, openHour: Number(open.slice(0, 2)) + Number(open.slice(3)) / 60, ...extra });

test("facts: what had happened that day before the entry", () => {
  const trades = [
    tr("a", "2026-11-05", "08:25", "09:35", -1.11),
    tr("b", "2026-11-05", "08:27", "09:35", -1.12, { pair: "GBP/USD" }),
    tr("c", "2026-11-05", "16:17", "17:07", -1.04),
    tr("d", "2026-11-05", "16:19", "17:47", -1.07, { pair: "GBP/USD" }),
  ];
  const f = tradeFacts(trades);
  assert.deepEqual([f.get("a").entryOfDay, f.get("b").entryOfDay, f.get("d").entryOfDay], [1, 2, 4]);
  assert.equal(f.get("b").lossesBefore, 0, "a was still open at 08:27");
  assert.equal(f.get("b").minutesSinceLoss, null);
  assert.equal(f.get("b").openAtEntry, 1);
  assert.equal(f.get("b").sameCurrencyOpen, 1, "EUR/USD and GBP/USD share USD");
  assert.equal(f.get("c").lossesBefore, 2);
  assert.equal(f.get("c").minutesSinceLoss, 402);
  assert.equal(f.get("c").dayResultR, -2.23);
  assert.equal(f.get("d").openAtEntry, 1);
  assert.equal(f.get("a").holdMinutes, 70);
  assert.equal(f.get("a").weekday, "Thu");
  assert.equal(f.get("c").hour, 16 + 17 / 60);
});

test("a rule breaks only when ALL its conditions hold; trades without a fact are not checked", () => {
  const trades = [tr("loss", "2026-11-06", "10:00", "10:20", -1), tr("fast", "2026-11-06", "10:30", "11:00", 1), tr("late", "2026-11-06", "12:00", "12:30", 1), tr("first", "2026-11-07", "09:00", "09:30", 1)];
  const facts = tradeFacts(trades);
  const pause = { id: "pause", name: "Pause", enabled: true, conditions: [{ fact: "minutesSinceLoss", op: "lt", value: 30 }] };
  const { checked, broken } = evaluateCustom(pause, trades, facts);
  assert.deepEqual(checked.map(t => t.id), ["fast", "late"], "only entries after a loss that day");
  assert.deepEqual(broken.map(t => t.id), ["fast"]);
  const fridayAfternoon = { id: "fri", name: "Fri", enabled: true, conditions: CUSTOM_PRESETS.find(p => p.name === "No Friday afternoons").conditions };
  const friday = [tr("am", "2026-11-06", "11:00", "11:30", 1), tr("pm", "2026-11-06", "15:30", "16:00", 1), tr("thu", "2026-11-05", "16:00", "16:30", 1)];
  assert.deepEqual(evaluateCustom(fridayAfternoon, friday, tradeFacts(friday)).broken.map(t => t.id), ["pm"]);
});

test("conditions: text matches ignore case and separators; trend needs a bias", () => {
  assert.equal(conditionHolds({ fact: "pair", op: "in", value: ["xauusd"] }, { pair: "XAU/USD" }), true);
  assert.equal(conditionHolds({ fact: "setup", op: "not_in", value: ["Breakout"] }, { setup: "breakout" }), false);
  assert.equal(conditionHolds({ fact: "withTrend", op: "is", value: false }, { withTrend: null }), null);
  const f = tradeFacts([tr("x", "2026-11-05", "09:00", "10:00", 1, { htfBias: "Bearish" })]);
  assert.equal(f.get("x").withTrend, false);
});

test("stored own rules are validated", () => {
  const ok = parseCustomRules([{ id: "r1abc", name: " Pause ", enabled: true, conditions: [{ fact: "minutesSinceLoss", op: "lt", value: 30 }, { fact: "weekday", op: "in", value: ["Fri", "Fri"] }] }]);
  assert.equal(ok[0].name, "Pause"); assert.deepEqual(ok[0].conditions[1].value, ["Fri"]);
  assert.deepEqual(parseCustomRules(undefined), []);
  const bad = [
    [{ id: "r1abc", name: "x", enabled: true, conditions: [{ fact: "nope", op: "lt", value: 1 }] }],
    [{ id: "r1abc", name: "x", enabled: true, conditions: [{ fact: "hour", op: "in", value: [1] }] }],
    [{ id: "r1abc", name: "x", enabled: true, conditions: [{ fact: "weekday", op: "in", value: ["Funday"] }] }],
    [{ id: "r1abc", name: "x", enabled: true, conditions: [] }],
    [{ id: "r1abc", name: "x", enabled: true, conditions: [{ fact: "hour", op: "lt", value: 1 }] }, { id: "r1abc", name: "y", enabled: true, conditions: [{ fact: "hour", op: "lt", value: 1 }] }],
    [{ id: "r1abc", name: "", enabled: true, conditions: [{ fact: "hour", op: "lt", value: 1 }] }],
  ];
  for (const value of bad) assert.throws(() => parseCustomRules(value), CustomRuleError);
});

test("own rules become findings next to the library rules", () => {
  const trades = [tr("loss", "2026-11-06", "10:00", "10:20", -1), tr("fast", "2026-11-06", "10:30", "11:00", -1), tr("ok", "2026-11-06", "12:00", "12:30", 2)];
  const strategy = { id: "s", name: "S", createdAt: "2026-11-01", rules: [], customRules: [{ id: "pause", name: "Pause after a stop", enabled: true, conditions: [{ fact: "minutesSinceLoss", op: "lt", value: 30 }] }] };
  const analysis = analyzeTrades(trades, strategy, { start: "2026-11-01", end: "2026-11-30" });
  assert.equal(analysis.findings.length, 1);
  const finding = analysis.findings[0];
  assert.equal(finding.key, "custom:pause"); assert.equal(finding.title, "Pause after a stop");
  assert.deepEqual(finding.evidenceTradeIds, ["fast"]);
  assert.equal(finding.sampleSize, 2); assert.equal(finding.violatedAvgR, -1); assert.equal(finding.compliantAvgR, 2);
});
