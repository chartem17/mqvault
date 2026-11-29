import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const e = require("../.tmp-billing-tests/lib/billing/entitlement.js");
const p = require("../.tmp-billing-tests/lib/billing/plans.js");
const c = require("../.tmp-billing-tests/lib/billing/codes.js");
const r = require("../.tmp-billing-tests/lib/billing/referrals.js");

const DAY = 86_400_000;
const NOW = Date.parse("2026-12-15T12:00:00Z");
const on = { enforce: true, launchedAt: "2026-12-01T00:00:00Z", trialDays: 30, foundingLimit: 50 };
const ent = (over = {}) => e.entitlement({ isOwner: false, userCreatedAt: "2026-12-10T00:00:00Z", settings: on, subscription: null, now: NOW, ...over });

test("nobody is limited until billing is enforced; the owner never is", () => {
  assert.equal(ent({ settings: { ...on, enforce: false }, userCreatedAt: "2020-01-01T00:00:00Z" }).readOnly, false);
  assert.equal(ent({ settings: { ...on, enforce: false } }).state, "unenforced");
  assert.deepEqual([ent({ isOwner: true }).state, ent({ isOwner: true }).plan], ["owner", "pro"]);
});

test("trial: Pro for 30 days from sign-up, or from launch for older users", () => {
  const fresh = ent();
  assert.deepEqual([fresh.state, fresh.plan, fresh.daysLeft], ["trial", "pro", 25]);
  const old = ent({ userCreatedAt: "2025-01-01T00:00:00Z" });
  assert.equal(old.state, "trial", "a user from before launch gets the trial from launch");
  assert.equal(old.trialEndsAt, "2026-12-31T00:00:00.000Z");
  const invited = ent({ subscription: { plan: "pro", paid_until: null, trial_ends_at: "2027-02-01T00:00:00Z", founding: false } });
  assert.equal(invited.trialEndsAt, "2027-02-01T00:00:00.000Z", "an invite link's longer trial wins");
});

test("after the trial the workspace is read-only, with no plan", () => {
  const over = ent({ userCreatedAt: "2026-11-01T00:00:00Z", settings: { ...on, launchedAt: "2026-11-01T00:00:00Z" } });
  assert.deepEqual([over.state, over.plan, over.readOnly], ["expired", null, true]);
  assert.equal(e.accountLimit(over), 0);
  assert.equal(e.canUse(over, "bridge"), false);
});

test("paid access gives the plan; founding members get Pro at the Core price", () => {
  const sub = { plan: "core", paid_until: new Date(NOW + 10 * DAY).toISOString(), trial_ends_at: null, founding: false };
  const core = ent({ userCreatedAt: "2026-01-01T00:00:00Z", settings: { ...on, launchedAt: "2026-01-01T00:00:00Z" }, subscription: sub });
  assert.deepEqual([core.state, core.plan, core.daysLeft], ["active", "core", 10]);
  assert.equal(e.accountLimit(core), 2); assert.equal(e.canUse(core, "bridge"), false);
  const founder = ent({ subscription: { ...sub, founding: true } });
  assert.equal(founder.plan, "pro"); assert.equal(e.canUse(founder, "bridge"), true); assert.equal(e.accountLimit(founder), null);
  assert.equal(p.FOUNDING_PRICE.monthly, p.PLANS.core.monthly);
});

test("paid time extends from the later of now and the current end", () => {
  assert.equal(e.extendPaidUntil(null, 30, NOW), new Date(NOW + 30 * DAY).toISOString());
  assert.equal(e.extendPaidUntil(new Date(NOW + 5 * DAY).toISOString(), 30, NOW), new Date(NOW + 35 * DAY).toISOString());
  assert.equal(e.extendPaidUntil(new Date(NOW - 5 * DAY).toISOString(), 30, NOW), new Date(NOW + 30 * DAY).toISOString(), "a lapsed plan starts from now");
});

test("codes: formats and random codes", () => {
  assert.equal(c.normalizePromoCode(" launch20 "), "LAUNCH20");
  assert.equal(c.normalizePromoCode("a"), null); assert.equal(c.normalizePromoCode("DROP TABLE"), null);
  assert.match(c.newReferralCode(), /^[A-HJ-NP-Z2-9]{8}$/);
  assert.ok(c.normalizeInviteToken(c.newInviteToken()));
  assert.equal(c.normalizeReferralCode("abc12345"), "ABC12345");
});

test("referrals: rewards only after the friend paid and the refund window passed, within the yearly cap", () => {
  const rules = { rewardDays: 30, yearlyCap: 2, holdDays: 14 };
  const row = (id, status, paidDaysAgo, flags = [], rewardedDaysAgo = null) => ({ referred_user_id: id, referrer_user_id: "ref", status, first_paid_at: paidDaysAgo === null ? null : new Date(NOW - paidDaysAgo * DAY).toISOString(), rewarded_at: rewardedDaysAgo === null ? null : new Date(NOW - rewardedDaysAgo * DAY).toISOString(), flags });
  const list = [row("signed", "signed_up", null), row("fresh", "paid", 3), row("old", "paid", 20), row("older", "paid", 40), row("flagged", "paid", 30, ["burst"]), row("done", "rewarded", 60, [], 30)];
  assert.deepEqual(r.dueRewards(list, rules, NOW).map(x => x.referred_user_id), ["older"], "cap 2, one already rewarded this year → one more, oldest first");
  assert.deepEqual(r.dueRewards(list, { ...rules, yearlyCap: 5 }, NOW).map(x => x.referred_user_id), ["older", "old"], "signed-up only, inside the refund window or flagged → nothing");
});

test("referral flags: same private domain, sign-up bursts, plus aliases", () => {
  assert.deepEqual(r.referralFlags({ referrerEmail: "a@firm.io", friendEmail: "b@firm.io", signUpsOnCodeLastDay: 0 }), ["same_private_domain"]);
  assert.deepEqual(r.referralFlags({ referrerEmail: "a@gmail.com", friendEmail: "b@gmail.com", signUpsOnCodeLastDay: 0 }), []);
  assert.deepEqual(r.referralFlags({ referrerEmail: "a@gmail.com", friendEmail: "a+2@gmail.com", signUpsOnCodeLastDay: 7 }), ["burst", "plus_alias"]);
});
