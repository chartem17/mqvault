import { NextResponse } from "next/server";
import { isAnalyticsEvent } from "@/lib/analytics/events";
import { analyticsEnabled, capture } from "@/lib/analytics/server";

export const dynamic = "force-dynamic";
/** Events a signed-out visitor can send, and the pages they can come from. */
const VISIT_EVENTS = new Set(["page_view", "cta_clicked", "waitlist_joined"]);
const VISIT_PATHS = new Set(["/", "/landing", "/signup", "/login"]);
const VISITOR = /^[a-z0-9]{8,40}$/;

/**
 * POST { event, visitor, session?, properties } from the landing and sign-up pages (ADR 0026, 0030). `visitor` is
 * a random id made per page load, or kept in a cookie once the visitor accepted analytics cookies; the server
 * forwards a hash of it. 204 either way.
 */
export async function POST(request: Request) {
  if (!analyticsEnabled()) return new NextResponse(null, { status: 204, headers: { "X-Analytics": "off" } });
  const body = await request.json().catch(() => null) as { event?: unknown; visitor?: unknown; session?: unknown; properties?: { path?: unknown } & Record<string, unknown> } | null;
  if (!body || !isAnalyticsEvent(body.event) || !VISIT_EVENTS.has(body.event) || typeof body.visitor !== "string" || !VISITOR.test(body.visitor)) return NextResponse.json({ error: "Unknown event" }, { status: 400 });
  if (body.event === "page_view" && !(typeof body.properties?.path === "string" && VISIT_PATHS.has(body.properties.path))) return NextResponse.json({ error: "Unknown page" }, { status: 400 });
  await capture(body.event, `visit:${body.visitor}`, body.properties ?? {}, body.session);
  return new NextResponse(null, { status: 204 });
}
