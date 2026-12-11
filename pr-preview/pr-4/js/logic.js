// Pure functions shared by the app and the tests. No DOM access here.

// Deals no longer hide dishes; they only decide the order.
// first: dishes that save the most come first. off: ignore specials, rank by protein per calorie.
export const DEAL_MODES = [
  { id: "first", label: "特价优先", hint: "省得多的排前面" },
  { id: "off", label: "无特价", hint: "不看特价，按健康程度排" },
];

export const ALL = "all";
export const DEFAULT_FILTERS = {
  servings: 2, proteinFirst: false, halal: false, deals: "first", cuisine: ALL, course: ALL,
};

const LIKE_BOOST = 25;
const FAV_BOOST = 15;
const STAR_WEIGHT = 4; // (stars - 3) * weight, so 5 stars = +8, 1 star = -8

/** Saved filters from older versions: drop the protein tiers and the old deal levels (strictness 0-3 all become 特价优先). */
export function normalizeFilters(saved = {}) {
  const f = { ...DEFAULT_FILTERS, ...saved };
  delete f.minProtein;
  delete f.strictness;
  if (!DEAL_MODES.some((m) => m.id === f.deals)) f.deals = DEFAULT_FILTERS.deals;
  f.proteinFirst = Boolean(f.proteinFirst);
  return f;
}

/** Apply the filters and remove disliked recipes. Protein no longer filters; it only sorts. */
export function filterRecipes(recipes, filters, prefs = {}) {
  const f = normalizeFilters(filters);
  return recipes.filter((r) => {
    const p = prefs[r.id];
    if (p && p.like === false) return false;
    if (f.halal && !r.halal) return false;
    if (f.cuisine !== ALL && r.cuisine !== f.cuisine) return false;
    if (f.course !== ALL && !(r.courses || []).includes(f.course)) return false;
    return true;
  });
}

/** Cuisines (in tags.json order) that have at least one of the given recipes, so no chip leads nowhere. */
export function availableCuisines(recipes, tags) {
  const present = new Set(recipes.map((r) => r.cuisine));
  return (tags?.cuisines || []).filter((c) => present.has(c.id));
}

/** Display name of a tag id, e.g. tagName(feed.tags, "cuisines", "chinese") -> "中餐". */
export function tagName(tags, kind, id) {
  return (tags?.[kind] || []).find((t) => t.id === id)?.zh ?? id;
}

/** Protein per 100 kcal: the health part of the daily score, without any deal bonus. */
export function healthScore(recipe) {
  return recipe.proteinPerServing / Math.max(recipe.kcalPerServing, 1) * 100;
}

/** Personal score on top of the shared daily score (or the health score when deals are off). */
export function personalScore(recipe, prefs = {}, { deals = "first" } = {}) {
  const p = prefs[recipe.id] || {};
  let s = deals === "off" ? healthScore(recipe) : recipe.score;
  if (p.like === true) s += LIKE_BOOST;
  if (p.fav) s += FAV_BOOST;
  if (p.stars) s += (p.stars - 3) * STAR_WEIGHT;
  return s;
}

/** Personal ranking; with proteinFirst, protein per serving decides and the personal score breaks ties. */
export function rankRecipes(recipes, prefs = {}, { proteinFirst = false, deals = "first" } = {}) {
  return [...recipes].sort((a, b) =>
    (proteinFirst ? b.proteinPerServing - a.proteinPerServing : 0)
    || personalScore(b, prefs, { deals }) - personalScore(a, prefs, { deals }));
}

/** Grams needed of each product for a list of {recipeId, servings}. */
export function aggregateGrams(entries, feed) {
  const byId = Object.fromEntries(feed.recipes.map((r) => [r.id, r]));
  const grams = {};
  const usedBy = {};
  for (const e of entries) {
    const r = byId[e.recipeId];
    if (!r) continue;
    for (const line of r.ingredients) {
      grams[line.productId] = (grams[line.productId] || 0) + line.g * e.servings;
      (usedBy[line.productId] ||= new Set()).add(r.zh);
    }
  }
  return { grams, usedBy };
}

/** Shopping checklist: whole packs to buy, what they cost, and what they usually cost. */
export function shoppingList(entries, feed) {
  const { grams, usedBy } = aggregateGrams(entries, feed);
  const items = Object.entries(grams).map(([pid, g]) => {
    const p = feed.products[pid];
    const packs = Math.ceil(g / p.packG - 1e-9);
    const cost = round2(packs * p.price);
    const usualUnit = p.deal.usualUnitPrice ?? p.unitPriceKg;
    const usualCost = round2((packs * p.packG * usualUnit) / 1000);
    return {
      productId: pid, product: p, grams: Math.round(g), packs, cost, usualCost,
      saving: Math.max(0, round2(usualCost - cost)),
      usedBy: [...usedBy[pid]],
    };
  });
  // Real deals first so the shopper grabs them before they sell out.
  const order = { real: 0, unverified: 1, nominal: 2, none: 3 };
  items.sort((a, b) => order[a.product.deal.status] - order[b.product.deal.status]
    || a.product.zh.localeCompare(b.product.zh));
  const total = round2(items.reduce((s, i) => s + i.cost, 0));
  const usualTotal = round2(items.reduce((s, i) => s + i.usualCost, 0));
  return { items, total, usualTotal, saving: Math.max(0, round2(usualTotal - total)) };
}

/** What the dishes actually use, at today's prices (the rest of each pack stays in the fridge). */
export function usedCost(entries, feed) {
  const byId = Object.fromEntries(feed.recipes.map((r) => [r.id, r]));
  return round2(entries.reduce((s, e) => s + (byId[e.recipeId] ? byId[e.recipeId].costPerServing * e.servings : 0), 0));
}

/** Cost of one recipe for n servings: cost of what you use, and cost of whole packs. */
export function recipeCost(recipe, servings, feed) {
  const used = round2(recipe.costPerServing * servings);
  const usual = round2(recipe.usualCostPerServing * servings);
  const basket = shoppingList([{ recipeId: recipe.id, servings }], feed).total;
  return { used, usual, basket };
}

/** How much the whole menu's shopping bill changes if this recipe is added (or was added). */
export function marginalCost(entries, recipeId, servings, feed) {
  const others = entries.filter((e) => e.recipeId !== recipeId);
  const without = shoppingList(others, feed).total;
  const withIt = shoppingList([...others, { recipeId, servings }], feed).total;
  return round2(withIt - without);
}

/**
 * Shared menus open only inside the app: the link carries the shortlist in its #hash
 * (hex, so it is plain ASCII), and the app turns it back into a shortlist to import.
 */
export const SHARE_PREFIX = "share-";

export function encodeShare(entries) {
  const json = JSON.stringify(entries.map((e) => [e.recipeId, e.servings]));
  return SHARE_PREFIX + [...new TextEncoder().encode(json)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function decodeShare(hash) {
  const h = String(hash || "").replace(/^#/, "");
  if (!h.startsWith(SHARE_PREFIX)) return null;
  const hex = h.slice(SHARE_PREFIX.length);
  if (!/^(?:[0-9a-f]{2})+$/.test(hex)) return null;
  try {
    const bytes = new Uint8Array(hex.match(/../g).map((x) => parseInt(x, 16)));
    const rows = JSON.parse(new TextDecoder().decode(bytes));
    return rows
      .filter((r) => Array.isArray(r) && typeof r[0] === "string" && Number.isInteger(r[1]) && r[1] > 0 && r[1] <= 20)
      .map(([recipeId, servings]) => ({ recipeId, servings }));
  } catch {
    return null;
  }
}

/** Merge a shared menu into mine; for a dish both have, keep the larger serving count. */
export function mergeShortlist(mine, incoming, feed) {
  const known = new Set(feed.recipes.map((r) => r.id));
  const out = mine.map((e) => ({ ...e }));
  let added = 0, missing = 0;
  for (const e of incoming) {
    if (!known.has(e.recipeId)) { missing++; continue; }
    const cur = out.find((x) => x.recipeId === e.recipeId);
    if (cur) cur.servings = Math.max(cur.servings, e.servings);
    else { out.push({ ...e }); added++; }
  }
  return { shortlist: out, added, missing };
}

/** After a dish is cooked: drop it from the shortlist and untick products no longer needed. */
export function completeCooking(shortlist, checked, recipeId, feed) {
  const rest = shortlist.filter((e) => e.recipeId !== recipeId);
  const still = new Set(shoppingList(rest, feed).items.map((i) => i.productId));
  const keep = Object.fromEntries(Object.entries(checked).filter(([pid]) => still.has(pid)));
  return { shortlist: rest, checked: keep };
}

/**
 * Rough total time to cook several dishes in one session, for one cook.
 * Hands-on time (chopping, stir-frying) can't overlap, so it adds up; waiting time
 * (simmering, oven, boiling) runs while you work on the next dish. So the total is
 * the larger of: all hands-on minutes in a row, or the longest single dish.
 */
export function cookingTime(entries, feed) {
  const byId = Object.fromEntries(feed.recipes.map((r) => [r.id, r]));
  const dishes = [...new Set(entries.map((e) => e.recipeId))].map((id) => byId[id]).filter(Boolean);
  if (!dishes.length) return { total: 0, separately: 0, saved: 0 };
  const active = dishes.reduce((s, r) => s + (r.activeMinutes ?? r.minutes), 0);
  const longest = Math.max(...dishes.map((r) => r.minutes));
  const separately = dishes.reduce((s, r) => s + r.minutes, 0);
  const total = Math.max(active, longest);
  return { total, separately, saved: separately - total };
}

export function round2(x) {
  return Math.round(x * 100) / 100;
}
