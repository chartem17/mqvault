/**
 * What a user may do right now (ADR 0025). Pure: the server loads the rows, this decides.
 *
 * - The installation owner always has Pro.
 * - While billing is not enforced (`billing_settings.enforce = false`) nobody is limited.
 * - Paid or granted access (`paid_until` in the future) gives the subscribed plan.
 * - Otherwise the trial: Pro for `trial_days` from sign-up — or from launch for users who signed up before it —
 *   unless an invite link set its own end (`trial_ends_at`).
 * - After that the workspace is read-only: everything stays visible and exportable, nothing new can be added.
 */
import { PLANS, planHas, type Feature, type PlanId } from "./plans";

export type BillingSettings = {
  enforce: boolean;
  launchedAt: string | null;
  trialDays: number;
  foundingLimit: number;
};
export type SubscriptionRow = {
  plan: PlanId;
  paid_until: string | null;
  trial_ends_at: string | null;
  founding: boolean;
  promo_code?: string | null;
  promo_percent?: number | null;
  promo_until?: string | null;
};

export type EntitlementState = "owner" | "unenforced" | "active" | "trial" | "expired";
export type Entitlement = {
  state: EntitlementState;
  /** Plan whose limits apply now; null when the workspace is read-only. */
  plan: PlanId | null;
  readOnly: boolean;
  founding: boolean;
  trialEndsAt: string | null;
  paidUntil: string | null;
  /** Whole days left of the current trial or paid period (rounded up); null when it does not apply. */
  daysLeft: number | null;
  promo: { code: string; percent: number; until: string | null } | null;
};

export const DEFAULT_BILLING: BillingSettings = { enforce: false, launchedAt: null, trialDays: 30, foundingLimit: 50 };
const DAY = 86_400_000;
const time = (iso: string | null | undefined) => { const ms = iso ? Date.parse(iso) : NaN; return Number.isFinite(ms) ? ms : null; };
const daysUntil = (end: number, now: number) => Math.max(0, Math.ceil((end - now) / DAY));

/** End of the trial: explicit override, else trial_days from sign-up or launch, whichever is later. */
export function trialEnd(settings: BillingSettings, userCreatedAt: string | null, subscription: SubscriptionRow | null): number | null {
  const override = time(subscription?.trial_ends_at);
  if (override !== null) return override;
  const created = time(userCreatedAt), launched = time(settings.launchedAt);
  const start = created === null ? launched : launched === null ? created : Math.max(created, launched);
  return start === null ? null : start + settings.trialDays * DAY;
}

export function entitlement(input: { isOwner: boolean; userCreatedAt: string | null; settings: BillingSettings; subscription: SubscriptionRow | null; now?: number }): Entitlement {
  const { isOwner, settings, subscription } = input;
  const now = input.now ?? Date.now();
  const founding = subscription?.founding === true;
  const promoUntil = time(subscription?.promo_until);
  const promo = subscription?.promo_code && subscription.promo_percent && (promoUntil === null || promoUntil > now)
    ? { code: subscription.promo_code, percent: subscription.promo_percent, until: subscription.promo_until ?? null } : null;
  const paid = time(subscription?.paid_until);
  const trial = trialEnd(settings, input.userCreatedAt, subscription);
  const base = { founding, promo, paidUntil: paid === null ? null : new Date(paid).toISOString(), trialEndsAt: trial === null ? null : new Date(trial).toISOString() };

  if (isOwner) return { ...base, state: "owner", plan: "pro", readOnly: false, daysLeft: null };
  if (!settings.enforce) return { ...base, state: "unenforced", plan: "pro", readOnly: false, daysLeft: null };
  if (paid !== null && paid > now) return { ...base, state: "active", plan: founding ? "pro" : subscription?.plan ?? "core", readOnly: false, daysLeft: daysUntil(paid, now) };
  if (trial !== null && trial > now) return { ...base, state: "trial", plan: "pro", readOnly: false, daysLeft: daysUntil(trial, now) };
  return { ...base, state: "expired", plan: null, readOnly: true, daysLeft: 0 };
}

export const canUse = (ent: Entitlement, feature: Feature) => planHas(ent.plan, feature);

/** How many trading accounts the plan allows; null = unlimited, 0 = read-only. */
export function accountLimit(ent: Entitlement): number | null {
  if (ent.plan === null) return 0;
  return PLANS[ent.plan].maxAccounts;
}

/** Days of access to add for a payment / grant: extends from the later of now and the current end. */
export function extendPaidUntil(current: string | null, days: number, now = Date.now()): string {
  const from = Math.max(now, time(current) ?? now);
  return new Date(from + days * DAY).toISOString();
}
