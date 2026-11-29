"use client";

import { useEffect, useState } from "react";
import { track } from "@/components/analytics/track";
import Link from "next/link";
import { ArrowLeft, Copy, Gift, Users } from "lucide-react";
import { Button, Panel } from "@/components/ui/primitives";
import { useI18n } from "@/components/providers/i18n-provider";
import { SiteFooter } from "@/components/layout/site-footer";

type Referrals = { available: boolean; code?: string | null; summary?: { signedUp: number; paid: number; rewarded: number; pending: number }; rules?: { rewardDays: number; yearlyCap: number; friendPercent: number } };

/** "Invite friends": the user's link and progress (ADR 0025). Friends' identities are never shown. */
export default function ReferralsPage() {
  const { t, tn } = useI18n();
  const [data, setData] = useState<Referrals | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let alive = true;
    fetch("/api/billing/referrals", { cache: "no-store", credentials: "same-origin" })
      .then(async response => { const body = await response.json().catch(() => ({})); if (!alive) return; if (response.ok) setData(body); else setError(body.error ?? "Referrals are temporarily unavailable"); })
      .catch(() => { if (alive) setError("Referrals are temporarily unavailable"); });
    return () => { alive = false; };
  }, []);

  const link = data?.code && typeof window !== "undefined" ? `${window.location.origin}/signup?ref=${data.code}` : "";
  async function copy() {
    if (!link) return;
    try { await navigator.clipboard.writeText(link); setCopied(true); track("referral_link_copied"); window.setTimeout(() => setCopied(false), 2000); } catch { /* the link stays visible to copy by hand */ }
  }
  const rules = data?.rules;

  return <><main className="page-enter mx-auto w-full max-w-2xl px-3 py-5 sm:px-6 sm:py-8">
    <Link href="/" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="h-4 w-4" aria-hidden="true" />{t("Back to workspace")}</Link>
    <h1 className="mt-5 text-2xl font-semibold tracking-tight">{t("Invite friends")}</h1>
    {error && <p role="alert" className="mt-3 text-sm text-destructive">{t(error)}</p>}
    {data && !data.available && <p className="mt-3 text-sm text-muted-foreground">{t("Referrals open soon.")}</p>}
    {data?.available && rules && <>
      <p className="mt-2 text-sm leading-6 text-muted-foreground">{t("Your friend gets −{percent}% on the first payment. You get {days} days of your plan free for every friend who subscribes — after their refund window, up to {cap} a year.", { percent: String(rules.friendPercent), days: String(rules.rewardDays), cap: String(rules.yearlyCap) })}</p>
      <Panel className="mt-5 p-5">
        <div className="flex items-center gap-2"><Gift className="h-4 w-4 text-primary" aria-hidden="true" /><h2 className="text-sm font-semibold">{t("Your link")}</h2></div>
        <div className="mt-3 flex flex-col gap-2 sm:flex-row">
          <code className="min-w-0 flex-1 truncate rounded-xl border border-border bg-background/50 px-3 py-2.5 text-sm">{link}</code>
          <Button type="button" variant="secondary" onClick={() => void copy()}><Copy className="h-4 w-4" aria-hidden="true" />{copied ? t("Copied") : t("Copy")}</Button>
        </div>
        <p className="mt-2 text-xs text-muted-foreground">{t("Code: {code}", { code: data.code ?? "" })}</p>
      </Panel>
      {data.summary && <Panel className="mt-4 p-5">
        <div className="flex items-center gap-2"><Users className="h-4 w-4 text-primary" aria-hidden="true" /><h2 className="text-sm font-semibold">{t("Progress")}</h2></div>
        <dl className="mt-3 grid grid-cols-3 gap-3 text-center">
          {[{ label: t("Signed up"), value: data.summary.signedUp }, { label: t("Subscribed"), value: data.summary.paid }, { label: t("Rewards earned"), value: data.summary.rewarded }].map(item => <div key={item.label} className="rounded-xl border border-border p-3"><dd className="m-0 text-xl font-semibold tabular-nums">{item.value}</dd><dt className="mt-1 text-xs text-muted-foreground">{item.label}</dt></div>)}
        </dl>
        {data.summary.pending > 0 && <p className="mt-3 text-xs text-muted-foreground">{tn(data.summary.pending, "{count} reward is waiting for the refund window to pass.", "{count} rewards are waiting for the refund window to pass.")}</p>}
      </Panel>}
      <p className="mt-4 text-xs leading-5 text-muted-foreground">{t("Only friends who subscribe count: new empty accounts earn nothing. Suspicious patterns are checked by hand.")}</p>
    </>}
  </main><SiteFooter /></>;
}
