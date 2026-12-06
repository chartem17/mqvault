import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const m = require("../.tmp-news-price-tests/lib/news/news-price.js");

const T = Date.parse("2026-09-04T12:30:00Z"); // NFP
const MIN = 60_000;
const at = (min) => new Date(T + min * MIN).toISOString();
// M5 candles from T−120 to T+120: flat 100 before the release, a spike to 103/98 in the first candle, then 101.
function bars() {
  const out = [];
  for (let min = -120; min < 120; min += 5) {
    const t = T + min * MIN;
    if (min < 0) out.push({ openTime: t, open: 100, high: 100.2, low: 99.8, close: 100 });
    else if (min === 0) out.push({ openTime: t, open: 100, high: 103, low: 98, close: 101 });
    else out.push({ openTime: t, open: 101, high: 101.5, low: 100.5, close: 101 });
  }
  return out;
}
const long = (open, close, extra = {}) => ({ direction: "Long", entry_price: 2000, initial_stop_loss: 1998, opened_at: at(open), closed_at: close === null ? null : at(close), ...extra });

test("price at a moment: open in the first half of the candle, close in the second", () => {
  const b = bars();
  assert.equal(m.priceAt(b, T), 100);
  assert.equal(m.priceAt(b, T + 4 * MIN), 101);
  assert.equal(m.priceAt(b, T + 500 * MIN), null);
});

test("long open across the release: before, after, MFE/MAE in R and the spike", () => {
  const move = m.newsPriceMove(long(-30, 60), "nfp", T, bars());
  assert.equal(move.unit, "R"); // risk 2 points
  assert.equal(move.before, 0);
  assert.equal(move.after, 0.5); // 100 → 101 = +1 / 2
  assert.equal(move.mfe, 1.5); // high 103 − 100
  assert.equal(move.mae, -1); // low 98 − 100
  assert.equal(move.spike, 2.5); // 103 − 98 = 5 / 2
  assert.equal(move.verdict, "helped");
  assert.ok(move.bars > 0);
});

test("short across the same release was hurt", () => {
  const move = m.newsPriceMove({ ...long(-30, 60), direction: "Short", initial_stop_loss: 2002 }, "nfp", T, bars());
  assert.equal(move.after, -0.5);
  assert.equal(move.mfe, 1); // 100 − 98
  assert.equal(move.mae, -1.5);
  assert.equal(move.verdict, "hurt");
});

test("entry after the release: no 'before', after measured from the entry, no verdict", () => {
  const move = m.newsPriceMove(long(20, 60), "nfp", T, bars());
  assert.equal(move.before, null);
  assert.equal(move.after, 0);
  assert.equal(move.verdict, null);
});

test("without a stop the unit is price points and there is no verdict", () => {
  const move = m.newsPriceMove(long(-30, 60, { initial_stop_loss: null, stop_loss: null }), "nfp", T, bars());
  assert.equal(move.unit, "points");
  assert.equal(move.after, 1);
  assert.equal(move.verdict, null);
});

test("no candles or no direction → nulls, never invented numbers", () => {
  assert.deepEqual(m.newsPriceMove(long(-30, 60), "nfp", T, []), { eventId: "nfp", unit: "R", before: null, after: null, mfe: null, mae: null, spike: null, verdict: null, bars: 0 });
  assert.equal(m.newsPriceMove({ ...long(-30, 60), direction: "?" }, "nfp", T, bars()).after, null);
});

test("an open trade is measured up to the last candle", () => {
  const move = m.newsPriceMove(long(-30, null), "nfp", T, bars());
  assert.equal(move.after, 0.5);
  assert.equal(move.verdict, "helped");
});

test("stats: helped / hurt / neutral and averages over rated moves", () => {
  const b = bars();
  const moves = [
    m.newsPriceMove(long(-30, 60), "a", T, b),
    m.newsPriceMove({ ...long(-30, 60), direction: "Short", initial_stop_loss: 2002 }, "b", T, b),
    m.newsPriceMove(long(-30, 2), "c", T, b), // closed 2 min after the release, still at 100
    m.newsPriceMove(long(20, 60), "d", T, b),
  ];
  const s = m.newsPriceStats(moves);
  assert.equal(s.trades, 3);
  assert.equal(s.helped, 1);
  assert.equal(s.hurt, 1);
  assert.equal(s.neutral, 1);
  assert.equal(s.avgAfterR, 0);
});
