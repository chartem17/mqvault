import { NextResponse } from "next/server";
import { createServerSupabase } from "@/lib/supabase/server";
import { billingSettings } from "@/lib/billing/server";
import { isMissingTable } from "@/lib/supabase/missing-table";

export const dynamic = "force-dynamic";

/** GET → founding places left, for the landing page (public, cached for a minute). Nothing personal. */
export async function GET() {
  const db = createServerSupabase();
  const [settings, taken] = await Promise.all([billingSettings(db).catch(() => null), db.from("subscriptions").select("user_id", { count: "exact", head: true }).eq("founding", true)]);
  if (!settings || (taken.error && !isMissingTable(taken.error))) return NextResponse.json({ error: "Unavailable" }, { status: 503 });
  const count = taken.count ?? 0;
  return NextResponse.json({ limit: settings.foundingLimit, taken: count, left: Math.max(0, settings.foundingLimit - count) }, { headers: { "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300" } });
}
