/**
 * Server side of billing (ADR 0025): loads a user's entitlement and turns it into API refusals.
 * Billing rows are read with the service key: users have no write access to them at all, and the
 * server is the only place that decides access. Before the migration is applied every check passes.
 */
import { NextResponse } from "next/server";
import type { UserContext } from "@/lib/auth/current-user";
import { accountLimit, canUse, DEFAULT_BILLING, entitlement, type BillingSettings, type Entitlement, type SubscriptionRow } from "./entitlement";
import type { Feature } from "./plans";
import { msg } from "../i18n/core";
import { isMissingTable } from "../supabase/missing-table";

const SETTINGS_TTL_MS = 30_000;
let cached: { at: number; value: BillingSettings } | null = null;

type Db = UserContext["admin"];

export async function billingSettings(admin: Db): Promise<BillingSettings> {
  if (cached && Date.now() - cached.at < SETTINGS_TTL_MS) return cached.value;
  const { data, error } = await admin.from("billing_settings").select("enforce, launched_at, trial_days, founding_limit").maybeSingle();
  if (error && !isMissingTable(error)) throw new Error(`billing_settings read failed: ${error.code}`);
  const value: BillingSettings = data
    ? { enforce: data.enforce === true, launchedAt: data.launched_at ?? null, trialDays: Number(data.trial_days ?? 30), foundingLimit: Number(data.founding_limit ?? 50) }
    : DEFAULT_BILLING;
  cached = { at: Date.now(), value };
  return value;
}

/** Forget the cached settings after the owner changes them. */
export function resetBillingCache() { cached = null; }

/** Entitlement of any user by id (also used where there is no session, e.g. a Bridge device). */
export async function entitlementForUser(admin: Db, userId: string): Promise<Entitlement> {
  const settings = await billingSettings(admin);
  const user = await admin.from("app_users").select("created_at, is_owner").eq("id", userId).maybeSingle();
  if (user.error) throw new Error(`app_users read failed: ${user.error.code}`);
  const isOwner = user.data?.is_owner === true;
  if (isOwner || !settings.enforce) return entitlement({ isOwner, userCreatedAt: null, settings, subscription: null });
  const sub = await admin.from("subscriptions").select("plan, paid_until, trial_ends_at, founding, promo_code, promo_percent, promo_until").eq("user_id", userId).maybeSingle();
  if (sub.error && !isMissingTable(sub.error)) throw new Error(`subscriptions read failed: ${sub.error.code}`);
  return entitlement({ isOwner: false, userCreatedAt: user.data?.created_at ?? null, settings, subscription: (sub.data as SubscriptionRow | null) ?? null });
}

export async function loadEntitlement(context: UserContext): Promise<Entitlement> {
  if (context.isOwner) return entitlement({ isOwner: true, userCreatedAt: null, settings: await billingSettings(context.admin), subscription: null });
  return entitlementForUser(context.admin, context.ownerId);
}

/** English keys; the UI translates them (ADR 0007). */
const READ_ONLY = msg("Your trial has ended. Choose a plan to add and change data; everything you have stays available.");
const refuse = (code: "read_only" | "upgrade_required" | "account_limit", error: string, extra: Record<string, unknown> = {}) =>
  NextResponse.json({ error, code, ...extra }, { status: 402 });

/** Refuses a change when the trial is over and nothing is paid. Reading, export and deleting stay allowed. */
export async function writeGuard(context: UserContext): Promise<Response | null> {
  const ent = await loadEntitlement(context);
  return ent.readOnly ? refuse("read_only", READ_ONLY) : null;
}

/** Refuses a Pro-only feature on a plan without it. */
export async function featureGuard(context: UserContext, feature: Feature): Promise<Response | null> {
  const ent = await loadEntitlement(context);
  if (ent.readOnly) return refuse("read_only", READ_ONLY);
  return canUse(ent, feature) ? null : refuse("upgrade_required", msg("This feature is part of Pro."), { feature });
}

/** Refuses a new trading account above the plan's limit. */
export async function accountLimitGuard(context: UserContext, existing: number): Promise<Response | null> {
  const ent = await loadEntitlement(context);
  if (ent.readOnly) return refuse("read_only", READ_ONLY);
  const limit = accountLimit(ent);
  return limit !== null && existing >= limit ? refuse("account_limit", msg("Your plan's limit of trading accounts is reached. Pro has no limit."), { limit }) : null;
}
