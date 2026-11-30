import type { RequestContext } from "./context";

/**
 * Product analytics events (ADR 0026). Only names from this list and a few plain properties are ever sent:
 * no trade data, no amounts of the user's money, no e-mail, no query strings.
 */
export const ANALYTICS_EVENTS = [
  "page_view",
  "signed_up",
  "tour_started", "tour_finished", "tour_skipped",
  "account_created", "trade_added", "trades_imported",
  "upgrade_dialog_shown", "promo_applied", "referral_link_copied",
  "plan_granted",
  // Signed-out visitors (landing, sign-up): see /api/visit.
  "cta_clicked", "waitlist_joined",
] as const;
export type AnalyticsEvent = (typeof ANALYTICS_EVENTS)[number];

const EVENT_SET = new Set<string>(ANALYTICS_EVENTS);
const PROPERTY_KEYS = new Set(["path", "reason", "plan", "kind", "source", "step", "count", "utm_source", "utm_medium", "utm_campaign", "referrer"]);
const MAX_TEXT = 80;

export function isAnalyticsEvent(value: unknown): value is AnalyticsEvent {
  return typeof value === "string" && EVENT_SET.has(value);
}

/**
 * A page path without ids, queries or fragments: `/journal/7f3c…` → `/journal/:id`.
 * Anything that is not a plain path becomes null.
 */
export function cleanPath(value: unknown): string | null {
  if (typeof value !== "string" || !value.startsWith("/") || value.startsWith("//")) return null;
  const path = value.split(/[?#]/)[0].slice(0, 200);
  const parts = path.split("/").map(part => (/^[0-9a-f-]{8,}$/i.test(part) || /^\d+$/.test(part) || part.length > 40 ? ":id" : part));
  const joined = parts.join("/").replace(/\/+$/, "");
  return /^[a-z0-9/:_-]*$/i.test(joined) ? joined || "/" : null;
}

/** Keeps only allowed keys with short text, whole numbers or booleans; `path` is cleaned. */
export function cleanProperties(input: unknown): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {};
  if (!input || typeof input !== "object" || Array.isArray(input)) return out;
  for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
    if (!PROPERTY_KEYS.has(key)) continue;
    if (key === "path") { const path = cleanPath(value); if (path) out.path = path; continue; }
    if (typeof value === "boolean") out[key] = value;
    else if (typeof value === "number" && Number.isInteger(value) && Math.abs(value) < 1_000_000) out[key] = value;
    else if (typeof value === "string" && /^[\w .:/-]{1,80}$/.test(value)) out[key] = value.slice(0, MAX_TEXT);
  }
  return out;
}

/**
 * Body for PostHog's capture endpoint. PostHog's own GeoIP is off and no IP is sent: the request comes from our
 * server, and the country, device and language (ADR 0030) are filled in by us from the request headers.
 * `session` is the visitor's own session id, present only after they accepted analytics cookies.
 */
export function captureBody(apiKey: string, event: AnalyticsEvent, distinctId: string, properties: Record<string, string | number | boolean>, now: Date, context: RequestContext = {}, session?: string) {
  const { referrer, ...rest } = properties;
  const path = typeof rest.path === "string" ? rest.path : undefined;
  return {
    api_key: apiKey,
    event: event === "page_view" ? "$pageview" : event,
    distinct_id: distinctId,
    timestamp: now.toISOString(),
    properties: {
      ...rest,
      ...(path ? { $pathname: path, $current_url: context.host ? `https://${context.host}${path}` : path } : {}),
      ...(context.host ? { $host: context.host } : {}),
      ...(typeof referrer === "string" ? { $referring_domain: referrer } : {}),
      ...(context.country ? { $geoip_country_code: context.country } : {}),
      ...(context.device ? { $device_type: context.device } : {}),
      ...(context.browser ? { $browser: context.browser } : {}),
      ...(context.os ? { $os: context.os } : {}),
      ...(context.language ? { $browser_language: context.language } : {}),
      ...(session ? { $session_id: session } : {}),
      $geoip_disable: true, $ip: null, $process_person_profile: false, $lib: "mqvault-server",
    },
  };
}
