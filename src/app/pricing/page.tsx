"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { ArrowLeft, Check, Crown, Gift } from "lucide-react";
import { Button, Input, Panel } from "@/components/ui/primitives";
import { useI18n } from "@/components/providers/i18n-provider";
import { useBilling } from "@/hooks/use-billing";
import { SiteFooter } from "@/components/layout/site-footer";
import type { PlanId } from "@/lib/billing/plans";
import { msg } from "@/lib/i18n/core";

const FEATURES: Record<PlanId, string[]> = {
  core: [msg("Trading journal with reviews, ideas and screenshots"), msg("CSV import from your broker"), msg("Full statistics: R, win rate, break-even, expectancy, drawdown"), msg("Playbook: checklist before entry, daily limits, risk ladder"), msg("Prop progress: target, max and daily loss"), msg("Up to 2 trading accounts")],
  pro: [msg("Everything in Core"), msg("MT5 Bridge: automatic trade sync"), msg("Unlimited trading accounts"), msg("News impact on your trades"), msg("Telegram bot: alerts and macro"), msg("Early access to Edge Lab")],
};

/** Plans, founding places, the user's trial and a promo code (ADR 0025). Checkout buttons arrive with the payment provider. */
export default function PricingPage() {
  const { t, tn, intl } = useI18n();
  const { info, error, reload } = useBilling();
  const [yearly, setYearly] = useState(true);
  const [code, setCode] = useState("");
  const [promoState, setPromoState] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function redeem(event: FormEvent) {
    event.preventDefault();
    if (busy || !code.trim()) return;
    setBusy(true); setPromoState(null);
    try {
      const response = await fetch("/api/billing/promo", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code }) });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) setPromoState({ ok: false, text: t(body.error ?? "Could not save the promo code") });
      else { setPromoState({ ok: true, text: t("−{percent}% for {months} months of payments.", { percent: String(body.promo.percent), months: String(body.promo.months) }) }); setCode(""); void reload(); }
    } finally { setBusy(false); }
  }

  const ent = info?.entitlement;
  const date = (iso: string | null) => iso ? new Date(iso).toLocaleDateString(intl, { day: "numeric", month: "long", year: "numeric" }) : "—";
  const status = !ent ? "" : ent.state === "owner" ? t("You are the owner: everything is open.")
    : ent.state === "unenforced" ? t("Early access: everything is open for now.")
      : ent.state === "trial" ? tn(ent.daysLeft ?? 0, "Pro trial: {count} day left (until {date}).", "Pro trial: {count} days left (until {date}).", { date: date(ent.trialEndsAt) })
        : ent.state === "active" ? t("Your plan: {plan}, paid until {date}.", { plan: ent.plan === "pro" ? "Pro" : "Core", date: date(ent.paidUntil) })
          : t("Trial ended — your data is read-only until you choose a plan.");
  const price = (plan: PlanId) => info ? (yearly ? info.plans[plan].yearly : info.plans[plan].monthly) : null;
  const per = yearly ? t("/ year") : t("/ month");

  return <><main className="page-enter mx-auto w-full max-w-4xl px-3 py-5 sm:px-6 sm:py-8">
    <Link href="/" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="h-4 w-4" aria-hidden="true" />{t("Back to workspace")}</Link>
    <h1 className="mt-5 text-2xl font-semibold tracking-tight">{t("Plans")}</h1>
    <p className="mt-2 text-sm text-muted-foreground">{info ? t("{days} days of Pro free, no card. Then pick what fits; your data always stays yours and exportable.", { days: String(info.trialDays) }) : ""}</p>
    {status && <p role="status" className="mt-3 rounded-xl border border-border bg-secondary/40 px-4 py-2.5 text-sm text-foreground">{status}{ent?.promo ? ` ${t("Promo {code}: −{percent}%.", { code: ent.promo.code, percent: String(ent.promo.percent) })}` : ""}</p>}
    {error && <p role="alert" className="mt-3 text-sm text-destructive">{t(error)}</p>}

    <div className="mt-6 inline-flex rounded-xl border border-border p-1" role="group" aria-label={t("Billing period")}>
      {[{ value: false, label: t("Monthly") }, { value: true, label: t("Yearly · about 30% off") }].map(option => <button key={String(option.value)} type="button" aria-pressed={yearly === option.value} onClick={() => setYearly(option.value)} className={`min-h-9 rounded-lg px-3 text-sm ${yearly === option.value ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`}>{option.label}</button>)}
    </div>

    {info && info.founding.left > 0 && <Panel className="mt-5 flex flex-wrap items-center gap-3 border-primary/40 p-4">
      <Crown className="h-5 w-5 text-primary" aria-hidden="true" />
      <div className="min-w-0 flex-1"><p className="text-sm font-semibold text-foreground">{t("Founding member: Pro at the Core price, for life")}</p>
        <p className="text-xs text-muted-foreground">{t("{left} of {limit} places left · {monthly}$ / month or {yearly}$ / year, locked forever.", { left: String(info.founding.left), limit: String(info.founding.limit), monthly: String(info.foundingPrice.monthly), yearly: String(info.foundingPrice.yearly) })}</p></div>
    </Panel>}

    <div className="mt-5 grid gap-4 md:grid-cols-2">
      {(["core", "pro"] as const).map(plan => <Panel key={plan} className={`flex flex-col p-5 ${plan === "pro" ? "border-primary/50" : ""}`}>
        <div className="flex items-center justify-between"><h2 className="text-lg font-semibold">{plan === "pro" ? "Pro" : "Core"}</h2>{plan === "pro" && <span className="rounded-full bg-primary/12 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-primary">{t("Most complete")}</span>}</div>
        <p className="mt-3"><span className="text-3xl font-semibold tabular-nums">{price(plan) ?? "—"}$</span> <span className="text-sm text-muted-foreground">{per}</span></p>
        {yearly && info && <p className="text-xs text-muted-foreground">{t("≈ {amount}$ a month", { amount: (info.plans[plan].yearly / 12).toFixed(2) })}</p>}
        <ul className="mt-4 flex-1 space-y-2">{FEATURES[plan].map(item => <li key={item} className="flex gap-2 text-sm"><Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />{t(item)}</li>)}</ul>
        <Button className="mt-5 w-full" variant={plan === "pro" ? "primary" : "secondary"} disabled>{t("Payments open soon")}</Button>
      </Panel>)}
    </div>

    <Panel className="mt-5 p-5">
      <div className="flex items-center gap-2"><Gift className="h-4 w-4 text-primary" aria-hidden="true" /><h2 className="text-sm font-semibold">{t("Promo code")}</h2></div>
      <form onSubmit={redeem} className="mt-3 flex flex-col gap-2 sm:flex-row">
        <Input value={code} onChange={event => setCode(event.target.value)} placeholder="LAUNCH20" aria-label={t("Promo code")} autoCapitalize="characters" className="sm:max-w-xs" maxLength={32} />
        <Button type="submit" variant="secondary" loading={busy}>{t("Apply")}</Button>
      </form>
      {promoState && <p role="status" className={`mt-2 text-sm ${promoState.ok ? "text-green" : "text-destructive"}`}>{promoState.text}</p>}
      <p className="mt-3 text-xs text-muted-foreground"><Link href="/referrals" className="underline underline-offset-2">{t("Invite friends")}</Link> — {t("a free month for each friend who subscribes.")}</p>
    </Panel>
  </main><SiteFooter /></>;
}
