import {
  DEAL_MODES, ALL, normalizeFilters, availableCuisines, tagName, filterRecipes, rankRecipes, shoppingList, recipeCost, marginalCost,
  encodeShare, decodeShare, mergeShortlist, completeCooking, round2, cookingTime, usedCost,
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
};
const persist = () => {
  save("filters", state.filters); save("shortlist", state.shortlist);
  save("prefs", state.prefs); save("checked", state.checked);
};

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
  const prevTitle = $("#cuisine-bar h2")?.textContent;
  $("#servings").innerHTML = `<div class="stepper" role="group" aria-label="几人份">
      <button data-act="serv" data-d="-1" aria-label="减少人数">${ICON.minus}</button>
      <span>${f.servings} 人</span>
      <button class="plus" data-act="serv" data-d="1" aria-label="增加人数">${ICON.plus}</button></div>`;
  $("#filters").innerHTML = `
    <div class="segment" role="group" aria-label="特价" style="--n:${DEAL_MODES.length};--i:${segIdx}"><span class="pill" aria-hidden="true"></span>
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
  if (renderFilters.seg !== undefined && renderFilters.seg !== segIdx) motion.slidePill($("#filters .pill"), renderFilters.seg, segIdx);
  renderFilters.seg = segIdx;
  const title = $("#cuisine-bar h2");
  if (prevTitle && prevTitle !== title.textContent) motion.fadeIn(title);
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
  if (b.dataset.act === "course") f.course = b.dataset.v;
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
  const kind = [tagName(state.feed.tags, "cuisines", r.cuisine),
    ...(r.courses || []).map((c) => tagName(state.feed.tags, "courses", c))];
  // Narrow two-column card: one short price note instead of the long explanation (the menu bar explains totals).
  const note = added ? "已在清单"
    : state.shortlist.length ? `加入 +${money(marginalCost(state.shortlist, r.id, n, state.feed))}`
      : `整包 ${money(recipeCost(r, n, state.feed).basket)}`;
  const showDeal = state.filters.deals !== "off";
  return `<article class="card" data-id="${esc(r.id)}">
    <button class="photo" data-open="${r.id}" aria-label="看 ${esc(r.zh)} 的做法">
      <span aria-hidden="true">${r.emoji}</span>${r.image ? `<img src="${esc(r.image)}" alt="" loading="lazy"${imgReady(r.image)} onerror="this.remove()">` : ""}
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
    <button class="promo" data-tab="week"><span class="promo-ico">${ICON.calendar}</span>
      <span class="promo-text"><b>一次买齐一周的菜</b><span>7 天计划和合并清单，会员功能</span></span><span class="promo-lock">${ICON.lock}</span></button>
    ${list.length ? `<div class="list grid">${list.map(card).join("")}</div>`
      : `<div class="empty"><b>没有符合条件的菜</b>试试关掉「清真」，或换一个菜系。</div>`}`;
}

function renderWeek() {
  $("#view-week").innerHTML = `<div class="page-head"><h1>本周</h1><p>一次买齐一周的菜</p></div>
    <div class="soon"><h2>一周备菜正在做</h2>
    <p>下个版本上线：一键排好周三到下周二的晚饭，合并成一张采购清单，显示整周总价和省下的钱。整周计划是会员功能，新用户可以免费试用 30 天。</p></div>`;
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
  $("#view-favs").innerHTML = `<div class="page-head"><h1>我的收藏</h1><p>收藏的菜会在今日推荐里排得更靠前。</p></div>` + (favs.length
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
    </div></div>`);
}

// ------------------------------------------------------------ actions
function toggleShortlist(id) {
  if (inShortlist(id)) {
    state.shortlist = state.shortlist.filter((e) => e.recipeId !== id);
    toast("已移出清单");
  } else {
    state.shortlist.push({ recipeId: id, servings: state.filters.servings });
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
  const t = e.target.closest("[data-open],[data-add],[data-cook],[data-step],[data-done],[data-star],[data-like],[data-fav],[data-close],[data-share],[data-clear],[data-es],[data-unhide],[data-tab],[data-import]");
  if (!t) { if (e.target.id === "sheet" || e.target.classList.contains("scrim")) closeSheet(); return; }
  const d = t.dataset;
  if (d.tab) {
    const changed = d.tab !== state.tab;
    state.tab = d.tab; render(); window.scrollTo(0, 0);
    if (changed) for (const el of [$("#hero"), $("#cuisine-bar"), $("main")]) if (!el.hidden) motion.fadeIn(el);
  }
  else if (d.open) openDetail(d.open);
  else if (d.add) { toggleShortlist(d.add); if (!$("#sheet").hidden) openDetail(d.add); }
  else if (d.cook) startCooking(d.cook, 0);
  else if (d.step) startCooking(d.step, Number(d.i));
  else if (d.done) {
    const r = completeCooking(state.shortlist, state.checked, d.done, state.feed);
    const wasListed = r.shortlist.length < state.shortlist.length;
    state.shortlist = r.shortlist; state.checked = r.checked; persist();
    openRating.counted = null; openRating(d.done);
    if (wasListed) toast("这道菜已完成，已从清单移除");
  } else if (d.import !== undefined) {
    const r = mergeShortlist(state.shortlist, checkIncomingShare.pending || [], state.feed);
    state.shortlist = r.shortlist; persist(); closeSheet();
    state.tab = "shortlist"; render();
    toast(r.added ? `已加入 ${r.added} 道菜` : "这些菜已经在你的清单里");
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
    const en = state.shortlist.find((x) => x.recipeId === d.es);
    en.servings += Number(d.d);
    if (en.servings < 1) state.shortlist = state.shortlist.filter((x) => x !== en);
    persist(); render();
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
  checkIncomingShare();
  window.addEventListener("hashchange", checkIncomingShare);
}

init().catch((err) => { $("#view-recipes").innerHTML = `<div class="empty">加载失败：${esc(err.message)}</div>`; });
