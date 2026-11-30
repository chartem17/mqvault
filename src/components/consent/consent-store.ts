"use client";

import { useSyncExternalStore } from "react";
import {
  CONSENT_MAX_AGE, SESSION_KEY, VISITOR_COOKIE, consentCookie, cookieValue, isVisitorId, nextSession, randomVisitorId, readConsent,
  type ConsentChoice, type StoredSession,
} from "@/lib/consent/consent";

/** Browser side of cookie consent (ADR 0030): the stored choice, and the analytics ids that exist only with it. */
const CHANGED = "tv-consent-changed";
const OPEN = "tv-consent-open";

export function currentConsent(): ConsentChoice | null {
  if (typeof document === "undefined") return null;
  return readConsent(document.cookie);
}

const secure = () => typeof location !== "undefined" && location.protocol === "https:";

export function saveConsent(choice: ConsentChoice): void {
  document.cookie = consentCookie(choice, secure());
  if (choice === "denied") {
    document.cookie = `${VISITOR_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax`;
    try { sessionStorage.removeItem(SESSION_KEY); } catch { /* storage may be blocked */ }
  }
  window.dispatchEvent(new Event(CHANGED));
}

/** Shows the banner again, for the "Cookie settings" links. */
export function openConsentSettings(): void {
  window.dispatchEvent(new Event(OPEN));
}

export function onConsentOpen(listener: () => void): () => void {
  window.addEventListener(OPEN, listener);
  return () => window.removeEventListener(OPEN, listener);
}

function subscribe(listener: () => void): () => void {
  window.addEventListener(CHANGED, listener);
  return () => window.removeEventListener(CHANGED, listener);
}

/** `undefined` while rendering on the server, so the banner never flashes before the cookie is read. */
export function useConsent(): ConsentChoice | null | undefined {
  return useSyncExternalStore(subscribe, currentConsent, () => undefined);
}

const random = (length: number) => crypto.getRandomValues(new Uint8Array(length));

/** The visitor id kept between visits, only with consent; otherwise null and the page uses a one-off id. */
export function persistentVisitorId(): string | null {
  if (currentConsent() !== "granted") return null;
  const saved = cookieValue(document.cookie, VISITOR_COOKIE);
  if (isVisitorId(saved)) return saved;
  const created = randomVisitorId(random(16));
  document.cookie = `${VISITOR_COOKIE}=${created}; Path=/; Max-Age=${CONSENT_MAX_AGE}; SameSite=Lax${secure() ? "; Secure" : ""}`;
  return created;
}

/** The current session id (UUID v7), only with consent. Renewed after 30 idle minutes. */
export function analyticsSessionId(): string | undefined {
  if (currentConsent() !== "granted") return undefined;
  try {
    let stored: StoredSession | null = null;
    try { stored = JSON.parse(sessionStorage.getItem(SESSION_KEY) ?? "null") as StoredSession | null; } catch { stored = null; }
    const session = nextSession(stored, Date.now(), random(10));
    sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
    return session.id;
  } catch {
    return undefined;
  }
}
