"use client";

import { analyticsSessionId, persistentVisitorId } from "@/components/consent/consent-store";

/**
 * Analytics for signed-out pages (landing, sign-up), ADR 0026 and 0031. Without cookie consent the visitor id is
 * random per page load and kept only in memory, so a visit cannot be followed across days. After the visitor
 * accepts analytics cookies, the id lives in a cookie and a session id is sent along.
 */
let pageVisitor: string | null = null;
let off = false;

export function trackVisit(event: "page_view" | "cta_clicked" | "waitlist_joined", properties: Record<string, string | number | boolean> = {}): void {
  if (off || typeof window === "undefined") return;
  pageVisitor ??= Array.from(crypto.getRandomValues(new Uint8Array(12)), byte => (byte % 36).toString(36)).join("");
  const visitor = persistentVisitorId() ?? pageVisitor;
  void fetch("/api/visit", {
    method: "POST", credentials: "omit", keepalive: true,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ event, visitor, session: analyticsSessionId(), properties }),
  }).then(response => { if (response.headers.get("X-Analytics") === "off") off = true; }).catch(() => { off = true; });
}
