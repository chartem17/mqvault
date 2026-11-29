"use client";

import { useMemo } from "react";
import { useTrades } from "@/hooks/use-trades";
import { useBreakevenR } from "@/hooks/use-breakeven-r";
import { computeStats, fmt } from "@/lib/journal/utils-trade";
import { StatCard } from "@/components/overview/stat-card";
import { useI18n } from "@/components/providers/i18n-provider";

type Stats = ReturnType<typeof computeStats>;
function useStats(): Stats {
  const { visibleTrades } = useTrades();
  const breakevenR = useBreakevenR();
  return useMemo(() => computeStats(visibleTrades, breakevenR), [visibleTrades, breakevenR]);
}
const tone = (positive: boolean) => positive ? "text-green" : "text-red";
/** No data or nothing to judge → neutral, never a red or green that misleads. */
const NEUTRAL = "text-foreground";
const DASH = "—";
const CELL = "h-full justify-center";

export function NetPnlWidget() { const s = useStats(); const { t } = useI18n(); return <StatCard className={CELL} label={t("Net P&L")} value={fmt.usd(s.totalPnl)} colorClass={s.totalPnl === 0 ? NEUTRAL : tone(s.totalPnl > 0)} />; }
/** Win rate = wins / (wins + losses); break-even trades are shown under it. Its colour follows expectancy, not 50 %: 35 % at 2–3R is a winning system. */
export function WinrateWidget() {
  const s = useStats(); const { t } = useI18n();
  const sub = s.breakevenRate === null ? undefined : t("Break-even: {pct} ({count})", { pct: fmt.pct(s.breakevenRate), count: String(s.be) });
  return <StatCard className={CELL} label={t("Winrate")} value={s.winRate === null ? DASH : fmt.pct(s.winRate)} sub={sub} colorClass={s.winRate === null || s.expectancy === 0 ? NEUTRAL : tone(s.expectancy > 0)} />;
}
export function AvgRWidget() { const s = useStats(); const { t } = useI18n(); return <StatCard className={CELL} label={t("Avg R")} value={s.avgR === null ? `${DASH} R` : fmt.r(s.avgR)} colorClass={s.avgR === null || s.avgR === 0 ? NEUTRAL : tone(s.avgR > 0)} />; }
export function ProfitFactorWidget() {
  const s = useStats(); const { t } = useI18n(); const pf = s.profitFactor;
  const value = pf === null ? DASH : pf === Infinity ? "∞" : fmt.num(pf, 2);
  const sub = pf === Infinity ? t("No losing trades yet") : undefined;
  return <StatCard className={CELL} label={t("Profit factor")} value={value} sub={sub} colorClass={pf === null || pf === Infinity ? NEUTRAL : tone(pf >= 1)} />;
}
export function BestTradeWidget() { const s = useStats(); const { t } = useI18n(); return <StatCard className={CELL} label={t("Best trade")} value={s.bestTrade === null ? DASH : fmt.usd(s.bestTrade)} colorClass={s.bestTrade === null || s.bestTrade === 0 ? NEUTRAL : tone(s.bestTrade > 0)} />; }
export function WorstTradeWidget() { const s = useStats(); const { t } = useI18n(); return <StatCard className={CELL} label={t("Worst trade")} value={s.worstTrade === null ? DASH : fmt.usd(s.worstTrade)} colorClass={s.worstTrade === null || s.worstTrade === 0 ? NEUTRAL : tone(s.worstTrade > 0)} />; }
export function AvgWinWidget() { const s = useStats(); const { t } = useI18n(); return <StatCard className={CELL} label={t("Avg win")} value={s.avgWin === null ? DASH : fmt.usd(s.avgWin)} colorClass={s.avgWin === null ? NEUTRAL : tone(true)} />; }
export function AvgLossWidget() { const s = useStats(); const { t } = useI18n(); return <StatCard className={CELL} label={t("Avg loss")} value={s.avgLoss === null ? DASH : fmt.usd(s.avgLoss)} colorClass={s.avgLoss === null ? NEUTRAL : tone(false)} />; }
