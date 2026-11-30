import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const o = require("../.tmp-trade-outcome-tests/lib/journal/trade-outcome.js");
const pb = require("../.tmp-trade-outcome-tests/lib/playbook/engine.js");

const closed = "2026-11-01T12:00:00Z";

test("R decides when known; |R| below the threshold is break-even", () => {
  assert.equal(o.tradeOutcome({ closed_at: closed, net_pnl: 3, result_r: 0.03 }), "breakeven");
  assert.equal(o.tradeOutcome({ closed_at: closed, net_pnl: -3, result_r: -0.09 }), "breakeven");
  assert.equal(o.tradeOutcome({ closed_at: closed, net_pnl: 10, result_r: 0.1 }), "win", "the threshold itself is a result");
  assert.equal(o.tradeOutcome({ closed_at: closed, net_pnl: -10, result_r: -1 }), "loss");
});

test("without R the sign of net decides; open or empty trades have no outcome", () => {
  assert.equal(o.tradeOutcome({ closed_at: closed, net_pnl: 5, result_r: null }), "win");
  assert.equal(o.tradeOutcome({ closed_at: closed, net_pnl: 0, result_r: null }), "breakeven");
  assert.equal(o.tradeOutcome({ closed_at: null, net_pnl: 5, result_r: 1 }), null);
  assert.equal(o.tradeOutcome({ closed_at: closed, net_pnl: null, result_r: null }), null);
});

test("win rate leaves break-even out; break-even is its own share", () => {
  const trades = [[10, 1], [-10, -1], [-10, -1], [1, 0.02], [0, null]].map(([net_pnl, result_r]) => ({ closed_at: closed, net_pnl, result_r }));
  assert.deepEqual(o.outcomeCounts(trades), { counted: 5, wins: 1, losses: 2, breakeven: 2, winRate: 33.33, breakevenRate: 40 });
  assert.deepEqual(o.outcomeCounts([]), { counted: 0, wins: 0, losses: 0, breakeven: 0, winRate: null, breakevenRate: null });
  assert.equal(o.outcomeCounts(trades.slice(3)).winRate, null, "only break-even: no win rate");
});

test("the Playbook uses the very same rule", () => {
  const cases = [[3, 0.03], [10, 0.5], [-10, -0.5], [0, null], [5, null]];
  for (const [net_pnl, result_r] of cases) {
    const trade = { closed_at: closed, net_pnl, result_r };
    assert.equal(pb.outcomeOf(trade, 0.1), o.tradeOutcome(trade, 0.1));
  }
  assert.equal(pb.outcomeOf({ closed_at: null, net_pnl: null, result_r: null }, 0.1), "open");
});

test("threshold falls back to the default when invalid", () => {
  assert.equal(o.breakevenThreshold(0.2), 0.2);
  assert.equal(o.breakevenThreshold(-1), o.DEFAULT_BREAKEVEN_R);
  assert.equal(o.breakevenThreshold("x"), o.DEFAULT_BREAKEVEN_R);
});
