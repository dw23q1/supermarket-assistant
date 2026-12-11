import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { filterRecipes, rankRecipes, normalizeFilters, availableCuisines, tagName, DEAL_MODES, healthScore, shoppingList, recipeCost, encodeShare, decodeShare, mergeShortlist, completeCooking } from "../web/js/logic.js";

const feed = JSON.parse(readFileSync(new URL("../web/data/today.json", import.meta.url)));

test("halal filter", () => {
  const out = filterRecipes(feed.recipes, { servings: 2, halal: true });
  assert.ok(out.length > 0);
  assert.ok(out.every((r) => r.halal));
});

test("特价只排序不筛选: both modes show every dish, including ones with no real deal", () => {
  assert.deepEqual(DEAL_MODES.map((m) => m.label), ["特价优先", "无特价"]);
  assert.ok(feed.recipes.some((r) => r.dealLevel === 0), "fixture needs a dish with no deal");
  for (const deals of ["first", "off"]) assert.equal(filterRecipes(feed.recipes, { deals }).length, feed.recipes.length);
});

test("特价优先 ranks by the daily (savings) score; 无特价 ranks by protein per calorie", () => {
  const first = rankRecipes(feed.recipes, {}, { deals: "first" });
  for (let i = 1; i < first.length; i++) assert.ok(first[i - 1].score >= first[i].score);
  const off = rankRecipes(feed.recipes, {}, { deals: "off" });
  for (let i = 1; i < off.length; i++) assert.ok(healthScore(off[i - 1]) >= healthScore(off[i]));
  assert.notDeepEqual(first.map((r) => r.id), off.map((r) => r.id));
});

test("old saved filters: strictness 0-3 become 特价优先; old protein tiers are dropped", () => {
  for (const strictness of [0, 1, 2, 3]) {
    const f = normalizeFilters({ servings: 3, minProtein: 30, strictness });
    assert.equal(f.deals, "first");
    assert.ok(!("strictness" in f));
    assert.ok(!("minProtein" in f));
    assert.equal(f.servings, 3);
    assert.equal(f.proteinFirst, false);
  }
  assert.equal(normalizeFilters({ deals: "off" }).deals, "off");
  assert.equal(normalizeFilters({ deals: "nonsense" }).deals, "first");
});

test("蛋白质优先 on: highest protein first, same dishes as when off", () => {
  const f = { servings: 2 };
  const shown = filterRecipes(feed.recipes, f);
  const off = rankRecipes(shown, {});
  const on = rankRecipes(shown, {}, { proteinFirst: true });
  assert.equal(on.length, off.length);
  assert.deepEqual(on.map((r) => r.id).sort(), off.map((r) => r.id).sort());
  for (let i = 1; i < on.length; i++) assert.ok(on[i - 1].proteinPerServing >= on[i].proteinPerServing);
  assert.deepEqual(rankRecipes(shown, {}, { proteinFirst: false }).map((r) => r.id), off.map((r) => r.id));
});

test("cuisine and course filters", () => {
  const chinese = filterRecipes(feed.recipes, { cuisine: "chinese" });
  assert.ok(chinese.length > 0);
  assert.ok(chinese.every((r) => r.cuisine === "chinese"));
  assert.equal(chinese.length, feed.recipes.filter((r) => r.cuisine === "chinese").length);
  const sides = filterRecipes(feed.recipes, { course: "side" });
  assert.ok(sides.length > 0);
  assert.ok(sides.every((r) => r.courses.includes("side")));
});

test("every recipe has a known cuisine and at least one known course", () => {
  const cuisines = new Set(feed.tags.cuisines.map((c) => c.id));
  const courses = new Set(feed.tags.courses.map((c) => c.id));
  for (const r of feed.recipes) {
    assert.ok(cuisines.has(r.cuisine), r.id);
    assert.ok(r.courses.length >= 1 && r.courses.every((c) => courses.has(c)), r.id);
  }
  assert.equal(tagName(feed.tags, "cuisines", "chinese"), "中餐");
  assert.equal(tagName(feed.tags, "courses", "side"), "配菜");
});

test("cuisine bar hides cuisines with no dish today", () => {
  const shown = availableCuisines(feed.recipes, feed.tags).map((c) => c.id);
  assert.ok(shown.includes("chinese"));
  const noKorean = availableCuisines(feed.recipes.filter((r) => r.cuisine !== "korean"), feed.tags).map((c) => c.id);
  assert.ok(shown.includes("korean") && !noKorean.includes("korean"), "a cuisine with no dish today gets no chip");
  const order = feed.tags.cuisines.map((c) => c.id);
  assert.deepEqual(shown, order.filter((id) => shown.includes(id)), "keeps tags.json order");
});

test("dislike hides a recipe, like moves it up", () => {
  const last = feed.recipes.at(-1);
  const first = feed.recipes[0];
  const base = { servings: 2, halal: false };
  assert.ok(!filterRecipes(feed.recipes, base, { [first.id]: { like: false } }).some((r) => r.id === first.id));
  const ranked = rankRecipes(feed.recipes, { [last.id]: { like: true, fav: true, stars: 5 } });
  assert.ok(ranked.findIndex((r) => r.id === last.id) < feed.recipes.length - 1);
});

test("shopping list merges shared products and buys whole packs", () => {
  const withBroccoli = feed.recipes.filter((r) => r.ingredients.some((l) => l.key === "broccoli")).slice(0, 2);
  assert.equal(withBroccoli.length, 2);
  const entries = withBroccoli.map((r) => ({ recipeId: r.id, servings: 2 }));
  const list = shoppingList(entries, feed);
  const broc = list.items.filter((i) => i.product.ingredient === "broccoli");
  assert.equal(broc.length, 1, "one line per product");
  const needed = withBroccoli.reduce((s, r) => s + r.ingredients.find((l) => l.key === "broccoli").g * 2, 0);
  assert.equal(broc[0].grams, needed);
  assert.equal(broc[0].packs, Math.ceil(needed / broc[0].product.packG));
  assert.ok(list.total <= list.usualTotal + 1e-9);
  assert.equal(list.items[0].product.deal.status, "real", "real deals listed first");
});

test("recipe cost scales with servings; basket covers usage", () => {
  const r = feed.recipes[0];
  const c1 = recipeCost(r, 1, feed), c4 = recipeCost(r, 4, feed);
  assert.ok(Math.abs(c4.used - 4 * c1.used) < 0.05);
  assert.ok(c4.basket >= c4.used);
});

test("share link round-trips and only opens in the app", () => {
  const entries = [{ recipeId: feed.recipes[0].id, servings: 3 }, { recipeId: feed.recipes[1].id, servings: 2 }];
  const code = encodeShare(entries);
  assert.match(code, /^share-[0-9a-f]+$/, "hash uses only plain ASCII");
  assert.deepEqual(decodeShare("#" + code), entries);
  assert.equal(decodeShare("#costs"), null);
  assert.equal(decodeShare("#share-zz"), null);
});

test("importing a shared menu merges and skips dishes not in today's feed", () => {
  const a = feed.recipes[0].id, b = feed.recipes[1].id;
  const r = mergeShortlist([{ recipeId: a, servings: 2 }],
    [{ recipeId: a, servings: 4 }, { recipeId: b, servings: 1 }, { recipeId: "gone", servings: 2 }], feed);
  assert.deepEqual(r.shortlist, [{ recipeId: a, servings: 4 }, { recipeId: b, servings: 1 }]);
  assert.equal(r.added, 1); assert.equal(r.missing, 1);
});

test("finishing a dish removes it from the shortlist and unticks unneeded items", () => {
  const [a, b] = feed.recipes;
  const sl = [{ recipeId: a.id, servings: 2 }, { recipeId: b.id, servings: 2 }];
  const checked = Object.fromEntries(shoppingList(sl, feed).items.map((i) => [i.productId, true]));
  const r = completeCooking(sl, checked, a.id, feed);
  assert.deepEqual(r.shortlist, [{ recipeId: b.id, servings: 2 }]);
  const needB = new Set(b.ingredients.map((l) => l.productId));
  assert.deepEqual(Object.keys(r.checked).sort(), [...needB].sort());
});

test("marginal cost: adding a recipe raises the menu total by exactly that amount", async () => {
  const { marginalCost } = await import("../web/js/logic.js");
  const [a, b] = feed.recipes;
  const entries = [{ recipeId: a.id, servings: 2 }];
  const m = marginalCost(entries, b.id, 2, feed);
  const before = shoppingList(entries, feed).total;
  const after = shoppingList([...entries, { recipeId: b.id, servings: 2 }], feed).total;
  assert.ok(Math.abs(after - before - m) < 0.01);
  assert.ok(m <= recipeCost(b, 2, feed).basket + 1e-9, "shared packs never make it dearer");
});

test("cooking time: hands-on adds up, waiting overlaps", async () => {
  const { cookingTime } = await import("../web/js/logic.js");
  const fake = { recipes: [
    { id: "stew", minutes: 35, activeMinutes: 15 },   // 20 min simmering
    { id: "pasta", minutes: 20, activeMinutes: 10 },
    { id: "stir1", minutes: 20, activeMinutes: 15 },
    { id: "stir2", minutes: 20, activeMinutes: 15 },
  ] };
  const t = (...ids) => cookingTime(ids.map((recipeId) => ({ recipeId, servings: 2 })), fake);
  assert.deepEqual(t(), { total: 0, separately: 0, saved: 0 });
  assert.equal(t("stew").total, 35, "one dish = its own time");
  assert.deepEqual(t("stew", "pasta"), { total: 35, separately: 55, saved: 20 }, "pasta fits in the simmering time");
  assert.deepEqual(t("stir1", "stir2"), { total: 30, separately: 40, saved: 10 }, "two stir-fries: hands-on time adds up");
  assert.equal(t("stew", "stew").total, 35, "same dish twice counts once");
  for (const r of feed.recipes) assert.ok(r.activeMinutes > 0 && r.activeMinutes <= r.minutes, r.id);
});

test("used cost = per-serving cost × servings; whole packs never cost less", async () => {
  const { usedCost } = await import("../web/js/logic.js");
  const r = feed.recipes.find((x) => x.id === "beef-broccoli");
  const e = [{ recipeId: r.id, servings: 1 }];
  assert.equal(usedCost(e, feed), r.costPerServing);
  assert.ok(shoppingList(e, feed).total >= usedCost(e, feed));
  assert.equal(usedCost([{ recipeId: r.id, servings: 3 }], feed), Math.round(r.costPerServing * 300) / 100);
});
