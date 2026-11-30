import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { captureBody, cleanPath, cleanProperties, isAnalyticsEvent } = require("../.tmp-analytics-tests/lib/analytics/events.js");

test("only listed events pass", () => {
  assert.equal(isAnalyticsEvent("page_view"), true);
  assert.equal(isAnalyticsEvent("trade_pnl"), false);
  assert.equal(isAnalyticsEvent(42), false);
});

test("paths lose ids, queries and fragments", () => {
  assert.equal(cleanPath("/journal?account=abc#x"), "/journal");
  assert.equal(cleanPath("/accounts/7f3c2a1e-1111-2222-3333-444455556666"), "/accounts/:id");
  assert.equal(cleanPath("/trades/12345/"), "/trades/:id");
  assert.equal(cleanPath("/"), "/");
  assert.equal(cleanPath("https://evil.example/x"), null);
  assert.equal(cleanPath("//evil.example"), null);
  assert.equal(cleanPath("/a b"), null);
});

test("properties keep only allowed, small, plain values", () => {
  assert.deepEqual(cleanProperties({ path: "/pricing?ref=X", reason: "read_only", email: "a@b.c", pnl: 120, count: 3, step: 2.5, plan: "pro" }), { path: "/pricing", reason: "read_only", count: 3, plan: "pro" });
  assert.deepEqual(cleanProperties({ reason: "<script>" }), {});
  assert.deepEqual(cleanProperties(null), {});
  assert.deepEqual(cleanProperties(["x"]), {});
});

test("capture body hides the IP and maps page views", () => {
  const body = captureBody("phc_key", "page_view", "abc", { path: "/journal" }, new Date("2026-11-29T10:00:00Z"));
  assert.equal(body.event, "$pageview");
  assert.equal(body.distinct_id, "abc");
  assert.equal(body.properties.$geoip_disable, true);
  assert.equal(body.properties.$ip, null);
  assert.equal(body.properties.$pathname, "/journal");
  assert.equal(body.timestamp, "2026-11-29T10:00:00.000Z");
});

const { requestContext, countryFrom, languageFrom, sessionIdFrom } = require("../.tmp-analytics-tests/lib/analytics/context.js");

test("request context: country, device, browser, system and language from headers only", () => {
  const headers = {
    "x-vercel-ip-country": "ua",
    "user-agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
    "accept-language": "uk-UA,uk;q=0.9,en;q=0.8",
    "host": "mqvault.vercel.app",
    "x-forwarded-for": "203.0.113.7",
  };
  assert.deepEqual(requestContext(name => headers[name] ?? null), { country: "UA", device: "Mobile", browser: "Safari", os: "iOS", language: "uk", host: "mqvault.vercel.app" });
  const desktop = requestContext(name => ({ "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36 Edg/140.0" })[name] ?? null);
  assert.deepEqual(desktop, { device: "Desktop", browser: "Edge", os: "Windows" });
  assert.equal(countryFrom("XX"), undefined);
  assert.equal(countryFrom("T1"), undefined);
  assert.equal(countryFrom("USA"), undefined);
  assert.equal(languageFrom("*"), undefined);
  assert.equal(languageFrom("en"), "en");
});

test("session ids must be UUID v7", () => {
  assert.equal(sessionIdFrom("0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b"), "0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b");
  assert.equal(sessionIdFrom("0193a1b2-c3d4-4e5f-8a9b-0c1d2e3f4a5b"), undefined);
  assert.equal(sessionIdFrom("x"), undefined);
  assert.equal(sessionIdFrom(42), undefined);
});

test("capture body adds the visit context, never the IP", () => {
  const body = captureBody("phc_key", "page_view", "abc", { path: "/landing", utm_source: "instagram", referrer: "t.me" }, new Date("2026-11-30T10:00:00Z"), { country: "PL", device: "Desktop", browser: "Chrome", os: "Windows", language: "pl", host: "mqvault.vercel.app" }, "0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b");
  const p = body.properties;
  assert.equal(p.$geoip_country_code, "PL");
  assert.equal(p.$device_type, "Desktop");
  assert.equal(p.$browser, "Chrome");
  assert.equal(p.$os, "Windows");
  assert.equal(p.$browser_language, "pl");
  assert.equal(p.$host, "mqvault.vercel.app");
  assert.equal(p.$current_url, "https://mqvault.vercel.app/landing");
  assert.equal(p.$referring_domain, "t.me");
  assert.equal(p.referrer, undefined);
  assert.equal(p.utm_source, "instagram");
  assert.equal(p.$session_id, "0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b");
  assert.equal(p.$ip, null);
  assert.equal(JSON.stringify(body).includes("203.0.113"), false);
  const plain = captureBody("phc_key", "signed_up", "abc", {}, new Date(), {});
  assert.equal(plain.properties.$session_id, undefined);
  assert.equal(plain.properties.$geoip_country_code, undefined);
});
