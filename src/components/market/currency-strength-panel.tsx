"use client";
import { useMemo, useState } from "react";
import { AlertCircle, Gauge, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/primitives";
import { Segmented } from "@/components/ui/segmented";
import { surfaceClass } from "@/components/ui/surface-styles";
import { useI18n } from "@/components/providers/i18n-provider";
import { useTimezone } from "@/components/providers/timezone-provider";
import { useCurrencyStrength } from "@/hooks/use-currency-strength";
import { msg } from "@/lib/i18n/core";
import { formatDateTimeOrDash } from "@/lib/time/timezone";
import { LEVEL_THRESHOLDS, STRENGTH_PERIODS, strengthLevel, type PairStrength, type StrengthPeriod, type StrengthResult, type StrengthSync } from "@/lib/market/currency-strength";
import type { StrengthPayload } from "@/lib/market/market-feed";

type View = StrengthPeriod | "all";
const POS = "var(--color-green)", NEG = "var(--color-red)", MUTED = "var(--color-muted-foreground)";
/** Pairs shown before "Show all": enough for the strongest few without a wall of cards. */
const TOP_PAIRS = 8;
const PERIOD_NAME: Record<StrengthPeriod, string> = { D: msg("Day"), W: msg("Week"), M: msg("Month") };
const STRONGER_THAN: Record<StrengthPeriod, string> = { D: msg("Stronger than in {pct}% of days"), W: msg("Stronger than in {pct}% of weeks"), M: msg("Stronger than in {pct}% of months") };
const LEVEL_LABEL = {
  long: { weak: msg("Weak long"), strong: msg("Strong long"), extreme: msg("Extreme long") },
  short: { weak: msg("Weak short"), strong: msg("Strong short"), extreme: msg("Extreme short") },
} as const;
/** Below this the pair is "asleep" (feature doc: activity filter). */
const QUIET_ACTIVITY = 0.8;

const signed = (value: number | null) => value === null ? "—" : `${value > 0 ? "+" : value < 0 ? "−" : ""}${Math.abs(value).toFixed(1)}`;
const scoreColor = (value: number | null) => value === null || Math.abs(value) < LEVEL_THRESHOLDS.weak ? MUTED : value > 0 ? POS : NEG;
const levelText = (score: number | null): string => {
  const { level, direction } = strengthLevel(score);
  return direction === null || level === "neutral" ? msg("Neutral") : LEVEL_LABEL[direction][level];
};

/** Currency strength from the server MT5 feed (ADR 0030): a direction filter, not an entry signal. */
export function CurrencyStrengthPanel() {
  const { data, state, refresh } = useCurrencyStrength();
  const [view, setView] = useState<View>("D");
  const { t } = useI18n();
  const views: { value: View; label: string }[] = [...STRENGTH_PERIODS.map(period => ({ value: period as View, label: t(PERIOD_NAME[period]) })), { value: "all", label: t("All") }];
  const result = view === "all" ? data?.periods.D : data?.periods[view];

  return <section className={surfaceClass("p-4 space-y-4")} aria-labelledby="currency-strength-title">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <h2 id="currency-strength-title" className="text-sm font-semibold flex items-center gap-2"><Gauge className="w-4 h-4 text-primary" />{t("Currency strength")}</h2>
        <p className="text-xs text-muted-foreground mt-1">{t("A direction filter, not an entry signal. 1.0 = a usual move by this point of the period; the sign is the direction.")}</p>
      </div>
      <div className="flex items-center gap-2">
        <Segmented aria-label={t("Strength period")} value={view} onChange={setView} options={views} size="xs" />
        <Button variant="secondary" size="icon" onClick={refresh} aria-label={t("Refresh currency strength")}><RefreshCw className="w-4 h-4" /></Button>
      </div>
    </div>
    <FeedStatus data={data} state={state} result={result ?? null} />
    {data && result ? <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] gap-4">
      {view === "all" ? <CurrencyMatrix data={data} /> : <CurrencyBars result={result} />}
      <PairList data={data} view={view} />
    </div> : state === "loading" ? <p className="text-xs text-muted-foreground">{t("Loading currency strength…")}</p> : null}
  </section>;
}

function FeedStatus({ data, state, result }: { data: StrengthPayload | null; state: "loading" | "ready" | "error"; result: StrengthResult | null }) {
  const { t, intl } = useI18n();
  const { timezone } = useTimezone();
  const notes: string[] = [];
  if (state === "error") notes.push(t("The strength feed did not answer. Showing the last loaded values, if any."));
  if (result?.closed) notes.push(t("No candles in the current period yet (weekend or holiday): the last period with data is shown."));
  if (result && result.missing.length && !result.closed) notes.push(t("No candles yet in this period for: {symbols}", { symbols: result.missing.join(", ") }));
  if (result && result.baselinePeriods < 5) notes.push(t("Too little history for this period yet: values without a usual move are shown as —."));
  const last = data?.lastQuoteAt ?? null;
  const stale = !!data && (data.quotes.length === 0 || data.quotes.every(quote => quote.stale));
  const when = last === null ? "—" : formatDateTimeOrDash(new Date(last).toISOString(), timezone, intl);
  return <div className="space-y-2">
    {data && <p className="text-xs" style={{ color: stale && !result?.closed ? NEG : MUTED }}>{stale ? t("Feed paused · last tick {time}", { time: when }) : t("Server MT5 feed · last tick {time}", { time: when })}</p>}
    {notes.map(note => <div key={note} className="flex gap-2 rounded-lg border border-border bg-secondary/30 p-2.5 text-xs text-muted-foreground"><AlertCircle className="w-4 h-4 shrink-0" />{note}</div>)}
  </div>;
}

/** One period: currencies ranked strongest → weakest with a bar centred on zero. */
function CurrencyBars({ result }: { result: StrengthResult }) {
  const { t } = useI18n();
  const rows = [...result.currencies].sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99));
  const scale = Math.max(LEVEL_THRESHOLDS.extreme, ...rows.map(row => Math.abs(row.strength ?? 0)));
  return <div>
    <h3 className="text-xs uppercase tracking-wider text-muted-foreground mb-2">{t("Currencies")}</h3>
    <ul className="space-y-1.5">{rows.map(row => {
      const width = row.strength === null ? 0 : (Math.abs(row.strength) / scale) * 50;
      return <li key={row.asset} className="grid grid-cols-[2rem_2.75rem_minmax(0,1fr)_3rem] items-center gap-2 text-xs">
        <span className="text-muted-foreground font-mono">{row.rank === null ? "—" : `#${row.rank}`}</span>
        <span className="font-semibold">{row.asset}</span>
        <span className="relative h-2 rounded-full bg-secondary/60" aria-hidden>
          <span className="absolute inset-y-0 left-1/2 w-px bg-border" />
          {row.strength !== null && <span className="absolute inset-y-0 rounded-full" style={{ background: scoreColor(row.strength), width: `${width}%`, left: row.strength >= 0 ? "50%" : `${50 - width}%` }} />}
        </span>
        <span className="font-mono text-right" style={{ color: scoreColor(row.strength) }}>{signed(row.strength)}</span>
      </li>;
    })}</ul>
  </div>;
}

/** All periods: one row per currency, D/W/M side by side, ordered by the day rank. */
function CurrencyMatrix({ data }: { data: StrengthPayload }) {
  const { t } = useI18n();
  const day = data.periods.D?.currencies ?? [];
  const order = [...day].sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99)).map(row => row.asset);
  const value = (period: StrengthPeriod, asset: string) => data.periods[period]?.currencies.find(row => row.asset === asset) ?? null;
  return <div className="overflow-x-auto">
    <h3 className="text-xs uppercase tracking-wider text-muted-foreground mb-2">{t("Currencies")}</h3>
    <table className="w-full text-xs">
      <thead><tr className="border-b border-border text-muted-foreground"><th className="px-2 py-1.5 text-left font-normal">{t("Asset")}</th>{STRENGTH_PERIODS.map(period => <th key={period} className="px-2 py-1.5 text-right font-normal">{t(PERIOD_NAME[period])}</th>)}</tr></thead>
      <tbody>{order.map(asset => <tr key={asset} className="border-b border-border/50">
        <td className="px-2 py-1.5 font-semibold">{asset}</td>
        {STRENGTH_PERIODS.map(period => { const cell = value(period, asset); return <td key={period} className="px-2 py-1.5 text-right font-mono" style={{ color: scoreColor(cell?.strength ?? null) }}>{signed(cell?.strength ?? null)}<span className="ml-1 text-muted-foreground">{cell?.rank ? `#${cell.rank}` : ""}</span></td>; })}
      </tr>)}</tbody>
    </table>
  </div>;
}

function PairList({ data, view }: { data: StrengthPayload; view: View }) {
  const { t } = useI18n();
  const [expanded, setExpanded] = useState(false);
  const pairs = useMemo(() => {
    if (view !== "all") return data.periods[view]?.pairs ?? [];
    const day = data.periods.D?.pairs ?? [];
    const agree = (symbol: string) => { const sync = data.sync?.[symbol]; return sync?.direction ? sync.agree : 0; };
    return [...day].sort((a, b) => agree(b.symbol) - agree(a.symbol) || Math.abs(b.score ?? 0) - Math.abs(a.score ?? 0));
  }, [data, view]);
  const shown = expanded ? pairs : pairs.slice(0, TOP_PAIRS);
  return <div>
    <h3 className="text-xs uppercase tracking-wider text-muted-foreground mb-2">{view === "all" ? t("Pairs by D/W/M agreement") : t("Pairs by strength")}</h3>
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">{shown.map(pair => view === "all" ? <PairAllCard key={pair.symbol} data={data} symbol={pair.symbol} /> : <PairCard key={pair.symbol} pair={pair} result={data.periods[view] ?? null} period={view} sync={data.sync?.[pair.symbol] ?? null} />)}</div>
    {pairs.length > TOP_PAIRS && <Button variant="ghost" size="sm" className="mt-2" onClick={() => setExpanded(value => !value)}>{expanded ? t("Show fewer") : t("Show all {count}", { count: pairs.length })}</Button>}
  </div>;
}

function SyncBadge({ sync }: { sync: StrengthSync | null }) {
  const { t } = useI18n();
  if (!sync) return null;
  const arrow = sync.direction === "long" ? "▲" : sync.direction === "short" ? "▼" : "";
  const color = sync.direction === "long" ? POS : sync.direction === "short" ? NEG : MUTED;
  return <span className="rounded-md border border-border px-1.5 py-0.5 text-[11px] font-mono whitespace-nowrap" style={{ color }} title={t("How many of D/W/M point the same way with at least a weak bias")}>{t("{agree} of {of}", { agree: sync.direction ? sync.agree : 0, of: sync.of })} {arrow}</span>;
}

function PairCard({ pair, result, period, sync }: { pair: PairStrength; result: StrengthResult | null; period: StrengthPeriod; sync: StrengthSync | null }) {
  const { t } = useI18n();
  const rank = (asset: string) => result?.currencies.find(row => row.asset === asset)?.rank ?? null;
  const ranks = [pair.base, pair.quote].map(asset => `${asset} ${rank(asset) === null ? "—" : `#${rank(asset)}`}`).join(" · ");
  const quiet = pair.activity !== null && pair.activity < QUIET_ACTIVITY;
  return <article className="rounded-xl border border-border bg-secondary/20 p-3 space-y-1.5">
    <div className="flex items-baseline justify-between gap-2">
      <span className="font-semibold">{pair.symbol}</span>
      <span className="font-mono text-base" style={{ color: scoreColor(pair.score) }}>{signed(pair.score)}</span>
    </div>
    <div className="flex items-center justify-between gap-2 text-xs">
      <span style={{ color: scoreColor(pair.score) }}>{t(levelText(pair.score))}</span>
      <SyncBadge sync={sync} />
    </div>
    <p className="text-[11px] text-muted-foreground">{pair.percentile === null ? "—" : t(STRONGER_THAN[period], { pct: Math.round(pair.percentile) })}</p>
    <p className="text-[11px] text-muted-foreground">{ranks} · {pair.activity === null ? t("Activity —") : quiet ? t("Quiet: {value}× normal", { value: pair.activity.toFixed(1) }) : t("Activity {value}× normal", { value: pair.activity.toFixed(1) })}</p>
  </article>;
}

function PairAllCard({ data, symbol }: { data: StrengthPayload; symbol: string }) {
  const { t } = useI18n();
  return <article className="rounded-xl border border-border bg-secondary/20 p-3 space-y-1.5">
    <div className="flex items-center justify-between gap-2"><span className="font-semibold">{symbol}</span><SyncBadge sync={data.sync?.[symbol] ?? null} /></div>
    <div className="grid grid-cols-3 gap-1 text-center">{STRENGTH_PERIODS.map(period => {
      const score = data.periods[period]?.pairs.find(pair => pair.symbol === symbol)?.score ?? null;
      return <div key={period} className="rounded-lg bg-background/40 px-1 py-1">
        <div className="text-[10px] uppercase text-muted-foreground">{t(PERIOD_NAME[period])}</div>
        <div className="font-mono text-sm" style={{ color: scoreColor(score) }}>{signed(score)}</div>
        <div className="text-[10px] truncate" style={{ color: scoreColor(score) }}>{t(levelText(score))}</div>
      </div>;
    })}</div>
  </article>;
}
