"use client";
import { useI18n } from "@/components/providers/i18n-provider";

import { useMemo, useState } from "react";
import { ChevronDown, ChevronUp, TrendingDown } from "lucide-react";
import { useTrades, type JournalTrade } from "@/hooks/use-trades";
import { fmt } from "@/lib/journal/utils-trade";
import { outcomeCounts } from "@/lib/journal/trade-outcome";
import { dayKeyOrNull } from "@/lib/time/timezone";
import { useBreakevenR } from "@/hooks/use-breakeven-r";
import { useTimezone } from "@/components/providers/timezone-provider";
import { CARD_SURFACE as CARD, CARD_TITLE, EPISODE_TRIGGER, MetricTile } from "./overview-styles";

const RED = "var(--color-red)";
const GREEN = "var(--color-green)";


type DDTrade = JournalTrade;

type Point = {
  trade: DDTrade;
  pnl: number;
  peak: number;
  ddAmount: number;
  /** Null without a starting balance: a percentage of an unknown balance would be made up. */
  ddPct: number | null;
};

type Episode = {
  id: string;
  peakIndex: number;
  troughIndex: number;
  recoverIndex: number | null;
  peakDate: string;
  troughDate: string;
  recoverDate: string | null;
  ddAmount: number;
  ddPct: number | null;
  trades: DDTrade[];
};

/** Equity moves when a trade closes: episodes follow closing time, read as a day in the user's zone. */
function dayOf(trade: { closed_at?: string | null }, timezone: string) {
  return dayKeyOrNull(trade.closed_at ?? null, timezone) ?? "";
}

/** Closed trades in closing order; open trades have no realised result yet. */
function chronological<T extends { closed_at?: string | null }>(items: T[]) {
  return items.filter(item => item.closed_at).sort((a, b) => Date.parse(a.closed_at as string) - Date.parse(b.closed_at as string));
}

/** Depth used to rank episodes: % when a balance is known, money otherwise. */
const depth = (episode: Pick<Episode, "ddPct" | "ddAmount">) => episode.ddPct ?? episode.ddAmount;

function daysBetween(a: string, b: string) {
  const start = new Date(a).getTime();
  const end = new Date(b).getTime();
  if (Number.isNaN(start) || Number.isNaN(end)) return 0;
  return Math.max(0, Math.round((end - start) / 86400000));
}

function buildEpisodes(trades: DDTrade[], baseBalance: number, timezone: string) {
  const sorted = chronological(trades);
  const points: Point[] = [];
  let pnl = 0;
  let peak = 0;

  for (const trade of sorted) {
    pnl += trade.net_pnl ?? 0;
    peak = Math.max(peak, pnl);
    const ddAmount = pnl - peak;
    const denominator = baseBalance + peak;
    const ddPct = baseBalance > 0 && denominator > 0 ? (ddAmount / denominator) * 100 : null;
    points.push({ trade, pnl, peak, ddAmount, ddPct });
  }

  const episodes: Episode[] = [];
  let peakIndex: number | null = null;
  let troughIndex: number | null = null;

  for (let index = 0; index < points.length; index += 1) {
    const point = points[index];

    if (point.ddAmount < 0) {
      if (peakIndex === null) peakIndex = Math.max(0, index - 1);
      if (troughIndex === null || point.ddAmount < points[troughIndex].ddAmount) troughIndex = index;
      continue;
    }

    if (peakIndex !== null) {
      const trough = troughIndex ?? peakIndex;
      episodes.push({
        id: `${points[peakIndex].trade.id}-${points[index].trade.id}`,
        peakIndex,
        troughIndex: trough,
        recoverIndex: index,
        peakDate: dayOf(points[peakIndex].trade, timezone),
        troughDate: dayOf(points[trough].trade, timezone),
        recoverDate: dayOf(point.trade, timezone),
        ddAmount: points[trough].ddAmount,
        ddPct: points[trough].ddPct,
        trades: sorted.slice(peakIndex + 1, index + 1),
      });
      peakIndex = null;
      troughIndex = null;
    }
  }

  if (peakIndex !== null) {
    const trough = troughIndex ?? peakIndex;
    episodes.push({
      id: `${points[peakIndex].trade.id}-active`,
      peakIndex,
      troughIndex: trough,
      recoverIndex: null,
      peakDate: dayOf(points[peakIndex].trade, timezone),
      troughDate: dayOf(points[trough].trade, timezone),
      recoverDate: null,
      ddAmount: points[trough].ddAmount,
      ddPct: points[trough].ddPct,
      trades: sorted.slice(peakIndex + 1),
    });
  }

  return { points, episodes };
}

function mostFrequent(values: string[]) {
  const valid = values.filter(Boolean);
  if (!valid.length) return "—";
  const counts = valid.reduce<Record<string, number>>((map, value) => {
    map[value] = (map[value] ?? 0) + 1;
    return map;
  }, {});
  return Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0];
}

function EpisodeDetails({ episode, accountNames, breakevenR }: { episode: Episode; accountNames: Record<string, string>; breakevenR: number }) {
  const { t, tn } = useI18n();
  const trades = episode.trades;
  const { wins, losses } = outcomeCounts(trades, breakevenR);
  const totalPnl = trades.reduce((sum, trade) => sum + (trade.net_pnl ?? 0), 0);
  const averageRisk = trades.filter((trade) => (trade.risk_percent ?? 0) > 0).reduce((sum, trade, _, list) => sum + (trade.risk_percent ?? 0) / list.length, 0);
  const largestLoss = Math.min(0, ...trades.map((trade) => trade.net_pnl ?? 0));
  const involvedAccounts = [...new Set(trades.map((trade) => accountNames[trade.account_id] || t("Unknown account")))];
  const durationEnd = episode.recoverDate ?? episode.troughDate;

  return (
    <div className="grid gap-3 border-t border-border px-4 py-4 text-xs sm:grid-cols-2 xl:grid-cols-4">
      <div className="space-y-1">
        <div className="text-[10px] uppercase tracking-wide text-muted-foreground">{t("Timeline")}</div>
        <div className="text-foreground">{t("Peak → trough: {peak} → {trough}", { peak: episode.peakDate, trough: episode.troughDate })}</div>
        <div className="text-muted-foreground">{tn(daysBetween(episode.peakDate, durationEnd), "{count} day", "{count} days")} · {tn(trades.length, "{count} trade", "{count} trades")}</div>
      </div>

      <div className="space-y-1">
        <div className="text-[10px] uppercase tracking-wide text-muted-foreground">{t("Execution")}</div>
        <div className="text-foreground">{tn(wins, "{count} win", "{count} wins")} · {tn(losses, "{count} loss", "{count} losses")}</div>
        <div className="text-muted-foreground">{t("Largest loss:")} <span style={{ color: RED }}>{fmt.usd(largestLoss)}</span></div>
        <div className="text-muted-foreground">{t("Average risk: {risk}", { risk: averageRisk > 0 ? fmt.pct(averageRisk) : "—" })}</div>
      </div>

      <div className="space-y-1">
        <div className="text-[10px] uppercase tracking-wide text-muted-foreground">{t("Pattern")}</div>
        <div className="text-foreground">{t("Most frequent symbol: {symbol}", { symbol: mostFrequent(trades.map((trade) => trade.symbol || "")) })}</div>
        <div className="text-muted-foreground">{t("Main session: {session}", { session: t(mostFrequent(trades.map((trade) => trade.session || ""))) })}</div>
        <div className="text-muted-foreground">{t("Episode P&L:")} <span style={{ color: totalPnl < 0 ? RED : GREEN }}>{fmt.usd(totalPnl)}</span></div>
      </div>

      <div className="space-y-1">
        <div className="text-[10px] uppercase tracking-wide text-muted-foreground">{t("Context")}</div>
        <div className="text-foreground">{episode.recoverDate ? t("Recovered {date}", { date: episode.recoverDate }) : t("Recovery in progress")}</div>
        <div className="text-muted-foreground">{t("Accounts: {names}", { names: involvedAccounts.join(" · ") })}</div>
      </div>
    </div>
  );
}

export function DrawdownPanel() {
  const { visibleTrades, accounts, includedAccountIds, activeAccountId, activeAccount } = useTrades();
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const { t, tn } = useI18n();

  const baseBalance = useMemo(() => {
    if (activeAccountId !== "all" && activeAccount) return activeAccount.initialBalance || 0;
    return accounts
      .filter((account) => includedAccountIds.includes(account.id))
      .reduce((sum, account) => sum + (account.initialBalance || 0), 0);
  }, [activeAccountId, activeAccount, accounts, includedAccountIds]);

  const trades = visibleTrades as DDTrade[];
  const { timezone } = useTimezone();
  const breakevenR = useBreakevenR();
  const { points, episodes } = useMemo(() => buildEpisodes(trades, baseBalance, timezone), [trades, baseBalance, timezone]);
  const accountNames = useMemo(() => Object.fromEntries(accounts.map((account) => [account.id, account.name])), [accounts]);

  const worstEpisode = useMemo(
    () => episodes.reduce<Episode | null>((worst, episode) => (!worst || depth(episode) < depth(worst) ? episode : worst), null),
    [episodes],
  );

  const latestPoint = points[points.length - 1];
  const activeEpisode = latestPoint?.ddAmount < 0 ? episodes[episodes.length - 1] : null;
  const lastRecovered = [...episodes].reverse().find((episode) => episode.recoverIndex !== null) ?? null;
  const longestUnderwaterDays = episodes.reduce((max, episode) => {
    const end = episode.recoverDate ?? (latestPoint ? dayOf(latestPoint.trade, timezone) : undefined) ?? episode.troughDate;
    return Math.max(max, daysBetween(episode.peakDate, end));
  }, 0);

  const recoveryTrades = activeEpisode
    ? activeEpisode.trades.length
    : lastRecovered?.trades.length ?? 0;
  const recoveryDays = activeEpisode
    ? daysBetween(activeEpisode.peakDate, (latestPoint ? dayOf(latestPoint.trade, timezone) : undefined) ?? activeEpisode.troughDate)
    : lastRecovered
      ? daysBetween(lastRecovered.peakDate, lastRecovered.recoverDate ?? lastRecovered.troughDate)
      : 0;

  const displayedEpisodes = [...episodes].sort((a, b) => depth(a) - depth(b));

  if (!points.length) {
    return (
      <section className={`${CARD} h-full min-h-0 min-w-0 overflow-auto p-5`}>
        <div className={CARD_TITLE}>{t("Drawdown episodes")}</div>
        <p className="mt-2 text-sm text-muted-foreground">{t("Not enough trades to analyse drawdowns.")}</p>
      </section>
    );
  }

  return (
    <section className="flex h-full min-h-0 min-w-0 flex-col gap-3">
      <div className="grid shrink-0 grid-cols-2 gap-3 md:grid-cols-4">
        <MetricTile
          label={t("Max DD")}
          value={worstEpisode ? worstEpisode.ddPct === null ? fmt.usd(worstEpisode.ddAmount) : `${worstEpisode.ddPct.toFixed(2)}%` : "—"}
          sub={worstEpisode ? worstEpisode.ddPct === null ? t("Set a starting balance for %") : fmt.usd(worstEpisode.ddAmount) : t("No drawdown yet")}
          color={RED}
        />
        <MetricTile
          label={t("Current DD")}
          value={activeEpisode ? latestPoint.ddPct === null ? fmt.usd(latestPoint.ddAmount) : `${latestPoint.ddPct.toFixed(2)}%` : "0%"}
          sub={activeEpisode ? fmt.usd(latestPoint.ddAmount) : t("At equity high")}
          color={activeEpisode ? RED : GREEN}
        />
        <MetricTile
          label={t("Recovery")}
          value={activeEpisode || recoveryTrades ? tn(recoveryTrades, "{count} trade", "{count} trades") : "—"}
          sub={activeEpisode ? tn(recoveryDays, "{count} day underwater", "{count} days underwater") : recoveryDays ? tn(recoveryDays, "{count} day to recover", "{count} days to recover") : t("No completed cycles")}
          color={activeEpisode ? RED : GREEN}
        />
        <MetricTile
          label={t("Longest underwater")}
          value={tn(longestUnderwaterDays, "{count} day", "{count} days")}
          sub={tn(episodes.length, "{count} episode in period", "{count} episodes in period")}
        />
      </div>

      <div className={`${CARD} flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden`}>
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-border px-4 py-3">
          <div className="flex items-center gap-2">
            <TrendingDown className="h-4 w-4" style={{ color: RED }} />
            <div>
              <div className={CARD_TITLE}>{t("Drawdown episodes")}</div>
              <div className="text-[11px] text-muted-foreground">{t("Peak → trough → recovery across all included trades")}</div>
            </div>
          </div>
          <div className="text-xs text-muted-foreground">{t("{count} total", { count: episodes.length })}</div>
        </div>

        <div role="region" aria-label={t("Drawdown episodes list")} tabIndex={0} className="min-h-0 flex-1 overflow-auto overscroll-contain focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary" style={{ scrollbarGutter: "stable" }}>
        {displayedEpisodes.length === 0 ? (
          <div className="p-5 text-sm text-muted-foreground">{t("No drawdown episodes detected.")}</div>
        ) : (
          <div className="divide-y divide-border">
            {displayedEpisodes.map((episode, index) => {
              const recovered = episode.recoverIndex !== null;
              const durationEnd = episode.recoverDate ?? (latestPoint ? dayOf(latestPoint.trade, timezone) : undefined) ?? episode.troughDate;
              const durationDays = daysBetween(episode.peakDate, durationEnd);
              const isOpen = expandedId === episode.id;
              const normalizedDepth = Math.min(100, Math.abs(depth(episode)) / Math.max(Math.abs(worstEpisode ? depth(worstEpisode) : 1), 1e-9) * 100);

              return (
                <div key={episode.id}>
                  <button
                    type="button"
                    className={EPISODE_TRIGGER}
                    aria-expanded={isOpen}
                    onClick={() => setExpandedId((current) => current === episode.id ? null : episode.id)}
                  >
                    <div>
                      <div className={CARD_TITLE}>{index === 0 ? t("Worst episode") : t("Episode #{number}", { number: index + 1 })}</div>
                      <div className="mt-0.5 text-[11px] text-muted-foreground">{episode.peakDate} → {episode.troughDate}</div>
                    </div>

                    <div>
                      <div className="mb-1 flex justify-between gap-3 text-xs">
                        <span style={{ color: RED }}>{episode.ddPct === null ? fmt.usd(episode.ddAmount) : `${episode.ddPct.toFixed(2)}% · ${fmt.usd(episode.ddAmount)}`}</span>
                        <span className="text-muted-foreground">{tn(episode.trades.length, "{count} trade", "{count} trades")}</span>
                      </div>
                      <div className="h-1.5 overflow-hidden rounded-full bg-secondary/50">
                        <div className="h-full rounded-full" style={{ width: `${normalizedDepth}%`, backgroundColor: RED }} />
                      </div>
                    </div>

                    <div className="text-xs">
                      <div className="font-medium" style={{ color: recovered ? GREEN : RED }}>
                        {recovered ? t("Recovered") : t("In progress")}
                      </div>
                      <div className="mt-0.5 text-muted-foreground">
                        {tn(durationDays, "{count} day", "{count} days")} · {recovered ? tn(episode.trades.length, "{count} trade", "{count} trades") : t("still underwater")}
                      </div>
                    </div>

                    <div className="flex items-center gap-1 text-xs text-muted-foreground group-hover:text-foreground">
                      Details
                      {isOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                    </div>
                  </button>

                  {isOpen && <EpisodeDetails episode={episode} accountNames={accountNames} breakevenR={breakevenR} />}
                </div>
              );
            })}
          </div>
        )}

        </div>
        <div className="shrink-0 border-t border-border px-4 py-2 text-xs text-muted-foreground">{displayedEpisodes.length} episodes · deepest first</div>
      </div>
    </section>
  );
}
