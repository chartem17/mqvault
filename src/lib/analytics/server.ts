import { createHmac } from "node:crypto";
import { headers } from "next/headers";
import { requestContext, sessionIdFrom, type RequestContext } from "./context";
import { captureBody, cleanProperties, type AnalyticsEvent } from "./events";

/**
 * Server-side forwarding to PostHog (ADR 0026). Off unless POSTHOG_KEY is set. The browser never talks to PostHog:
 * no cookies, no third-party script, CSP unchanged. The person is a keyed hash of the user id, never the id or e-mail.
 */
const HOST = () => (process.env.POSTHOG_HOST || "https://eu.i.posthog.com").replace(/\/+$/, "");

export function analyticsEnabled(): boolean {
  return Boolean(process.env.POSTHOG_KEY);
}

export function analyticsId(userId: string): string {
  const salt = process.env.ANALYTICS_SALT || process.env.SUPABASE_SECRET_KEY || "mqvault";
  return createHmac("sha256", salt).update(`user:${userId}`).digest("hex").slice(0, 32);
}

/** Country, device and language of the request being handled (ADR 0030); empty outside a request. */
async function currentContext(): Promise<RequestContext> {
  try {
    const list = await headers();
    return requestContext(name => list.get(name));
  } catch {
    return {};
  }
}

/**
 * Fire-and-forget; analytics never breaks or slows a real request for more than a moment. `session` is the
 * visitor's session id, sent by the page only after they accepted analytics cookies.
 */
export async function capture(event: AnalyticsEvent, userId: string, properties: unknown = {}, session?: unknown): Promise<void> {
  const key = process.env.POSTHOG_KEY;
  if (!key) return;
  const context = await currentContext();
  try {
    await fetch(`${HOST()}/i/v0/e/`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(captureBody(key, event, analyticsId(userId), cleanProperties(properties), new Date(), context, sessionIdFrom(session))),
      signal: AbortSignal.timeout(1500),
    });
  } catch {
    // Dropped on purpose: a missed event is better than a failed save.
  }
}
