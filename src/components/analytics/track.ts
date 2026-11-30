"use client";

import { analyticsSessionId } from "@/components/consent/consent-store";

/**
 * Sends a product event to our own /api/analytics (ADR 0026). A session id goes along only after the person
 * accepted analytics cookies (ADR 0030). When the server answers that analytics is off,
 * the page stops sending for the rest of the visit. Never throws.
 */
let off = false;

export function track(event: string, properties: Record<string, string | number | boolean> = {}): void {
  if (off || typeof window === "undefined") return;
  void fetch("/api/analytics", {
    method: "POST", credentials: "same-origin", keepalive: true,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ event, properties, session: analyticsSessionId() }),
  }).then(response => { if (response.headers.get("X-Analytics") === "off" || response.status === 401) off = true; }).catch(() => { off = true; });
}
