/**
 * Referral rules (ADR 0025). Pure: the server loads rows and applies the decisions.
 *
 * Anti-abuse by design: a referral earns nothing until the friend PAYS, and the reward is released only after
 * the refund window. Empty or fake accounts therefore never pay off. On top of that the server flags patterns
 * for the owner (a burst of sign-ups on one code, the referrer's own e-mail domain on a private domain).
 */
export type ReferralStatus = "signed_up" | "paid" | "rewarded" | "rejected";
export type ReferralRow = { referred_user_id: string; referrer_user_id: string; status: ReferralStatus; first_paid_at: string | null; rewarded_at: string | null; flags: string[] };
export type ReferralSettings = { rewardDays: number; yearlyCap: number; holdDays: number };

const DAY = 86_400_000;
const PUBLIC_MAIL = new Set(["gmail.com", "googlemail.com", "outlook.com", "hotmail.com", "live.com", "yahoo.com", "icloud.com", "me.com", "proton.me", "protonmail.com", "ukr.net", "i.ua", "meta.ua", "gmx.com", "gmx.net", "mail.com", "aol.com"]);
const domainOf = (email: string | null) => (email ?? "").toLowerCase().split("@")[1] ?? "";

/** Flags raised when a referral is created. They do not block it; the owner decides in the admin page. */
export function referralFlags(input: { referrerEmail: string | null; friendEmail: string | null; signUpsOnCodeLastDay: number }): string[] {
  const flags: string[] = [];
  const a = domainOf(input.referrerEmail), b = domainOf(input.friendEmail);
  if (a && a === b && !PUBLIC_MAIL.has(a)) flags.push("same_private_domain");
  if (input.signUpsOnCodeLastDay >= 5) flags.push("burst");
  const local = (input.friendEmail ?? "").split("@")[0] ?? "";
  if (/\+/.test(local)) flags.push("plus_alias");
  return flags;
}

/**
 * Referrals of one referrer that are due a reward now: paid, out of the refund window, not flagged or rejected,
 * and within the yearly cap (counted over rewards of the last 365 days).
 */
export function dueRewards(referrals: readonly ReferralRow[], settings: ReferralSettings, now = Date.now()): ReferralRow[] {
  const rewardedThisYear = referrals.filter(r => r.status === "rewarded" && r.rewarded_at && now - Date.parse(r.rewarded_at) < 365 * DAY).length;
  const room = Math.max(0, settings.yearlyCap - rewardedThisYear);
  return referrals
    .filter(r => r.status === "paid" && r.first_paid_at && r.flags.length === 0 && now - Date.parse(r.first_paid_at) >= settings.holdDays * DAY)
    .sort((x, y) => Date.parse(x.first_paid_at as string) - Date.parse(y.first_paid_at as string))
    .slice(0, room);
}

/** What the referrer sees: progress without the friend's identity. */
export function referralSummary(referrals: readonly ReferralRow[]) {
  return {
    signedUp: referrals.length,
    paid: referrals.filter(r => r.status === "paid" || r.status === "rewarded").length,
    rewarded: referrals.filter(r => r.status === "rewarded").length,
    pending: referrals.filter(r => r.status === "paid").length,
  };
}
