/**
 * Currency strength (ADR 0030, docs/features/currency-strength.md).
 *
 * Every number is measured in "usual moves": a pair's move since the period opened, divided by how far the same pair
 * usually moves by the same point of the period (the same number of hours into the day, days into the week/month).
 * So +1.0 means "exactly a usual move up", and the score does not shrink in the morning just because the day is young.
 *
 *  - Only the USD legs are needed (7 pairs + XAUUSD): every cross is base/USD ÷ quote/USD, so its log move is the
 *    difference of the two legs' log moves. Crosses stay consistent with each other and a missing cross quote is harmless.
 *  - Strength of a currency = average normalised move against the other 7 fiat currencies (gold is scored against the
 *    8 fiat currencies but never moves their strength).
 *  - Pair score = strength(base) − strength(quote), divided by how far apart the two strengths usually are at this
 *    point. Currency strengths are scaled the same way. So for both, 1.0 = "as usual", 2.0 = "twice the usual".
 *  - Percentile = share of past periods whose |score| at the same point was lower.
 *  - Activity = path length (sum of bar-to-bar moves) so far ÷ the usual path length by the same point (ATR-like).
 *
 * Pure functions, no React, no database. Period boundaries follow the broker clock (FX_NY7_ZONE by default: the day
 * starts at 17:00 New York), as MT5 candles do.
 */
import { dayKey, monthKey, shiftDay, zonedWallTime, zonedWeekRange } from "../time/timezone";

export const FIAT = ["EUR", "GBP", "AUD", "NZD", "USD", "CAD", "CHF", "JPY"] as const;
export type Fiat = (typeof FIAT)[number];
export type Asset = Fiat | "XAU";
export const ASSETS: readonly Asset[] = [...FIAT, "XAU"];

/** The USD legs every other pair is built from. `inverted`: the symbol is USD/X, so X's USD price is 1 / quote. */
export const LEGS: Readonly<Record<Exclude<Asset, "USD">, { symbol: string; inverted: boolean }>> = {
  EUR: { symbol: "EURUSD", inverted: false },
  GBP: { symbol: "GBPUSD", inverted: false },
  AUD: { symbol: "AUDUSD", inverted: false },
  NZD: { symbol: "NZDUSD", inverted: false },
  CAD: { symbol: "USDCAD", inverted: true },
  CHF: { symbol: "USDCHF", inverted: true },
  JPY: { symbol: "USDJPY", inverted: true },
  XAU: { symbol: "XAUUSD", inverted: false },
};
export const LEG_SYMBOLS: readonly string[] = Object.values(LEGS).map(leg => leg.symbol);

/** The 28 majors and crosses in market naming order (EUR > GBP > AUD > NZD > USD > CAD > CHF > JPY), then gold. */
export const STRENGTH_PAIRS: readonly { symbol: string; base: Asset; quote: Asset }[] = [
  ...FIAT.flatMap((base, i) => FIAT.slice(i + 1).map(quote => ({ symbol: `${base}${quote}`, base: base as Asset, quote: quote as Asset }))),
  { symbol: "XAUUSD", base: "XAU", quote: "USD" },
];
export const STRENGTH_SYMBOLS: readonly string[] = STRENGTH_PAIRS.map(pair => pair.symbol);

export type StrengthPeriod = "D" | "W" | "M";
export const STRENGTH_PERIODS: readonly StrengthPeriod[] = ["D", "W", "M"];
export type Timeframe = "H1" | "D1";

/**
 * Which candles measure a period, how many past periods define the "usual move", and how many past periods the
 * percentile compares with. The day runs on H1 candles; week and month on D1 candles (broker days).
 */
export const PERIOD_CONFIG: Readonly<Record<StrengthPeriod, { timeframe: Timeframe; normalizeOver: number; rankOver: number }>> = {
  D: { timeframe: "H1", normalizeOver: 20, rankOver: 40 },
  W: { timeframe: "D1", normalizeOver: 12, rankOver: 52 },
  M: { timeframe: "D1", normalizeOver: 6, rankOver: 12 },
};

/** History the sync keeps and the calculation reads: enough calendar days for `rankOver` past periods plus slack. */
export const HISTORY_DAYS: Readonly<Record<Timeframe, number>> = { H1: 70, D1: 420 };

const SLOT_MS: Readonly<Record<Timeframe, number>> = { H1: 3_600_000, D1: 86_400_000 };

/** A candle with its open instant in UTC ms. */
export type Bar = { symbol: string; openTime: number; open: number; close: number };
/** Latest bid/ask of a symbol; `time` is the tick instant in UTC ms. */
export type Quote = { symbol: string; bid: number; ask: number; time: number };

export type StrengthLevel = "neutral" | "weak" | "strong" | "extreme";
export type StrengthDirection = "long" | "short" | null;

/**
 * Thresholds on |score|. The average |score| is 1 by construction, so on an ordinary market roughly 30% of readings
 * are neutral, 45% weak, 20% strong and 5% extreme. Provisional: to be calibrated on the owner's trades (ADR 0030).
 */
export const LEVEL_THRESHOLDS = { weak: 0.5, strong: 1.5, extreme: 2.5 } as const;

export function strengthLevel(score: number | null): { level: StrengthLevel; direction: StrengthDirection } {
  if (score === null || !Number.isFinite(score)) return { level: "neutral", direction: null };
  const size = Math.abs(score);
  const level: StrengthLevel = size >= LEVEL_THRESHOLDS.extreme ? "extreme" : size >= LEVEL_THRESHOLDS.strong ? "strong" : size >= LEVEL_THRESHOLDS.weak ? "weak" : "neutral";
  return { level, direction: level === "neutral" ? null : score > 0 ? "long" : "short" };
}

/** Day, week (Monday) or month start on the broker clock containing `at`, as UTC ms. */
export function periodStart(at: number, period: StrengthPeriod, zone: string): number {
  if (period === "D") return zonedWallTime(dayKey(at, zone), "00:00", zone);
  if (period === "W") return zonedWeekRange(at, zone).from;
  return zonedWallTime(`${monthKey(at, zone)}-01`, "00:00", zone);
}

/** Start of the period before the one that starts at `start`. */
export function previousPeriodStart(start: number, period: StrengthPeriod, zone: string): number {
  const day = dayKey(start, zone);
  if (period === "D") return zonedWallTime(shiftDay(day, -1), "00:00", zone);
  if (period === "W") return zonedWallTime(shiftDay(day, -7), "00:00", zone);
  const [year, month] = day.split("-").map(Number);
  const prev = month === 1 ? `${year - 1}-12` : `${year}-${String(month - 1).padStart(2, "0")}`;
  return zonedWallTime(`${prev}-01`, "00:00", zone);
}

/** Log USD price path of one asset inside one period: the open and the close of each slot that has a candle. */
type Path = { open: number; closes: Map<number, number> };

/** Log USD value at the end of slot `slot` (carry the last known close forward; the open before the first close). */
function valueAt(path: Path, slot: number): number {
  for (let i = slot; i >= 0; i--) {
    const value = path.closes.get(i);
    if (value !== undefined) return value;
  }
  return path.open;
}

const logUsd = (asset: Asset, price: number) => (asset === "USD" ? 0 : LEGS[asset].inverted ? -Math.log(price) : Math.log(price));

type PeriodData = { start: number; slots: number; paths: Map<Asset, Path> };

/** Groups candles into per-asset paths for the period [start, end). USD is the constant 0. */
function periodData(bySymbol: Map<string, Bar[]>, start: number, end: number, timeframe: Timeframe): PeriodData {
  const paths = new Map<Asset, Path>([["USD", { open: 0, closes: new Map() }]]);
  let slots = 0;
  for (const asset of ASSETS) {
    if (asset === "USD") continue;
    const bars = (bySymbol.get(LEGS[asset].symbol) ?? []).filter(bar => bar.openTime >= start && bar.openTime < end);
    if (!bars.length) continue;
    const path: Path = { open: logUsd(asset, bars[0].open), closes: new Map() };
    for (const bar of bars) {
      const raw = (bar.openTime - start) / SLOT_MS[timeframe];
      // H1 slots are exact; D1 bars move by an hour around DST changes, so round to the nearest broker day.
      const slot = timeframe === "H1" ? Math.floor(raw) : Math.round(raw);
      path.closes.set(slot, logUsd(asset, bar.close));
      slots = Math.max(slots, slot + 1);
    }
    paths.set(asset, path);
  }
  return { start, slots, paths };
}

/** Log move of base/quote from the period open to the end of slot `slot`, and the path length on the way. */
function pairMove(data: PeriodData, base: Asset, quote: Asset, slot: number): { move: number; path: number } | null {
  const a = data.paths.get(base), b = data.paths.get(quote);
  if (!a || !b) return null;
  let prev = a.open - b.open;
  let path = 0;
  for (let i = 0; i <= slot; i++) {
    const value = valueAt(a, i) - valueAt(b, i);
    path += Math.abs(value - prev);
    prev = value;
  }
  return { move: prev - (a.open - b.open), path };
}

const mean = (values: number[]) => (values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null);
const round = (value: number | null, digits = 2) => (value === null || !Number.isFinite(value) ? null : Math.round(value * 10 ** digits) / 10 ** digits);

type PairKey = `${Asset}/${Asset}`;
const key = (base: Asset, quote: Asset): PairKey => `${base}/${quote}`;

/** All base/quote combinations the strengths need: fiat × fiat and gold × fiat. */
const COMBOS: readonly [Asset, Asset][] = [
  ...FIAT.flatMap(base => FIAT.filter(quote => quote !== base).map(quote => [base, quote] as [Asset, Asset])),
  ...FIAT.map(quote => ["XAU", quote] as [Asset, Asset]),
];

/** Strength of every asset from normalised moves `z` (missing combos are skipped). */
function strengths(z: Map<PairKey, number>): Map<Asset, number> {
  const result = new Map<Asset, number>();
  for (const asset of ASSETS) {
    const values = FIAT.filter(other => other !== asset).map(other => z.get(key(asset, other))).filter((value): value is number => value !== undefined);
    const average = mean(values);
    if (average !== null) result.set(asset, average);
  }
  return result;
}

export type CurrencyStrength = { asset: Asset; strength: number | null; rank: number | null };
export type PairStrength = {
  symbol: string;
  base: Asset;
  quote: Asset;
  /** (strength(base) − strength(quote)) ÷ its usual size at this point: 1.0 = usual divergence, 2.0 = twice it. */
  score: number | null;
  level: StrengthLevel;
  direction: StrengthDirection;
  /** 0–100: share of past periods with a smaller |score| at the same point. */
  percentile: number | null;
  /** The pair's own move in usual moves (without the cross-sectional averaging). */
  move: number | null;
  /** Activity so far ÷ usual activity by this point (1.3 = 1.3× normal). */
  activity: number | null;
};
export type StrengthResult = {
  period: StrengthPeriod;
  /** UTC ms of the period start on the broker clock. */
  periodStart: number;
  /** Slots (hours for D, broker days for W/M) elapsed, including the current one. */
  elapsed: number;
  /** True when the current period has no candles yet (weekend, holiday): the last period with data is shown. */
  closed: boolean;
  /** Past periods that had data for the usual-move baseline. */
  baselinePeriods: number;
  currencies: CurrencyStrength[];
  /** Sorted by |score|, strongest first; pairs without a score last. */
  pairs: PairStrength[];
  /** Leg symbols that have no candles in the current period. */
  missing: string[];
};

export type StrengthInput = {
  /** Candles of PERIOD_CONFIG[period].timeframe for the leg symbols (others are ignored). */
  bars: readonly Bar[];
  /** Latest quotes; a quote older than the period start is ignored. */
  quotes?: readonly Quote[];
  now: number;
  period: StrengthPeriod;
  /** Broker clock (FX_NY7_ZONE for most MT5 forex servers). */
  zone: string;
};

export function computeStrength(input: StrengthInput): StrengthResult {
  const { period, zone } = input;
  const { timeframe, normalizeOver, rankOver } = PERIOD_CONFIG[period];
  const bySymbol = new Map<string, Bar[]>();
  for (const bar of input.bars) {
    if (!LEG_SYMBOLS.includes(bar.symbol) || !(bar.open > 0) || !(bar.close > 0) || !Number.isFinite(bar.openTime)) continue;
    const list = bySymbol.get(bar.symbol) ?? [];
    list.push(bar);
    bySymbol.set(bar.symbol, list);
  }
  for (const list of bySymbol.values()) list.sort((a, b) => a.openTime - b.openTime);

  // The current period; on a weekend or holiday fall back to the period of the latest candle.
  let start = periodStart(input.now, period, zone);
  let end = Number.POSITIVE_INFINITY;
  let current = periodData(bySymbol, start, end, timeframe);
  let closed = false;
  if (current.paths.size === 1) {
    const latest = Math.max(...[...bySymbol.values()].map(list => list[list.length - 1]?.openTime ?? Number.NEGATIVE_INFINITY));
    if (Number.isFinite(latest) && latest < start) {
      end = start;
      start = periodStart(latest, period, zone);
      current = periodData(bySymbol, start, end, timeframe);
      closed = true;
    }
  }

  // Live quotes override the close of the current slot.
  let elapsed = closed ? current.slots : Math.floor((input.now - start) / SLOT_MS[timeframe]) + 1;
  if (timeframe === "D1" && !closed) elapsed = Math.max(1, Math.round((periodStart(input.now, "D", zone) - start) / SLOT_MS.D1) + 1);
  elapsed = Math.max(1, elapsed);
  if (!closed) {
    for (const quote of input.quotes ?? []) {
      const asset = (Object.keys(LEGS) as Exclude<Asset, "USD">[]).find(item => LEGS[item].symbol === quote.symbol);
      const path = asset ? current.paths.get(asset) : undefined;
      if (!asset || !path || !(quote.bid > 0) || !(quote.ask > 0) || quote.time < start) continue;
      path.closes.set(elapsed - 1, logUsd(asset, (quote.bid + quote.ask) / 2));
    }
  }
  const slot = elapsed - 1;

  // Past periods, newest first.
  const past: PeriodData[] = [];
  let cursor = start;
  for (let guard = 0; past.length < rankOver && guard < rankOver * 3; guard++) {
    const prev = previousPeriodStart(cursor, period, zone);
    const data = periodData(bySymbol, prev, cursor, timeframe);
    cursor = prev;
    if (data.paths.size > 1) past.push(data);
  }
  const baseline = past.slice(0, normalizeOver);

  // Usual |move| and usual path length of every combo by the same slot.
  const usualMove = new Map<PairKey, number>();
  const usualPath = new Map<PairKey, number>();
  for (const [base, quote] of COMBOS) {
    const samples = baseline.map(data => pairMove(data, base, quote, slot)).filter((item): item is { move: number; path: number } => item !== null);
    if (samples.length < Math.ceil(normalizeOver / 2)) continue;
    const moveAvg = mean(samples.map(item => Math.abs(item.move)));
    const pathAvg = mean(samples.map(item => item.path));
    if (moveAvg && moveAvg > 0) usualMove.set(key(base, quote), moveAvg);
    if (pathAvg && pathAvg > 0) usualPath.set(key(base, quote), pathAvg);
  }

  const normalised = (data: PeriodData) => {
    const z = new Map<PairKey, number>();
    for (const [base, quote] of COMBOS) {
      const usual = usualMove.get(key(base, quote));
      const moved = usual ? pairMove(data, base, quote, slot) : null;
      if (usual && moved) z.set(key(base, quote), moved.move / usual);
    }
    return z;
  };

  const zNow = normalised(current);
  const strengthNow = strengths(zNow);
  const history = past.map(data => strengths(normalised(data)));

  // Scale strengths and scores by their own usual size at this point, so 1.0 always means "as usual".
  const recent = history.slice(0, normalizeOver);
  const enough = (values: number[]) => values.length >= Math.ceil(normalizeOver / 2);
  const usualOf = (values: number[]) => { const avg = enough(values) ? mean(values) : null; return avg && avg > 0 ? avg : null; };
  const scaledStrength = new Map<Asset, number>();
  for (const [asset, value] of strengthNow) {
    const usual = usualOf(recent.map(item => item.get(asset)).filter((v): v is number => v !== undefined).map(Math.abs));
    if (usual) scaledStrength.set(asset, value / usual);
  }

  const ranked = [...scaledStrength.entries()].sort((a, b) => b[1] - a[1]).map(([asset]) => asset);
  const currencies: CurrencyStrength[] = ASSETS.map(asset => {
    const value = scaledStrength.get(asset);
    return { asset, strength: round(value ?? null), rank: value === undefined ? null : ranked.indexOf(asset) + 1 };
  });

  const gap = (item: Map<Asset, number>, base: Asset, quote: Asset) => {
    const x = item.get(base), y = item.get(quote);
    return x === undefined || y === undefined ? null : x - y;
  };
  const pairs: PairStrength[] = STRENGTH_PAIRS.map(({ symbol, base, quote }) => {
    const raw = gap(strengthNow, base, quote);
    const usual = usualOf(recent.map(item => gap(item, base, quote)).filter((v): v is number => v !== null).map(Math.abs));
    const score = raw === null || !usual ? null : raw / usual;
    const scored = history.map(item => gap(item, base, quote)).filter((v): v is number => v !== null).map(Math.abs);
    const percentile = raw === null || !usual || scored.length < 5 ? null : (100 * scored.filter(value => value < Math.abs(raw)).length) / scored.length;
    const own = pairMove(current, base, quote, slot);
    const usualActivity = usualPath.get(key(base, quote));
    const rounded = round(score);
    return {
      symbol, base, quote,
      score: rounded,
      ...strengthLevel(rounded),
      percentile: percentile === null ? null : Math.round(percentile),
      move: round(zNow.get(key(base, quote)) ?? null),
      activity: own && usualActivity ? round(own.path / usualActivity) : null,
    };
  }).sort((p, q) => (q.score === null ? -1 : Math.abs(q.score)) - (p.score === null ? -1 : Math.abs(p.score)));

  return {
    period,
    periodStart: start,
    elapsed,
    closed,
    baselinePeriods: baseline.length,
    currencies,
    pairs,
    missing: LEG_SYMBOLS.filter(symbol => !(bySymbol.get(symbol) ?? []).some(bar => bar.openTime >= start && bar.openTime < end)),
  };
}

export type StrengthSync = { direction: StrengthDirection; agree: number; of: number };

/** How many of the given periods point the same way with at least a weak score (the "3 of 3 ▲" badge). */
export function strengthSync(scores: readonly (number | null)[]): StrengthSync {
  const signals = scores.map(score => strengthLevel(score).direction).filter((value): value is "long" | "short" => value !== null);
  const longs = signals.filter(value => value === "long").length;
  const shorts = signals.length - longs;
  if (!signals.length || longs === shorts) return { direction: null, agree: Math.max(longs, shorts), of: scores.length };
  return longs > shorts ? { direction: "long", agree: longs, of: scores.length } : { direction: "short", agree: shorts, of: scores.length };
}
