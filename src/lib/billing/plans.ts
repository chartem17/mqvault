/**
 * Plans and what each one opens (ADR 0025). Pure data, shared by the server checks and the pricing page.
 * Prices in USD; the founding price is Pro at the Core price, for life.
 */
export const PLAN_IDS = ["core", "pro"] as const;
export type PlanId = typeof PLAN_IDS[number];

export const FEATURES = ["bridge", "newsImpact", "telegram", "edgeLab"] as const;
export type Feature = typeof FEATURES[number];

export type PlanSpec = {
  id: PlanId;
  /** USD per month when paid monthly / per year when paid yearly. */
  monthly: number;
  yearly: number;
  /** Trading accounts allowed; null = unlimited. */
  maxAccounts: number | null;
  features: readonly Feature[];
};

export const PLANS: Record<PlanId, PlanSpec> = {
  core: { id: "core", monthly: 7, yearly: 59, maxAccounts: 2, features: [] },
  pro: { id: "pro", monthly: 14, yearly: 119, maxAccounts: null, features: FEATURES },
};

/** Founding members pay the Core price and get Pro. */
export const FOUNDING_PRICE = { monthly: PLANS.core.monthly, yearly: PLANS.core.yearly } as const;

export const isPlanId = (value: unknown): value is PlanId => PLAN_IDS.includes(value as PlanId);
export const planHas = (plan: PlanId | null, feature: Feature) => plan !== null && PLANS[plan].features.includes(feature);
