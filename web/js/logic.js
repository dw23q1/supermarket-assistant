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
export function personalScore(recipe, prefs = {}, { deals = "first", gap = null } = {}) {
  const p = prefs[recipe.id] || {};
  let s = deals === "off" ? healthScore(recipe) : recipe.score;
  if (gap) s += gapBoost(recipe, gap, deals);
  if (p.like === true) s += LIKE_BOOST;
  if (p.fav) s += FAV_BOOST;
  if (p.stars) s += (p.stars - 3) * STAR_WEIGHT;
  return s;
}

/** Personal ranking; with proteinFirst, protein per serving decides and the personal score breaks ties. */
export function rankRecipes(recipes, prefs = {}, { proteinFirst = false, deals = "first", gap = null } = {}) {
  return [...recipes].sort((a, b) =>
    (proteinFirst ? b.proteinPerServing - a.proteinPerServing : 0)
    || personalScore(b, prefs, { deals, gap }) - personalScore(a, prefs, { deals, gap }));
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

// ------------------------------------------------------------ meal log + weekly nutrition gaps (docs/specs/meal-log.md)

/**
 * Reference values from the NHMRC Nutrient Reference Values (protein RDI, adults 19-70) and the
 * Australian Dietary Guidelines (vegetable serves per day, 1 serve = 75 g). Energy has no target.
 */
export const REFERENCE = {
  f: { proteinPerKg: 0.75, proteinPerDay: 46, vegPerDay: 5 },
  m: { proteinPerKg: 0.84, proteinPerDay: 64, vegPerDay: 6 },
};
export const MEALS_PER_DAY = 3;         // our simplification: one meal = a third of the day
export const LOG_KEEP_WEEKS = 12;
export const NUTRIENT_ZH = { protein: "蛋白质", veg: "蔬菜" };
// Most a dish can gain from filling this week's gap: about a fifth of each score's spread.
const GAP_BOOST = { first: 10, off: 2 };

/** Per-meal targets for a profile {sex: "f"|"m", weightKg|null}. */
export function mealTargets(profile = {}) {
  const ref = REFERENCE[profile.sex === "m" ? "m" : "f"];
  const perDay = profile.weightKg > 0 ? profile.weightKg * ref.proteinPerKg : ref.proteinPerDay;
  return { protein: perDay / MEALS_PER_DAY, veg: ref.vegPerDay / MEALS_PER_DAY };
}

/** Local calendar date as YYYY-MM-DD. */
export function localDate(d = new Date()) {
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** First day (YYYY-MM-DD) of the week containing date. Weeks run Wednesday to Tuesday, like Coles specials. */
export function weekStart(date = new Date()) {
  const d = typeof date === "string" ? new Date(`${date}T12:00:00`) : new Date(date);
  const back = (d.getDay() - 3 + 7) % 7; // Wednesday = 3
  d.setDate(d.getDate() - back);
  return localDate(d);
}

/** One log row: a snapshot of the dish's nutrition, so it still shows after the dish leaves the feed. */
export function logEntry(recipe, servings = 1, date = new Date()) {
  return {
    id: `${localDate(date)}-${recipe.id}-${date.getTime?.() ?? Date.now()}`,
    date: localDate(date), recipeId: recipe.id, zh: recipe.zh, emoji: recipe.emoji, servings,
    protein: recipe.proteinPerServing, kcal: recipe.kcalPerServing, veg: recipe.vegServesPerServing ?? 0,
  };
}

export function progressStatus(p) {
  return p >= 1 ? "ok" : p >= 0.7 ? "near" : "low";
}

/** Totals for the week that starts on `start` (YYYY-MM-DD). */
export function weekSummary(log, profile, start) {
  const t = mealTargets(profile);
  const entries = log.filter((e) => weekStart(e.date) === start).sort((a, b) => a.date.localeCompare(b.date));
  const meals = entries.length;
  const sum = (k) => entries.reduce((s, e) => s + e[k] * e.servings, 0);
  const avg = meals ? { protein: sum("protein") / meals, veg: sum("veg") / meals, kcal: sum("kcal") / meals }
    : { protein: 0, veg: 0, kcal: 0 };
  const progress = { protein: avg.protein / t.protein, veg: avg.veg / t.veg };
  let lacking = null;
  if (meals) {
    const worst = progress.veg <= progress.protein ? "veg" : "protein";
    if (progress[worst] < 1) lacking = worst;
  }
  return { start, meals, entries, avg, targets: t, progress, lacking };
}

/** Change in per-meal averages against the week before, or null if either week is empty. */
export function compareWeeks(log, profile, now = new Date()) {
  const thisStart = weekStart(now);
  const d = new Date(`${thisStart}T12:00:00`); d.setDate(d.getDate() - 7);
  const cur = weekSummary(log, profile, thisStart), prev = weekSummary(log, profile, localDate(d));
  if (!cur.meals || !prev.meals) return null;
  return { protein: cur.avg.protein - prev.avg.protein, veg: cur.avg.veg - prev.avg.veg };
}

/** How much this week's most-lacking nutrient lifts a dish in the member home ranking. */
export function gapBoost(recipe, summary, deals = "first") {
  const k = summary?.lacking;
  if (!k) return 0;
  const per = k === "veg" ? recipe.vegServesPerServing ?? 0 : recipe.proteinPerServing;
  return Math.min(1, per / summary.targets[k]) * GAP_BOOST[deals === "off" ? "off" : "first"];
}

/** The n dishes that carry the most of the lacking nutrient. */
export function gapSuggestions(recipes, summary, n = 2) {
  const k = summary?.lacking;
  if (!k) return [];
  const per = (r) => (k === "veg" ? r.vegServesPerServing ?? 0 : r.proteinPerServing);
  return [...recipes].sort((a, b) => per(b) - per(a)).slice(0, n);
}

/** Drop rows older than LOG_KEEP_WEEKS weeks. */
export function pruneLog(log, now = new Date()) {
  const d = new Date(`${weekStart(now)}T12:00:00`); d.setDate(d.getDate() - 7 * (LOG_KEEP_WEEKS - 1));
  const cutoff = localDate(d);
  return log.filter((e) => e.date >= cutoff);
}

// ------------------------------------------------------------ membership (docs/specs/membership.md)

export const FREE_MEAL_LIMIT = 4;
export const TRIAL_DAYS = 30;
export const PRICE_MONTHLY = 5.99;
/** Public beta: everyone gets member features for free (docs/specs/beta-free.md). */
export const BETA_FREE = true;
const DAY_MS = 86400000;

/**
 * How many meals a list covers. Only main dishes count (sides go with a main);
 * each main counts servings / household, rounded, at least 1.
 */
export function mealCount(entries, feed, household) {
  const byId = Object.fromEntries(feed.recipes.map((r) => [r.id, r]));
  const people = Math.max(1, household || 1);
  return entries.reduce((sum, e) => {
    const r = byId[e.recipeId];
    if (!r || !(r.courses || []).includes("main")) return sum;
    return sum + Math.max(1, Math.round(e.servings / people));
  }, 0);
}

/** Free users may not grow a list past the limit; lists that are already over stay as they are. */
export function withinFreeLimit(before, after, feed, household) {
  const n = mealCount(after, feed, household);
  return n <= FREE_MEAL_LIMIT || n <= mealCount(before, feed, household);
}

/**
 * Membership state, stored on the phone for now (simulated payment).
 * Shape: {plan: "trial"|"monthly", start, until, trialUsed} (ms timestamps).
 * Also accepts the older {trialStart, paid} shape.
 */
export function memberStatus(member, now = Date.now()) {
  const m = member || {};
  let until = m.until ?? null;
  let plan = m.plan ?? null;
  if (until == null && m.trialStart != null) {
    // PR 4 stored trialStart as "YYYY-MM-DD"; PR 5 as ms.
    const t0 = typeof m.trialStart === "string" ? new Date(`${m.trialStart}T00:00:00`).getTime() : m.trialStart;
    until = t0 + TRIAL_DAYS * DAY_MS; plan = "trial";
  }
  if (m.paid) return { active: true, plan: "monthly", until: null, daysLeft: null, trialUsed: true };
  const active = until != null && now < until;
  return {
    active, plan: active ? plan : null, until,
    daysLeft: active ? Math.ceil((until - now) / DAY_MS) : 0,
    trialUsed: Boolean(m.trialUsed || m.trialStart != null || plan === "trial"),
  };
}

/** What the app should treat this person as. During the free beta everyone is a member;
 * trialUsed is kept so a trial cannot be restarted after the beta ends. */
export function entitlementFor(member, beta = BETA_FREE, now = Date.now()) {
  const s = memberStatus(member, now);
  return beta ? { active: true, plan: "beta", until: null, daysLeft: null, trialUsed: s.trialUsed } : s;
}

export const WAITLIST_ANSWERS = { yes: "愿意", maybe: "看价格再说", no: "不会付" };

export function isMember(member, now = Date.now()) {
  return memberStatus(member, now).active;
}

export function startTrial(member, now = Date.now()) {
  if (memberStatus(member, now).trialUsed) return member;
  return { plan: "trial", start: now, until: now + TRIAL_DAYS * DAY_MS, trialUsed: true, simulated: true };
}

/** One month from now (calendar month). Simulated: no renewal. */
export function purchaseMonthly(member, now = Date.now()) {
  const d = new Date(now);
  d.setMonth(d.getMonth() + 1);
  return { plan: "monthly", start: now, until: d.getTime(), trialUsed: memberStatus(member, now).trialUsed, simulated: true };
}

export function cancelMembership(member, now = Date.now()) {
  return { ...(member || {}), until: now, trialStart: undefined, paid: false, trialUsed: memberStatus(member, now).trialUsed };
}

/** Import shared dishes in order while they fit the free limit; return the ones left out. */
export function fitFreeLimit(mine, incoming, feed, household) {
  let kept = mine.map((e) => ({ ...e }));
  const left = [];
  for (const e of incoming) {
    const next = mergeShortlist(kept, [e], feed).shortlist;
    if (withinFreeLimit(kept, next, feed, household)) kept = next; else left.push(e);
  }
  return { shortlist: kept, left };
}
