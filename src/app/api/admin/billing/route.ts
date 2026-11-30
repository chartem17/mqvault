import { NextResponse, after } from "next/server";
import { capture } from "@/lib/analytics/server";
import { resolveUser, type UserContext } from "@/lib/auth/current-user";
import { normalizePromoCode, normalizeInviteToken, newInviteToken } from "@/lib/billing/codes";
import { extendPaidUntil } from "@/lib/billing/entitlement";
import { isPlanId } from "@/lib/billing/plans";
import { dueRewards, type ReferralRow } from "@/lib/billing/referrals";
import { resetBillingCache } from "@/lib/billing/server";
import { isMissingTable } from "@/lib/supabase/missing-table";

export const dynamic = "force-dynamic";
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
const DAY = 86_400_000;

/** Owner only (ADR 0025): the installation owner runs billing from the admin page. */
async function owner(request: Request): Promise<UserContext | Response> {
  const context = await resolveUser(request);
  if (context instanceof Response) return context;
  return context.isOwner ? context : json({ error: "Not found" }, 404);
}

/** GET → numbers for the admin page: users, trials, paying, revenue, founding, promo codes, invites, referrals. */
export async function GET(request: Request) {
  const context = await owner(request);
  if (context instanceof Response) return context;
  const db = context.admin;
  const now = new Date(), since7 = new Date(now.getTime() - 7 * DAY).toISOString(), since30 = new Date(now.getTime() - 30 * DAY).toISOString();
  const settings = await db.from("billing_settings").select("*").maybeSingle();
  if (isMissingTable(settings.error)) return json({ available: false });
  const [users, new7, new30, active, founding, revenue, promos, invites, referrals, events, waitlist] = await Promise.all([
    db.from("app_users").select("id", { count: "exact", head: true }),
    db.from("app_users").select("id", { count: "exact", head: true }).gte("created_at", since7),
    db.from("app_users").select("id", { count: "exact", head: true }).gte("created_at", since30),
    db.from("subscriptions").select("plan, founding").gt("paid_until", now.toISOString()),
    db.from("subscriptions").select("user_id", { count: "exact", head: true }).eq("founding", true),
    db.from("billing_events").select("amount, currency").eq("kind", "payment").gte("created_at", since30),
    db.from("promo_codes").select("*").order("created_at", { ascending: false }).limit(100),
    db.from("invite_links").select("*").order("created_at", { ascending: false }).limit(100),
    db.from("referrals").select("referred_user_id, referrer_user_id, status, first_paid_at, rewarded_at, flags, created_at").order("created_at", { ascending: false }).limit(200),
    db.from("billing_events").select("id, user_id, kind, plan, days, amount, currency, note, created_at").order("created_at", { ascending: false }).limit(50),
    // Early-access list (ADR 0027); empty until its migration is applied.
    db.from("waitlist").select("email, locale, created_at, invited_at").order("created_at", { ascending: false }).limit(300),
  ]);
  const paying = active.data ?? [];
  // Who signed up with each invite link (the sign-up route records the token next to the e-mail).
  const usedBy = new Map<string, string[]>();
  const tokens = (invites.data ?? []).map(row => row.token as string);
  if (tokens.length) {
    const { data } = await db.from("beta_invites").select("email, invite_token").in("invite_token", tokens);
    for (const row of data ?? []) usedBy.set(row.invite_token as string, [...(usedBy.get(row.invite_token as string) ?? []), row.email as string]);
  }
  const emails = new Map<string, string>();
  const ids = [...new Set([...(referrals.data ?? []).flatMap(r => [r.referred_user_id, r.referrer_user_id]), ...(events.data ?? []).map(e => e.user_id)])];
  if (ids.length) {
    const { data } = await db.from("app_users").select("id, email").in("id", ids);
    for (const row of data ?? []) emails.set(row.id, row.email ?? "");
  }
  return json({
    available: true,
    settings: settings.data,
    users: { total: users.count ?? 0, new7: new7.count ?? 0, new30: new30.count ?? 0 },
    paying: { total: paying.length, core: paying.filter(r => r.plan === "core" && !r.founding).length, pro: paying.filter(r => r.plan === "pro" || r.founding).length },
    founding: { taken: founding.count ?? 0 },
    revenue30: (revenue.data ?? []).reduce((sum, row) => sum + Number(row.amount ?? 0), 0),
    promos: promos.data ?? [], invites: (invites.data ?? []).map(row => ({ ...row, used_by: usedBy.get(row.token as string) ?? [] })),
    waitlist: waitlist.error ? [] : waitlist.data ?? [],
    referrals: (referrals.data ?? []).map(r => ({ ...r, referred: emails.get(r.referred_user_id) ?? "", referrer: emails.get(r.referrer_user_id) ?? "" })),
    events: (events.data ?? []).map(e => ({ ...e, email: emails.get(e.user_id) ?? "" })),
  });
}

type Body = Record<string, unknown>;
const int = (value: unknown, min: number, max: number) => { const n = Number(value); return Number.isInteger(n) && n >= min && n <= max ? n : null; };
/** Optional whole number: empty → null (no limit), invalid → undefined (reject). */
const optInt = (value: unknown, min: number, max: number) => value === undefined || value === null || value === "" ? null : int(value, min, max) ?? undefined;
const isoOrNull = (value: unknown) => { if (value === null || value === undefined || value === "") return null; const ms = Date.parse(String(value)); return Number.isFinite(ms) ? new Date(ms).toISOString() : undefined; };

/** POST { action, … } → one admin change. Every change is server-side with the service key; nothing is trusted from the page but the owner's session. */
export async function POST(request: Request) {
  const context = await owner(request);
  if (context instanceof Response) return context;
  const db = context.admin;
  const body = await request.json().catch(() => null) as Body | null;
  if (!body || typeof body.action !== "string") return json({ error: "Invalid request" }, 400);

  switch (body.action) {
    case "settings": {
      const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
      if (typeof body.enforce === "boolean") patch.enforce = body.enforce;
      if (body.trialDays !== undefined) { const v = int(body.trialDays, 0, 365); if (v === null) return json({ error: "Invalid trial days" }, 400); patch.trial_days = v; }
      if (body.foundingLimit !== undefined) { const v = int(body.foundingLimit, 0, 10000); if (v === null) return json({ error: "Invalid founding limit" }, 400); patch.founding_limit = v; }
      if (body.launch === true) {
        const { data } = await db.from("billing_settings").select("launched_at").maybeSingle();
        if (!data?.launched_at) patch.launched_at = new Date().toISOString();
      }
      const { error } = await db.from("billing_settings").update(patch).eq("id", true);
      resetBillingCache();
      return error ? json({ error: "Could not save settings" }, 500) : json({ ok: true });
    }
    case "grant": {
      const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
      const days = int(body.days, 1, 3660);
      const kind = body.kind === "payment" ? "payment" : "manual";
      if (!email || days === null || !isPlanId(body.plan)) return json({ error: "Enter an e-mail, a plan and days" }, 400);
      const { data: user } = await db.from("app_users").select("id").eq("email", email).maybeSingle();
      if (!user) return json({ error: "No user with this e-mail" }, 404);
      const { data: sub } = await db.from("subscriptions").select("paid_until").eq("user_id", user.id).maybeSingle();
      let founding = false;
      if (body.founding === true) {
        const { data: took, error } = await db.rpc("take_founding_place", { p_user: user.id });
        if (error) return json({ error: "Could not take a founding place" }, 500);
        if (!took) return json({ error: "No founding places left" }, 409);
        founding = true;
      }
      const amount = body.amount === undefined || body.amount === "" ? null : Number(body.amount);
      if (amount !== null && !(Number.isFinite(amount) && amount >= 0)) return json({ error: "Invalid amount" }, 400);
      const { error: subError } = await db.from("subscriptions").upsert({ user_id: user.id, plan: body.plan, paid_until: extendPaidUntil(sub?.paid_until ?? null, days), updated_at: new Date().toISOString() }, { onConflict: "user_id" });
      if (subError) return json({ error: "Could not save the plan" }, 500);
      await db.from("billing_events").insert({
        user_id: user.id, kind: founding && kind === "manual" ? "founding" : kind, plan: body.plan, days, amount,
        currency: body.currency === "USDT" ? "USDT" : amount === null ? null : "USD",
        note: typeof body.note === "string" ? body.note.slice(0, 500) : null, created_by: context.ownerId,
      });
      // A payment moves the friend's referral to "paid": the referrer's reward starts its refund-window wait.
      if (kind === "payment") await db.from("referrals").update({ status: "paid", first_paid_at: new Date().toISOString() }).eq("referred_user_id", user.id).eq("status", "signed_up");
      after(() => capture("plan_granted", user.id, { plan: String(body.plan), kind, count: days }));
      return json({ ok: true });
    }
    case "promo_create": {
      const code = normalizePromoCode(body.code);
      const percent = int(body.percent, 1, 100), months = int(body.months ?? 1, 1, 24);
      const validUntil = isoOrNull(body.validUntil), maxRedemptions = optInt(body.maxRedemptions, 1, 1_000_000);
      const plans = Array.isArray(body.plans) && body.plans.length && body.plans.every(isPlanId) ? body.plans : ["core", "pro"];
      if (!code || percent === null || months === null || validUntil === undefined || maxRedemptions === undefined) return json({ error: "Check the code, % and dates" }, 400);
      const { error } = await db.from("promo_codes").insert({ code, percent_off: percent, duration_months: months, valid_until: validUntil, max_redemptions: maxRedemptions, plans, note: typeof body.note === "string" ? body.note.slice(0, 300) : null });
      return error?.code === "23505" ? json({ error: "This code already exists" }, 409) : error ? json({ error: "Could not create the code" }, 500) : json({ ok: true });
    }
    case "promo_toggle": {
      const code = normalizePromoCode(body.code);
      if (!code || typeof body.active !== "boolean") return json({ error: "Invalid request" }, 400);
      const { error } = await db.from("promo_codes").update({ active: body.active }).eq("code", code);
      return error ? json({ error: "Could not update the code" }, 500) : json({ ok: true });
    }
    case "invite_create": {
      const label = typeof body.label === "string" ? body.label.trim().slice(0, 100) : "";
      // One person per link by default: a personal invite cannot be passed around (owner's decision 2026-11-29).
      const maxUses = optInt(body.maxUses, 1, 100000) ?? 1;
      const count = optInt(body.count, 1, 100) ?? 1;
      const trialDays = optInt(body.trialDays, 1, 365);
      const expiresAt = isoOrNull(body.expiresAt);
      if (!label || maxUses === undefined || count === undefined || trialDays === undefined || expiresAt === undefined) return json({ error: "Check the label, uses and dates" }, 400);
      const rows = Array.from({ length: count }, () => ({ token: newInviteToken(), label, max_uses: maxUses, trial_days: trialDays, expires_at: expiresAt }));
      const { error } = await db.from("invite_links").insert(rows);
      return error ? json({ error: "Could not create the link" }, 500) : json({ ok: true, tokens: rows.map(row => row.token) });
    }
    case "waitlist_invite": {
      // One personal single-use link for a person from the early-access list.
      const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
      const { data: row } = await db.from("waitlist").select("email").eq("email", email).maybeSingle();
      if (!row) return json({ error: "Not on the early-access list" }, 404);
      const token = newInviteToken();
      const { error } = await db.from("invite_links").insert({ token, label: email.slice(0, 100), max_uses: 1 });
      if (error) return json({ error: "Could not create the link" }, 500);
      await db.from("waitlist").update({ invited_at: new Date().toISOString(), invite_token: token }).eq("email", email);
      return json({ ok: true, token });
    }
    case "invite_toggle": {
      const token = normalizeInviteToken(body.token);
      if (!token || typeof body.active !== "boolean") return json({ error: "Invalid request" }, 400);
      const { error } = await db.from("invite_links").update({ active: body.active }).eq("token", token);
      return error ? json({ error: "Could not update the link" }, 500) : json({ ok: true });
    }
    case "referral_review": {
      const id = typeof body.referredUserId === "string" ? body.referredUserId : "";
      if (!/^[0-9a-f-]{36}$/i.test(id) || (body.decision !== "approve" && body.decision !== "reject")) return json({ error: "Invalid request" }, 400);
      const patch = body.decision === "approve" ? { flags: [] } : { status: "rejected" };
      const { error } = await db.from("referrals").update(patch).eq("referred_user_id", id);
      return error ? json({ error: "Could not update the referral" }, 500) : json({ ok: true });
    }
    case "referrals_process": {
      // Pays out every due reward: friend paid, refund window over, not flagged, under the yearly cap.
      const { data: settings } = await db.from("billing_settings").select("referral_reward_days, referral_yearly_cap, referral_hold_days").maybeSingle();
      const rules = { rewardDays: Number(settings?.referral_reward_days ?? 30), yearlyCap: Number(settings?.referral_yearly_cap ?? 12), holdDays: Number(settings?.referral_hold_days ?? 14) };
      const { data: rows } = await db.from("referrals").select("referred_user_id, referrer_user_id, status, first_paid_at, rewarded_at, flags").in("status", ["paid", "rewarded"]);
      const byReferrer = new Map<string, ReferralRow[]>();
      for (const row of (rows ?? []) as ReferralRow[]) byReferrer.set(row.referrer_user_id, [...(byReferrer.get(row.referrer_user_id) ?? []), row]);
      let rewarded = 0;
      for (const [referrer, list] of byReferrer) {
        for (const due of dueRewards(list, rules)) {
          const { data: sub } = await db.from("subscriptions").select("paid_until, plan").eq("user_id", referrer).maybeSingle();
          const marked = await db.from("referrals").update({ status: "rewarded", rewarded_at: new Date().toISOString() }).eq("referred_user_id", due.referred_user_id).eq("status", "paid").select("referred_user_id").maybeSingle();
          if (!marked.data) continue; // already paid out by a parallel run
          await db.from("subscriptions").upsert({ user_id: referrer, plan: sub?.plan ?? "pro", paid_until: extendPaidUntil(sub?.paid_until ?? null, rules.rewardDays), updated_at: new Date().toISOString() }, { onConflict: "user_id" });
          await db.from("billing_events").insert({ user_id: referrer, kind: "referral_reward", plan: sub?.plan ?? "pro", days: rules.rewardDays, note: `referral ${due.referred_user_id}`, created_by: context.ownerId });
          rewarded++;
        }
      }
      return json({ ok: true, rewarded });
    }
    default:
      return json({ error: "Unknown action" }, 400);
  }
}
