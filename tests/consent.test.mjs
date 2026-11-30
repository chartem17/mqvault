import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { readConsent, consentCookie, uuidv7, nextSession, isVisitorId, randomVisitorId, SESSION_IDLE_MS, CONSENT_VERSION } = require("../.tmp-consent-tests/lib/consent/consent.js");

test("consent is read only from the current version", () => {
  assert.equal(readConsent(`a=1; tv_consent=${CONSENT_VERSION}.granted; b=2`), "granted");
  assert.equal(readConsent(`tv_consent=${CONSENT_VERSION}.denied`), "denied");
  assert.equal(readConsent("tv_consent=0.granted"), null);
  assert.equal(readConsent("tv_consent=yes"), null);
  assert.equal(readConsent(""), null);
});

test("the consent cookie is first-party, a year long and secure on https", () => {
  const cookie = consentCookie("granted", true);
  assert.match(cookie, /^tv_consent=\d+\.granted; Path=\/; Max-Age=31536000; SameSite=Lax; Secure$/);
  assert.equal(consentCookie("denied", false).includes("Secure"), false);
  assert.equal(readConsent(cookie.split(";")[0]), "granted");
});

test("uuid v7 carries the time and the version bits", () => {
  const id = uuidv7(Date.UTC(2026, 10, 30, 12), new Uint8Array(10).fill(255));
  assert.match(id, /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.equal(parseInt(id.replace(/-/g, "").slice(0, 12), 16), Date.UTC(2026, 10, 30, 12));
});

test("a session lasts while the visitor is active and renews after 30 idle minutes", () => {
  const random = new Uint8Array(10);
  const first = nextSession(null, 1_000_000, random);
  const same = nextSession(first, 1_000_000 + SESSION_IDLE_MS - 1, random);
  assert.equal(same.id, first.id);
  const renewed = nextSession(same, same.seen + SESSION_IDLE_MS, random);
  assert.notEqual(renewed.id, first.id);
  assert.notEqual(nextSession({ id: "x", seen: NaN }, 5, random).id, "x");
});

test("visitor ids have the shape the server accepts", () => {
  const id = randomVisitorId(new Uint8Array(16).fill(7));
  assert.equal(isVisitorId(id), true);
  assert.equal(isVisitorId("short"), false);
  assert.equal(isVisitorId("UPPER123456789"), false);
});
