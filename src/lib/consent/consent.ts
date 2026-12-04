/**
 * Cookie consent (ADR 0031). Necessary storage (sign-in, settings) is always on and needs no consent. Analytics
 * cookies — a visitor id kept between visits and a session id — exist only after the visitor accepts.
 * The choice itself is kept in a small cookie, which is necessary storage.
 */
export type ConsentChoice = "granted" | "denied";

export const CONSENT_COOKIE = "tv_consent";
export const VISITOR_COOKIE = "tv_vid";
export const SESSION_KEY = "tv_session";
/** Bump when what "accept" covers changes: everyone is asked again. */
export const CONSENT_VERSION = 1;
export const CONSENT_MAX_AGE = 60 * 60 * 24 * 365;
export const SESSION_IDLE_MS = 30 * 60 * 1000;

/** The stored choice from a `document.cookie` string; an older version or anything malformed counts as no choice. */
export function readConsent(cookieHeader: string): ConsentChoice | null {
  const value = cookieValue(cookieHeader, CONSENT_COOKIE);
  const match = /^(\d+)\.(granted|denied)$/.exec(value ?? "");
  return match && Number(match[1]) === CONSENT_VERSION ? match[2] as ConsentChoice : null;
}

export function consentCookie(choice: ConsentChoice, secure: boolean): string {
  return `${CONSENT_COOKIE}=${CONSENT_VERSION}.${choice}; Path=/; Max-Age=${CONSENT_MAX_AGE}; SameSite=Lax${secure ? "; Secure" : ""}`;
}

export function cookieValue(cookieHeader: string, name: string): string | null {
  for (const part of cookieHeader.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) {
      try { return decodeURIComponent(rest.join("=")); } catch { return null; }
    }
  }
  return null;
}

/** A visitor id: 12–40 lowercase letters and digits, the shape /api/visit accepts. */
export function isVisitorId(value: string | null | undefined): value is string {
  return typeof value === "string" && /^[a-z0-9]{12,40}$/.test(value);
}

export function randomVisitorId(bytes: Uint8Array): string {
  return Array.from(bytes, byte => (byte % 36).toString(36)).join("");
}

/** UUID v7: 48 bits of milliseconds, then random bits with the version and variant set. `random` needs 10 bytes. */
export function uuidv7(now: number, random: Uint8Array): string {
  const bytes = new Uint8Array(16);
  let time = Math.max(0, Math.floor(now));
  for (let i = 5; i >= 0; i -= 1) { bytes[i] = time % 256; time = Math.floor(time / 256); }
  bytes.set(random.slice(0, 10), 6);
  bytes[6] = 0x70 | (bytes[6] & 0x0f);
  bytes[8] = 0x80 | (bytes[8] & 0x3f);
  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export type StoredSession = { id: string; seen: number };

/** Keeps the session while the visitor is active; after 30 idle minutes a new one starts. */
export function nextSession(stored: StoredSession | null, now: number, random: Uint8Array): StoredSession {
  if (stored && typeof stored.id === "string" && Number.isFinite(stored.seen) && now - stored.seen < SESSION_IDLE_MS && now >= stored.seen) return { id: stored.id, seen: now };
  return { id: uuidv7(now, random), seen: now };
}
