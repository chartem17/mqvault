"use client";

import { useI18n } from "@/components/providers/i18n-provider";
import type { TradeScene } from "@/lib/landing/trade-scenes";

/**
 * A small candle chart of one made-up trade for the landing journal: the candles play out left to right,
 * then the entry, the stop (and where it was moved), the target and the exit. Prices are arbitrary units.
 */

const W = 260, H = 140, PAD_X = 6, PAD_Y = 10, LABEL_W = 40;

export function TradeChart({ scene }: { scene: TradeScene }) {
  const { t } = useI18n();
  const candles = scene.closes.map((close, i) => {
    const open = i === 0 ? scene.open : scene.closes[i - 1];
    const wick = 0.8 + ((i * 7) % 5) * 0.35; // deterministic, uneven wicks
    const tweak = scene.wicks?.[i] ?? {};
    return { open, close, high: tweak.high ?? Math.max(open, close) + wick, low: tweak.low ?? Math.min(open, close) - wick };
  });
  const prices = [...candles.flatMap(c => [c.high, c.low]), scene.stop, scene.target, scene.moved?.price ?? scene.stop];
  const min = Math.min(...prices) - 1, max = Math.max(...prices) + 1;
  const plot = W - LABEL_W;
  const step = (plot - PAD_X * 2) / candles.length;
  const x = (i: number) => PAD_X + step * i + step / 2;
  const y = (v: number) => PAD_Y + ((max - v) / (max - min)) * (H - PAD_Y * 2);
  const body = Math.max(2, step * 0.62);
  const end = x(scene.exit.i);
  const win = scene.side === "long" ? scene.exit.price > scene.entry.price : scene.exit.price < scene.entry.price;
  const level = (price: number, from: number, to: number, color: string, label: string, dashed = true, delay = 0, nudge = 0) => <g className="lp-fade-in" style={{ animationDelay: `${delay}ms` }}>
    <line x1={x(from)} x2={to} y1={y(price)} y2={y(price)} stroke={color} strokeWidth="1.2" strokeDasharray={dashed ? "4 3" : undefined} />
    <text x={plot + 2} y={y(price) + 3 + nudge} fontSize="8.5" fill={color}>{label}</text>
  </g>;
  // A break-even stop sits on the entry line: its label goes just under the entry label.
  const beNudge = scene.moved && Math.abs(y(scene.moved.price) - y(scene.entry.price)) < 10 ? 10 : 0;
  const lineDelay = candles.length * 45 + 150;

  return <svg viewBox={`0 0 ${W} ${H}`} className="h-full w-full" role="img" aria-label={t("Chart of the trade: entry, stop, target and exit")}>
    {candles.map((c, i) => {
      const up = c.close >= c.open;
      const color = up ? "var(--color-green)" : "var(--color-red)";
      return <g key={i} className="lp-candle" style={{ animationDelay: `${i * 45}ms` }}>
        <line x1={x(i)} x2={x(i)} y1={y(c.high)} y2={y(c.low)} stroke={color} strokeWidth="1" opacity="0.8" />
        <rect x={x(i) - body / 2} y={y(Math.max(c.open, c.close))} width={body} height={Math.max(1, Math.abs(y(c.open) - y(c.close)))} rx="0.6" fill={color} opacity={up ? 0.9 : 0.85} />
      </g>;
    })}
    {level(scene.entry.price, scene.entry.i, end, "var(--color-primary)", t("Entry"), false, lineDelay)}
    {scene.moved
      ? <>{level(scene.stop, scene.entry.i, x(scene.moved.i), "var(--color-red)", "", true, lineDelay)}{level(scene.moved.price, scene.moved.i, end, "var(--color-gold)", t("BE"), true, lineDelay + 150, beNudge)}</>
      : level(scene.stop, scene.entry.i, end, "var(--color-red)", t("Stop"), true, lineDelay)}
    {level(scene.target, scene.entry.i, end, "var(--color-green)", t("Target"), true, lineDelay)}
    <g className="lp-fade-in" style={{ animationDelay: `${lineDelay + 250}ms` }}>
      {/* Entry arrow and the exit point */}
      <path d={scene.side === "long"
        ? `M${x(scene.entry.i)},${y(scene.entry.price) + 4} l-4,7 h8 z`
        : `M${x(scene.entry.i)},${y(scene.entry.price) - 4} l-4,-7 h8 z`} fill="var(--color-primary)" />
      <circle cx={end} cy={y(scene.exit.price)} r="3.6" fill={win ? "var(--color-green)" : Math.abs(scene.exit.price - scene.entry.price) < 0.5 ? "var(--color-gold)" : "var(--color-red)"} stroke="var(--color-card)" strokeWidth="1.5" />
    </g>
  </svg>;
}
