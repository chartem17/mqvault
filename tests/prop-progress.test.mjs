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

test("daily loss is charged to the day a trade CLOSED, in the account zone", () => {
  const trades = [
    tr("2026-11-02T20:00:00Z", "2026-11-03T08:00:00Z", -200), // opened Mon, closed Tue
    tr("2026-11-03T09:00:00Z", "2026-11-03T10:00:00Z", -60),
  ];
  const p = propProgress(rules, trades, TZ, new Date("2026-11-03T15:00:00Z"));
  assert.equal(p.daily.today.net, -260); assert.equal(p.daily.today.room, 0, "limit 250 is used up");
  assert.deepEqual(p.daily.breachedDays, ["2026-11-03"]);
  assert.deepEqual(p.daily.worstDay, { day: "2026-11-03", net: -260, limit: 250 });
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

test("daily limit is a % of the balance at the start of the day, and the day follows the broker clock", () => {
  const trades = [
    tr("2026-11-02T08:00:00Z", "2026-11-02T09:00:00Z", 1000),   // day 1: 5000 → 6000
    tr("2026-11-03T08:00:00Z", "2026-11-03T09:00:00Z", -280),   // day 2 starts at 6000 → limit 300, not 250
  ];
  const p = propProgress(rules, trades, TZ, new Date("2026-11-03T12:00:00Z"));
  assert.deepEqual(p.daily.today, { day: "2026-11-03", startBalance: 6000, net: -280, room: 20 });
  assert.equal(p.daily.limit, 300); assert.deepEqual(p.daily.breachedDays, [], "−280 is within 300");
  // 21:30 UTC is still Nov 3 in Kyiv (23:30) but already Nov 4 on a UTC+3 broker server.
  const late = [tr("2026-11-03T20:00:00Z", "2026-11-03T21:30:00Z", -100)];
  assert.equal(propProgress(rules, late, "Europe/Kyiv", new Date("2026-11-03T21:45:00Z")).daily.today.net, -100);
  assert.equal(propProgress(rules, late, "Etc/GMT-3", new Date("2026-11-03T21:45:00Z")).daily.today.net, -100, "now is Nov 4 there too");
  assert.equal(propProgress(rules, late, "Etc/GMT-3", new Date("2026-11-03T20:30:00Z")).daily.today.net, 0, "at 23:30 server time the trade is not closed yet");
});

test("the FX/NewYork+7 broker clock works: its day starts at 17:00 New York", () => {
  // 21:30 UTC on 4 Nov = 16:30 NY (day of 4 Nov on the broker clock); 22:30 UTC = 17:30 NY → already 5 Nov there.
  const trades = [
    tr("2026-11-04T20:00:00Z", "2026-11-04T21:30:00Z", -100),
    tr("2026-11-04T22:10:00Z", "2026-11-04T22:30:00Z", -120),
  ];
  const p = propProgress(rules, trades, "FX/NewYork+7", new Date("2026-11-04T23:00:00Z"));
  assert.equal(p.daily.today.day, "2026-11-05");
  assert.equal(p.daily.today.net, -120);
  assert.equal(p.daily.today.startBalance, 4900);
  assert.equal(p.tradingDays.done, 2);
});
