"use client";

import { Segmented } from "@/components/ui/segmented";
import { Button } from "@/components/ui/primitives";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { useMemo, useState } from "react";
import { useTrades, type JournalTrade } from "@/hooks/use-trades";
import { tradeNewsKey, useTradeNews } from "@/hooks/use-trade-news";
import { PHONE_QUERY, useMediaQuery } from "@/hooks/use-media-query";
import { useI18n } from "@/components/providers/i18n-provider";
import { useTimezone } from "@/components/providers/timezone-provider";
import { WidgetPanel } from "./widget-panel";
import { RELATION_LABEL, edgeOffsetLabel } from "@/components/journal/trade-news";
import { fmt } from "@/lib/journal/utils-trade";
import { msg } from "@/lib/i18n/core";
import { MIN_SAMPLE } from "@/lib/journal/performance-breakdown";
import { NEWS_RELATIONS, edgeNewsLinks, newsImpactReport, splitByEdgeNews, type EdgeNewsLink, type NewsBucket, type NewsStats, type TradeNewsSummary } from "@/lib/news/news-trades";
import { newsPriceStats, type NewsPriceStats } from "@/lib/news/news-price";

const GREEN = "var(--color-green)", RED = "var(--color-red)";
type Mode = "stats" | "trades";
const MODES: Mode[] = ["stats", "trades"];
const MODE_LABEL: Record<Mode, string> = { stats: msg("Statistics"), trades: msg("Trades") };
type View = "event" | "currency" | "relation";
const VIEWS: View[] = ["event", "currency", "relation"];
const VIEW_LABEL: Record<View, string> = { event: msg("Event"), currency: msg("Currency"), relation: msg("Relation") };
const BUCKETS: NewsBucket[] = ["near_high", "around_high", "clear"];
const BUCKET_LABEL: Record<NewsBucket, string> = { near_high: msg("Near red news"), around_high: msg("Red news within 2 h"), clear: msg("No red news") };
const BUCKET_HINT: Record<NewsBucket, string> = {
  near_high: msg("Open at a high-impact release, or opened / closed within 30 min of it"),
  around_high: msg("A high-impact release within 2 hours, but not closer"),
  clear: msg("No high-impact release of the trade's currencies within 2 hours"),
};
/** Trades shown before "Show more", and how many each press adds. */
const PAGE = 10, PHONE_PAGE = 5;
/** focusTradeIds stays a short address: the "open all" link is offered up to this many trades. */
const MAX_FOCUS = 100;
const tone = (value: number | null | undefined) => (value === null || value === undefined || value === 0 ? undefined : { color: value > 0 ? GREEN : RED });
const signedR = (value: number | null | undefined) => (value === null || value === undefined ? "—" : `${value > 0 ? "+" : ""}${value.toFixed(2)}R`);
const num = (value: number | string | null | undefined) => (value === null || value === undefined || value === "" || !Number.isFinite(Number(value)) ? null : Number(value));
const journalHref = (ids: string[]) => `/journal?focusTradeIds=${encodeURIComponent(ids.join(","))}`;

type Row = { key: string; label: string; hint?: string; stats: NewsStats };
type NewsTrade = { trade: JournalTrade; open: number; close: number; news: EdgeNewsLink[] };

/**
 * "News ↔ trades" (ADR 0014, ADR 0033 §6). Statistics: results near red news vs without, then by event,
 * currency or relation; n is always visible. Trades: closed trades with a red release within 1 h of
 * entry or exit, each with the release and a link to the trade in the journal.
 */
export function NewsImpactWidget() {
  const { trades, visibleTrades } = useTrades();
  const { t } = useI18n();
  const key = useMemo(() => tradeNewsKey(trades), [trades]);
  const { byTrade, loading, error } = useTradeNews(key);
  const [mode, setMode] = useState<Mode>("stats");

  const report = useMemo(() => {
    if (!byTrade) return null;
    const summaries = visibleTrades.map(trade => byTrade.get(trade.id)).filter((s): s is TradeNewsSummary => !!s);
    return newsImpactReport(visibleTrades, summaries);
  }, [byTrade, visibleTrades]);
  const price = useMemo<NewsPriceStats | null>(() => byTrade ? newsPriceStats(visibleTrades.flatMap(trade => byTrade.get(trade.id)?.price ?? [])) : null, [byTrade, visibleTrades]);

  return <WidgetPanel title={t("News ↔ trades")} scroll
    sub={mode === "stats" ? t("Closed trades · high-impact releases · fewer than {count} trades are dimmed", { count: MIN_SAMPLE }) : t("Closed trades · red news = a high-impact release within 1 hour of entry or exit")}
    aside={report && <Segmented aria-label={t("News ↔ trades view")} size="xs" value={mode} onChange={setMode} options={MODES.map(item => ({ value: item, label: t(MODE_LABEL[item]) }))} />}>
    {loading && !report ? <p role="status" className="text-sm text-muted-foreground">{t("Loading…")}</p>
      : error ? <p className="text-sm text-muted-foreground">{t("Could not load the economic calendar.")}</p>
      : !report || !byTrade ? <p className="text-sm text-muted-foreground">{t("No calendar data for the period of your trades.")}</p>
      : mode === "stats" ? <NewsStatsView report={report} price={price} />
      : <NewsTradesView trades={visibleTrades} byTrade={byTrade} />}
  </WidgetPanel>;
}

function NewsStatsView({ report, price }: { report: ReturnType<typeof newsImpactReport>; price: NewsPriceStats | null }) {
  const { t } = useI18n();
  const [view, setView] = useState<View>("event");
  const bucketRows: Row[] = BUCKETS.map(bucket => ({ key: bucket, label: t(BUCKET_LABEL[bucket]), hint: t(BUCKET_HINT[bucket]), stats: report.buckets[bucket] }));
  const detailRows: Row[] = view === "relation"
    ? NEWS_RELATIONS.map(relation => ({ key: relation, label: t(RELATION_LABEL[relation]), stats: report.byRelation[relation] })).filter(row => row.stats.trades > 0)
    : (view === "event" ? report.byEvent : report.byCurrency).map(group => ({ key: group.key, label: view === "event" ? `${group.currency} · ${group.label}` : group.label, stats: group }));

  const table = (rows: Row[], first: string) => <table className="w-full table-fixed text-xs tabular-nums">
    <thead className="sticky top-0 z-10 bg-card"><tr className="border-b border-border text-left text-muted-foreground">
      <th scope="col" className="w-[44%] py-2 pr-2 font-medium sm:w-[38%]">{first}</th>
      <th scope="col" className="px-2 py-2 text-right font-medium whitespace-nowrap">{t("Trades")}</th>
      <th scope="col" className="px-2 py-2 text-right font-medium">{t("Win %")}</th>
      <th scope="col" className="hidden px-2 py-2 text-right font-medium sm:table-cell">{t("Avg net")}</th>
      <th scope="col" className="hidden px-2 py-2 text-right font-medium sm:table-cell">{t("Avg R")}</th>
      <th scope="col" className="py-2 pl-2 text-right font-medium">{t("Net P&L")}</th>
    </tr></thead>
    <tbody>{rows.map(row => { const small = row.stats.trades < MIN_SAMPLE; return <tr key={row.key} className={`border-b border-border/50 ${small ? "opacity-55" : ""}`} title={small ? t("Small sample") : row.hint}>
      <th scope="row" className="py-2 pr-2 text-left font-normal leading-snug text-foreground sm:truncate">{row.label}</th>
      <td className="px-2 py-2 text-right" title={row.stats.rCount < row.stats.trades ? t("{count} with a known R", { count: row.stats.rCount }) : undefined}>{row.stats.trades}{row.stats.rCount < row.stats.trades && <span className="text-muted-foreground">*</span>}</td>
      <td className="px-2 py-2 text-right">{row.stats.winRate === null ? "—" : `${Math.round(row.stats.winRate)}%`}</td>
      <td className="hidden px-2 py-2 text-right sm:table-cell" style={tone(row.stats.avgNet)}>{row.stats.avgNet === null ? "—" : fmt.usd(row.stats.avgNet)}</td>
      <td className="hidden px-2 py-2 text-right sm:table-cell" style={tone(row.stats.avgR)}>{signedR(row.stats.avgR)}</td>
      <td className="py-2 pl-2 text-right" style={tone(row.stats.totalNet)}>{fmt.usd(row.stats.totalNet)}</td>
    </tr>; })}</tbody>
  </table>;

  return <div className="space-y-5">
    {table(bucketRows, t("Trades by news"))}
    {price && <PriceAtRelease stats={price} />}
    <div>
      <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
        <p className="m-0 text-[11px] text-muted-foreground">{t("Near red news only; a trade near two releases counts in both rows.")}</p>
        <Segmented aria-label={t("Group by")} size="xs" tone="panel" value={view} onChange={setView} options={VIEWS.map(item => ({ value: item, label: t(VIEW_LABEL[item]) }))} />
      </div>
      {detailRows.length === 0 ? <p className="text-xs text-muted-foreground">{t("No trades near red news in this selection.")}</p> : table(detailRows, t(VIEW_LABEL[view]))}
    </div>
  </div>;
}

function NewsTradesView({ trades, byTrade }: { trades: JournalTrade[]; byTrade: ReadonlyMap<string, TradeNewsSummary> }) {
  const { t, tn, intl } = useI18n();
  const { timezone } = useTimezone();
  const phone = useMediaQuery(PHONE_QUERY);
  const page = phone ? PHONE_PAGE : PAGE;
  const [shown, setShown] = useState<number | null>(null);
  const limit = shown ?? page;

  const split = useMemo(() => splitByEdgeNews(trades, byTrade), [trades, byTrade]);
  const rows = useMemo<NewsTrade[]>(() => trades.flatMap(trade => {
    const open = Date.parse(trade.opened_at), close = trade.closed_at ? Date.parse(trade.closed_at) : NaN;
    const summary = byTrade.get(trade.id);
    if (!summary || !Number.isFinite(open) || !Number.isFinite(close)) return [];
    const news = edgeNewsLinks(summary.links);
    return news.length ? [{ trade, open, close, news }] : [];
  }).sort((a, b) => b.close - a.close), [trades, byTrade]);

  const f = useMemo(() => ({
    time: new Intl.DateTimeFormat(intl, { timeZone: timezone, hour: "2-digit", minute: "2-digit", hour12: false }),
    dayTime: new Intl.DateTimeFormat(intl, { timeZone: timezone, day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }),
    day: new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }),
  }), [intl, timezone]);

  const tile = (label: string, stats: NewsStats, accent: boolean) => {
    const small = stats.trades < MIN_SAMPLE;
    return <div className={`min-w-0 rounded-xl border p-2.5 ${accent ? "border-red/25 bg-red/5" : "border-border bg-secondary/20"} ${small ? "opacity-60" : ""}`} title={small ? t("Small sample") : undefined}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-2 text-xs"><span className="font-semibold">{label}</span><span className="text-[11px] text-muted-foreground">{tn(stats.trades, "{count} trade", "{count} trades")}</span></div>
      <dl className="m-0 mt-2 grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs tabular-nums sm:grid-cols-4">
        <div><dt className="text-[11px] text-muted-foreground">{t("Win %")}</dt><dd className="m-0 font-semibold">{stats.winRate === null ? "—" : `${Math.round(stats.winRate)}%`}</dd></div>
        <div><dt className="text-[11px] text-muted-foreground">{t("Net P&L")}</dt><dd className="m-0 font-semibold" style={tone(stats.totalNet)}>{fmt.usd(stats.totalNet)}</dd></div>
        <div><dt className="text-[11px] text-muted-foreground">{t("Avg net")}</dt><dd className="m-0 font-semibold" style={tone(stats.avgNet)}>{stats.avgNet === null ? "—" : fmt.usd(stats.avgNet)}</dd></div>
        <div><dt className="text-[11px] text-muted-foreground">{t("Avg R")}</dt><dd className="m-0 font-semibold" style={tone(stats.avgR)}>{signedR(stats.avgR)}</dd></div>
      </dl>
    </div>;
  };

  const values = (link: EdgeNewsLink) => (link.actual || link.forecast ? t("Actual {actual} · Forecast {forecast}", { actual: link.actual || "—", forecast: link.forecast || "—" }) : null);
  const visible = rows.slice(0, limit);
  const left = rows.length - visible.length;

  return <div className="space-y-3">
    {phone ? <table className="w-full table-fixed text-xs tabular-nums">
      <thead><tr className="border-b border-border text-left text-muted-foreground">
        <th scope="col" className="w-[38%] py-1.5 pr-2 font-medium">{t("Red news within 1 h")}</th>
        <th scope="col" className="px-1 py-1.5 text-right font-medium">{t("Trades")}</th>
        <th scope="col" className="px-1 py-1.5 text-right font-medium">{t("Win %")}</th>
        <th scope="col" className="py-1.5 pl-1 text-right font-medium">{t("Net P&L")}</th>
      </tr></thead>
      <tbody>{([[t("With news"), split.withNews, true], [t("Without news"), split.withoutNews, false]] as const).map(([label, stats, accent]) => <tr key={label} className={`border-b border-border/50 ${stats.trades < MIN_SAMPLE ? "opacity-55" : ""}`}>
        <th scope="row" className={`py-1.5 pr-2 text-left font-medium ${accent ? "text-red" : ""}`}>{label}</th>
        <td className="px-1 py-1.5 text-right">{stats.trades}</td>
        <td className="px-1 py-1.5 text-right">{stats.winRate === null ? "—" : `${Math.round(stats.winRate)}%`}</td>
        <td className="py-1.5 pl-1 text-right whitespace-nowrap" style={tone(stats.totalNet)}>{fmt.usd(stats.totalNet)}</td>
      </tr>)}</tbody>
    </table>
      : <div className="grid gap-2 sm:grid-cols-2">{tile(t("With red news within 1 h"), split.withNews, true)}{tile(t("No red news within 1 h"), split.withoutNews, false)}</div>}
    {split.unchecked > 0 && <p className="m-0 text-[11px] text-muted-foreground">{t("Not checked against the calendar: {count}", { count: split.unchecked })}</p>}

    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 border-t border-border/60 pt-3">
      <h4 className="m-0 text-xs font-semibold">{tn(rows.length, "{count} trade with red news", "{count} trades with red news")}</h4>
      {rows.length > 1 && rows.length <= MAX_FOCUS && <Link href={journalHref(rows.map(row => row.trade.id))} className="text-[11px] text-primary hover:underline">{t("Open all in journal")}</Link>}
    </div>
    {rows.length === 0 ? <p className="m-0 text-xs text-muted-foreground">{t("No trades near red news in this selection.")}</p>
      : <ul className="m-0 list-none space-y-1.5 p-0">{visible.map(row => {
        const net = num(row.trade.net_pnl), r = num(row.trade.result_r);
        const sameDay = f.day.format(row.close) === f.day.format(row.open);
        return <li key={row.trade.id}>
          <Link href={journalHref([row.trade.id])} title={t("Open in journal")}
            className="group block rounded-lg border border-border/60 border-l-2 border-l-red/60 bg-secondary/10 px-3 py-2 hover:bg-secondary/35 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-baseline gap-x-2 text-sm">
                  <span className="font-medium">{row.trade.symbol}</span>
                  <span className="text-xs" style={{ color: row.trade.direction === "Short" ? RED : GREEN }}>{row.trade.direction}</span>
                  <span className="font-mono text-[11px] text-muted-foreground">{f.dayTime.format(row.open)} → {sameDay ? f.time.format(row.close) : f.dayTime.format(row.close)}</span>
                </div>
              </div>
              <div className="flex shrink-0 items-start gap-1.5 text-right tabular-nums">
                <div><div className="text-sm font-semibold" style={tone(net)}>{net === null ? "—" : fmt.usd(net)}</div><div className="text-[11px]" style={tone(r)}>{signedR(r)}</div></div>
                <ArrowUpRight aria-hidden="true" className="mt-0.5 h-3.5 w-3.5 text-muted-foreground opacity-40 transition group-hover:text-primary group-hover:opacity-100" />
              </div>
            </div>
            <ul className="m-0 mt-1 list-none space-y-0.5 p-0">{row.news.map(link => <li key={link.eventId} className="text-xs leading-snug">
              <span className="font-medium text-red">{link.currency}</span> {link.title}
              <span className="text-muted-foreground"> · {f.time.format(Date.parse(link.eventTime))} · {edgeOffsetLabel(link.edge, link.edgeMinutes, t)}{values(link) && <> · {values(link)}</>}</span>
            </li>)}</ul>
          </Link>
        </li>;
      })}</ul>}
    {left > 0 && <Button variant="secondary" size="sm" className="w-full" onClick={() => setShown(limit + page)}>{t("Show {count} more", { count: Math.min(left, page) })}</Button>}
  </div>;
}

/** Positions open at a red release: did the release move them for or against (ADR 0032)? */
function PriceAtRelease({ stats }: { stats: NewsPriceStats }) {
  const { t } = useI18n();
  if (!stats.trades) return <p className="text-xs text-muted-foreground">{t("Price around releases: no candles for these trades yet.")}</p>;
  const cell = (label: string, value: string, color?: string) => <div className="min-w-0 rounded-lg border border-border/60 px-2 py-1.5">
    <div className="truncate text-[11px] text-muted-foreground">{label}</div>
    <div className="text-sm font-semibold tabular-nums" style={color ? { color } : undefined}>{value}</div>
  </div>;
  return <div title={stats.trades < MIN_SAMPLE ? t("Small sample") : undefined} className={stats.trades < MIN_SAMPLE ? "opacity-70" : undefined}>
    <p className="mb-1 text-[11px] text-muted-foreground">{t("Open at a red release · {count} positions · move after the release, in R", { count: stats.trades })}</p>
    <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
      {cell(t("Helped"), String(stats.helped), GREEN)}
      {cell(t("Hurt"), String(stats.hurt), RED)}
      {cell(t("Neutral"), String(stats.neutral))}
      {cell(t("Avg after"), signedR(stats.avgAfterR), tone(stats.avgAfterR)?.color)}
      {cell("MFE", signedR(stats.avgMfeR), GREEN)}
      {cell("MAE", signedR(stats.avgMaeR), RED)}
    </div>
  </div>;
}
