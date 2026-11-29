import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const tour = require("../.tmp-tour-tests/lib/onboarding/tour.js");
const prefs = require("../.tmp-tour-tests/lib/preferences/user-preferences.js");

test("the tour is offered once, only to a workspace with nothing in it", () => {
  assert.equal(tour.shouldOfferTour("new", 0, 0), true);
  assert.equal(tour.shouldOfferTour("new", 1, 0), false, "an existing user is not interrupted");
  assert.equal(tour.shouldOfferTour("new", 0, 5), false);
  assert.equal(tour.shouldOfferTour("skipped", 0, 0), false);
  assert.equal(tour.shouldOfferTour("done", 0, 0), false);
});

test("tour status survives the preference sanitizer; anything else is new", () => {
  assert.equal(prefs.sanitizePreferences({}).tour, "new");
  assert.equal(prefs.sanitizePreferences({ tour: "skipped" }).tour, "skipped");
  assert.equal(prefs.sanitizePreferences({ tour: "done" }).tour, "done");
  assert.equal(prefs.sanitizePreferences({ tour: "hacked" }).tour, "new");
});

test("steps: unique keys, start and end on Home, every step has a title and text", () => {
  const keys = tour.TOUR_STEPS.map(step => step.key);
  assert.equal(new Set(keys).size, keys.length);
  assert.equal(tour.TOUR_STEPS[0].section, "home"); assert.equal(tour.TOUR_STEPS.at(-1).section, "home");
  for (const step of tour.TOUR_STEPS) { assert.ok(step.title.length > 0); assert.ok(step.body.length > 0); }
});

test("every highlighted anchor of the tour exists in the components", async () => {
  const { readFileSync, readdirSync, statSync } = await import("node:fs");
  const { join } = await import("node:path");
  const files = [];
  const walk = dir => { for (const name of readdirSync(dir)) { const path = join(dir, name); if (statSync(path).isDirectory()) walk(path); else if (path.endsWith(".tsx")) files.push(path); } };
  walk("src/components");
  const source = files.map(file => readFileSync(file, "utf8")).join("\n");
  for (const step of tour.TOUR_STEPS) {
    for (const id of step.targets) {
      const literal = source.includes(`data-tour="${id}"`);
      const widget = id.startsWith("widget-") && source.includes("data-tour={`widget-${");
      assert.ok(literal || widget, `${step.key}: no element with data-tour="${id}"`);
    }
  }
});
