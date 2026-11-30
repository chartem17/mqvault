"use client";

/**
 * Analytics for signed-out pages (landing, sign-up), ADR 0026. The visitor id is random per page load and kept
 * only in memory — no cookie, no browser storage — so a visit cannot be followed across days.
 */
let visitor: string | null = null;
let off = false;

export function trackVisit(event: "page_view" | "cta_clicked" | "waitlist_joined", properties: Record<string, string | number | boolean> = {}): void {
  if (off || typeof window === "undefined") return;
  visitor ??= Array.from(crypto.getRandomValues(new Uint8Array(12)), byte => (byte % 36).toString(36)).join("");
  void fetch("/api/visit", {
    method: "POST", credentials: "omit", keepalive: true,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ event, visitor, properties }),
  }).then(response => { if (response.headers.get("X-Analytics") === "off") off = true; }).catch(() => { off = true; });
}
