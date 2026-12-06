"use client";
import { Button } from "@/components/ui/primitives";
import { MetricCard } from "@/components/ui/metric-card";
import { surfaceClass } from "@/components/ui/surface-styles";
import { useMemo, useState, type ReactNode } from "react";
import { Activity, AlertCircle, CandlestickChart, RefreshCw, TrendingDown, TrendingUp } from "lucide-react";
import { useMarketQuotes } from "@/hooks/use-market-quotes";
import { MARKET_WATCHLIST, ALL_SYMBOLS } from "@/lib/market/market-watchlist";
import type { MarketQuote } from "@/lib/market/market-types";
import { useI18n } from "@/components/providers/i18n-provider";
import { msg } from "@/lib/i18n/core";
import { CurrencyStrengthPanel } from "@/components/market/currency-strength-panel";
const HEADINGS = [msg("Asset"), msg("Market"), msg("Last"), msg("24h"), msg("High"), msg("Low"), msg("State"), msg("Source")];
const POS = "var(--color-green)", NEG = "var(--color-red)";
const formatPrice = (quote: MarketQuote) => {
  if (quote.price === null) return "—";
  if (quote.symbol === "BTCUSDT") return quote.price.toLocaleString("en-US", { maximumFractionDigits: 0 });
  if (["ETHUSDT", "SOLUSDT", "XAUUSD"].includes(quote.symbol)) return quote.price.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (quote.symbol === "XAGUSD") return quote.price.toFixed(3);
  if (quote.symbol === "US30") return quote.price.toLocaleString("en-US", { maximumFractionDigits: 2 });
  return quote.price.toFixed(5);
};
const formatPercent = (value: number | null) => value === null ? "—" : `${value >= 0 ? "+" : ""}${value.toFixed(2)}%`;
const formatTime = (timestamp: number | null, intl: string) => timestamp ? new Intl.DateTimeFormat(intl, { hour: "2-digit", minute: "2-digit", second: "2-digit" }).format(timestamp) : "—";
export function MarketTab() {
  const { quotes, state, updatedAt, refresh } = useMarketQuotes(ALL_SYMBOLS, 60000);
  const [selected, setSelected] = useState("XAUUSD");
  const { t, intl } = useI18n();
  const quoteBySymbol = useMemo(() => new Map(quotes.map(quote => [quote.symbol, quote])), [quotes]);
  const rows: MarketQuote[] = MARKET_WATCHLIST.map(instrument => quoteBySymbol.get(instrument.symbol) ?? { ...instrument, price: null, previousClose: null, changePercent: null, high: null, low: null, marketState: "unknown", delayed: false, updatedAt: null, error: msg("Waiting for API response") });
  const selectedQuote = rows.find(row => row.symbol === selected) ?? rows[0];
  const valid = rows.filter(row => row.changePercent !== null);
  const strongest = [...valid].sort((a, b) => (b.changePercent ?? 0) - (a.changePercent ?? 0))[0];
  const weakest = [...valid].sort((a, b) => (a.changePercent ?? 0) - (b.changePercent ?? 0))[0];
  const sourceLabel = state === "ready" ? t("All feeds healthy") : state === "degraded" ? t("Some feeds unavailable") : state === "error" ? t("Feed unavailable") : t("Loading market feeds");
  return <div className="space-y-6 sm:p-6">
    <div className="flex items-end justify-between gap-4 flex-wrap"><div><h1 className="text-xl font-bold">{t("Market")}</h1><p className="text-xs text-muted-foreground mt-1">{t("Only provider responses are shown. Missing data is displayed as —, never replaced with demo values.")}</p></div><div className="flex items-center gap-3 text-xs text-muted-foreground"><span>{t("{status} · updated {time}", { status: sourceLabel, time: formatTime(updatedAt, intl) })}</span><Button variant="secondary" size="icon" onClick={refresh}  aria-label={t("Refresh quotes")}><RefreshCw className="w-4 h-4" /></Button></div></div>
    <CurrencyStrengthPanel />
    <div className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 [&>*:last-child]:col-span-2 md:[&>*:last-child]:col-span-1"><Pulse label={t("Strongest today")} value={strongest?.displaySymbol ?? "—"} meta={formatPercent(strongest?.changePercent ?? null)} icon={<TrendingUp className="w-4 h-4" />} color={POS} /><Pulse label={t("Weakest today")} value={weakest?.displaySymbol ?? "—"} meta={formatPercent(weakest?.changePercent ?? null)} icon={<TrendingDown className="w-4 h-4" />} color={NEG} /><Pulse label={t("Live instruments")} value={`${rows.filter(row => row.price !== null).length}/${rows.length}`} meta={t("Provider-backed quotes")} icon={<Activity className="w-4 h-4" />} color="var(--color-primary)" /></div>
    <div className="grid grid-cols-1 xl:grid-cols-[1.3fr_0.7fr] gap-5"><section className={surfaceClass("p-4 overflow-x-auto")}><div className="mb-4"><h2 className="text-sm font-semibold">{t("Watchlist")}</h2><p className="text-xs text-muted-foreground mt-1">{t("Price, day range and daily change from Binance or Twelve Data.")}</p></div><table className="w-full text-xs"><thead><tr className="border-b border-border">{HEADINGS.map(heading => <th key={heading} className="px-3 py-2 text-left uppercase tracking-wider text-muted-foreground whitespace-nowrap">{t(heading)}</th>)}</tr></thead><tbody>{rows.map(row => <tr key={row.symbol} onClick={() => setSelected(row.symbol)} className={`cursor-pointer border-b border-border/50 hover:bg-secondary/30 ${selected === row.symbol ? "bg-primary/5" : ""}`}><td className="px-3 py-3 font-semibold">{row.displaySymbol}</td><td className="px-3 py-3 text-muted-foreground">{row.market}</td><td className="px-3 py-3 font-mono">{formatPrice(row)}</td><td className="px-3 py-3 font-mono" style={{ color: row.changePercent === null ? "var(--color-muted-foreground)" : row.changePercent >= 0 ? POS : NEG }}>{formatPercent(row.changePercent)}</td><td className="px-3 py-3 font-mono">{row.high === null ? "—" : formatPrice({ ...row, price: row.high })}</td><td className="px-3 py-3 font-mono">{row.low === null ? "—" : formatPrice({ ...row, price: row.low })}</td><td className="px-3 py-3 capitalize text-muted-foreground">{row.marketState}</td><td className="px-3 py-3 text-muted-foreground">{row.provider}</td></tr>)}</tbody></table></section>
      <section className={surfaceClass("p-4")}><div className="mb-4"><h2 className="text-sm font-semibold flex items-center gap-2"><CandlestickChart className="w-4 h-4 text-primary" />{t("Selected asset")}</h2><p className="text-xs text-muted-foreground mt-1">{t("No derived signals or fabricated chart data.")}</p></div>{selectedQuote ? <div className="rounded-xl border border-border bg-secondary/20 p-4 space-y-4"><div className="flex justify-between gap-3"><div><div className="text-lg font-semibold">{selectedQuote.displaySymbol}</div><div className="text-xs text-muted-foreground mt-1">{selectedQuote.market} · {selectedQuote.provider}</div></div><div className="text-right"><div className="font-mono text-lg">{formatPrice(selectedQuote)}</div><div className="font-mono text-sm" style={{ color: (selectedQuote.changePercent ?? 0) >= 0 ? POS : NEG }}>{formatPercent(selectedQuote.changePercent)}</div></div></div><div className="grid grid-cols-2 gap-3"><Metric label={t("Previous close")} value={selectedQuote.previousClose === null ? "—" : formatPrice({ ...selectedQuote, price: selectedQuote.previousClose })} /><Metric label={t("Updated")} value={formatTime(selectedQuote.updatedAt, intl)} /><Metric label={t("Day high")} value={selectedQuote.high === null ? "—" : formatPrice({ ...selectedQuote, price: selectedQuote.high })} /><Metric label={t("Day low")} value={selectedQuote.low === null ? "—" : formatPrice({ ...selectedQuote, price: selectedQuote.low })} /></div>{selectedQuote.error ? <div className="flex gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive"><AlertCircle className="w-4 h-4 shrink-0" />{t(selectedQuote.error)}</div> : null}</div> : <p className="text-sm text-muted-foreground">{t("No instruments configured.")}</p>}</section>
    </div>
  </div>;
}
function Pulse({ label, value, meta, icon, color }: { label: string; value: string; meta: string; icon: ReactNode; color: string }) {
          return <MetricCard variant="pulse" label={label} value={value} hint={meta} icon={icon} hintColor={color} iconColor={color} />;
        }
        function Metric({ label, value }: { label: string; value: string }) {
          return <MetricCard variant="detail" label={label} value={value} />;
        }
