import { NextResponse } from "next/server";
import { resolveUser } from "@/lib/auth/current-user";
import { isAnalyticsEvent } from "@/lib/analytics/events";
import { analyticsEnabled, capture } from "@/lib/analytics/server";

export const dynamic = "force-dynamic";
const CLIENT_EVENTS = new Set(["page_view", "tour_started", "tour_finished", "tour_skipped", "upgrade_dialog_shown", "referral_link_copied"]);

/** POST { event, properties } from the app's own pages → PostHog via the server (ADR 0026). 204 either way. */
export async function POST(request: Request) {
  const context = await resolveUser(request);
  if (context instanceof Response) return context;
  if (!analyticsEnabled()) return new NextResponse(null, { status: 204, headers: { "X-Analytics": "off" } });
  const body = await request.json().catch(() => null) as { event?: unknown; properties?: unknown; session?: unknown } | null;
  if (!body || !isAnalyticsEvent(body.event) || !CLIENT_EVENTS.has(body.event)) return NextResponse.json({ error: "Unknown event" }, { status: 400 });
  await capture(body.event, context.ownerId, body.properties, body.session);
  return new NextResponse(null, { status: 204 });
}
