import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { propProgress } = require("../.tmp-prop-progress-tests/lib/accounts/prop-progress.js");

const TZ = "Europe/Kyiv";
const rules = { initialBalance: 5000, targetPercent: 8, maxLossPercent: 10, dailyLossPercent: 5, minTradingDays: 3 };
const tr = (opened, closed, net) => ({ opened_at: opened, closed_at: closed, net_pnl: net });

test("target, static max loss and drawdown follow closed trades in closing order", () => {
  const trades = [
    tr("2026-11-02T08:00:00Z", "2026-11-02T09:00:00Z", 200),
    tr("2026-11-03T08:00:00Z", "2026-11-03T09:00:00Z", -300),
    tr("2026-11-04T08:00:00Z", "2026-11-04T09:00:00Z", 150),
  ];
  const p = propProgress(rules, trades, TZ, new Date("2026-11-04T12:00:00Z"));
  assert.equal(p.closedNet, 50); assert.equal(p.balance, 5050);
  assert.deepEqual(p.target, { amount: 400, remaining: 350, progressPct: 12.5, reached: false });
  assert.equal(p.maxLoss.floor, 4500, "static: 5000 − 10 %, not trailing the 5200 peak");
  assert.equal(p.maxLoss.room, 550);
  assert.equal(p.maxLoss.lowestBalance, 4900); assert.equal(p.maxLoss.worstUsedPct, 20);
  assert.equal(p.maxLoss.breachedAt, null);
  assert.deepEqual(p.drawdown, { maxAmount: -300, maxPct: -5.77, currentAmount: -150, peakBalance: 5200 });
  assert.deepEqual(p.tradingDays, { done: 3, required: 3, remaining: 0 });
});

test("daily loss is charged to the day a trade CLOSED, in the user's zone", () => {
  const trades = [
    tr("2026-11-02T20:00:00Z", "2026-11-03T08:00:00Z", -200), // opened Mon, closed Tue
    tr("2026-11-03T09:00:00Z", "2026-11-03T10:00:00Z", -60),
  ];
  const p = propProgress(rules, trades, TZ, new Date("2026-11-03T15:00:00Z"));
  assert.equal(p.daily.today.net, -260); assert.equal(p.daily.today.room, 0, "limit 250 is used up");
  assert.deepEqual(p.daily.breachedDays, ["2026-11-03"]);
  assert.deepEqual(p.daily.worstDay, { day: "2026-11-03", net: -260 });
  assert.equal(p.tradingDays.done, 2, "trading days still count by opening day");
});

test("reaching the floor is reported with its time; open trades are left out", () => {
  const trades = [tr("2026-11-02T08:00:00Z", "2026-11-02T09:00:00Z", -500), tr("2026-11-05T08:00:00Z", null, null)];
  const p = propProgress(rules, trades, TZ);
  assert.equal(p.maxLoss.breachedAt, "2026-11-02T09:00:00Z");
  assert.equal(p.openTrades, 1); assert.equal(p.missingPnl, 0);
});

test("a closed trade without net hides every money figure; no balance → no limits", () => {
  const incomplete = propProgress(rules, [tr("2026-11-02T08:00:00Z", "2026-11-02T09:00:00Z", null)], TZ);
  assert.equal(incomplete.missingPnl, 1); assert.equal(incomplete.balance, null); assert.equal(incomplete.maxLoss, null);
  const noBalance = propProgress({ ...rules, initialBalance: null }, [tr("2026-11-02T08:00:00Z", "2026-11-02T09:00:00Z", 10)], TZ);
  assert.equal(noBalance.closedNet, 10); assert.equal(noBalance.target, null); assert.equal(noBalance.drawdown, null);
});
