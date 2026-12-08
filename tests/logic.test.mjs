import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { filterRecipes, rankRecipes, shoppingList, recipeCost, shareText } from "../web/js/logic.js";

const feed = JSON.parse(readFileSync(new URL("../web/data/today.json", import.meta.url)));

test("filters: protein, halal, strictness", () => {
  const f = { servings: 2, minProtein: 30, halal: true, strictness: 2 };
  const out = filterRecipes(feed.recipes, f);
  assert.ok(out.length > 0);
  for (const r of out) {
    assert.ok(r.proteinPerServing >= 30);
    assert.ok(r.halal);
    assert.ok(r.dealLevel >= 2);
  }
});

test("dislike hides a recipe, like moves it up", () => {
  const last = feed.recipes.at(-1);
  const first = feed.recipes[0];
  const base = { servings: 2, minProtein: 0, halal: false, strictness: 0 };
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

test("share text lists recipes and total", () => {
  const txt = shareText([{ recipeId: feed.recipes[0].id, servings: 3 }], feed);
  assert.match(txt, new RegExp(feed.recipes[0].zh));
  assert.match(txt, /合计 \$/);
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
