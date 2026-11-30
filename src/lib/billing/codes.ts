/**
 * Formats of promo codes, invite tokens and referral codes (ADR 0025), mirrored by the database checks.
 * Pure; random values come from Web Crypto (available in Node 20+ and browsers).
 */
const PROMO = /^[A-Z0-9_-]{3,32}$/;
const INVITE = /^[A-Za-z0-9_-]{12,64}$/;
const REFERRAL = /^[A-Z0-9]{6,16}$/;
/** No 0/O/1/I: codes are read aloud and typed from screenshots. */
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function normalizePromoCode(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const code = value.trim().toUpperCase();
  return PROMO.test(code) ? code : null;
}
export function normalizeInviteToken(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const token = value.trim();
  return INVITE.test(token) ? token : null;
}
export function normalizeReferralCode(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const code = value.trim().toUpperCase();
  return REFERRAL.test(code) ? code : null;
}

function randomFrom(alphabet: string, length: number): string {
  const bytes = new Uint8Array(length);
  globalThis.crypto.getRandomValues(bytes);
  // 256 % 32 = 0, so every character is equally likely.
  return Array.from(bytes, byte => alphabet[byte % alphabet.length]).join("");
}
export const newReferralCode = () => randomFrom(ALPHABET, 8);
export const newInviteToken = () => randomFrom(`${ALPHABET}abcdefghjkmnpqrstuvwxyz`, 24);
