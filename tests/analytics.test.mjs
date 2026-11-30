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
