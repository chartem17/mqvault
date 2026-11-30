"use client";

import { useMemo } from "react";
import type { JournalTrade } from "@/hooks/use-trades";
import { useI18n } from "@/components/providers/i18n-provider";
import { propProgress, type PropRules } from "@/lib/accounts/prop-progress";
import { fmt } from "@/lib/journal/utils-trade";
import { intlInstant, shortZoneName } from "@/lib/time/timezone";

const GREEN = "var(--color-green)";
const RED = "var(--color-red)";
const GOLD = "var(--color-gold, #d4a017)";

function Bar({ label, pct, color }: { label: string; pct: number; color: string }) {
  const width = Math.max(0, Math.min(100, pct));
  return <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(width)} className="mt-2 h-2 overflow-hidden rounded-full bg-secondary"><div className="h-full" style={{ width: `${width}%`, background: color }} /></div>;
}

/** Usage colour of a loss limit: calm under half, warning from half, red from 80 %. */
const usageColor = (pct: number) => pct >= 80 ? RED : pct >= 50 ? GOLD : GREEN;

/**
 * Prop account progress against the owner's own rules, from closed journal trades (ADR 0024).
 * Shows facts — distance to the target and to each limit, the worst point reached — without a pass/fail verdict.
 */
/** `zone` = the account's broker time zone: the firm's day and the trading days follow the server clock. */
export function PropProgressPanel({ rules, trades, currency, zone }: { rules: PropRules; trades: JournalTrade[]; currency: string; zone: string }) {
  const { t, tn, intl } = useI18n();
  const timezone = zone;
  const p = useMemo(() => propProgress(rules, trades, timezone), [rules, trades, timezone]);
  const money = (value: number) => `${fmt.money(value, 2)} ${currency}`;
  const signed = (value: number) => `${value > 0 ? "+" : ""}${fmt.money(value, 2)} ${currency}`;
  // Intl cannot name a broker clock like FX/NewYork+7: intlInstant shifts the instant and formats it as UTC.
  const date = (iso: string | null) => { if (!iso) return "—"; const at = intlInstant(new Date(iso), timezone); return at.date.toLocaleDateString(intl, { timeZone: at.timeZone, day: "numeric", month: "short", year: "numeric" }); };

  if (p.missingPnl > 0) return <p className="text-xs text-gold">{tn(p.missingPnl, "{count} closed trade has no P&L; progress is unavailable.", "{count} closed trades have no P&L; progress is unavailable.")}</p>;
  if (p.balance === null) return <p className="text-xs text-muted-foreground">{t("Set the starting balance to see progress against the rules.")}</p>;

  return <div data-tour="prop-progress" className="space-y-3">
    <div className="grid gap-3 md:grid-cols-2">
      {p.target && <div className="rounded-xl border border-border p-3">
        <p className="text-xs text-muted-foreground">{t("Profit target")}</p>
        <p className="mt-1 text-sm text-foreground">{p.target.reached ? t("Reached: {net} of {target}", { net: signed(p.closedNet ?? 0), target: money(p.target.amount) }) : t("{net} of {target} · {left} to go", { net: signed(p.closedNet ?? 0), target: money(p.target.amount), left: money(p.target.remaining) })}</p>
        <Bar label={t("Profit target")} pct={p.target.progressPct} color={GREEN} />
      </div>}

      {p.maxLoss && <div className="rounded-xl border border-border p-3" style={p.maxLoss.breachedAt ? { borderColor: RED } : undefined}>
        <p className="text-xs text-muted-foreground">{t("Max loss (static)")}</p>
        <p className="mt-1 text-sm text-foreground">{t("Room: {room} · fails at {floor}", { room: money(p.maxLoss.room), floor: money(p.maxLoss.floor) })}</p>
        <Bar label={t("Max loss used")} pct={p.maxLoss.usedPct} color={usageColor(p.maxLoss.usedPct)} />
        <p className="mt-2 text-xs text-muted-foreground">{t("Lowest balance: {balance} ({date}) · {pct} of the limit", { balance: money(p.maxLoss.lowestBalance), date: date(p.maxLoss.lowestAt), pct: fmt.pct(p.maxLoss.worstUsedPct) })}</p>
        {p.maxLoss.breachedAt && <p role="status" className="mt-1 text-xs" style={{ color: RED }}>{t("The balance reached the max-loss level on {date}.", { date: date(p.maxLoss.breachedAt) })}</p>}
      </div>}

      {p.daily && <div className="rounded-xl border border-border p-3" style={p.daily.today.room <= 0 ? { borderColor: RED } : undefined}>
        <p className="text-xs text-muted-foreground">{t("Daily loss limit")}</p>
        <p className="mt-1 text-sm text-foreground">{t("Today: {net} · room {room} of {limit}", { net: signed(p.daily.today.net), room: money(p.daily.today.room), limit: money(p.daily.limit) })}</p>
        <p className="mt-1 text-xs text-muted-foreground">{t("Limit from the balance at the start of the day: {balance}", { balance: money(p.daily.today.startBalance) })}</p>
        <Bar label={t("Daily loss used")} pct={(p.daily.limit - p.daily.today.room) / p.daily.limit * 100} color={usageColor((p.daily.limit - p.daily.today.room) / p.daily.limit * 100)} />
        <p className="mt-2 text-xs text-muted-foreground">{p.daily.worstDay ? t("Worst day: {day}, {net}", { day: p.daily.worstDay.day, net: signed(p.daily.worstDay.net) }) : t("No losing day yet")}{p.daily.breachedDays.length > 0 && <span style={{ color: RED }}> · {tn(p.daily.breachedDays.length, "{count} day over the limit", "{count} days over the limit")}</span>}</p>
      </div>}

      {(p.tradingDays.required !== null || p.drawdown) && <div className="rounded-xl border border-border p-3">
        {p.tradingDays.required !== null && <><p className="text-xs text-muted-foreground">{t("Trading days")}</p><p className="mt-1 text-sm text-foreground">{t("{done} of {required}", { done: String(p.tradingDays.done), required: String(p.tradingDays.required) })}{p.tradingDays.remaining ? ` · ${t("{count} to go", { count: String(p.tradingDays.remaining) })}` : ""}</p></>}
        {p.drawdown && <><p className={`${p.tradingDays.required !== null ? "mt-3 " : ""}text-xs text-muted-foreground`}>{t("Drawdown from peak")}</p><p className="mt-1 text-sm text-foreground">{t("Max {amount} ({pct}) · now {current}", { amount: signed(p.drawdown.maxAmount), pct: fmt.pct(p.drawdown.maxPct ?? 0), current: signed(p.drawdown.currentAmount) })}</p></>}
      </div>}
    </div>
    <p className="text-xs text-muted-foreground">{t("From closed trades only: floating P&L of open positions is not included. Days follow the broker clock ({zone}); daily loss counts trades closed that day. No pass or fail verdict.", { zone: shortZoneName(zone) })}{p.openTrades > 0 ? ` ${tn(p.openTrades, "{count} position is open.", "{count} positions are open.")}` : ""}</p>
  </div>;
}
