/**
 * Made-up trades shown on the landing page (ADR 0027). Each chart must tell the same story as its row:
 * the side, the result in R and the moved stop. A test checks R = (exit − entry) ÷ (entry − stop), signed by side.
 */
export type TradeScene = {
  /** Close of each candle; each opens at the previous close (the first at `open`). */
  closes: number[];
  open: number;
  /** Wick tweaks for the candles that matter (the sweep, the stop hit). */
  wicks?: Record<number, { high?: number; low?: number }>;
  side: "long" | "short";
  entry: { i: number; price: number };
  stop: number;
  /** Stop moved (to break-even) from this candle on. */
  moved?: { i: number; price: number };
  target: number;
  exit: { i: number; price: number };
};

/** Result of a scene in R from the initial stop. */
export function sceneR(scene: TradeScene): number {
  const risk = Math.abs(scene.entry.price - scene.stop);
  const move = scene.side === "long" ? scene.exit.price - scene.entry.price : scene.entry.price - scene.exit.price;
  return Math.round((move / risk) * 100) / 100;
}

// Each chart tells its own trade: R = (exit − entry) ÷ (entry − stop), signed by the side.
export const SCENES: Record<string, TradeScene> = {
  // Short: price sweeps the high, breaks down, retests the FVG; target at 2.6R.
  a: { side: "short", open: 50, closes: [51, 50, 53, 55, 54, 57, 60, 59, 56, 52, 48, 51, 49, 46, 43, 41, 37, 34, 31, 28, 24, 21, 18, 14], wicks: { 7: { high: 66 }, 11: { high: 52.8 }, 23: { low: 12.6 } },
    entry: { i: 11, price: 52 }, stop: 67, target: 13, exit: { i: 23, price: 13 } },
  // Long taken before the break while price was still falling: the stop goes, then the real move comes.
  b: { side: "long", open: 72, closes: [71, 69, 70, 67, 65, 66, 63, 61, 62, 60, 58, 59, 57, 55, 57, 60, 62, 65, 67, 70, 72, 74],
    entry: { i: 8, price: 62 }, stop: 56, target: 75, exit: { i: 13, price: 56 } },
  // Breakout long: 1.27R, stop to break-even, price comes back, then runs to where the target was.
  c: { side: "long", open: 44, closes: [45, 43, 46, 44, 47, 45, 46, 44, 47, 51, 53, 55, 57, 59, 57, 55, 53, 52.6, 54, 57, 60, 63, 65], wicks: { 13: { high: 59.6 }, 17: { low: 51.9 } },
    entry: { i: 10, price: 52 }, stop: 46, moved: { i: 13, price: 52.24 }, target: 64, exit: { i: 17, price: 52.24 } },
};
