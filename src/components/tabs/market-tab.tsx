"use client";
import { useI18n } from "@/components/providers/i18n-provider";
import { CurrencyStrengthPanel } from "@/components/market/currency-strength-panel";

/**
 * Market: currency strength with live MT5 prices for FX and gold (ADR 0030). The old watchlist (Binance crypto,
 * Twelve Data for the rest) was removed by the owner's decision (MQ-30): indices come later through the MT5 feed.
 */
export function MarketTab() {
  const { t } = useI18n();
  return <div className="space-y-6 sm:p-6">
    <div><h1 className="text-xl font-bold">{t("Market")}</h1><p className="text-xs text-muted-foreground mt-1">{t("Only provider responses are shown. Missing data is displayed as —, never replaced with demo values.")}</p></div>
    <CurrencyStrengthPanel />
  </div>;
}
