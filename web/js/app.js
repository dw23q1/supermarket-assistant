import {
  DEAL_MODES, ALL, normalizeFilters, availableCuisines, tagName, filterRecipes, rankRecipes, shoppingList, recipeCost, marginalCost,
  encodeShare, decodeShare, mergeShortlist, completeCooking, round2, cookingTime, usedCost,
  weekStart, localDate, logEntry, weekSummary, compareWeeks, gapSuggestions, pruneLog, isMember,
  progressStatus, NUTRIENT_ZH,
  FREE_MEAL_LIMIT, TRIAL_DAYS, PRICE_MONTHLY, mealCount, withinFreeLimit, memberStatus, startTrial, purchaseMonthly,
  cancelMembership, fitFreeLimit, entitlementFor, WAITLIST_ANSWERS,
} from "./logic.js";
import * as motion from "./motion.js";

// ------------------------------------------------------------ state
const LS = "sa.v1.";
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(LS + k)) ?? d; } catch { return d; } };
const save = (k, v) => localStorage.setItem(LS + k, JSON.stringify(v));

const state = {
  feed: null,
  tab: "recipes",
  filters: normalizeFilters(load("filters", {})),
  shortlist: load("shortlist", []),   // [{recipeId, servings}]
  prefs: load("prefs", {}),           // {recipeId: {stars, like: true|false, fav, cooked}}
  checked: load("checked", {}),       // {productId: true}
  profile: load("profile", null),     // {sex: "f"|"m", weightKg: number|null}; null = not asked yet
  member: load("member", null),       // simulated membership, see docs/specs/membership.md
  log: pruneLog(load("log", [])),     // meal log, see docs/specs/meal-log.md
};
const persist = () => {
  save("filters", state.filters); save("shortlist", state.shortlist);
  save("prefs", state.prefs); save("checked", state.checked);
  save("profile", state.profile); save("member", state.member); save("log", state.log);
};
const member = () => isMemberNow();
const thisWeek = () => weekSummary(state.log, state.profile || {}, weekStart(new Date()));
/** This week's gap, only for members: the free home ranking stays as it is. */
const homeGap = () => (member() ? thisWeek() : null);

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const money = (x) => `$${x.toFixed(2)}`;
const recipeById = (id) => state.feed.recipes.find((r) => r.id === id);
const inShortlist = (id) => state.shortlist.some((e) => e.recipeId === id);

function toast(msg) {
  const t = $("#toast"); t.textContent = msg; t.hidden = false; motion.toastIn(t);
  const n = (toast.n = (toast.n || 0) + 1);
  clearTimeout(toast.t);
  toast.t = setTimeout(() => motion.toastOut(t).then(() => { if (toast.n === n) { t.hidden = true; motion.cancel(t); } }), 1800);
}

// ------------------------------------------------------------ membership
// The only place the app asks "is this person a member?". Swap this for a server check
// (Supabase + Stripe/RevenueCat) when real payment exists.
const entitlement = () => entitlementFor(state.member);
// Public-beta sign-up form (Google Forms / Tally). Empty until Daniel makes one;
// then answers "愿意" / "看价格再说" also offer to leave contact details.
const WAITLIST_URL = "";
const isMemberNow = () => entitlement().active;
const meals = (entries = state.shortlist) => mealCount(entries, state.feed, state.filters.servings);
const fmtDate = (ms) => new Date(ms).toLocaleDateString("zh-CN", { month: "long", day: "numeric" });

/** Run a change to the shortlist, or open the paywall if a free user would go past 4 meals. */
function guardList(next, pending) {
  if (isMemberNow() || withinFreeLimit(state.shortlist, next, state.feed, state.filters.servings)) return true;
  openPaywall({ next, pending });
  return false;
}

function openPaywall(ctx = {}) {
  openPaywall.ctx = ctx;
  const s = entitlement();
  const n = ctx.next ? meals(ctx.next) : 0;
  const saving = ctx.next ? shoppingList(ctx.next.filter((e) => recipeById(e.recipeId)), state.feed).saving : 0;
  const lead = ctx.next
    ? `清单已经有 ${FREE_MEAL_LIMIT} 顿了。开通会员，${n} 顿一起买${saving >= 0.5 ? `，整包买齐比平时省 <b class="num">${money(saving)}</b>` : ""}。`
    : "一张清单买齐一周的菜，算好总价和省多少。";
  showSheet(`<div class="panel paywall">
    <button class="close" data-close aria-label="关闭">✕</button>
    <span class="pw-ico">${ICON.calendar}</span>
    <h2>一次买齐一周的菜</h2>
    <p class="sub">${lead}</p>
    <ul class="perks">
      <li><i class="yes">${ICON.check}</i><span><b>清单不限顿数</b>免费版每份清单最多 ${FREE_MEAL_LIMIT} 顿</span></li>
      <li><i>${ICON.calendar}</i><span><b>本周备菜</b>自动排好 7 天的饭 · 即将上线</span></li>
      <li><i class="yes">${ICON.check}</i><span><b>饮食日志和营养缺口</b>看这周吃得够不够、缺什么</span></li>
    </ul>
    ${s.trialUsed
      ? `<button class="btn primary big" data-buy>开通会员 · A$${PRICE_MONTHLY}/月</button>`
      : `<button class="btn primary big" data-trial>免费试用 ${TRIAL_DAYS} 天</button>
         <p class="pw-then">试用结束想继续用，再开通 A$${PRICE_MONTHLY}/月</p>`}
    ${ctx.next ? `<button class="btn" data-tab="shortlist" data-close>换掉清单里的一道</button>` : ""}
    <button class="link-btn" data-close>先不用</button>
    <p class="note">试用不用绑卡，到期自动回到免费版。演示版：不会真的扣款。</p>
  </div>`);
}

/** Fake-door test: ask whether they would pay after the beta. Answer stays on the phone. */
function openWaitlist(answer) {
  const prev = load("waitlist", null);
  if (answer) save("waitlist", { answer, at: Date.now() });
  const now = answer || prev?.answer;
  const opts = Object.entries(WAITLIST_ANSWERS).map(([k, zh]) =>
    `<button class="btn${now === k ? " primary" : ""}" data-waitlist="${k}">${zh}</button>`).join("");
  showSheet(`<div class="panel paywall waitlist">
    <button class="close" data-close aria-label="关闭">✕</button>
    <span class="pw-ico">${ICON.calendar}</span>
    <h2>${answer ? "谢谢你告诉我们" : "公测结束后还想用会员吗？"}</h2>
    <p class="sub">公测期间会员功能全部免费，不收钱。公测结束后，你愿意每月付 A$${PRICE_MONTHLY} 继续用「清单不限顿数、本周备菜、饮食日志」吗？</p>
    <div class="wl-opts">${opts}</div>
    ${WAITLIST_URL && (now === "yes" || now === "maybe")
      ? `<a class="btn primary big" href="${esc(WAITLIST_URL)}" target="_blank" rel="noopener">留个联系方式，上线时通知我</a>` : ""}
    <p class="note">你的选择只存在这台手机上。</p>
  </div>`);
  if (answer) render();
}

function openCheckout() {
  showSheet(`<div class="panel checkout">
    <button class="close" data-close aria-label="关闭">✕</button>
    <h2>开通会员</h2>
    <div class="co-row"><span>超市助手会员 · 按月</span><b class="num">A$${PRICE_MONTHLY}</b></div>
    <div class="co-row muted"><span>下次扣款</span><span>不会扣款（演示）</span></div>
    <div class="demo-note">演示版：这里以后接 Stripe 付款。现在点下面的按钮就当付款成功，不会扣你的钱。</div>
    <button class="btn primary big" data-pay>模拟支付成功</button>
    <button class="link-btn" data-close>取消</button>
  </div>`);
}

/** After the trial starts or payment succeeds: unlock, then finish what the user was doing. */
function unlocked(msg) {
  persist();
  const ctx = openPaywall.ctx || {};
  openPaywall.ctx = null;
  closeSheet();
  if (ctx.next) { state.shortlist = ctx.next; persist(); }
  render();
  toast(ctx.next ? `${msg}，已加入清单` : msg);
}

function memberCard() {
  const s = entitlement();
  if (s.plan === "beta") {
    const w = load("waitlist", null);
    return `<div class="member-card on">
      <div><span class="tier">公测版</span><b>会员功能全部免费</b>
      <p>${w ? `你选了「${WAITLIST_ANSWERS[w.answer]}」· 谢谢` : `公测结束后 A$${PRICE_MONTHLY}/月`}</p></div>
      <button class="btn small" data-waitlist>${w ? "改一下" : "想继续用"}</button></div>`;
  }
  if (s.active) {
    return `<div class="member-card on">
      <div><span class="tier">会员</span><b>${s.plan === "trial" ? "免费试用中" : "月费会员"}</b>
      <p>${s.until ? `到 ${fmtDate(s.until)}（还剩 ${s.daysLeft} 天）` : "已开通"} · 清单不限顿数</p></div>
      <button class="link-btn" data-cancel-member>取消会员（演示）</button></div>`;
  }
  return `<div class="member-card">
    <div><span class="tier free">免费版</span><b>清单最多 ${FREE_MEAL_LIMIT} 顿</b>
    <p>会员一次买齐一周的菜，A$${PRICE_MONTHLY}/月${s.trialUsed ? "" : `，可免费试用 ${TRIAL_DAYS} 天`}</p></div>
    <button class="btn primary sm" data-paywall>${s.trialUsed ? "开通会员" : "免费试用"}</button></div>`;
}

// ------------------------------------------------------------ filters
const ICON = {
  plus: '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
  minus: '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M5 12h14"/></svg>',
  check: '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  calendar: '<svg aria-hidden="true" viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>',
  lock: '<svg aria-hidden="true" viewBox="0 0 24 24"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>',
};

function renderFilters() {
  const f = state.filters;
  const tags = state.feed.tags;
  const cuisines = availableCuisines(state.feed.recipes, tags);
  if (f.cuisine !== ALL && !cuisines.some((c) => c.id === f.cuisine)) f.cuisine = ALL;
  const pressed = (on) => `aria-pressed="${on}"`;
  const segIdx = DEAL_MODES.findIndex((m) => m.id === f.deals);
  $("#servings").innerHTML = `<div class="stepper" role="group" aria-label="几人份">
      <button data-act="serv" data-d="-1" aria-label="减少人数">${ICON.minus}</button>
      <span>${f.servings} 人</span>
      <button class="plus" data-act="serv" data-d="1" aria-label="增加人数">${ICON.plus}</button></div>`;
  $("#filters").innerHTML = `
    <div class="segment glass" role="group" aria-label="特价" style="--n:${DEAL_MODES.length};--i:${segIdx}"><span class="pill" aria-hidden="true"></span>
      ${DEAL_MODES.map((m) => `<button class="${f.deals === m.id ? "on" : ""}" ${pressed(f.deals === m.id)} data-act="deals" data-v="${m.id}" title="${m.hint}">${m.label}</button>`).join("")}
    </div>
    <button class="toggle glass ${f.proteinFirst ? "on" : ""}" ${pressed(f.proteinFirst)} data-act="protein">蛋白质优先</button>
    <button class="toggle glass ${f.halal ? "on" : ""}" ${pressed(f.halal)} data-act="halal">清真</button>`;
  const count = (v) => filterRecipes(state.feed.recipes, { ...f, cuisine: v }, state.prefs).length;
  const chip = (on, v, label) => `<button class="chip ${on ? "on" : ""}" ${pressed(on)} data-act="cuisine" data-v="${esc(v)}">${esc(label)}<span class="n num">${count(v)}</span></button>`;
  // Course chips sit at the end of the same row; tapping the active one clears it.
  const course = (c) => `<button class="chip ${f.course === c.id ? "on" : ""}" ${pressed(f.course === c.id)} data-act="course" data-v="${esc(c.id)}">${esc(c.zh)}</button>`;
  $("#cuisine-bar").innerHTML = `<div class="scroll-x" role="group" aria-label="菜系和类型">
    ${chip(f.cuisine === ALL, ALL, "全部")}${cuisines.map((c) => chip(f.cuisine === c.id, c.id, c.zh)).join("")}
    <span class="chip-sep" aria-hidden="true"></span>${(tags?.courses || []).map(course).join("")}</div>`;
  if (renderFilters.seg !== undefined && renderFilters.seg !== segIdx) motion.slidePill($("#filters .pill"), renderFilters.seg, segIdx);
  renderFilters.seg = segIdx;
}

let filtering = false;
async function onFilterClick(e) {
  const b = e.target.closest("button[data-act]"); if (!b || filtering) return;
  const f = state.filters;
  // Switching 特价优先 -> 无特价: savings badges and struck-out prices fade out before the reorder.
  const dealsChange = b.dataset.act === "deals" && b.dataset.v !== f.deals;
  if (dealsChange && b.dataset.v === "off") {
    filtering = true;
    await Promise.all([...document.querySelectorAll("#view-recipes .badge.save, #view-recipes .price s")].map((el) => motion.fadeOut(el)));
    filtering = false;
  }
  if (b.dataset.act === "serv") f.servings = Math.min(8, Math.max(1, f.servings + Number(b.dataset.d)));
  if (b.dataset.act === "halal") f.halal = !f.halal;
  if (b.dataset.act === "protein") f.proteinFirst = !f.proteinFirst;
  if (b.dataset.act === "deals") f.deals = b.dataset.v;
  if (b.dataset.act === "cuisine") f.cuisine = b.dataset.v;
  if (b.dataset.act === "course") f.course = f.course === b.dataset.v ? ALL : b.dataset.v;
  persist();
  const cards = () => document.querySelectorAll("#view-recipes .card");
  motion.reorder(cards, render, () => $("#view-recipes .list"));
  if (dealsChange && f.deals !== "off") {
    for (const el of document.querySelectorAll("#view-recipes .badge.save, #view-recipes .price s")) motion.riseIn(el, { delay: 120 });
  }
}
for (const id of ["#servings", "#filters", "#cuisine-bar"]) $(id).addEventListener("click", onFilterClick);

// ------------------------------------------------------------ cards
function card(r) {
  const n = state.filters.servings;
  const p = state.prefs[r.id] || {};
  const added = inShortlist(r.id);
  const save = round2((r.usualCostPerServing - r.costPerServing) * n);
  // One line of meta: protein first; side dishes are labelled, mains are the default. Halal lives in the filter and detail sheet.
  const meta = [`${r.proteinPerServing}g 蛋白质`, (r.courses || []).includes("main") ? "" : tagName(state.feed.tags, "courses", (r.courses || [])[0]),
    `${r.minutes} 分钟`].filter(Boolean);
  // Marginal cost only matters once something is in the list; the basket price lives in the detail sheet.
  const note = added ? "已在清单"
    : state.shortlist.length ? `加入 +${money(marginalCost(state.shortlist, r.id, n, state.feed))}` : "";
  const showDeal = state.filters.deals !== "off";
  return `<article class="card" data-id="${esc(r.id)}">
    <div class="media">
      <button class="photo" data-open="${r.id}" aria-label="看 ${esc(r.zh)} 的做法">
        <span aria-hidden="true">${r.emoji}</span>${r.image ? `<img src="${esc(r.image)}" alt="" loading="lazy"${imgReady(r.image)} onerror="this.remove()">` : ""}
        ${save >= 0.5 && showDeal ? `<span class="badge save">省 ${money(save)}</span>` : ""}
        ${p.fav ? `<span class="badge mine">已收藏</span>` : p.like ? `<span class="badge mine">喜欢</span>` : ""}
      </button>
      <button class="add ${added ? "on" : ""}" data-add="${r.id}" aria-pressed="${added}" aria-label="${added ? "移出清单" : "加入清单"}：${esc(r.zh)}">${added ? ICON.check : ICON.plus}</button>
    </div>
    <div class="card-body">
      <h2>${esc(r.zh)}</h2>
      <p class="meta">${meta.map(esc).join(" · ")}</p>
      <p class="price"><span class="now num">${money(r.costPerServing)}</span><span class="unit">/份</span></p>
      ${note ? `<p class="delta">${note}</p>` : ""}
    </div>
  </article>`;
}

/** The week-plan entry inside the grid: opens 本周 for members, the paywall for everyone else. */
const promo = () => `<button class="promo" ${isMemberNow() ? 'data-tab="week"' : "data-paywall"}><span class="promo-ico">${ICON.calendar}</span>
  <span class="promo-text"><b>一次买齐一周的菜</b><span>${isMemberNow() ? "会员 · 清单不限顿数" : `免费版清单最多 ${FREE_MEAL_LIMIT} 顿，会员不限`}</span></span>${isMemberNow() ? "" : `<span class="promo-lock">${ICON.lock}</span>`}</button>`;

function renderRecipes() {
  const all = state.feed.recipes;
  const hidden = all.filter((r) => state.prefs[r.id]?.like === false).length;
  const gap = homeGap();
  const list = rankRecipes(filterRecipes(all, state.filters, state.prefs), state.prefs,
    { proteinFirst: state.filters.proteinFirst, deals: state.filters.deals, gap });
  $("#menubar").innerHTML = menuBar();
  $("#view-recipes").innerHTML = `
    ${gap?.lacking ? `<button class="gap-line" data-tab="favs">本周${NUTRIENT_ZH[gap.lacking]}偏少，${NUTRIENT_ZH[gap.lacking]}多的菜排前面了 ›</button>` : ""}
    ${hidden ? `<div class="count">已隐藏不喜欢的 ${hidden} 道 · <a href="#" data-unhide>恢复</a></div>` : ""}
    ${list.length ? `<div class="list grid">${list.map((r, i) => (i === 4 ? promo() : "") + card(r)).join("")}${list.length <= 4 ? promo() : ""}</div>`
      : `<div class="empty"><b>没有符合条件的菜</b>试试关掉「清真」，或换一个菜系。</div>`}`;
}

function renderWeek() {
  if (!isMemberNow()) {
    $("#view-week").innerHTML = `<div class="page-head"><h1>本周</h1><p>一次买齐一周的菜</p></div>
      <div class="soon"><h2>会员功能</h2>
      <p>免费版每份清单最多 ${FREE_MEAL_LIMIT} 顿，够买一两天。开通会员，一周的菜一张清单买齐，整周总价和省多少一起算好。</p>
      <button class="btn primary big" data-paywall style="margin-top:14px">${entitlement().trialUsed ? `开通会员 · A$${PRICE_MONTHLY}/月` : `免费试用 ${TRIAL_DAYS} 天`}</button></div>`;
    return;
  }
  $("#view-week").innerHTML = `<div class="page-head"><h1>本周</h1><p>一次买齐一周的菜</p></div>
    <div class="soon"><h2>一周备菜正在做</h2>
    <p>下个版本上线：一键排好周三到下周二的晚饭，合并成一张采购清单，显示整周总价和省下的钱。你已经是会员，上线后直接能用。现在可以先在「今日」把一周的菜加进清单，不限顿数。</p></div>`;
}

function menuBar() {
  const entries = state.shortlist.filter((e) => recipeById(e.recipeId));
  if (!entries.length) return "";
  const l = shoppingList(entries, state.feed);
  const servings = entries.reduce((s, e) => s + e.servings, 0);
  return `<button class="menubar" data-tab="shortlist">
    <span><b>${entries.length} 道菜 · ${servings} 份 · 约 ${cookingTime(entries, state.feed).total} 分钟</b><br><small>这顿用掉 ${money(usedCost(entries, state.feed))} · 整包买齐${l.saving > 0.01 ? `，比平时省 ${money(l.saving)}` : ""}</small></span>
    <span class="mtotal"><span class="num">${money(l.total)}</span><small>整包买齐</small></span></button>`;
}

const STATUS_ZH = { ok: "达标", near: "接近", low: "偏少" };
const WEEKDAY = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
const fmt1 = (x) => (Math.round(x * 10) / 10).toString();

function bar(label, value, target, unit, p) {
  const st = progressStatus(p);
  return `<div class="bar ${st}"><div class="bar-top"><b>${label}</b><span><b class="num">${fmt1(value)}</b> / ${fmt1(target)} ${unit} · ${STATUS_ZH[st]}</span></div>
    <div class="bar-track"><i style="width:${Math.min(100, p * 100)}%"></i></div></div>`;
}

function renderLog() {
  const s = thisWeek();
  const pf = state.profile || {};
  const who = `按${pf.sex === "m" ? "男" : "女"}${pf.weightKg ? ` · ${pf.weightKg} kg` : ""}计算 · <a href="#" data-profile>修改</a>`;
  if (!member()) {
    return `<div class="locked"><div class="locked-blur" aria-hidden="true">${bar("蛋白质", 24, 15.3, "g", 1)}${bar("蔬菜", 1.1, 1.7, "份", 0.65)}</div>
      <div class="locked-card">${ICON.lock}<b>${s.meals ? `你这周已经记了 ${s.meals} 顿` : "看看你这周吃得够不够均衡"}</b>
      <span>开通会员，看每顿的蛋白质和蔬菜够不够、缺什么、比上周进步多少。</span>
      <button class="btn primary" data-paywall>${entitlement().trialUsed ? "开通会员" : `免费试用 ${TRIAL_DAYS} 天`}</button></div></div>`;
  }
  const end = new Date(`${s.start}T12:00:00`); end.setDate(end.getDate() + 6);
  const range = `${s.start.slice(5).replace("-", "/")}–${localDate(end).slice(5).replace("-", "/")}`;
  if (!s.meals) {
    return `<p class="mine-note">本周 ${range} · ${who}</p>
      <div class="empty"><b>本周还没有记录</b>做完一道菜点「做好了」，或在菜的详情里点「我吃过这道」，就会记在这里。</div>${logFoot()}`;
  }
  const cmp = compareWeeks(state.log, pf);
  const cmpLine = cmp ? [["veg", "份", cmp.veg], ["protein", " g", cmp.protein]].filter(([, , d]) => Math.abs(d) >= 0.1)
    .map(([k, u, d]) => `${NUTRIENT_ZH[k]}比上周每顿${d > 0 ? "多" : "少"} ${fmt1(Math.abs(d))}${u}`).join("，") : "";
  const sug = gapSuggestions(filterRecipes(state.feed.recipes, state.filters, state.prefs), s);
  const days = {};
  for (const e of s.entries) (days[e.date] ||= []).push(e);
  return `<p class="mine-note">本周 ${range} · ${who}</p>
    <div class="log-sum"><b>本周在家做了 <span class="num">${s.meals}</span> 顿</b>
      <span>平均每顿蛋白质 ${fmt1(s.avg.protein)} g · 蔬菜 ${fmt1(s.avg.veg)} 份 · ${Math.round(s.avg.kcal)} kcal</span>
      ${cmpLine ? `<span class="cmp">${cmpLine}</span>` : ""}</div>
    <div class="bars">${bar("蛋白质", s.avg.protein, s.targets.protein, "g", s.progress.protein)}
      ${bar("蔬菜", s.avg.veg, s.targets.veg, "份", s.progress.veg)}
      <div class="bar-kcal"><b>能量</b><span><b class="num">${Math.round(s.avg.kcal)}</b> kcal / 顿</span></div></div>
    <div class="suggest">${s.lacking
      ? `<b>下一顿多吃点${NUTRIENT_ZH[s.lacking]}</b><span>今天${NUTRIENT_ZH[s.lacking]}最多的菜：</span><div class="list grid">${sug.map(card).join("")}</div>`
      : `<b>本周很均衡 👍</b><span>蛋白质和蔬菜都达到了每顿参考量。</span>`}</div>
    <h3 class="log-h">吃过的菜</h3>
    ${Object.entries(days).reverse().map(([d, es]) => `<div class="log-day"><small>${d.slice(5).replace("-", "/")} ${WEEKDAY[new Date(`${d}T12:00:00`).getDay()]}</small>
      ${es.map((e) => `<div class="entry"><span>${e.emoji} ${esc(e.zh)}<small class="pname">蛋白质 ${fmt1(e.protein * e.servings)} g · 蔬菜 ${fmt1(e.veg * e.servings)} 份</small></span>
        <select data-logserv="${esc(e.id)}" aria-label="我吃的份数">${[0.5, 1, 1.5, 2].map((v) => `<option value="${v}" ${e.servings === v ? "selected" : ""}>${v} 份</option>`).join("")}</select>
        <button class="btn sm" data-logdel="${esc(e.id)}" aria-label="删除 ${esc(e.zh)}">删除</button></div>`).join("")}</div>`).join("")}
    ${logFoot()}`;
}

function logFoot() {
  return `<p class="note log-foot">只统计在这里记录的饭，不含早餐、外卖和零食。每顿参考量 = 每日参考 ÷ 3（我们的简化）。蛋白质每日参考：女 0.75、男 0.84 g/kg 体重（没填体重用 46 / 64 g）；蔬菜每日：女 5 份、男 6 份，1 份约 75 g。来源：NHMRC《Nutrient Reference Values》和《Australian Dietary Guidelines》（eatforhealth.gov.au），适用于 19–70 岁成人。营养值为估算。</p>`;
}

function addToLog(id, servings = 1) {
  const e = logEntry(recipeById(id), servings, new Date());
  state.log = pruneLog([...state.log, e]); persist();
  return e;
}

function openProfile(first = false) {
  const pf = state.profile || {};
  showSheet(`<div class="panel onboard">
    ${first ? "" : '<button class="close" data-close aria-label="关闭">✕</button>'}
    <h2>${first ? "欢迎来到超市助手" : "修改我的资料"}</h2>
    <p class="sub">用来算你每顿需要多少蛋白质和蔬菜。只存在这台手机上，不上传。</p>
    <h3>性别</h3>
    <div class="actions"><button class="btn ${pf.sex === "f" ? "primary" : ""}" data-sex="f">女</button><button class="btn ${pf.sex === "m" ? "primary" : ""}" data-sex="m">男</button></div>
    <h3>体重（kg，可不填）</h3>
    <input id="weight" type="number" inputmode="decimal" min="25" max="250" placeholder="例如 60" value="${pf.weightKg ?? ""}">
    <div class="actions" style="margin-top:18px"><button class="btn primary" data-saveprofile ${pf.sex ? "" : "disabled"}>${first ? "开始" : "保存"}</button></div>
  </div>`);
  openProfile.sex = pf.sex;
}

function renderFavs() {
  const favs = state.feed.recipes.filter((r) => state.prefs[r.id]?.fav);
  // 我的 = 会员状态 → 我的收藏 → 烹饪记录 (Daniel 2026-12-11).
  $("#view-favs").innerHTML = `<div class="page-head"><h1>我的</h1></div>${memberCard()}
    <h2 class="mine-h">我的收藏 <small>收藏的菜在今日推荐里排得更靠前</small></h2>
    ${favs.length ? `<div class="list row">${favs.map(card).join("")}</div>`
      : `<p class="mine-empty">还没有收藏。做完一道菜后点「收藏」，它会出现在这里。</p>`}
    <h2 class="mine-h" id="cook-log">烹饪记录</h2>${renderLog()}
    <a class="about-link" href="about.html">关于和隐私</a>`;
}

// ------------------------------------------------------------ shortlist
function renderShortlist() {
  const el = $("#view-shortlist");
  const entries = state.shortlist.filter((e) => recipeById(e.recipeId));
  if (!entries.length) {
    el.innerHTML = `<div class="page-head"><h1>清单</h1></div><div class="empty"><b>清单是空的</b>在「今日」点红色加号，选的菜会自动合并成一张采购清单。</div>`;
    return;
  }
  const list = shoppingList(entries, state.feed);
  const left = list.items.filter((i) => !state.checked[i.productId]).length;
  el.innerHTML = `<div class="page-head"><h1>清单</h1><p>${esc(state.feed.store)}</p></div><div class="list" style="gap:14px">
    <div class="shop-sum">
      <div class="label">整包买齐的总价（这顿实际用掉 ${money(usedCost(entries, state.feed))}，剩下的食材留着下次用）</div>
      <div><span class="total num">${money(list.total)}</span> ${list.saving > 0.01 ? `<span class="saved">比平时省 ${money(list.saving)}</span>` : ""}</div>
      <div class="label">还剩 ${left} 样没拿</div>
      ${isMemberNow() ? "" : `<button class="quota" data-paywall>已用 ${meals(entries)} / ${FREE_MEAL_LIMIT} 顿（免费版）<span>会员不限 ›</span></button>`}
      ${timeLine(entries)}
      <div class="actions" style="margin-top:8px"><button class="btn primary" data-share>分享给 TA</button><button class="btn" data-clear>清空</button></div>
    </div>
    <div class="section-title">菜单</div>
    ${entries.map((e) => { const r = recipeById(e.recipeId); return `<div class="entry">
      <span>${r.emoji} ${esc(r.zh)}</span>
      <span class="mini"><button data-es="${r.id}" data-d="-1">−</button><span style="min-width:44px;text-align:center">${e.servings} 人</span><button data-es="${r.id}" data-d="1">＋</button>
      <button class="btn primary sm" data-cook="${r.id}">开始做</button></span></div>`; }).join("")}
    <div class="section-title">采购清单 <span class="sub" style="font-weight:400">真打折的排前面</span></div>
    ${list.items.map((i) => { const p = i.product; const done = !!state.checked[i.productId]; return `
      <label class="shop-item ${done ? "done" : ""}">
        <input type="checkbox" data-check="${i.productId}" ${done ? "checked" : ""}/>
        <div><div class="iname">${esc(p.zh)} ×${i.packs} <span class="m">（需 ${i.grams}g）</span></div>
          <div class="m">${esc(p.brand || "")} ${esc(p.name)} ${esc(p.size || "")}</div>
          <div class="m">${dealText(p)} · 用于 ${i.usedBy.map(esc).join("、")}</div>
          ${p.url ? `<a class="m" href="${esc(p.url)}" target="_blank" rel="noopener">在 Coles 查看</a>` : ""}</div>
        <div style="text-align:right"><b>${money(i.cost)}</b>${i.saving > 0.01 ? `<div class="m" style="color:var(--brand)">省 ${money(i.saving)}</div>` : ""}</div>
      </label>`; }).join("")}
    <p class="note">价格来自每周三更新的 Coles 线上价格，店内实际价格可能略有不同。整包价 = 需要的量向上取整到整包。</p>
  </div>`;
}

function timeLine(entries) {
  const t = cookingTime(entries, state.feed);
  return `<div class="time"><b>预计做饭 ${t.total} 分钟</b>${t.saved > 0
    ? `<span>一起做比一道一道做（${t.separately} 分钟）省 ${t.saved} 分钟：炖、煮、烤的时候可以准备下一道</span>` : ""}</div>`;
}

function dealText(p) {
  const d = p.deal;
  if (d.status === "real") return `<span class="deal-real">真打折：比平时单价低 ${d.pctBelowUsual}%</span>`;
  if (d.status === "nominal") return `<span class="deal-nominal">标着特价，但单价和平时一样</span>`;
  if (d.status === "unverified") return `<span class="deal-unverified">特价（历史价格不足，未核实）</span>`;
  return `<span class="deal-unverified">原价</span>`;
}

// ------------------------------------------------------------ detail sheet
function openDetail(id) {
  const r = recipeById(id);
  const n = state.filters.servings;
  const c = recipeCost(r, n, state.feed);
  const added = inShortlist(id);
  showSheet(`<div class="panel">
    <button class="close" data-close aria-label="关闭">✕</button>
    ${r.image ? `<img class="detail-img" src="${esc(r.image)}" alt="${esc(r.zh)}"${imgReady(r.image)}><p class="img-note">图片为示意${r.imageCredit ? ` · <a href="${esc(r.imageCredit)}" target="_blank" rel="noopener">图片来自 Unsplash</a>` : ""}</p>` : ""}
    <h2>${r.image ? "" : r.emoji + " "}${esc(r.zh)}</h2>
    <div class="stats"><span>蛋白质 <b>${r.proteinPerServing}g</b>/份</span><span><b>${r.kcalPerServing}</b> kcal/份</span><span>蔬菜 <b>${r.vegServesPerServing}</b> 份</span><span>⏱ ${r.minutes} 分钟</span><span>${n} 人份 <b>${money(c.used)}</b></span><span>整包买齐 <b>${money(c.basket)}</b></span>${r.halal ? "<span>清真</span>" : ""}</div>
    <h3>食材（${n} 人份）</h3>
    ${r.ingredients.map((l) => { const p = state.feed.products[l.productId]; return `<div class="ing">
      <div>${esc(p.zh)} ${l.main ? "<span class='tag'>主料</span>" : ""} · ${l.g * n}g<div class="pname">${esc(p.name)} ${esc(p.size || "")}</div>${dealText(p)}</div>
      <div class="right">${money(p.price)}${p.wasPrice ? ` <s class="pname">${money(p.wasPrice)}</s>` : ""}<div class="pname">${money(p.unitPriceKg)}/kg</div>${p.url ? `<a href="${esc(p.url)}" target="_blank" rel="noopener">Coles ↗</a>` : ""}</div></div>`; }).join("")}
    <div class="note">家里常备（不计价）：${r.pantry.map(esc).join("、")}</div>
    ${r.hasMeat && r.halal ? `<div class="note">本菜不含猪肉和酒。肉类请选择带清真认证标志的产品。</div>` : ""}
    <h3>做法</h3><ol class="steps">${r.steps.map((s) => `<li>${esc(s)}</li>`).join("")}</ol>
    <div class="actions" style="margin-top:18px">
      <button class="btn ${added ? "added" : "primary"}" data-add="${r.id}">${added ? "✓ 已在清单" : "＋ 加入清单"}</button>
      <button class="btn" data-cook="${r.id}">开始烹饪</button>
    </div>
    <button class="btn ate" data-ate="${r.id}">我吃过这道（记 1 份）</button>
    <p class="note">营养数据为估算值，参考澳洲食物成分数据库（AFCD, FSANZ）。</p>
  </div>`);
}

// Photos fade in when they load; ones already loaded once start visible so re-renders do not flash.
const seenImages = new Set();
document.addEventListener("load", (e) => { if (e.target.tagName === "IMG") seenImages.add(e.target.getAttribute("src")); }, true);
const imgReady = (src) => (seenImages.has(src) ? ' class="ready"' : ' onload="this.classList.add(\'ready\')"');

// One overlay (#sheet) holds either a bottom panel ("panel") or the full-screen cooking page ("page").
let sheetKind = null, closing = null;
function setSheet(html, kind = "panel") {
  const s = $("#sheet");
  const tpl = document.createElement("template"); tpl.innerHTML = html.trim();
  const box = tpl.content.firstElementChild;
  if (kind === "panel") {
    box.insertAdjacentHTML("afterbegin", '<div class="grabber" aria-hidden="true"></div>');
    motion.swipeToClose(box, () => closeSheet().then(render));
  }
  const open = !s.hidden && sheetKind && !closing;
  if (open && sheetKind === kind) { // same kind: swap content in place, no replayed entrance, keep scroll
    const top = s.lastElementChild?.scrollTop || 0;
    s.lastElementChild.replaceWith(box); box.scrollTop = top;
    return box;
  }
  if (open) { // panel <-> page: the old one leaves while the new one enters
    const old = s.lastElementChild; old.inert = true;
    s.append(box); motion.leave(old, sheetKind).then(() => old.remove());
  } else {
    // The dimmed background is its own layer so it can fade without making the panel see-through.
    const scrim = document.createElement("div"); scrim.className = "scrim";
    s.replaceChildren(scrim, box); s.hidden = false;
    motion.backdropIn(scrim);
  }
  s.className = kind === "page" ? "sheet cook-wrap" : "sheet";
  sheetKind = kind;
  motion.enter(box, kind);
  return box;
}
const showSheet = (html) => setSheet(html, "panel");
function closeSheet() {
  const s = $("#sheet");
  if (s.hidden) return Promise.resolve();
  if (closing) return closing;
  const box = s.lastElementChild; if (box) box.inert = true;
  closing = Promise.all([motion.leave(box, sheetKind), motion.backdropOut(s.querySelector(".scrim"))]).then(() => {
    s.hidden = true; s.replaceChildren(); s.className = "sheet";
    sheetKind = null; closing = null;
  });
  return closing;
}

// ------------------------------------------------------------ cooking + rating
function startCooking(id, i = 0) {
  const r = recipeById(id);
  const total = r.steps.length;
  const prev = sheetKind === "page" && startCooking.at?.id === id ? startCooking.at : null;
  startCooking.at = { id, i };
  const box = setSheet(`<div class="cook">
    <header><b>${r.emoji} ${esc(r.zh)}</b><button class="close" data-close aria-label="退出">✕</button></header>
    <div class="progress"><i></i></div>
    <div class="step"><small>第 ${i + 1} / ${total} 步</small><p>${esc(r.steps[i])}</p>
      ${i === 0 ? `<div class="note">准备：${r.ingredients.map((l) => `${esc(state.feed.products[l.productId].zh)} ${l.g * servingsFor(id)}g`).join("、")}；${r.pantry.map(esc).join("、")}</div>` : ""}</div>
    <footer>
      <button class="btn" data-step="${id}" data-i="${i - 1}" ${i === 0 ? "disabled" : ""}>上一步</button>
      ${i < total - 1 ? `<button class="btn primary" data-step="${id}" data-i="${i + 1}">下一步</button>`
        : `<button class="btn primary" data-done="${id}">做好了！</button>`}
    </footer></div>`, "page");
  motion.progress(box.querySelector(".progress i"), prev ? (prev.i + 1) / total : (i + 1) / total, (i + 1) / total);
  if (prev && prev.i !== i) motion.stepIn(box.querySelector(".step"), i > prev.i ? 1 : -1);
}

function servingsFor(id) {
  return state.shortlist.find((e) => e.recipeId === id)?.servings ?? state.filters.servings;
}

function openRating(id) {
  const r = recipeById(id);
  const p = (state.prefs[id] ||= {});
  p.cooked = (p.cooked || 0) + (openRating.counted === id ? 0 : 1);
  openRating.counted = id;
  persist();
  setSheet(`<div class="panel" style="text-align:center">
    <h2>${r.emoji} 味道怎么样？</h2><div class="sub">${esc(r.zh)}</div>
    <div class="stars">${[1, 2, 3, 4, 5].map((n) => `<button class="${p.stars >= n ? "on" : ""}" data-star="${id}" data-n="${n}">★</button>`).join("")}</div>
    <div class="likes">
      <button class="btn ${p.like === true ? "on" : ""}" data-like="${id}" data-v="1">👍 喜欢，多推荐</button>
      <button class="btn bad ${p.like === false ? "on" : ""}" data-like="${id}" data-v="0">👎 不喜欢，别再推</button>
    </div>
    <div class="actions" style="margin-top:10px">
      <button class="btn ${p.fav ? "added" : ""}" data-fav="${id}">${p.fav ? "❤️ 已收藏" : "🤍 收藏"}</button>
      <button class="btn primary" data-close>完成</button>
    </div>
    ${openRating.logged ? `<p class="logged">已记入烹饪记录 · <a href="#" data-undolog>撤销</a></p>` : ""}</div>`);
}

// ------------------------------------------------------------ actions
function toggleShortlist(id) {
  if (inShortlist(id)) {
    state.shortlist = state.shortlist.filter((e) => e.recipeId !== id);
    toast("已移出清单");
  } else {
    const next = [...state.shortlist, { recipeId: id, servings: state.filters.servings }];
    if (!guardList(next)) return;
    state.shortlist = next;
    toast(`已加入清单（${state.filters.servings} 人份）`);
  }
  persist(); render();
  const btn = document.querySelector(`.add[data-add="${CSS.escape(id)}"]`);
  if (btn && inShortlist(id)) motion.pop(btn);
}

function shareLink() {
  // The single-file demo runs inside a viewer frame, so it links to its public page instead.
  const base = window.__SHARE_BASE__ || `${location.origin}${location.pathname}`;
  return `${base}#${encodeShare(state.shortlist)}`;
}

async function share(btn) {
  if (btn.disabled) return;
  const label = btn.textContent;
  btn.disabled = true; btn.textContent = "分享中…";
  try { await shareNow(); } finally { btn.disabled = false; btn.textContent = label; }
}

async function shareNow() {
  const url = shareLink();
  const n = state.shortlist.length;
  const text = `我在超市助手里选了 ${n} 道菜，用超市助手打开就能看到菜单和采购清单：`;
  try {
    if (navigator.share) { await navigator.share({ title: "超市助手 · 共享菜单", text, url }); return; }
  } catch (e) { if (e?.name === "AbortError") return; }
  try {
    await navigator.clipboard.writeText(`${text}\n${url}`);
    toast("链接已复制，TA 用超市助手打开即可");
  } catch { showShareLink(url); }
}

function showShareLink(url) {
  showSheet(`<div class="panel"><button class="close" data-close aria-label="关闭">✕</button>
    <h2>分享菜单</h2><p class="sub">把这个链接发给 TA，TA 用超市助手打开后可以把菜单加入自己的清单。</p>
    <textarea readonly style="width:100%;height:90px;font-size:13px;margin-top:10px">${esc(url)}</textarea></div>`);
}

function checkIncomingShare() {
  const incoming = decodeShare(location.hash);
  if (!incoming) return;
  history.replaceState(null, "", location.pathname + location.search);
  const known = incoming.filter((e) => recipeById(e.recipeId));
  showSheet(`<div class="panel">
    <h2>📩 TA 分享了一份菜单</h2>
    <p class="sub">${known.length} 道菜${incoming.length > known.length ? `（${incoming.length - known.length} 道今天已下架）` : ""}</p>
    ${known.map((e) => { const r = recipeById(e.recipeId); return `<div class="entry" style="margin-top:8px;border:1px solid var(--line)"><span>${r.emoji} ${esc(r.zh)}</span><span>${e.servings} 人份</span></div>`; }).join("")}
    <div class="actions" style="margin-top:16px">
      <button class="btn primary" data-import>加入我的清单</button><button class="btn" data-close>先不用</button>
    </div></div>`);
  checkIncomingShare.pending = incoming;
}

document.addEventListener("click", (e) => {
  const t = e.target.closest("[data-ate],[data-logdel],[data-undolog],[data-profile],[data-sex],[data-saveprofile],[data-open],[data-add],[data-cook],[data-step],[data-done],[data-star],[data-like],[data-fav],[data-close],[data-share],[data-clear],[data-es],[data-unhide],[data-tab],[data-import],[data-paywall],[data-waitlist],[data-trial],[data-buy],[data-pay],[data-cancel-member]");
  if (!t) { if (e.target.id === "sheet" || e.target.classList.contains("scrim")) closeSheet(); return; }
  const d = t.dataset;
  if (d.tab) {
    const changed = d.tab !== state.tab;
    state.tab = d.tab; closeSheet(); render();
    if (d.tab === "favs" && t.classList.contains("gap-line")) $("#cook-log").scrollIntoView(); else window.scrollTo(0, 0);
    if (changed) for (const el of [$("#hero"), $("#cuisine-bar"), $("main")]) if (!el.hidden) motion.fadeIn(el);
  }
  else if (d.paywall !== undefined) openPaywall();
  else if (d.waitlist !== undefined) openWaitlist(d.waitlist || null);
  else if (d.trial !== undefined) { state.member = startTrial(state.member); unlocked(`已开通 ${TRIAL_DAYS} 天免费试用`); }
  else if (d.buy !== undefined) openCheckout();
  else if (d.pay !== undefined) { state.member = purchaseMonthly(state.member); unlocked("已开通会员"); }
  else if (d.cancelMember !== undefined) { state.member = cancelMembership(state.member); persist(); render(); toast("已回到免费版"); }
  else if (d.ate) { addToLog(d.ate); closeSheet(); toast("已记入烹饪记录"); render(); }
  else if (d.logdel) { state.log = state.log.filter((x) => x.id !== d.logdel); persist(); render(); }
  else if (d.undolog !== undefined) {
    e.preventDefault();
    state.log = state.log.filter((x) => x.id !== openRating.logged); openRating.logged = null; persist();
    toast("已撤销"); openRating(openRating.counted);
  } else if (d.profile !== undefined) { e.preventDefault(); openProfile(false); }
  else if (d.sex) {
    openProfile.sex = d.sex;
    document.querySelectorAll("[data-sex]").forEach((b) => b.classList.toggle("primary", b.dataset.sex === d.sex));
    $("[data-saveprofile]").disabled = false;
  } else if (d.saveprofile !== undefined) {
    const w = Number($("#weight").value);
    state.profile = { sex: openProfile.sex, weightKg: w >= 25 && w <= 250 ? Math.round(w * 10) / 10 : null };
    persist(); closeSheet(); render(); checkIncomingShare();
  }
  else if (d.open) openDetail(d.open);
  else if (d.add) {
    const fromDetail = !$("#sheet").hidden;
    toggleShortlist(d.add);
    if (fromDetail && !$("#sheet .paywall")) openDetail(d.add);
  }
  else if (d.cook) startCooking(d.cook, 0);
  else if (d.step) startCooking(d.step, Number(d.i));
  else if (d.done) {
    const r = completeCooking(state.shortlist, state.checked, d.done, state.feed);
    const wasListed = r.shortlist.length < state.shortlist.length;
    state.shortlist = r.shortlist; state.checked = r.checked; persist();
    openRating.counted = null; openRating.logged = addToLog(d.done).id; openRating(d.done);
    if (wasListed) toast("这道菜已完成，已从清单移除");
  } else if (d.import !== undefined) {
    const incoming = checkIncomingShare.pending || [];
    const r = mergeShortlist(state.shortlist, incoming, state.feed);
    if (!isMemberNow() && !withinFreeLimit(state.shortlist, r.shortlist, state.feed, state.filters.servings)) {
      const fit = fitFreeLimit(state.shortlist, incoming, state.feed, state.filters.servings);
      const before = state.shortlist.length;
      state.shortlist = fit.shortlist; persist();
      state.tab = "shortlist"; render();
      toast(`已加入 ${fit.shortlist.length - before} 道，还有 ${fit.left.length} 道超过免费版 ${FREE_MEAL_LIMIT} 顿`);
      openPaywall({ next: r.shortlist });
    } else {
      state.shortlist = r.shortlist; persist(); closeSheet();
      state.tab = "shortlist"; render();
      toast(r.added ? `已加入 ${r.added} 道菜` : "这些菜已经在你的清单里");
    }
  }
  else if (d.star) { state.prefs[d.star].stars = Number(d.n); persist(); openRating(d.star); }
  else if (d.like) {
    const p = state.prefs[d.like];
    const v = d.v === "1";
    p.like = p.like === v ? undefined : v;
    if (p.like === false) p.fav = false;
    persist(); openRating(d.like);
  } else if (d.fav) {
    const p = state.prefs[d.fav]; p.fav = !p.fav; if (p.fav && p.like === false) p.like = undefined;
    persist(); openRating(d.fav);
  } else if (d.close !== undefined) { closeSheet(); render(); }
  else if (d.share !== undefined) share(t);
  else if (d.clear !== undefined) { state.shortlist = []; state.checked = {}; persist(); render(); }
  else if (d.es) {
    const next = state.shortlist.map((x) => (x.recipeId === d.es ? { ...x, servings: x.servings + Number(d.d) } : x))
      .filter((x) => x.servings >= 1);
    if (!guardList(next)) return;
    state.shortlist = next; persist(); render();
  } else if (d.unhide !== undefined) {
    e.preventDefault();
    for (const p of Object.values(state.prefs)) if (p.like === false) p.like = undefined;
    persist(); render();
  }
});

document.addEventListener("change", (e) => {
  const ls = e.target.dataset?.logserv;
  if (ls) { const row = state.log.find((x) => x.id === ls); if (row) row.servings = Number(e.target.value); persist(); render(); return; }
  const id = e.target.dataset?.check; if (!id) return;
  if (e.target.checked) state.checked[id] = true; else delete state.checked[id];
  persist(); renderShortlist();
});

// ------------------------------------------------------------ render
function render() {
  renderFilters();
  for (const v of ["recipes", "week", "shortlist", "favs"]) $(`#view-${v}`).hidden = state.tab !== v;
  document.querySelectorAll(".tabs button").forEach((b) => {
    b.classList.toggle("active", b.dataset.tab === state.tab);
    if (b.dataset.tab === state.tab) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current");
  });
  $("#hero").hidden = $("#cuisine-bar").hidden = state.tab !== "recipes";
  $("#menubar").hidden = state.tab === "shortlist" || state.tab === "week";
  const badge = $("#shortlist-badge");
  badge.hidden = !state.shortlist.length; badge.textContent = state.shortlist.length;
  if (state.tab === "recipes") renderRecipes();
  if (state.tab === "week") renderWeek();
  if (state.tab === "shortlist") renderShortlist();
  if (state.tab === "favs") { renderFavs(); $("#menubar").innerHTML = menuBar(); }
  // The floating menu bar rises in only when it first appears, not on every re-render.
  const bar = $("#menubar").hidden ? null : $("#menubar .menubar");
  if (bar && !render.hadBar) motion.riseIn(bar, { speed: "slow" });
  render.hadBar = !!bar;
}

async function init() {
  state.feed = window.__FEED__ || (await (await fetch("data/today.json", { cache: "no-cache" })).json());
  const d = new Date(state.feed.generatedAt);
  $("#store-line").innerHTML = `${esc(state.feed.store.replace(/（.*）/, ""))} · ${d.toLocaleDateString("zh-CN", { month: "long", day: "numeric" })}${state.feed.isSample ? '<span class="sample">示例价格</span>' : ""}`;
  // Drop shortlist entries whose recipe is not in today's feed.
  state.shortlist = state.shortlist.filter((e) => recipeById(e.recipeId));
  persist(); render();
  motion.stagger(document.querySelectorAll("#view-recipes .card"));
  if (!state.profile) openProfile(true); else checkIncomingShare();
  window.addEventListener("hashchange", checkIncomingShare);
}

// Offline cache for the installed app. Not in PR previews (same origin as the
// live site) and not in the single-file demo. See docs/specs/launch-readiness.md.
function registerServiceWorker() {
  if (!("serviceWorker" in navigator) || window.__FEED__ || location.pathname.includes("/pr-preview/")) return;
  if (location.protocol !== "https:" && location.hostname !== "localhost") return;
  navigator.serviceWorker.register("sw.js").catch(() => {});
}

registerServiceWorker();
init().catch((err) => { $("#view-recipes").innerHTML = `<div class="empty">加载失败：${esc(err.message)}</div>`; });
