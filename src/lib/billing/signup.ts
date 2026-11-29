/**
 * Billing side effects of a new workspace (ADR 0025): a longer trial from an invite link and the referral link.
 * Runs once, right after the app user is created; never blocks sign-in (any failure is logged and skipped).
 */
import type { createServerSupabase } from "@/lib/supabase/server";
import { referralFlags } from "./referrals";
import { isMissingTable } from "../supabase/missing-table";

type Db = ReturnType<typeof createServerSupabase>;
const DAY = 86_400_000;

export async function applySignupBonuses(admin: Db, user: { id: string; email: string | null }, referralCode: string | null): Promise<void> {
  try {
    if (user.email) {
      const { data: invite } = await admin.from("beta_invites").select("invite_token").eq("email", user.email).maybeSingle();
      const token = (invite as { invite_token?: string | null } | null)?.invite_token;
      if (token) {
        const { data: link } = await admin.from("invite_links").select("trial_days").eq("token", token).maybeSingle();
        const days = Number(link?.trial_days);
        if (Number.isInteger(days) && days > 0) {
          await admin.from("subscriptions").upsert({ user_id: user.id, trial_ends_at: new Date(Date.now() + days * DAY).toISOString() }, { onConflict: "user_id" });
        }
      }
    }
    if (referralCode) {
      const { data: owner, error } = await admin.from("referral_codes").select("user_id").eq("code", referralCode).maybeSingle();
      if (isMissingTable(error) || !owner || owner.user_id === user.id) return;
      const since = new Date(Date.now() - DAY).toISOString();
      const [{ count }, { data: referrer }] = await Promise.all([
        admin.from("referrals").select("referred_user_id", { count: "exact", head: true }).eq("referrer_user_id", owner.user_id).gte("created_at", since),
        admin.from("app_users").select("email").eq("id", owner.user_id).maybeSingle(),
      ]);
      const flags = referralFlags({ referrerEmail: referrer?.email ?? null, friendEmail: user.email, signUpsOnCodeLastDay: count ?? 0 });
      await admin.from("referrals").insert({ referred_user_id: user.id, referrer_user_id: owner.user_id, flags });
      // The friend's welcome discount on the first payment.
      const { data: settings } = await admin.from("billing_settings").select("referral_friend_percent").maybeSingle();
      const percent = Number(settings?.referral_friend_percent ?? 0);
      if (percent > 0) await admin.from("subscriptions").upsert({ user_id: user.id, promo_code: "REFERRAL", promo_percent: percent }, { onConflict: "user_id" });
    }
  } catch (error) {
    console.error("Sign-up bonuses skipped", error instanceof Error ? error.message : "unknown");
  }
}
