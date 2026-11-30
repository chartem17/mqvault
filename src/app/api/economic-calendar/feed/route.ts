import { NextResponse } from "next/server";
import { createServerSupabase } from "@/lib/supabase/server";
import { safeEqual } from "@/lib/auth/safe-equal";
import { parseFeedQuery, toFeedEvent, type FeedRecord } from "@/lib/news/economic-calendar";

export const dynamic = "force-dynamic";
const MAX_EVENTS = 2000;
const MIN_TOKEN_LENGTH = 32;
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

/**
 * GET /api/economic-calendar/feed?from=&to=&currencies=&impact=&changed_since= — the MT5 calendar for the owner's
 * Telegram bot (ADR 0029). Read-only; its own token `CALENDAR_FEED_TOKEN` (`Authorization: Bearer`), separate from
 * the EA's write token, so a leaked bot token cannot change the calendar. No session: this path alone is let
 * through for GET (request-guard). Data is the owner's private MT5 calendar (license_scope private) — the bot is his.
 */
export async function GET(request: Request) {
  const token = process.env.CALENDAR_FEED_TOKEN ?? "";
  if (token.length < MIN_TOKEN_LENGTH) return json({ error: "Calendar feed is not configured" }, 503);
  const header = request.headers.get("authorization") ?? "";
  const provided = header.length <= 512 && header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!(await safeEqual(provided, token))) {
    await new Promise(resolve => setTimeout(resolve, 500));
    return json({ error: "Invalid token" }, 401);
  }

  const now = new Date();
  const parsed = parseFeedQuery(new URL(request.url).searchParams, now);
  if ("error" in parsed) return json({ error: parsed.error }, 400);
  const { query } = parsed;

  const db = createServerSupabase();
  let select = db
    .from("news_events")
    .select("id, title, country, currency, impact, event_time, actual, forecast, previous, event_type, all_day, tentative, actual_value, forecast_value, previous_value, revised_previous_value, forecast_suspect, source, updated_at, event_code, source_series_id, unit")
    .eq("source", "mt5")
    .in("impact", query.impacts)
    .gte("event_time", query.from.toISOString())
    .lt("event_time", query.to.toISOString())
    .order("event_time", { ascending: true })
    .limit(MAX_EVENTS + 1);
  if (query.currencies) select = select.in("currency", query.currencies);
  if (query.changedSince) select = select.gt("updated_at", query.changedSince.toISOString());
  const { data, error } = await select;
  if (error) {
    console.error("GET /api/economic-calendar/feed error:", error.message);
    return json({ error: "Failed to fetch calendar" }, 500);
  }
  const rows = (data ?? []) as FeedRecord[];
  const events = rows.slice(0, MAX_EVENTS).map(toFeedEvent);
  // The newest change seen: the bot passes it back as changed_since on the next poll.
  const cursor = events.reduce<string | null>((latest, event) => event.updatedAt && (!latest || event.updatedAt > latest) ? event.updatedAt : latest, null);
  return json({ serverTime: now.toISOString(), cursor, truncated: rows.length > MAX_EVENTS, events });
}
