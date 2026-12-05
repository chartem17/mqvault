import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const S = require("../.tmp-currency-strength-tests/lib/market/currency-strength.js");
const { parseMarketSync, serverTimeToUtc } = require("../.tmp-currency-strength-tests/lib/market/market-sync.js");
const { FX_NY7_ZONE, dayKey } = require("../.tmp-currency-strength-tests/lib/time/timezone.js");

const ZONE = FX_NY7_ZONE;
const HOUR = 3_600_000;

// Deterministic pseudo-random walk (LCG) so the tests never flake.
function rng(seed) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32 - 0.5;
  };
}
const START_PRICE = { EURUSD: 1.08, GBPUSD: 1.27, AUDUSD: 0.66, NZDUSD: 0.6, USDCAD: 1.36, USDCHF: 0.88, USDJPY: 150, XAUUSD: 2400 };

/** Broker-weekday H1 bars for every leg from `from` to `to` (UTC ms); `drift(symbol, t)` adds a log move per hour. */
function makeBars(from, to, drift = () => 0, seed = 7) {
  const bars = [];
  for (const symbol of S.LEG_SYMBOLS) {
    const random = rng(seed + symbol.charCodeAt(0) * 31 + symbol.charCodeAt(3));
    let log = Math.log(START_PRICE[symbol]);
    for (let t = Math.floor(from / HOUR) * HOUR; t < to; t += HOUR) {
      const weekday = new Date(`${dayKey(t, ZONE)}T00:00:00Z`).getUTCDay();
      if (weekday === 0 || weekday === 6) continue;
      const open = log;
      log += random() * 0.002 + drift(symbol, t);
      bars.push({ symbol, openTime: t, open: Math.exp(open), close: Math.exp(log) });
    }
  }
  return bars;
}

// Thursday 2026-12-03 14:30 Kyiv = 12:30 UTC; broker day started 2026-12-02 22:00 UTC (GMT+2 in winter).
const NOW = Date.parse("2026-12-03T12:30:00Z");
const DAY_START = Date.parse("2026-12-02T22:00:00Z");
const HISTORY_FROM = NOW - 70 * 24 * HOUR;

test("pairs: 28 fiat pairs in market order plus gold; legs are the 7 USD pairs and XAUUSD", () => {
  assert.equal(S.STRENGTH_PAIRS.length, 29);
  assert.equal(new Set(S.STRENGTH_SYMBOLS).size, 29);
  for (const symbol of ["EURUSD", "GBPJPY", "AUDNZD", "USDCAD", "CADCHF", "CHFJPY", "XAUUSD"]) assert.ok(S.STRENGTH_SYMBOLS.includes(symbol), symbol);
  assert.ok(!S.STRENGTH_SYMBOLS.includes("JPYUSD"));
  assert.deepEqual([...S.LEG_SYMBOLS].sort(), ["AUDUSD", "EURUSD", "GBPUSD", "NZDUSD", "USDCAD", "USDCHF", "USDJPY", "XAUUSD"]);
});

test("level words follow the provisional thresholds", () => {
  assert.deepEqual(S.strengthLevel(0.3), { level: "neutral", direction: null });
  assert.deepEqual(S.strengthLevel(-0.7), { level: "weak", direction: "short" });
  assert.deepEqual(S.strengthLevel(1.8), { level: "strong", direction: "long" });
  assert.deepEqual(S.strengthLevel(-2.4), { level: "strong", direction: "short" });
  assert.deepEqual(S.strengthLevel(2.6), { level: "extreme", direction: "long" });
  assert.deepEqual(S.strengthLevel(1.2), { level: "weak", direction: "long" });
  assert.deepEqual(S.strengthLevel(null), { level: "neutral", direction: null });
});

test("periods start at broker midnight (17:00 New York), Monday for the week, the 1st for the month", () => {
  assert.equal(S.periodStart(NOW, "D", ZONE), DAY_START);
  assert.equal(S.periodStart(NOW, "W", ZONE), Date.parse("2026-11-29T22:00:00Z"));
  assert.equal(S.periodStart(NOW, "M", ZONE), Date.parse("2026-11-30T22:00:00Z"));
  assert.equal(S.previousPeriodStart(DAY_START, "D", ZONE), Date.parse("2026-12-01T22:00:00Z"));
  assert.equal(S.previousPeriodStart(Date.parse("2026-11-30T22:00:00Z"), "M", ZONE), Date.parse("2026-10-31T21:00:00Z"), "November 1st is still summer time (GMT+3)");
  assert.equal(S.previousPeriodStart(Date.parse("2026-01-01T00:00:00Z") - 2 * HOUR, "M", ZONE), Date.parse("2025-11-30T22:00:00Z"));
});

test("a currency that rallies today ranks first and its pairs score strong", () => {
  const bars = makeBars(HISTORY_FROM, NOW, (symbol, t) => (symbol === "EURUSD" && t >= DAY_START ? 0.0012 : 0));
  const result = S.computeStrength({ bars, now: NOW, period: "D", zone: ZONE });
  assert.equal(result.periodStart, DAY_START);
  assert.equal(result.elapsed, 15, "22:00 → 12:30 UTC is the 15th hour");
  assert.equal(result.closed, false);
  assert.deepEqual(result.missing, []);
  const eur = result.currencies.find(item => item.asset === "EUR");
  assert.equal(eur.rank, 1);
  assert.ok(eur.strength > 2, `EUR far above its usual strength, got ${eur.strength}`);
  for (const pair of result.pairs.filter(item => item.base === "EUR")) {
    assert.ok(pair.score > 1, `${pair.symbol} ${pair.score}`);
    assert.equal(pair.direction, "long");
    assert.ok(pair.percentile >= 90, `${pair.symbol} percentile ${pair.percentile}`);
  }
  assert.ok(result.pairs[0].base === "EUR", "strongest pairs come first");
  const eurusd = result.pairs.find(item => item.symbol === "EURUSD");
  assert.ok(eurusd.move > 2, "the pair itself moved well over a usual day by this hour");
  const usdjpy = result.pairs.find(item => item.symbol === "USDJPY");
  assert.ok(Math.abs(usdjpy.score) < Math.abs(eurusd.score), "pairs without EUR stay calmer");
  assert.ok(eurusd.activity > 1, "a trending day is more active than usual");
});

test("a live quote moves the current hour; stale quotes are ignored", () => {
  const bars = makeBars(HISTORY_FROM, NOW, (symbol, t) => (symbol === "EURUSD" && t >= DAY_START ? 0.0012 : 0));
  const before = S.computeStrength({ bars, now: NOW, period: "D", zone: ZONE }).pairs.find(item => item.symbol === "EURUSD").score;
  const dayOpen = bars.find(bar => bar.symbol === "EURUSD" && bar.openTime === DAY_START).open;
  const quote = { symbol: "EURUSD", bid: dayOpen, ask: dayOpen, time: NOW - 1000 };
  const live = S.computeStrength({ bars, quotes: [quote], now: NOW, period: "D", zone: ZONE }).pairs.find(item => item.symbol === "EURUSD").score;
  assert.ok(live < before - 1, `falling back to the open drops the score (${before} → ${live})`);
  const stale = S.computeStrength({ bars, quotes: [{ ...quote, time: DAY_START - HOUR }], now: NOW, period: "D", zone: ZONE }).pairs.find(item => item.symbol === "EURUSD").score;
  assert.equal(stale, before);
});

test("weekend shows Friday's day as closed", () => {
  const saturday = Date.parse("2026-12-05T12:00:00Z");
  const bars = makeBars(HISTORY_FROM, saturday);
  const result = S.computeStrength({ bars, now: saturday, period: "D", zone: ZONE });
  assert.equal(result.closed, true);
  assert.equal(result.periodStart, Date.parse("2026-12-03T22:00:00Z"));
  assert.equal(result.elapsed, 24);
  assert.ok(result.pairs.every(item => item.score !== null));
});

test("week and month run on D1 candles", () => {
  // D1 bars: one per broker weekday at broker midnight.
  const daily = [];
  for (const symbol of S.LEG_SYMBOLS) {
    const random = rng(symbol.charCodeAt(1) * 17);
    let log = Math.log(START_PRICE[symbol]);
    for (let t = DAY_START - 400 * 24 * HOUR; t <= DAY_START; t += 24 * HOUR) {
      const start = S.periodStart(t + 12 * HOUR, "D", ZONE);
      const weekday = new Date(`${dayKey(start, ZONE)}T00:00:00Z`).getUTCDay();
      if (weekday === 0 || weekday === 6) continue;
      const open = log;
      log += random() * 0.01 + (symbol === "USDJPY" && start >= S.periodStart(NOW, "W", ZONE) ? 0.008 : 0);
      daily.push({ symbol, openTime: start, open: Math.exp(open), close: Math.exp(log) });
    }
  }
  const week = S.computeStrength({ bars: daily, now: NOW, period: "W", zone: ZONE });
  assert.equal(week.elapsed, 4, "Monday..Thursday");
  assert.equal(week.currencies.find(item => item.asset === "JPY").rank, 9, "USDJPY rallies all week → JPY weakest of all 9");
  assert.ok(week.baselinePeriods >= 12);
  const month = S.computeStrength({ bars: daily, now: NOW, period: "M", zone: ZONE });
  assert.equal(month.elapsed, 3, "1st..3rd December");
  assert.ok(month.pairs.some(item => item.score !== null));
});

test("without enough history there is no score instead of a made-up one", () => {
  const bars = makeBars(DAY_START - 3 * 24 * HOUR, NOW);
  const result = S.computeStrength({ bars, now: NOW, period: "D", zone: ZONE });
  assert.ok(result.pairs.every(item => item.score === null && item.level === "neutral"));
  assert.ok(result.currencies.every(item => item.strength === null && item.rank === null));
});

test("sync badge counts periods that point the same way with at least a weak score", () => {
  assert.deepEqual(S.strengthSync([1.8, 1.2, 0.6]), { direction: "long", agree: 3, of: 3 });
  assert.deepEqual(S.strengthSync([1.8, 0.2, -0.9]), { direction: null, agree: 1, of: 3 });
  assert.deepEqual(S.strengthSync([-1.1, -0.6, 0.3]), { direction: "short", agree: 2, of: 3 });
  assert.deepEqual(S.strengthSync([null, null, null]), { direction: null, agree: 0, of: 3 });
});

test("sync payload: server wall time → UTC on the broker clock", () => {
  assert.equal(new Date(serverTimeToUtc("2026-12-03 14:30:05", ZONE)).toISOString(), "2026-12-03T12:30:05.000Z");
  assert.equal(new Date(serverTimeToUtc("2026-07-01 00:00:00", ZONE)).toISOString(), "2026-06-30T21:00:00.000Z", "summer: GMT+3");
  assert.equal(serverTimeToUtc("03.12.2026 14:30", ZONE), null);
});

test("sync payload: validates, deduplicates and refuses a clock that disagrees with the broker zone", () => {
  const body = {
    offset_min: 120,
    quotes: [
      { symbol: "eurusd", bid: 1.08, ask: 1.0801, time: "2026-12-03 14:29:59" },
      { symbol: "EURUSD", bid: 1.081, ask: 1.0811, time: "2026-12-03 14:30:00" },
      { symbol: "BTCUSD", bid: 1, ask: 2, time: "2026-12-03 14:30:00" },
      { symbol: "GBPUSD", bid: 1.3, ask: 1.2, time: "2026-12-03 14:30:00" },
    ],
    bars: [
      { symbol: "XAUUSD", tf: "H1", time: "2026-12-03 14:00:00", open: 2400, high: 2410, low: 2395, close: 2405 },
      { symbol: "XAUUSD", tf: "H1", time: "2026-12-03 14:00:00", open: 2400, high: 2412, low: 2395, close: 2408 },
      { symbol: "EURGBP", tf: "H1", time: "2026-12-03 14:00:00", open: 0.85, high: 0.86, low: 0.84, close: 0.85 },
      { symbol: "EURUSD", tf: "M5", time: "2026-12-03 14:00:00", open: 1, high: 1, low: 1, close: 1 },
      { symbol: "EURUSD", tf: "D1", time: "2026-12-03 00:00:00", open: 1.08, high: 1.07, low: 1.09, close: 1.08 },
    ],
  };
  const parsed = parseMarketSync(body, ZONE, NOW);
  assert.deepEqual(parsed.quotes, [{ symbol: "EURUSD", bid: 1.081, ask: 1.0811, quote_time: "2026-12-03T12:30:00.000Z" }]);
  assert.deepEqual(parsed.bars, [{ symbol: "XAUUSD", timeframe: "H1", open_time: "2026-12-03T12:00:00.000Z", open: 2400, high: 2412, low: 2395, close: 2408 }]);
  assert.deepEqual(parsed.invalid, { "unknown symbol": 1, "bad bid/ask": 1, "unknown bar symbol": 1, "bad timeframe": 1, "bad OHLC": 1 });
  assert.equal(parseMarketSync({ ...body, offset_min: 180 }, ZONE, NOW).status, 409, "summer offset in winter");
  assert.equal(parseMarketSync({ offset_min: 120, quotes: "x" }, ZONE, NOW).status, 400);
  assert.equal(parseMarketSync([], ZONE, NOW).status, 400);
});

test("sync payload: window_bars accept canonical news-window symbols (indices too) and only M5/M1", () => {
  const body = {
    offset_min: 120,
    window_bars: [
      { symbol: "US100", tf: "M5", time: "2026-12-03 14:30:00", open: 21000, high: 21050, low: 20990, close: 21040 },
      { symbol: "us100", tf: "M5", time: "2026-12-03 14:30:00", open: 21000, high: 21060, low: 20990, close: 21055 },
      { symbol: "JP225", tf: "M5", time: "2026-12-03 14:35:00", open: 39000, high: 39010, low: 38990, close: 39005 },
      { symbol: "USTEC", tf: "M5", time: "2026-12-03 14:30:00", open: 1, high: 1, low: 1, close: 1 },
      { symbol: "XAGUSD", tf: "H1", time: "2026-12-03 14:00:00", open: 30, high: 31, low: 29, close: 30 },
      { symbol: "XAGUSD", tf: "M5", time: "2024-01-01 00:00:00", open: 30, high: 31, low: 29, close: 30 },
      { symbol: "GER40", tf: "M5", time: "2026-12-03 14:30:00", open: 20000, high: 19990, low: 20010, close: 20000 },
    ],
  };
  const parsed = parseMarketSync(body, ZONE, NOW);
  assert.deepEqual(parsed.quotes, []);
  assert.deepEqual(parsed.bars, []);
  assert.deepEqual(parsed.windowBars, [
    { symbol: "US100", timeframe: "M5", open_time: "2026-12-03T12:30:00.000Z", open: 21000, high: 21060, low: 20990, close: 21055 },
    { symbol: "JP225", timeframe: "M5", open_time: "2026-12-03T12:35:00.000Z", open: 39000, high: 39010, low: 38990, close: 39005 },
  ]);
  assert.deepEqual(parsed.invalid, { "unknown window symbol": 1, "bad window timeframe": 1, "bad window bar time": 1, "bad OHLC": 1 });
  assert.equal(parseMarketSync({ offset_min: 120, window_bars: {} }, ZONE, NOW).status, 400);
});

test("symbol catalogue: broker spellings map to one canonical name", () => {
  const { canonicalSymbol, lookupSymbol, NEWS_PRICE_SYMBOLS, MARKET_SYMBOLS, CANONICAL_SYMBOL } = require("../.tmp-currency-strength-tests/lib/market/symbols.js");
  assert.equal(canonicalSymbol("NDX100"), "US100");
  assert.equal(canonicalSymbol("USTEC"), "US100");
  assert.equal(canonicalSymbol("NAS100.raw"), "US100");
  assert.equal(canonicalSymbol("DJI30cash"), "US30");
  assert.equal(canonicalSymbol("GER30"), "GER40");
  assert.equal(canonicalSymbol("DE40"), "GER40");
  assert.equal(canonicalSymbol("FTSE100"), "UK100");
  assert.equal(canonicalSymbol("JPN225"), "JP225");
  assert.equal(canonicalSymbol("eurusd.m"), "EURUSD");
  assert.equal(canonicalSymbol("EUR/USD"), "EURUSD");
  assert.equal(canonicalSymbol("XAUUSD.raw"), "XAUUSD");
  assert.equal(canonicalSymbol("GOLD"), null, "GOLD is a stock on MetaQuotes-Demo");
  assert.equal(canonicalSymbol("BTCUSD"), null);
  assert.deepEqual(lookupSymbol("UK100").currencies, ["GBP"]);
  assert.deepEqual(lookupSymbol("JP225").currencies, ["JPY"]);
  assert.equal(MARKET_SYMBOLS.filter(s => s.class === "fx").length, 28);
  for (const s of MARKET_SYMBOLS) assert.match(s.symbol, CANONICAL_SYMBOL);
  for (const s of NEWS_PRICE_SYMBOLS) assert.equal(canonicalSymbol(s), s);
});
