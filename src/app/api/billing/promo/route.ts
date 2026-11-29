import { NextResponse, after } from "next/server";
import { capture } from "@/lib/analytics/server";
import { resolveUser } from "@/lib/auth/current-user";
import { normalizePromoCode } from "@/lib/billing/codes";
import { loadEntitlement } from "@/lib/billing/server";
import { msg } from "@/lib/i18n/core";

export const dynamic = "force-dynamic";
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

/**
 * POST { code } → the % discount is kept on the subscription and applied at checkout (ADR 0025).
 * One redemption per code and user; founding members already have their price, so no promo on top.
 */
export async function POST(request: Request) {
  const context = await resolveUser(request);
  if (context instanceof Response) return context;
  const body = await request.json().catch(() => null) as { code?: unknown } | null;
  const code = normalizePromoCode(body?.code);
  if (!code) return json({ error: msg("Enter a valid promo code") }, 400);
  const ent = await loadEntitlement(context);
  if (ent.founding) return json({ error: msg("Founding members already have the lowest price") }, 409);
  const { data, error } = await context.admin.rpc("redeem_promo_code", { p_code: code, p_user: context.ownerId });
  if (error?.code === "P0001") return json({ error: msg("You have already used this code") }, 409);
  if (error) return json({ error: msg("Promo codes are not available yet") }, 503);
  const promo = data as { code: string | null; percent_off: number; plans: string[]; duration_months: number; valid_until: string | null } | null;
  if (!promo?.code) return json({ error: msg("This code is not valid or has expired") }, 404);
  const { error: saveError } = await context.admin.from("subscriptions").upsert({
    user_id: context.ownerId, promo_code: promo.code, promo_percent: promo.percent_off, promo_until: promo.valid_until, updated_at: new Date().toISOString(),
  }, { onConflict: "user_id" });
  if (saveError) return json({ error: msg("Could not save the promo code") }, 500);
  after(() => capture("promo_applied", context.ownerId, { count: promo.percent_off }));
  return json({ promo: { code: promo.code, percent: promo.percent_off, months: promo.duration_months, plans: promo.plans, until: promo.valid_until } });
}
