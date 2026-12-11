import {
  DEAL_MODES, ALL, normalizeFilters, availableCuisines, tagName, filterRecipes, rankRecipes, shoppingList, recipeCost, marginalCost,
  encodeShare, decodeShare, mergeShortlist, completeCooking, round2, cookingTime, usedCost,
  FREE_MEAL_LIMIT, TRIAL_DAYS, PRICE_MONTHLY, mealCount, withinFreeLimit, memberStatus, startTrial, purchaseMonthly,
  cancelMembership, fitFreeLimit,
} from "./logic.js";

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
  member: load("member", null),       // simulated membership, see docs/specs/membership.md
};
const persist = () => {
  save("filters", state.filters); save("shortlist", state.shortlist);
  save("prefs", state.prefs); save("checked", state.checked);
  save("member", state.member);
};

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const money = (x) => `$${x.toFixed(2)}`;
const recipeById = (id) => state.feed.recipes.find((r) => r.id === id);
const inShortlist = (id) => state.shortlist.some((e) => e.recipeId === id);

function toast(msg) {
  const t = $("#toast"); t.textContent = msg; t.hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(() => (t.hidden = true), 1800);
}

// ------------------------------------------------------------ membership
// The only place the app asks "is this person a member?". Swap this for a server check
// (Supabase + Stripe/RevenueCat) when real payment exists.
const entitlement = () => memberStatus(state.member);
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
      <li><i>${ICON.check}</i><span><b>饮食日志和营养缺口</b>看这周吃得够不够 · 即将上线</span></li>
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
  $("#servings").innerHTML = `<div class="stepper" role="group" aria-label="几人份">
      <button data-act="serv" data-d="-1" aria-label="减少人数">${ICON.minus}</button>
      <span>${f.servings} 人</span>
      <button class="plus" data-act="serv" data-d="1" aria-label="增加人数">${ICON.plus}</button></div>`;
  $("#filters").innerHTML = `
    <div class="segment" role="group" aria-label="特价">
      ${DEAL_MODES.map((m) => `<button class="${f.deals === m.id ? "on" : ""}" ${pressed(f.deals === m.id)} data-act="deals" data-v="${m.id}" title="${m.hint}">${m.label}</button>`).join("")}
    </div>
    <button class="toggle ${f.proteinFirst ? "on" : ""}" ${pressed(f.proteinFirst)} data-act="protein">蛋白质优先</button>
    <button class="toggle ${f.halal ? "on" : ""}" ${pressed(f.halal)} data-act="halal">清真</button>`;
  const count = (v) => filterRecipes(state.feed.recipes, { ...f, cuisine: v }, state.prefs).length;
  const chip = (on, v, label) => `<button class="chip ${on ? "on" : ""}" ${pressed(on)} data-act="cuisine" data-v="${esc(v)}">${esc(label)}<span class="n num">${count(v)}</span></button>`;
  const course = (on, v, label) => `<button class="${on ? "on" : ""}" ${pressed(on)} data-act="course" data-v="${esc(v)}">${esc(label)}</button>`;
  $("#cuisine-bar").innerHTML = `
    <div class="scroll-x">${chip(f.cuisine === ALL, ALL, "全部")}${cuisines.map((c) => chip(f.cuisine === c.id, c.id, c.zh)).join("")}</div>
    <div class="course"><h2>${f.proteinFirst ? "蛋白质从高到低" : f.deals === "off" ? "按健康程度排" : "省得多的排前面"}</h2>
      <nav aria-label="类型">${course(f.course === ALL, ALL, "全部")}${(tags?.courses || []).map((c) => course(f.course === c.id, c.id, c.zh)).join("")}</nav></div>`;
}

function onFilterClick(e) {
  const b = e.target.closest("button[data-act]"); if (!b) return;
  const f = state.filters;
  if (b.dataset.act === "serv") f.servings = Math.min(8, Math.max(1, f.servings + Number(b.dataset.d)));
  if (b.dataset.act === "halal") f.halal = !f.halal;
  if (b.dataset.act === "protein") f.proteinFirst = !f.proteinFirst;
  if (b.dataset.act === "deals") f.deals = b.dataset.v;
  if (b.dataset.act === "cuisine") f.cuisine = b.dataset.v;
  if (b.dataset.act === "course") f.course = b.dataset.v;
  persist(); render();
}
for (const id of ["#servings", "#filters", "#cuisine-bar"]) $(id).addEventListener("click", onFilterClick);

// ------------------------------------------------------------ cards
function card(r) {
  const n = state.filters.servings;
  const p = state.prefs[r.id] || {};
  const added = inShortlist(r.id);
  const save = round2((r.usualCostPerServing - r.costPerServing) * n);
  const kind = [tagName(state.feed.tags, "cuisines", r.cuisine),
    ...(r.courses || []).map((c) => tagName(state.feed.tags, "courses", c))];
  // Narrow two-column card: one short price note instead of the long explanation (the menu bar explains totals).
  const note = added ? "已在清单"
    : state.shortlist.length ? `加入 +${money(marginalCost(state.shortlist, r.id, n, state.feed))}`
      : `整包 ${money(recipeCost(r, n, state.feed).basket)}`;
  const showDeal = state.filters.deals !== "off";
  return `<article class="card">
    <button class="photo" data-open="${r.id}" aria-label="看 ${esc(r.zh)} 的做法">
      <span aria-hidden="true">${r.emoji}</span>${r.image ? `<img src="${esc(r.image)}" alt="" loading="lazy" onerror="this.remove()">` : ""}
      ${save >= 0.5 && showDeal ? `<span class="badge save">省 ${money(save)}</span>` : ""}
      ${p.fav ? `<span class="badge mine">已收藏</span>` : p.like ? `<span class="badge mine">喜欢</span>` : ""}
    </button>
    <div class="card-body">
      <p class="protein"><b class="num">${r.proteinPerServing}</b> g 蛋白质</p>
      <h3>${esc(r.zh)}</h3>
      <p class="meta">${kind.map(esc).join(" · ")} · ${r.minutes} 分钟${r.halal ? " · 清真" : ""}</p>
      <div class="buy">
        <p class="price"><span class="now num">${money(r.costPerServing)}</span><span class="unit">/份</span>${showDeal && r.usualCostPerServing > r.costPerServing + 0.01 ? `<s class="num">${money(r.usualCostPerServing)}</s>` : ""}
          <span class="delta">${note}</span></p>
        <button class="add ${added ? "on" : ""}" data-add="${r.id}" aria-pressed="${added}" aria-label="${added ? "移出清单" : "加入清单"}：${esc(r.zh)}">${added ? ICON.check : ICON.plus}</button>
      </div>
    </div>
  </article>`;
}

function renderRecipes() {
  const all = state.feed.recipes;
  const hidden = all.filter((r) => state.prefs[r.id]?.like === false).length;
  const list = rankRecipes(filterRecipes(all, state.filters, state.prefs), state.prefs,
    { proteinFirst: state.filters.proteinFirst, deals: state.filters.deals });
  const avg = list.length ? list.reduce((s, r) => s + r.costPerServing, 0) / list.length : 0;
  $("#hero-sub").innerHTML = list.length
    ? `${list.length} 道菜，平均每份 <b class="num">${money(avg)}</b>` : "没有符合条件的菜";
  $("#menubar").innerHTML = menuBar();
  $("#view-recipes").innerHTML = `
    ${hidden ? `<div class="count">已隐藏不喜欢的 ${hidden} 道 · <a href="#" data-unhide>恢复</a></div>` : ""}
    <button class="promo" ${isMemberNow() ? 'data-tab="week"' : "data-paywall"}><span class="promo-ico">${ICON.calendar}</span>
      <span class="promo-text"><b>一次买齐一周的菜</b><span>${isMemberNow() ? "会员 · 清单不限顿数" : `免费版清单最多 ${FREE_MEAL_LIMIT} 顿，会员不限`}</span></span>${isMemberNow() ? "" : `<span class="promo-lock">${ICON.lock}</span>`}</button>
    ${list.length ? `<div class="list grid">${list.map(card).join("")}</div>`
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

function renderFavs() {
  const favs = state.feed.recipes.filter((r) => state.prefs[r.id]?.fav);
  $("#view-favs").innerHTML = `<div class="page-head"><h1>我的</h1></div>${memberCard()}
    <div class="section-title" style="padding:0 var(--gutter)">我的收藏 <span class="sub" style="font-weight:400">收藏的菜在今日推荐里排得更靠前</span></div>` + (favs.length
    ? `<div class="list grid">${favs.map(card).join("")}</div>`
    : `<div class="empty"><b>还没有收藏</b>做完一道菜后点「收藏」，它会出现在这里。</div>`);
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
    ${r.image ? `<img class="detail-img" src="${esc(r.image)}" alt="${esc(r.zh)}"><p class="img-note">图片为示意${r.imageCredit ? ` · <a href="${esc(r.imageCredit)}" target="_blank" rel="noopener">图片来自 Unsplash</a>` : ""}</p>` : ""}
    <h2>${r.image ? "" : r.emoji + " "}${esc(r.zh)}</h2>
    <div class="stats"><span>蛋白质 <b>${r.proteinPerServing}g</b>/份</span><span><b>${r.kcalPerServing}</b> kcal/份</span><span>⏱ ${r.minutes} 分钟</span><span>${n} 人份 <b>${money(c.used)}</b></span></div>
    <h4>食材（${n} 人份）</h4>
    ${r.ingredients.map((l) => { const p = state.feed.products[l.productId]; return `<div class="ing">
      <div>${esc(p.zh)} ${l.main ? "<span class='tag'>主料</span>" : ""} · ${l.g * n}g<div class="pname">${esc(p.name)} ${esc(p.size || "")}</div>${dealText(p)}</div>
      <div class="right">${money(p.price)}${p.wasPrice ? ` <s class="pname">${money(p.wasPrice)}</s>` : ""}<div class="pname">${money(p.unitPriceKg)}/kg</div>${p.url ? `<a href="${esc(p.url)}" target="_blank" rel="noopener">Coles ↗</a>` : ""}</div></div>`; }).join("")}
    <div class="note">家里常备（不计价）：${r.pantry.map(esc).join("、")}</div>
    ${r.hasMeat && r.halal ? `<div class="note">本菜不含猪肉和酒。肉类请选择带清真认证标志的产品。</div>` : ""}
    <h4>做法</h4><ol class="steps">${r.steps.map((s) => `<li>${esc(s)}</li>`).join("")}</ol>
    <div class="actions" style="margin-top:18px">
      <button class="btn ${added ? "added" : "primary"}" data-add="${r.id}">${added ? "✓ 已在清单" : "＋ 加入清单"}</button>
      <button class="btn" data-cook="${r.id}">开始烹饪</button>
    </div>
    <p class="note">营养数据为估算值，参考澳洲食物成分数据库（AFCD, FSANZ）。</p>
  </div>`);
}

function showSheet(html) { const s = $("#sheet"); s.innerHTML = html; s.hidden = false; }
function closeSheet() { const s = $("#sheet"); s.hidden = true; s.innerHTML = ""; s.className = "sheet"; }

// ------------------------------------------------------------ cooking + rating
function startCooking(id, i = 0) {
  const r = recipeById(id);
  const total = r.steps.length;
  const s = $("#sheet");
  s.className = "sheet cook-wrap";
  s.innerHTML = `<div class="cook">
    <header><b>${r.emoji} ${esc(r.zh)}</b><button class="close" data-close aria-label="退出">✕</button></header>
    <div class="progress"><i style="width:${((i + 1) / total) * 100}%"></i></div>
    <div class="step"><small>第 ${i + 1} / ${total} 步</small><p>${esc(r.steps[i])}</p>
      ${i === 0 ? `<div class="note">准备：${r.ingredients.map((l) => `${esc(state.feed.products[l.productId].zh)} ${l.g * servingsFor(id)}g`).join("、")}；${r.pantry.map(esc).join("、")}</div>` : ""}</div>
    <footer>
      <button class="btn" data-step="${id}" data-i="${i - 1}" ${i === 0 ? "disabled" : ""}>上一步</button>
      ${i < total - 1 ? `<button class="btn primary" data-step="${id}" data-i="${i + 1}">下一步</button>`
        : `<button class="btn primary" data-done="${id}">做好了！</button>`}
    </footer></div>`;
  s.hidden = false;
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
  const s = $("#sheet"); s.className = "sheet";
  s.innerHTML = `<div class="panel" style="text-align:center">
    <h2>${r.emoji} 味道怎么样？</h2><div class="sub">${esc(r.zh)}</div>
    <div class="stars">${[1, 2, 3, 4, 5].map((n) => `<button class="${p.stars >= n ? "on" : ""}" data-star="${id}" data-n="${n}">★</button>`).join("")}</div>
    <div class="likes">
      <button class="btn ${p.like === true ? "on" : ""}" data-like="${id}" data-v="1">👍 喜欢，多推荐</button>
      <button class="btn bad ${p.like === false ? "on" : ""}" data-like="${id}" data-v="0">👎 不喜欢，别再推</button>
    </div>
    <div class="actions" style="margin-top:10px">
      <button class="btn ${p.fav ? "added" : ""}" data-fav="${id}">${p.fav ? "❤️ 已收藏" : "🤍 收藏"}</button>
      <button class="btn primary" data-close>完成</button>
    </div></div>`;
  s.hidden = false;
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
  if (btn && inShortlist(id)) btn.classList.add("pop");
}

function shareLink() {
  // The single-file demo runs inside a viewer frame, so it links to its public page instead.
  const base = window.__SHARE_BASE__ || `${location.origin}${location.pathname}`;
  return `${base}#${encodeShare(state.shortlist)}`;
}

async function share() {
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
  const t = e.target.closest("[data-open],[data-add],[data-cook],[data-step],[data-done],[data-star],[data-like],[data-fav],[data-close],[data-share],[data-clear],[data-es],[data-unhide],[data-tab],[data-import],[data-paywall],[data-trial],[data-buy],[data-pay],[data-cancel-member]");
  if (!t) { if (e.target.id === "sheet") closeSheet(); return; }
  const d = t.dataset;
  if (d.tab) { if (d.close !== undefined) closeSheet(); state.tab = d.tab; render(); window.scrollTo(0, 0); }
  else if (d.paywall !== undefined) openPaywall();
  else if (d.trial !== undefined) { state.member = startTrial(state.member); unlocked(`已开通 ${TRIAL_DAYS} 天免费试用`); }
  else if (d.buy !== undefined) openCheckout();
  else if (d.pay !== undefined) { state.member = purchaseMonthly(state.member); unlocked("已开通会员"); }
  else if (d.cancelMember !== undefined) { state.member = cancelMembership(state.member); persist(); render(); toast("已回到免费版"); }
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
    openRating.counted = null; openRating(d.done);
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
  else if (d.share !== undefined) share();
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
}

async function init() {
  state.feed = window.__FEED__ || (await (await fetch("data/today.json", { cache: "no-cache" })).json());
  const d = new Date(state.feed.generatedAt);
  $("#store-line").innerHTML = `${esc(state.feed.store.replace(/（.*）/, ""))} · ${d.toLocaleDateString("zh-CN", { month: "long", day: "numeric" })}${state.feed.isSample ? '<span class="sample">示例价格</span>' : ""}`;
  // Drop shortlist entries whose recipe is not in today's feed.
  state.shortlist = state.shortlist.filter((e) => recipeById(e.recipeId));
  persist(); render();
  checkIncomingShare();
  window.addEventListener("hashchange", checkIncomingShare);
}

init().catch((err) => { $("#view-recipes").innerHTML = `<div class="empty">加载失败：${esc(err.message)}</div>`; });
