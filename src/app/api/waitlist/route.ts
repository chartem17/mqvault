import { NextResponse, after } from "next/server";
import { WAITLIST_PER_IP, authJson, clientIp, rateLimited, readAuthBody } from "@/lib/auth/auth-api";
import { normalizeEmail } from "@/lib/auth/request-guard";
import { createServerSupabase } from "@/lib/supabase/server";
import { isMissingTable } from "@/lib/supabase/missing-table";
import { capture } from "@/lib/analytics/server";
import { msg } from "@/lib/i18n/core";

export const dynamic = "force-dynamic";

/**
 * POST { email, locale } — early access while sign-up is by invitation (ADR 0027). Rate-limited per IP.
 * The answer is the same whether the e-mail was new or already on the list, so the list cannot be probed.
 */
export async function POST(request: Request) {
  const limited = await rateLimited(WAITLIST_PER_IP, clientIp(request));
  if (limited) return limited;
  const body = await readAuthBody(request);
  const email = normalizeEmail(body?.email);
  if (!email) return authJson({ error: msg("Enter a valid e-mail") }, 400);
  const locale = body?.locale === "uk" ? "uk" : "en";
  const db = createServerSupabase();
  const { error } = await db.from("waitlist").upsert({ email, locale, source: "landing" }, { onConflict: "email", ignoreDuplicates: true });
  if (isMissingTable(error)) return authJson({ error: msg("Early access opens soon") }, 503);
  if (error) return authJson({ error: msg("Could not save. Try again later.") }, 500);
  after(() => capture("waitlist_joined", `waitlist:${email}`));
  return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
}
