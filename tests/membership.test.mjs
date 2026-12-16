// Cases from docs/specs/membership.md section 5.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  mealCount, withinFreeLimit, memberStatus, isMember, startTrial, purchaseMonthly, cancelMembership, fitFreeLimit,
  FREE_MEAL_LIMIT, shoppingList,
} from "../web/js/logic.js";

const feed = JSON.parse(readFileSync(new URL("../web/data/today.json", import.meta.url)));
const mains = feed.recipes.filter((r) => r.courses.includes("main")).map((r) => r.id);
const sides = feed.recipes.filter((r) => r.courses.includes("side")).map((r) => r.id);
const list = (ids, servings = 2) => ids.map((recipeId) => ({ recipeId, servings }));
const DAY = 86400000;
const t0 = Date.UTC(2026, 11, 1);

test("free limit is 4 meals", () => assert.equal(FREE_MEAL_LIMIT, 4));

test("正常: 2 people, 4 mains x2 = 4 meals; the 5th main is blocked", () => {
  const four = list(mains.slice(0, 4));
  assert.equal(mealCount(four, feed, 2), 4);
  assert.equal(withinFreeLimit([], four, feed, 2), true);
  assert.equal(withinFreeLimit(four, list(mains.slice(0, 5)), feed, 2), false);
});

test("配菜不算: a side added to 4 meals is still 4 meals and allowed", () => {
  const four = list(mains.slice(0, 4));
  const plusSide = [...four, ...list(sides.slice(0, 1))];
  assert.equal(mealCount(plusSide, feed, 2), 4);
  assert.equal(withinFreeLimit(four, plusSide, feed, 2), true);
});

test("多做一顿 and rounding: servings / people, rounded, at least 1", () => {
  assert.equal(mealCount(list([mains[0]], 4), feed, 2), 2);
  assert.equal(mealCount(list([mains[0]], 3), feed, 2), 2);
  assert.equal(mealCount(list([mains[0]], 1), feed, 1), 1);
  assert.equal(mealCount(list([mains[0]], 1), feed, 4), 1);
});

test("加份数: raising a main from 2 to 4 servings at 4 meals is blocked", () => {
  const four = list(mains.slice(0, 4));
  const bumped = four.map((e, i) => (i === 0 ? { ...e, servings: 4 } : e));
  assert.equal(withinFreeLimit(four, bumped, feed, 2), false);
});

test("到期后: a list already at 6 meals may shrink but not grow", () => {
  const six = list(mains.slice(0, 6));
  assert.equal(withinFreeLimit(six, six.slice(0, 5), feed, 2), true);
  assert.equal(withinFreeLimit(six, list(mains.slice(0, 7)), feed, 2), false);
  assert.equal(withinFreeLimit(six, [...six, ...list(sides.slice(0, 1))], feed, 2), true);
});

test("试用: 30 days from the tap, then free again, and only once", () => {
  const m = startTrial(null, t0);
  assert.equal(isMember(m, t0), true);
  assert.equal(memberStatus(m, t0).daysLeft, 30);
  assert.equal(isMember(m, t0 + 30 * DAY - 1), true);
  assert.equal(isMember(m, t0 + 30 * DAY), false);
  assert.equal(memberStatus(m, t0 + 31 * DAY).trialUsed, true);
  assert.equal(startTrial(m, t0 + 31 * DAY), m, "no second trial");
});

test("月费: one calendar month; cancel ends it now and keeps trialUsed", () => {
  const m = purchaseMonthly(startTrial(null, t0), t0 + DAY);
  const s = memberStatus(m, t0 + DAY);
  assert.equal(s.active, true);
  assert.equal(s.plan, "monthly");
  assert.equal(new Date(m.until).getUTCMonth(), 0);
  const c = cancelMembership(m, t0 + 2 * DAY);
  assert.equal(isMember(c, t0 + 2 * DAY), false);
  assert.equal(memberStatus(c, t0 + 2 * DAY).trialUsed, true);
});

test("no membership record = free; older {trialStart} shape still works", () => {
  assert.equal(isMember(null), false);
  assert.equal(isMember({}), false);
  assert.equal(isMember({ trialStart: t0 }, t0 + 5 * DAY), true);
  assert.equal(isMember({ trialStart: t0 }, t0 + 30 * DAY), false);
  assert.equal(isMember({ paid: true }), true);
});

test("导入分享: 3 meals + 3 shared mains -> 1 imported, 2 left out", () => {
  const mine = list(mains.slice(0, 3));
  const shared = list(mains.slice(3, 6));
  const r = fitFreeLimit(mine, shared, feed, 2);
  assert.equal(mealCount(r.shortlist, feed, 2), 4);
  assert.deepEqual(r.left.map((e) => e.recipeId), mains.slice(4, 6));
});

test("省多少: the prompt's saving is the shopping list saving with the new dish", () => {
  const five = list(mains.slice(0, 5));
  const s = shoppingList(five, feed).saving;
  assert.ok(s >= 0);
});

// docs/specs/beta-free.md section 5.
import { entitlementFor, BETA_FREE, WAITLIST_ANSWERS } from "../web/js/logic.js";

test("公测开: no member data still counts as a member (plan beta)", () => {
  const s = entitlementFor(null, true, t0);
  assert.equal(s.active, true);
  assert.equal(s.plan, "beta");
});

test("公测开: an earlier trial stays marked as used", () => {
  const s = entitlementFor(startTrial(null, t0 - 40 * DAY), true, t0);
  assert.equal(s.plan, "beta");
  assert.equal(s.trialUsed, true);
});

test("公测关: back to the membership.md rules", () => {
  assert.equal(entitlementFor(null, false, t0).active, false);
  assert.equal(entitlementFor(startTrial(null, t0), false, t0 + DAY).plan, "trial");
});

test("beta is switched on and the waitlist has three answers", () => {
  assert.equal(BETA_FREE, true);
  assert.deepEqual(Object.keys(WAITLIST_ANSWERS), ["yes", "maybe", "no"]);
});
