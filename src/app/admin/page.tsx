"use client";

import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Button, Input, Panel, Select } from "@/components/ui/primitives";
import { useI18n } from "@/components/providers/i18n-provider";
import { useCurrentUser } from "@/hooks/use-current-user";

type Settings = { enforce: boolean; launched_at: string | null; trial_days: number; founding_limit: number; referral_reward_days: number; referral_yearly_cap: number; referral_friend_percent: number; referral_hold_days: number };
type Promo = { code: string; percent_off: number; duration_months: number; valid_until: string | null; max_redemptions: number | null; redemptions: number; active: boolean; note: string | null };
type Invite = { token: string; label: string; max_uses: number | null; uses: number; trial_days: number | null; expires_at: string | null; active: boolean; used_by: string[] };
type Referral = { referred_user_id: string; referred: string; referrer: string; status: string; flags: string[]; first_paid_at: string | null; created_at: string };
type BillingEvent = { id: string; email: string; kind: string; plan: string | null; days: number | null; amount: number | null; currency: string | null; note: string | null; created_at: string };
type WaitlistRow = { email: string; locale: string | null; created_at: string; invited_at: string | null };
type Admin = { waitlist?: WaitlistRow[]; available: boolean; settings?: Settings; users?: { total: number; new7: number; new30: number }; paying?: { total: number; core: number; pro: number }; founding?: { taken: number }; revenue30?: number; promos?: Promo[]; invites?: Invite[]; referrals?: Referral[]; events?: BillingEvent[] };

const field = "block space-y-1 text-xs text-muted-foreground";
function Section({ title, children }: { title: string; children: ReactNode }) {
  return <Panel className="p-5"><h2 className="text-sm font-semibold text-foreground">{title}</h2><div className="mt-3">{children}</div></Panel>;
}
function Stat({ label, value }: { label: string; value: ReactNode }) {
  return <div className="rounded-xl border border-border p-3"><div className="text-xl font-semibold tabular-nums">{value}</div><div className="mt-1 text-xs text-muted-foreground">{label}</div></div>;
}

/**
 * Owner's admin page (ADR 0025): users, trials, paying users, revenue, founding places, billing switch,
 * manual plan grants (for direct USDT payments), promo codes, invite links and referrals.
 * The API refuses everyone but the installation owner; this page only hides itself for them.
 */
export default function AdminPage() {
  const { t, intl } = useI18n();
  const user = useCurrentUser();
  const [data, setData] = useState<Admin | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [fresh, setFresh] = useState<string[]>([]);
  const inviteUrl = (token: string) => typeof window === "undefined" ? "" : `${window.location.origin}/signup?invite=${token}`;

  const load = useCallback(async () => {
    const response = await fetch("/api/admin/billing", { cache: "no-store", credentials: "same-origin" });
    const body = await response.json().catch(() => ({}));
    if (response.ok) setData(body); else setMessage({ ok: false, text: body.error ?? "Could not load" });
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads from the API; state is set after the response arrives
  useEffect(() => { if (user?.isOwner) void load(); }, [user?.isOwner, load]);

  async function act(payload: Record<string, unknown>, done?: (body: Record<string, unknown>) => void) {
    if (busy) return;
    setBusy(true); setMessage(null);
    try {
      const response = await fetch("/api/admin/billing", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) setMessage({ ok: false, text: body.error ?? "Failed" });
      else { setMessage({ ok: true, text: t("Saved") }); done?.(body); await load(); }
    } finally { setBusy(false); }
  }
  const form = (event: FormEvent<HTMLFormElement>) => { event.preventDefault(); return Object.fromEntries(new FormData(event.currentTarget).entries()) as Record<string, string>; };
  const date = (iso: string | null) => iso ? new Date(iso).toLocaleDateString(intl, { day: "numeric", month: "short", year: "numeric" }) : "—";

  if (user && !user.isOwner) return <main className="mx-auto max-w-2xl px-4 py-10 text-sm text-muted-foreground">{t("Not found")}</main>;
  const s = data?.settings;

  return <main className="page-enter mx-auto w-full max-w-5xl space-y-4 px-3 py-5 sm:px-6 sm:py-8">
    <Link href="/" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="h-4 w-4" aria-hidden="true" />{t("Back to workspace")}</Link>
    <h1 className="text-2xl font-semibold tracking-tight">{t("Admin")}</h1>
    {message && <p role="status" className={`text-sm ${message.ok ? "text-green" : "text-destructive"}`}>{t(message.text)}</p>}
    {data && !data.available && <Panel className="p-5 text-sm text-muted-foreground">{t("Billing tables are not in the database yet: the migration has to be applied first.")}</Panel>}

    {data?.available && s && <>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label={t("Users")} value={data.users?.total ?? 0} />
        <Stat label={t("New in 7 / 30 days")} value={`${data.users?.new7 ?? 0} / ${data.users?.new30 ?? 0}`} />
        <Stat label={t("Paying (Core / Pro)")} value={`${data.paying?.total ?? 0} (${data.paying?.core ?? 0} / ${data.paying?.pro ?? 0})`} />
        <Stat label={t("Payments, 30 days")} value={`${(data.revenue30 ?? 0).toFixed(2)}$`} />
        <Stat label={t("Founding places")} value={`${data.founding?.taken ?? 0} / ${s.founding_limit}`} />
        <Stat label={t("Billing")} value={s.enforce ? t("On") : t("Off")} />
        <Stat label={t("Launched")} value={date(s.launched_at)} />
        <Stat label={t("Trial")} value={t("{days} days", { days: String(s.trial_days) })} />
      </div>

      <Section title={t("Billing switch")}>
        <p className="text-xs text-muted-foreground">{t("While off, nobody is limited. Turning it on starts trials: users who signed up before launch get the full trial from the launch day.")}</p>
        <form className="mt-3 flex flex-wrap items-end gap-3" onSubmit={event => { const v = form(event); void act({ action: "settings", trialDays: Number(v.trialDays), foundingLimit: Number(v.foundingLimit) }); }}>
          <label className={field}><span>{t("Trial days")}</span><Input name="trialDays" type="number" min={0} max={365} defaultValue={s.trial_days} className="w-28" /></label>
          <label className={field}><span>{t("Founding places")}</span><Input name="foundingLimit" type="number" min={0} max={10000} defaultValue={s.founding_limit} className="w-28" /></label>
          <Button type="submit" variant="secondary" disabled={busy}>{t("Save")}</Button>
          <Button type="button" variant={s.enforce ? "secondary" : "primary"} disabled={busy} onClick={() => void act({ action: "settings", enforce: !s.enforce, launch: !s.enforce })}>{s.enforce ? t("Turn billing off") : t("Turn billing on")}</Button>
        </form>
      </Section>

      <Section title={t("Give a plan")}>
        <p className="text-xs text-muted-foreground">{t("For a direct payment (e.g. USDT) or a gift. Adds days to the user's current end. A payment also moves their referral to “paid”.")}</p>
        <form className="mt-3 grid gap-3 sm:grid-cols-3" onSubmit={event => { const v = form(event); void act({ action: "grant", email: v.email, plan: v.plan, days: Number(v.days), kind: v.kind, amount: v.amount, currency: v.currency, founding: v.founding === "on", note: v.note }); }}>
          <label className={field}><span>{t("E-mail")}</span><Input name="email" type="email" required /></label>
          <label className={field}><span>{t("Plan")}</span><Select name="plan" defaultValue="pro"><option value="core">Core</option><option value="pro">Pro</option></Select></label>
          <label className={field}><span>{t("Days")}</span><Input name="days" type="number" min={1} max={3660} defaultValue={30} required /></label>
          <label className={field}><span>{t("Type")}</span><Select name="kind" defaultValue="payment"><option value="payment">{t("Payment")}</option><option value="manual">{t("Gift")}</option></Select></label>
          <label className={field}><span>{t("Amount")}</span><Input name="amount" inputMode="decimal" placeholder="14" /></label>
          <label className={field}><span>{t("Currency")}</span><Select name="currency" defaultValue="USDT"><option value="USDT">USDT</option><option value="USD">USD</option></Select></label>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="founding" /> {t("Founding place")}</label>
          <label className={`${field} sm:col-span-2`}><span>{t("Note")}</span><Input name="note" maxLength={500} placeholder="tx hash…" /></label>
          <div><Button type="submit" disabled={busy}>{t("Give")}</Button></div>
        </form>
      </Section>

      <Section title={t("Promo codes")}>
        <form className="grid gap-3 sm:grid-cols-5" onSubmit={event => { const v = form(event); void act({ action: "promo_create", code: v.code, percent: Number(v.percent), months: Number(v.months), validUntil: v.validUntil ? `${v.validUntil}T23:59:59Z` : "", maxRedemptions: v.maxRedemptions, note: v.note }); }}>
          <label className={field}><span>{t("Code")}</span><Input name="code" required placeholder="NEWYEAR30" /></label>
          <label className={field}><span>{t("Discount, %")}</span><Input name="percent" type="number" min={1} max={100} required /></label>
          <label className={field}><span>{t("For months of payments")}</span><Input name="months" type="number" min={1} max={24} defaultValue={1} /></label>
          <label className={field}><span>{t("Valid until")}</span><Input name="validUntil" type="date" /></label>
          <label className={field}><span>{t("Max uses")}</span><Input name="maxRedemptions" type="number" min={1} /></label>
          <label className={`${field} sm:col-span-4`}><span>{t("Note")}</span><Input name="note" maxLength={300} placeholder={t("Event or campaign")} /></label>
          <div className="flex items-end"><Button type="submit" disabled={busy}>{t("Create")}</Button></div>
        </form>
        <ul className="mt-4 divide-y divide-border text-sm">{(data.promos ?? []).map(p => <li key={p.code} className="flex flex-wrap items-center justify-between gap-2 py-2">
          <span><b>{p.code}</b> · −{p.percent_off}% · {t("{months} mo.", { months: String(p.duration_months) })} · {p.redemptions}{p.max_redemptions ? ` / ${p.max_redemptions}` : ""} · {t("until {date}", { date: date(p.valid_until) })}{p.note ? ` · ${p.note}` : ""}</span>
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => void act({ action: "promo_toggle", code: p.code, active: !p.active })}>{p.active ? t("Turn off") : t("Turn on")}</Button>
        </li>)}</ul>
      </Section>

      <Section title={t("Invite links")}>
        <p className="text-xs text-muted-foreground">{t("Each link is personal: one sign-up by default, then it stops working. Create as many as you need at once and send one to each person.")}</p>
        <form className="mt-3 grid gap-3 sm:grid-cols-6" onSubmit={event => { const v = form(event); void act({ action: "invite_create", label: v.label, count: v.count, maxUses: v.maxUses, trialDays: v.trialDays, expiresAt: v.expiresAt ? `${v.expiresAt}T23:59:59Z` : "" }, body => setFresh(Array.isArray(body.tokens) ? body.tokens as string[] : [])); }}>
          <label className={`${field} sm:col-span-2`}><span>{t("Label")}</span><Input name="label" required placeholder={t("Early users, Telegram")} /></label>
          <label className={field}><span>{t("How many links")}</span><Input name="count" type="number" min={1} max={100} defaultValue={1} /></label>
          <label className={field}><span>{t("Sign-ups per link")}</span><Input name="maxUses" type="number" min={1} defaultValue={1} /></label>
          <label className={field}><span>{t("Trial days")}</span><Input name="trialDays" type="number" min={1} max={365} placeholder="60" /></label>
          <label className={field}><span>{t("Expires")}</span><Input name="expiresAt" type="date" /></label>
          <div className="sm:col-span-6"><Button type="submit" disabled={busy}>{t("Create links")}</Button></div>
        </form>
        {fresh.length > 0 && <div className="mt-4 rounded-xl border border-primary/40 bg-primary/5 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2"><span className="text-sm font-medium">{t("New links: {count}", { count: String(fresh.length) })}</span>
            <Button size="sm" variant="secondary" onClick={() => void navigator.clipboard?.writeText(fresh.map(inviteUrl).join("\n"))}>{t("Copy all")}</Button></div>
          <ul className="mt-2 space-y-1 text-xs">{fresh.map(token => <li key={token}><code className="break-all">{inviteUrl(token)}</code></li>)}</ul>
        </div>}
        <ul className="mt-4 divide-y divide-border text-sm">{(data.invites ?? []).map(i => { const full = i.max_uses !== null && i.uses >= i.max_uses; return <li key={i.token} className="flex flex-wrap items-center justify-between gap-2 py-2">
          <span className="min-w-0"><b>{i.label}</b> · {i.uses}{i.max_uses ? ` / ${i.max_uses}` : ""} · {i.trial_days ? t("{days} days trial", { days: String(i.trial_days) }) : t("standard trial")} · {t("until {date}", { date: date(i.expires_at) })}
            {i.used_by.length > 0 ? <span className="text-green"> · {t("used by {emails}", { emails: i.used_by.join(", ") })}</span> : <span className="text-muted-foreground"> · {t("not used yet")}</span>}
            <br /><code className="break-all text-xs text-muted-foreground">{inviteUrl(i.token)}</code></span>
          <span className="flex gap-1">{!full && i.active && <Button size="sm" variant="ghost" onClick={() => void navigator.clipboard?.writeText(inviteUrl(i.token))}>{t("Copy")}</Button>}{!full && <Button size="sm" variant="ghost" disabled={busy} onClick={() => void act({ action: "invite_toggle", token: i.token, active: !i.active })}>{i.active ? t("Turn off") : t("Turn on")}</Button>}</span>
        </li>; })}</ul>
      </Section>

      <Section title={t("Early access list")}>
        <p className="text-xs text-muted-foreground">{t("People who left an e-mail on the landing page while sign-up is by invitation. “Invite” makes a personal one-time link and copies it.")}</p>
        {(data.waitlist ?? []).length === 0 ? <p className="mt-3 text-sm text-muted-foreground">{t("Nobody yet.")}</p> :
        <ul className="mt-3 divide-y divide-border text-sm">{(data.waitlist ?? []).map(row => <li key={row.email} className="flex flex-wrap items-center justify-between gap-2 py-2">
          <span className="min-w-0 break-all">{row.email} <span className="text-muted-foreground">· {row.locale ?? "—"} · {date(row.created_at)}{row.invited_at ? ` · ${t("invited {date}", { date: date(row.invited_at) })}` : ""}</span></span>
          <Button size="sm" variant={row.invited_at ? "ghost" : "secondary"} disabled={busy} onClick={() => void act({ action: "waitlist_invite", email: row.email }, body => { if (typeof body.token === "string") { const url = inviteUrl(body.token); void navigator.clipboard?.writeText(url); setFresh([body.token]); } })}>{row.invited_at ? t("New link") : t("Invite")}</Button>
        </li>)}</ul>}
      </Section>

      <Section title={t("Referrals")}>
        <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-xs text-muted-foreground">{t("Rewards go out only for friends who paid, after {hold} days, max {cap} a year. Flagged ones wait for your decision.", { hold: String(s.referral_hold_days), cap: String(s.referral_yearly_cap) })}</p>
          <Button size="sm" disabled={busy} onClick={() => void act({ action: "referrals_process" }, body => setMessage({ ok: true, text: t("Rewards given: {count}", { count: String(body.rewarded ?? 0) }) }))}>{t("Pay out due rewards")}</Button></div>
        <ul className="mt-3 divide-y divide-border text-sm">{(data.referrals ?? []).map(r => <li key={r.referred_user_id} className="flex flex-wrap items-center justify-between gap-2 py-2">
          <span className="min-w-0">{r.referrer} → {r.referred} · <b>{r.status}</b> · {date(r.created_at)}{r.flags.length ? <span className="text-gold"> · {r.flags.join(", ")}</span> : null}</span>
          {(r.flags.length > 0 || r.status !== "rejected") && r.status !== "rewarded" && <span className="flex gap-1">{r.flags.length > 0 && <Button size="sm" variant="ghost" disabled={busy} onClick={() => void act({ action: "referral_review", referredUserId: r.referred_user_id, decision: "approve" })}>{t("Approve")}</Button>}<Button size="sm" variant="ghost" disabled={busy} onClick={() => void act({ action: "referral_review", referredUserId: r.referred_user_id, decision: "reject" })}>{t("Reject")}</Button></span>}
        </li>)}</ul>
      </Section>

      <Section title={t("Latest billing events")}>
        <ul className="divide-y divide-border text-sm">{(data.events ?? []).map(e => <li key={e.id} className="py-2">{date(e.created_at)} · {e.email} · <b>{e.kind}</b>{e.plan ? ` · ${e.plan}` : ""}{e.days ? ` · +${e.days}d` : ""}{e.amount !== null ? ` · ${e.amount} ${e.currency ?? ""}` : ""}{e.note ? ` · ${e.note}` : ""}</li>)}</ul>
      </Section>
    </>}
  </main>;
}
