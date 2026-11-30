import { NextResponse } from "next/server";
import { resolveUser } from "@/lib/auth/current-user";
import { newReferralCode } from "@/lib/billing/codes";
import { referralSummary, type ReferralRow } from "@/lib/billing/referrals";
import { isMissingTable } from "@/lib/supabase/missing-table";

export const dynamic = "force-dynamic";
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

/** GET → the user's referral code (created on first request) and progress, without friends' identities (ADR 0025). */
export async function GET(request: Request) {
  const context = await resolveUser(request);
  if (context instanceof Response) return context;
  const { admin, ownerId } = context;
  const first = await admin.from("referral_codes").select("code").eq("user_id", ownerId).maybeSingle();
  let own = first.data;
  const error = first.error;
  if (isMissingTable(error)) return json({ available: false });
  if (error) return json({ error: "Referrals are temporarily unavailable" }, 503);
  for (let attempt = 0; !own && attempt < 5; attempt++) {
    const inserted = await admin.from("referral_codes").insert({ user_id: ownerId, code: newReferralCode() }).select("code").maybeSingle();
    if (inserted.data) own = inserted.data;
    else if (inserted.error?.code === "23505") ({ data: own } = await admin.from("referral_codes").select("code").eq("user_id", ownerId).maybeSingle());
    else if (inserted.error) return json({ error: "Referrals are temporarily unavailable" }, 503);
  }
  const { data: rows } = await context.db.from("referrals").select("referred_user_id, referrer_user_id, status, first_paid_at, rewarded_at, flags").eq("referrer_user_id", ownerId);
  const { data: settings } = await admin.from("billing_settings").select("referral_reward_days, referral_yearly_cap, referral_friend_percent").maybeSingle();
  return json({
    available: true, code: own?.code ?? null,
    summary: referralSummary((rows ?? []) as ReferralRow[]),
    rules: { rewardDays: settings?.referral_reward_days ?? 30, yearlyCap: settings?.referral_yearly_cap ?? 12, friendPercent: settings?.referral_friend_percent ?? 20 },
  });
}
