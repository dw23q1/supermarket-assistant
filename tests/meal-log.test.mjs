// Cases from docs/specs/meal-log.md section 5.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  mealTargets, weekStart, logEntry, weekSummary, compareWeeks, gapBoost, gapSuggestions, pruneLog, isMember,
  progressStatus, rankRecipes,
} from "../web/js/logic.js";

const feed = JSON.parse(readFileSync(new URL("../web/data/today.json", import.meta.url)));
const tuna = feed.recipes.find((r) => r.id === "tuna-pasta");
const close = (a, b, eps = 0.05) => assert.ok(Math.abs(a - b) < eps, `${a} ≈ ${b}`);
const row = (date, protein, veg, servings = 1, kcal = 400) => ({ id: date + protein, date, recipeId: "x", zh: "x", emoji: "", servings, protein, kcal, veg });

test("参考值: 没填体重用每日 RDI ÷ 3；填了体重按 g/kg", () => {
  close(mealTargets({ sex: "f" }).protein, 46 / 3);
  close(mealTargets({ sex: "m", weightKg: 80 }).protein, 22.4);
  close(mealTargets({ sex: "f" }).veg, 5 / 3);
  close(mealTargets({ sex: "m" }).veg, 2);
  close(mealTargets({}).protein, 46 / 3); // no profile yet: female defaults
});

test("一周 = 周三到下周二", () => {
  assert.equal(weekStart("2026-12-09"), "2026-12-09"); // Wed
  assert.equal(weekStart("2026-12-15"), "2026-12-09"); // Tue
  assert.equal(weekStart("2026-12-16"), "2026-12-16"); // next Wed
  // 周二 23:00 记的一条，周三早上打开就算上周
  assert.equal(weekStart(new Date(2026, 11, 15, 23, 0)), "2026-12-09");
  assert.equal(weekStart(new Date(2026, 11, 16, 8, 0)), "2026-12-16");
});

test("正常: 女性两顿，金枪鱼意面 + 一道低蔬菜的菜 → 最缺蔬菜", () => {
  const log = [logEntry(tuna, 1, new Date(2026, 11, 10, 19)), row("2026-12-11", 12, 0.5)];
  assert.equal(log[0].protein, 37.5); assert.equal(log[0].veg, 2.5);
  const s = weekSummary(log, { sex: "f" }, "2026-12-09");
  assert.equal(s.meals, 2);
  close(s.avg.protein, 24.75); close(s.avg.veg, 1.5);
  assert.equal(progressStatus(s.progress.protein), "ok");
  close(s.progress.veg, 0.9, 0.01);
  assert.equal(progressStatus(s.progress.veg), "near");
  assert.equal(s.lacking, "veg");
});

test("份数: 0.5 份按一半算", () => {
  const s = weekSummary([row("2026-12-10", 40, 2, 0.5)], { sex: "f" }, "2026-12-09");
  close(s.avg.protein, 20); close(s.avg.veg, 1);
});

test("空 / 全达标: 没有最缺项，也没有推荐", () => {
  const empty = weekSummary([], { sex: "f" }, "2026-12-09");
  assert.equal(empty.meals, 0); assert.equal(empty.lacking, null);
  const good = weekSummary([row("2026-12-10", 30, 3)], { sex: "f" }, "2026-12-09");
  assert.equal(good.lacking, null);
  assert.deepEqual(gapSuggestions(feed.recipes, good), []);
  assert.equal(gapBoost(tuna, good), 0);
});

test("删除后重算; 其他周的记录不算进本周", () => {
  const log = [row("2026-12-10", 30, 0.5), row("2026-12-12", 10, 3), row("2026-12-08", 99, 9)];
  assert.equal(weekSummary(log, { sex: "f" }, "2026-12-09").meals, 2);
  const after = weekSummary(log.filter((e) => e.date !== "2026-12-12"), { sex: "f" }, "2026-12-09");
  assert.equal(after.meals, 1); close(after.avg.veg, 0.5);
});

test("和上周比: 两周都有记录才比", () => {
  const now = new Date(2026, 11, 11, 12);
  assert.equal(compareWeeks([row("2026-12-10", 30, 2)], { sex: "f" }, now), null);
  const d = compareWeeks([row("2026-12-03", 30, 1), row("2026-12-10", 30, 2.2)], { sex: "f" }, now);
  close(d.veg, 1.2); close(d.protein, 0);
});

test("首页加分: 会员本周蔬菜偏少，蔬菜多的菜加分（封顶 10），排在前面", () => {
  const s = weekSummary([row("2026-12-10", 30, 1)], { sex: "f" }, "2026-12-09"); // veg 60%
  assert.equal(s.lacking, "veg");
  const heavy = feed.recipes.find((r) => r.vegServesPerServing >= 2);
  assert.equal(gapBoost(heavy, s), 10);
  const none = feed.recipes.find((r) => r.vegServesPerServing === 0);
  assert.equal(gapBoost(none, s), 0);
  const plain = rankRecipes(feed.recipes, {}, {});
  const boosted = rankRecipes(feed.recipes, {}, { gap: s });
  assert.notDeepEqual(plain.map((r) => r.id), boosted.map((r) => r.id));
  const avgVeg = (l) => l.slice(0, 8).reduce((a, r) => a + r.vegServesPerServing, 0) / 8;
  assert.ok(avgVeg(boosted) > avgVeg(plain));
  // 补缺推荐 = 今天蔬菜最多的 2 道
  const sug = gapSuggestions(feed.recipes, s);
  const maxVeg = Math.max(...feed.recipes.map((r) => r.vegServesPerServing));
  assert.equal(sug.length, 2); assert.equal(sug[0].vegServesPerServing, maxVeg);
});

test("免费用户: 不传 gap 时排序和现在一样", () => {
  assert.deepEqual(rankRecipes(feed.recipes, {}, { gap: null }).map((r) => r.id), rankRecipes(feed.recipes, {}, {}).map((r) => r.id));
});

test("只保留最近 12 周", () => {
  const now = new Date(2026, 11, 11, 12);
  const kept = pruneLog([row("2026-09-01", 1, 1), row("2026-09-30", 1, 1), row("2026-12-10", 1, 1)], now);
  assert.deepEqual(kept.map((e) => e.date), ["2026-09-30", "2026-12-10"]);
});

test("会员: 试用 30 天，过期后不是会员", () => {
  assert.equal(isMember({}, new Date(2026, 11, 11)), false);
  assert.equal(isMember({ trialStart: "2026-12-01" }, new Date(2026, 11, 30)), true);
  assert.equal(isMember({ trialStart: "2026-12-01" }, new Date(2026, 11, 31, 0, 1)), false);
  assert.equal(isMember({ trialStart: "2026-01-01", paid: true }, new Date(2026, 11, 31)), true);
});
