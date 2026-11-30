"use client";

import { useMemo } from "react";
import { useTrades } from "@/hooks/use-trades";
import { useBreakevenR } from "@/hooks/use-breakeven-r";
import { rDistribution, type RBucket } from "@/lib/journal/trade-stats";
import { WidgetPanel } from "./widget-panel";
import { useI18n } from "@/components/providers/i18n-provider";

const TONE: Record<RBucket["tone"], string> = { loss: "var(--color-red)", breakeven: "var(--muted-foreground)", win: "var(--color-green)" };

/**
 * Where trades end in R: full stops, partial losses, break-even, then wins by target reached.
 * Answers "do my winners reach target and do my losers stay at −1R" (ADR 0023).
 */
function RDistributionChart({ buckets }: { buckets: RBucket[] }) {
  const { t, tn } = useI18n();
  const max = Math.max(...buckets.map(bucket => bucket.count), 1);
  const total = buckets.reduce((sum, bucket) => sum + bucket.count, 0);
  const label = (bucket: RBucket) => bucket.key === "breakeven" ? t("BE") : bucket.range;
  const share = (count: number) => total ? `${Math.round((count / total) * 100)}%` : "";
  return <WidgetPanel title={t("R outcomes")} sub={tn(total, "{count} trade with R", "{count} trades with R")}>
    <div role="region" aria-label={t("R outcomes chart")} tabIndex={0} className="h-full overflow-auto overscroll-contain focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">
      <div className="flex h-full min-h-[192px] min-w-[300px] items-end gap-1.5 sm:min-w-[420px] sm:gap-2">
        {buckets.map(bucket => {
          const heightPct = Math.max(bucket.count / max * 100, bucket.count > 0 ? 6 : 0);
          return <div key={bucket.key} className="flex h-full min-h-0 flex-1 flex-col items-center gap-1">
            <div className="text-[11px] font-medium text-foreground">{bucket.count}</div>
            <div className="text-[10px] text-muted-foreground">{share(bucket.count)}</div>
            <div className="flex min-h-0 w-full flex-1 items-end"><div className="w-full rounded-t-md" style={{ height: `${heightPct}%`, background: TONE[bucket.tone], opacity: bucket.count > 0 ? 0.85 : 0.18 }} /></div>
            <div className="whitespace-nowrap text-[10px] text-muted-foreground">{label(bucket)}</div>
          </div>;
        })}
      </div>
    </div>
  </WidgetPanel>;
}

export function RDistributionWidget() {
  const { visibleTrades } = useTrades();
  const breakevenR = useBreakevenR();
  const buckets = useMemo(() => rDistribution(visibleTrades, breakevenR), [visibleTrades, breakevenR]);
  return <RDistributionChart buckets={buckets} />;
}
