import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { fetchAllPages } = require("../.tmp-fetch-all-tests/lib/supabase/fetch-all.js");

/** A fake table that, like Supabase, returns at most `cap` rows per request. */
const table = (count, cap = 1000) => {
  const rows = Array.from({ length: count }, (_, i) => i);
  const calls = [];
  const page = async (from, to) => { calls.push([from, to]); return { data: rows.slice(from, Math.min(to + 1, from + cap)), error: null }; };
  return { page, calls };
};

test("reads all 2500 rows, not the first 1000", async () => {
  const { page } = table(2500);
  const result = await fetchAllPages(page);
  assert.equal(result.data.length, 2500);
  assert.deepEqual(result.data.slice(998, 1002), [998, 999, 1000, 1001], "no gaps or repeats at page edges");
  assert.equal(result.truncated, false);
});

test("a server cap below the page size still reads everything", async () => {
  const { page } = table(2500, 300);
  assert.equal((await fetchAllPages(page)).data.length, 2500);
});

test("exactly one full page, empty table, and the max-rows guard", async () => {
  assert.equal((await fetchAllPages(table(1000).page)).data.length, 1000);
  assert.deepEqual((await fetchAllPages(table(0).page)).data, []);
  const capped = await fetchAllPages(table(5000).page, { maxRows: 2000 });
  assert.equal(capped.data.length, 2000); assert.equal(capped.truncated, true);
});

test("an error stops the read and is returned", async () => {
  let n = 0;
  const result = await fetchAllPages(async () => (++n === 2 ? { data: null, error: new Error("boom") } : { data: Array(1000).fill(0), error: null }));
  assert.equal(result.error.message, "boom"); assert.equal(result.data.length, 1000);
});
