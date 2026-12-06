"use client";
import { useMemo, useState } from "react";
import { AlertCircle, ChevronDown, Gauge, RefreshCw, X } from "lucide-react";
import { Button } from "@/components/ui/primitives";
import { Hint } from "@/components/ui/hint";
import { Segmented } from "@/components/ui/segmented";
import { surfaceClass } from "@/components/ui/surface-styles";
import { useI18n } from "@/components/providers/i18n-provider";
import { useTimezone } from "@/components/providers/timezone-provider";
import { useCurrencyStrength } from "@/hooks/use-currency-strength";
import { PHONE_QUERY, useMediaQuery } from "@/hooks/use-media-query";
import { msg } from "@/lib/i18n/core";
import { formatDateTimeOrDash } from "@/lib/time/timezone";
import { LEVEL_THRESHOLDS, STRENGTH_PERIODS, strengthLevel, type Asset, type PairStrength, type StrengthPeriod, type StrengthResult, type StrengthSync } from "@/lib/market/currency-strength";
import type { FeedQuote, StrengthPayload } from "@/lib/market/market-feed";

type View = StrengthPeriod | "all";
/** Market chips over the pair list. Indices are not in the MT5 feed yet (a separate task), so the chip is disabled. */
type Market = "all" | "fx" | "metals" | "indices";
const POS = "var(--color-green)", NEG = "var(--color-red)", MUTED = "var(--color-muted-foreground)";
const PERIOD_NAME: Record<StrengthPeriod, string> = { D: msg("Day"), W: msg("Week"), M: msg("Month") };
const STRONGER_THAN: Record<StrengthPeriod, string> = { D: msg("Stronger than in {pct}% of days"), W: msg("Stronger than in {pct}% of weeks"), M: msg("Stronger than in {pct}% of months") };
const LEVEL_LABEL = {
  long: { weak: msg("Weak long"), strong: msg("Strong long"), extreme: msg("Extreme long") },
  short: { weak: msg("Weak short"), strong: msg("Strong short"), extreme: msg("Extreme short") },
} as const;
/** Below this the pair is "asleep" (feature doc: activity filter). */
const QUIET_ACTIVITY = 0.8;
/** Bars and the pair list share one scale so a full bar always means "extreme or more". */
const BAR_SCALE = LEVEL_THRESHOLDS.extreme;
const MOTION = "transition-all duration-500 ease-out motion-reduce:transition-none";

const signed = (value: number | null) => value === null ? "—" : `${value > 0 ? "+" : value < 0 ? "−" : ""}${Math.abs(value).toFixed(1)}`;
const scoreColor = (value: number | null) => value === null || Math.abs(value) < LEVEL_THRESHOLDS.weak ? MUTED : value > 0 ? POS : NEG;
const levelText = (score: number | null): string => {
  const { level, direction } = strengthLevel(score);
  return direction === null || level === "neutral" ? msg("Neutral") : LEVEL_LABEL[direction][level];
};
const marketOf = (pair: { base: Asset; quote: Asset }): Exclude<Market, "all" | "indices"> => pair.base === "XAU" || pair.quote === "XAU" ? "metals" : "fx";
const digits = (symbol: string) => symbol.startsWith("XAU") ? 2 : symbol.includes("JPY") ? 3 : 5;
const midPrice = (quote: FeedQuote | undefined) => quote ? ((quote.bid + quote.ask) / 2).toFixed(digits(quote.symbol)) : "—";

/** Currency strength from the server MT5 feed (ADR 0030): a direction filter, not an entry signal. */
export function CurrencyStrengthPanel() {
  const { data, state, refresh } = useCurrencyStrength();
  const [view, setView] = useState<View>("D");
  const [focus, setFocus] = useState<Asset | null>(null);
  const { t } = useI18n();
  const views: { value: View; label: string }[] = [...STRENGTH_PERIODS.map(period => ({ value: period as View, label: t(PERIOD_NAME[period]) })), { value: "all", label: t("All") }];
  const result = view === "all" ? data?.periods.D : data?.periods[view];
  const pick = (asset: Asset) => setFocus(current => current === asset ? null : asset);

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
    {data && result ? <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,0.75fr)_minmax(0,1.25fr)] gap-4 items-start">
      {view === "all" ? <CurrencyMatrix data={data} focus={focus} onPick={pick} /> : <CurrencyBars result={result} focus={focus} onPick={pick} />}
      <PairList data={data} view={view} focus={focus} onClearFocus={() => setFocus(null)} />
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
    {data && <p className="text-xs flex items-center gap-1.5" style={{ color: stale && !result?.closed ? NEG : MUTED }}>
      <span className={`inline-block w-1.5 h-1.5 rounded-full ${stale ? "" : "animate-pulse motion-reduce:animate-none"}`} style={{ background: stale ? NEG : POS }} aria-hidden />
      {stale ? t("Feed paused · last tick {time}", { time: when }) : t("Server MT5 feed · last tick {time}", { time: when })}
    </p>}
    {notes.map(note => <div key={note} className="flex gap-2 rounded-lg border border-border bg-secondary/30 p-2.5 text-xs text-muted-foreground"><AlertCircle className="w-4 h-4 shrink-0" />{note}</div>)}
  </div>;
}

/** A bar centred on zero; full half-width = extreme. Width and side animate on every refresh. */
function ZeroBar({ value, className = "h-2" }: { value: number | null; className?: string }) {
  const width = value === null ? 0 : Math.min(Math.abs(value) / BAR_SCALE, 1) * 50;
  return <span className={`relative block rounded-full bg-secondary/60 ${className}`} aria-hidden>
    <span className="absolute inset-y-0 left-1/2 w-px bg-border" />
    <span className={`absolute inset-y-0 rounded-full ${MOTION}`} style={{ background: scoreColor(value), width: `${width}%`, left: (value ?? 0) >= 0 ? "50%" : `${50 - width}%` }} />
  </span>;
}

function useCurrencyHint() {
  const { t } = useI18n();
  return (asset: Asset, strength: number | null, rank: number | null) => strength === null
    ? t("{asset}: no usual move for this period yet. Click to show only its pairs.", { asset })
    : t("{asset} #{rank}: {value}. Above 0 the currency is bought, below 0 sold; 1.0 = a usual move by this point of the period. Click to show only its pairs.", { asset, rank: rank ?? "—", value: signed(strength) });
}

/** One period: currencies ranked strongest → weakest; click one to filter the pairs. */
function CurrencyBars({ result, focus, onPick }: { result: StrengthResult; focus: Asset | null; onPick: (asset: Asset) => void }) {
  const { t } = useI18n();
  const hint = useCurrencyHint();
  const rows = [...result.currencies].sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99));
  return <div>
    <h3 className="text-xs uppercase tracking-wider text-muted-foreground mb-2">{t("Currencies")}</h3>
    <ul className="space-y-0.5">{rows.map(row => <li key={row.asset}>
      <Hint label={hint(row.asset, row.strength, row.rank)} side="right">
        <button type="button" onClick={() => onPick(row.asset)} aria-pressed={focus === row.asset}
          className={`grid w-full grid-cols-[2rem_2.75rem_minmax(0,1fr)_3rem] items-center gap-2 rounded-md px-1.5 py-1 text-xs transition-colors hover:bg-secondary/40 ${focus === row.asset ? "bg-primary/10 ring-1 ring-primary/40" : focus ? "opacity-50" : ""}`}>
          <span className="text-left text-muted-foreground font-mono">{row.rank === null ? "—" : `#${row.rank}`}</span>
          <span className="text-left font-semibold">{row.asset}</span>
          <ZeroBar value={row.strength} />
          <span className="font-mono text-right transition-colors" style={{ color: scoreColor(row.strength) }}>{signed(row.strength)}</span>
        </button>
      </Hint>
    </li>)}</ul>
  </div>;
}

/** All periods: one row per currency, D/W/M side by side, ordered by the day rank. */
function CurrencyMatrix({ data, focus, onPick }: { data: StrengthPayload; focus: Asset | null; onPick: (asset: Asset) => void }) {
  const { t } = useI18n();
  const hint = useCurrencyHint();
  const day = data.periods.D?.currencies ?? [];
  const order = [...day].sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99));
  const value = (period: StrengthPeriod, asset: string) => data.periods[period]?.currencies.find(row => row.asset === asset) ?? null;
  return <div>
    <h3 className="text-xs uppercase tracking-wider text-muted-foreground mb-2">{t("Currencies")}</h3>
    <div className="grid grid-cols-[2.75rem_repeat(3,minmax(0,1fr))] gap-x-2 px-1.5 pb-1 text-[11px] text-muted-foreground">
      <span>{t("Asset")}</span>{STRENGTH_PERIODS.map(period => <span key={period} className="text-right">{t(PERIOD_NAME[period])}</span>)}
    </div>
    <ul className="space-y-0.5">{order.map(row => <li key={row.asset}>
      <Hint label={hint(row.asset, row.strength, row.rank)} side="right">
        <button type="button" onClick={() => onPick(row.asset)} aria-pressed={focus === row.asset}
          className={`grid w-full grid-cols-[2.75rem_repeat(3,minmax(0,1fr))] items-center gap-x-2 rounded-md px-1.5 py-1 text-xs transition-colors hover:bg-secondary/40 ${focus === row.asset ? "bg-primary/10 ring-1 ring-primary/40" : focus ? "opacity-50" : ""}`}>
          <span className="text-left font-semibold">{row.asset}</span>
          {STRENGTH_PERIODS.map(period => { const cell = value(period, row.asset); return <span key={period} className="text-right font-mono" style={{ color: scoreColor(cell?.strength ?? null) }}>{signed(cell?.strength ?? null)}<span className="ml-1 text-muted-foreground">{cell?.rank ? `#${cell.rank}` : ""}</span></span>; })}
        </button>
      </Hint>
    </li>)}</ul>
  </div>;
}

/** Compact rows in a scroll box of fixed height; a row opens its D/W/M details in place. */
function PairList({ data, view, focus, onClearFocus }: { data: StrengthPayload; view: View; focus: Asset | null; onClearFocus: () => void }) {
  const { t } = useI18n();
  const phone = useMediaQuery(PHONE_QUERY);
  const [market, setMarket] = useState<Market>("all");
  const [open, setOpen] = useState<string | null>(null);
  const pairs = useMemo(() => {
    if (view !== "all") return data.periods[view]?.pairs ?? [];
    const day = data.periods.D?.pairs ?? [];
    const agree = (symbol: string) => { const sync = data.sync?.[symbol]; return sync?.direction ? sync.agree : 0; };
    return [...day].sort((a, b) => agree(b.symbol) - agree(a.symbol) || Math.abs(b.score ?? 0) - Math.abs(a.score ?? 0));
  }, [data, view]);
  const count = (which: Market) => pairs.filter(pair => which === "all" || marketOf(pair) === which).length;
  const shown = pairs.filter(pair => (market === "all" || marketOf(pair) === market) && (!focus || pair.base === focus || pair.quote === focus));
  const quotes = useMemo(() => new Map(data.quotes.map(quote => [quote.symbol, quote])), [data.quotes]);
  const markets: { value: Market; label: string; disabled?: boolean }[] = [
    { value: "all", label: `${t("All")} ${count("all")}` },
    { value: "fx", label: `${t("FX")} ${count("fx")}` },
    { value: "metals", label: `${t("Metals")} ${count("metals")}` },
    { value: "indices", label: t("Indices · soon"), disabled: true },
  ];
  // Phone: symbol | price | score (| D W M) | sync. Wider screens add the bar and the level word.
  const cols = view === "all"
    ? phone ? "grid-cols-[4.25rem_repeat(3,minmax(0,1fr))_2.75rem]" : "grid-cols-[4.75rem_5.25rem_repeat(3,minmax(0,1fr))_3.25rem]"
    : phone ? "grid-cols-[4.25rem_4.5rem_minmax(0,1fr)_2.75rem]" : "grid-cols-[4.75rem_5.25rem_minmax(0,1fr)_2.75rem_8rem_3.25rem]";

  return <div className="min-w-0">
    <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
      <h3 className="text-xs uppercase tracking-wider text-muted-foreground">{view === "all" ? t("Pairs by D/W/M agreement") : t("Pairs by strength")}</h3>
      <Segmented aria-label={t("Market")} value={market} onChange={setMarket} options={markets} size="xs" tone="panel" />
    </div>
    {focus && <div className="mb-2 flex items-center gap-2 text-xs text-muted-foreground">
      <span>{t("Pairs with {asset}", { asset: focus })}</span>
      <Button variant="ghost" size="sm" onClick={onClearFocus} aria-label={t("Show all pairs")}><X className="w-3.5 h-3.5" />{t("Clear")}</Button>
    </div>}
    <div className="rounded-xl border border-border overflow-hidden">
      <div className={`grid ${cols} items-center gap-2 border-b border-border bg-secondary/30 px-2.5 py-1.5 text-[11px] text-muted-foreground`}>
        <span>{t("Pair")}</span>
        {!(phone && view === "all") && <HeaderHint label={t("Mid price, (bid + ask) ÷ 2, from the server MT5 feed.")} text={t("Price")} />}
        {view === "all"
          ? STRENGTH_PERIODS.map(period => <span key={period} className="text-right">{period}</span>)
          : <><HeaderHint label={t("Pair score: base strength minus quote strength, divided by its usual gap by this point. 1.0 = usual, 2.0 = twice it; + is long, − is short.")} text={t("Score")} className={phone ? "text-right" : "col-span-2"} />
            {!phone && <span>{t("Level")}</span>}</>}
        <HeaderHint label={t("How many of D/W/M point the same way with at least a weak bias")} text={t("D/W/M")} className="text-right" />
      </div>
      <ul className="max-h-[22rem] overflow-y-auto overscroll-contain divide-y divide-border/60">
        {shown.length === 0 && <li className="px-3 py-4 text-xs text-muted-foreground">{t("No pairs match the filter.")}</li>}
        {shown.map(pair => <PairRow key={pair.symbol} pair={pair} data={data} view={view} phone={phone} cols={cols} quote={quotes.get(pair.symbol)}
          open={open === pair.symbol} onToggle={() => setOpen(current => current === pair.symbol ? null : pair.symbol)} />)}
      </ul>
    </div>
  </div>;
}

function HeaderHint({ label, text, className = "" }: { label: string; text: string; className?: string }) {
  return <Hint label={label}><span tabIndex={0} className={`cursor-help underline decoration-dotted underline-offset-2 ${className}`}>{text}</span></Hint>;
}

function PairRow({ pair, data, view, phone, cols, quote, open, onToggle }: { pair: PairStrength; data: StrengthPayload; view: View; phone: boolean; cols: string; quote: FeedQuote | undefined; open: boolean; onToggle: () => void }) {
  const { t } = useI18n();
  const score = (period: StrengthPeriod) => data.periods[period]?.pairs.find(row => row.symbol === pair.symbol)?.score ?? null;
  const priceCell = <span className="font-mono text-left transition-colors" style={{ color: quote && !quote.stale ? undefined : MUTED }}>{midPrice(quote)}</span>;
  return <li>
    <button type="button" onClick={onToggle} aria-expanded={open}
      className={`grid w-full ${cols} items-center gap-2 px-2.5 py-1.5 text-xs transition-colors hover:bg-secondary/40 ${open ? "bg-secondary/30" : ""}`}>
      <span className="flex items-center gap-1 font-semibold text-left">
        <ChevronDown className={`w-3 h-3 shrink-0 text-muted-foreground transition-transform duration-200 ${open ? "rotate-180" : ""}`} aria-hidden />{pair.symbol}
      </span>
      {view === "all" ? <>
        {!phone && priceCell}
        {STRENGTH_PERIODS.map(period => <span key={period} className="text-right font-mono" style={{ color: scoreColor(score(period)) }}>{signed(score(period))}</span>)}
      </> : <>
        {priceCell}
        {!phone && <ZeroBar value={pair.score} className="h-1.5" />}
        <span className="text-right font-mono" style={{ color: scoreColor(pair.score) }}>{signed(pair.score)}</span>
        {!phone && <span className="truncate text-left" style={{ color: scoreColor(pair.score) }}>{t(levelText(pair.score))}</span>}
      </>}
      <span className="text-right"><SyncBadge sync={data.sync?.[pair.symbol] ?? null} /></span>
    </button>
    <div className={`grid transition-[grid-template-rows] duration-300 ease-out motion-reduce:transition-none ${open ? "grid-rows-[1fr]" : "grid-rows-[0fr]"}`} inert={!open}>
      <div className="overflow-hidden">{open && <PairDetail pair={pair} data={data} quote={quote} />}</div>
    </div>
  </li>;
}

function SyncBadge({ sync }: { sync: StrengthSync | null }) {
  const { t } = useI18n();
  if (!sync) return <span className="text-muted-foreground">—</span>;
  const arrow = sync.direction === "long" ? "▲" : sync.direction === "short" ? "▼" : "";
  const color = sync.direction === "long" ? POS : sync.direction === "short" ? NEG : MUTED;
  return <span className="rounded-md border border-border px-1 py-0.5 text-[11px] font-mono whitespace-nowrap" style={{ color }}>{t("{agree}/{of}", { agree: sync.direction ? sync.agree : 0, of: sync.of })}{arrow}</span>;
}

/** D/W/M side by side for one pair: score, level, percentile, ranks and activity. */
function PairDetail({ pair, data, quote }: { pair: PairStrength; data: StrengthPayload; quote: FeedQuote | undefined }) {
  const { t, intl } = useI18n();
  const { timezone } = useTimezone();
  return <div className="space-y-2 border-t border-border/60 bg-secondary/15 px-2.5 py-2.5">
    <div className="grid grid-cols-3 gap-1.5">{STRENGTH_PERIODS.map(period => {
      const result = data.periods[period] ?? null;
      const row = result?.pairs.find(item => item.symbol === pair.symbol) ?? null;
      const rank = (asset: Asset) => result?.currencies.find(item => item.asset === asset)?.rank ?? null;
      const quiet = row?.activity != null && row.activity < QUIET_ACTIVITY;
      return <div key={period} className="min-w-0 rounded-lg border border-border/60 bg-background/40 p-2 space-y-1">
        <div className="flex items-baseline justify-between gap-1">
          <span className="text-[10px] uppercase text-muted-foreground">{t(PERIOD_NAME[period])}</span>
          <span className="font-mono text-sm" style={{ color: scoreColor(row?.score ?? null) }}>{signed(row?.score ?? null)}</span>
        </div>
        <ZeroBar value={row?.score ?? null} className="h-1" />
        <div className="text-[11px] truncate" style={{ color: scoreColor(row?.score ?? null) }}>{t(levelText(row?.score ?? null))}</div>
        <div className="text-[10px] text-muted-foreground leading-snug">{row?.percentile == null ? "—" : t(STRONGER_THAN[period], { pct: Math.round(row.percentile) })}</div>
        <div className="text-[10px] text-muted-foreground font-mono">{[pair.base, pair.quote].map(asset => `${asset} ${rank(asset) === null ? "—" : `#${rank(asset)}`}`).join(" · ")}</div>
        <div className="text-[10px]" style={{ color: quiet ? NEG : MUTED }}>{row?.activity == null ? t("Activity —") : quiet ? t("Quiet: {value}× normal", { value: row.activity.toFixed(1) }) : t("Activity {value}× normal", { value: row.activity.toFixed(1) })}</div>
      </div>;
    })}</div>
    <p className="text-[10px] text-muted-foreground font-mono">{quote
      ? t("Bid {bid} · Ask {ask} · {time}", { bid: quote.bid.toFixed(digits(quote.symbol)), ask: quote.ask.toFixed(digits(quote.symbol)), time: formatDateTimeOrDash(new Date(quote.time).toISOString(), timezone, intl) })
      : t("No quote from the feed yet.")}</p>
  </div>;
}
