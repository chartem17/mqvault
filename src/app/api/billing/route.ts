import { NextResponse } from "next/server";
import { resolveUser } from "@/lib/auth/current-user";
import { billingSettings, loadEntitlement } from "@/lib/billing/server";
import { FOUNDING_PRICE, PLANS } from "@/lib/billing/plans";
import { isMissingTable } from "@/lib/supabase/missing-table";

export const dynamic = "force-dynamic";
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

/** GET → the user's plan, trial and prices, plus founding places left (ADR 0025). */
export async function GET(request: Request) {
  const context = await resolveUser(request);
  if (context instanceof Response) return context;
  try {
    const [entitlement, settings, founding] = await Promise.all([
      loadEntitlement(context),
      billingSettings(context.admin),
      context.admin.from("subscriptions").select("user_id", { count: "exact", head: true }).eq("founding", true),
    ]);
    const available = !founding.error || !isMissingTable(founding.error);
    const taken = founding.count ?? 0;
    return json({
      available, enforced: settings.enforce, entitlement, plans: PLANS, foundingPrice: FOUNDING_PRICE,
      founding: { limit: settings.foundingLimit, taken, left: Math.max(0, settings.foundingLimit - taken) },
      trialDays: settings.trialDays,
    });
  } catch (error) {
    console.error("GET /billing", error instanceof Error ? error.message : "unknown");
    return json({ error: "Billing is temporarily unavailable" }, 503);
  }
}
