import {
  STRICTNESS, ALL, normalizeFilters, availableCuisines, tagName, filterRecipes, rankRecipes, shoppingList, recipeCost, marginalCost,
  encodeShare, decodeShare, mergeShortlist, completeCooking,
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
  const t = $("#toast"); t.textContent = msg; t.hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(() => (t.hidden = true), 1800);
}

// ------------------------------------------------------------ filters
function renderFilters() {
  const f = state.filters;
  const tags = state.feed.tags;
  const cuisines = availableCuisines(state.feed.recipes, tags);
  if (f.cuisine !== ALL && !cuisines.some((c) => c.id === f.cuisine)) f.cuisine = ALL;
  const chip = (on, act, v, label, extra = "") =>
    `<button class="chip ${on ? "on" : ""}" data-act="${act}" data-v="${esc(v)}" aria-pressed="${on}" ${extra}>${esc(label)}</button>`;
  $("#filters").innerHTML = `
    <div class="frow"><span class="flabel">几人份</span>
      <span class="stepper"><button data-act="serv" data-d="-1" aria-label="减少">−</button>
      <span>${f.servings} 人</span><button data-act="serv" data-d="1" aria-label="增加">＋</button></span>
      ${chip(f.proteinFirst, "protein", "", "蛋白质优先")}
      ${chip(f.halal, "halal", "", "清真")}
    </div>
    <div class="frow"><span class="flabel">打折要求</span>
      ${STRICTNESS.map((s) => chip(f.strictness === s.level, "strict", s.level, s.label, `title="${s.hint}"`)).join("")}
    </div>
    <div class="frow scroll-x" role="group" aria-label="菜系">
      ${chip(f.cuisine === ALL, "cuisine", ALL, "全部菜系")}
      ${cuisines.map((c) => chip(f.cuisine === c.id, "cuisine", c.id, c.zh)).join("")}
    </div>
    <div class="frow" role="group" aria-label="类型">
      ${chip(f.course === ALL, "course", ALL, "全部")}
      ${(tags?.courses || []).map((c) => chip(f.course === c.id, "course", c.id, c.zh)).join("")}
    </div>`;
}

$("#filters").addEventListener("click", (e) => {
  const b = e.target.closest("button"); if (!b) return;
  const f = state.filters;
  if (b.dataset.act === "serv") f.servings = Math.min(8, Math.max(1, f.servings + Number(b.dataset.d)));
  if (b.dataset.act === "halal") f.halal = !f.halal;
  if (b.dataset.act === "protein") f.proteinFirst = !f.proteinFirst;
  if (b.dataset.act === "strict") f.strictness = Number(b.dataset.v);
  if (b.dataset.act === "cuisine") f.cuisine = b.dataset.v;
  if (b.dataset.act === "course") f.course = b.dataset.v;
  persist(); render();
});

// ------------------------------------------------------------ cards
function card(r) {
  const n = state.filters.servings;
  const c = recipeCost(r, n, state.feed);
  const p = state.prefs[r.id] || {};
  const added = inShortlist(r.id);
  const tags = [
    `<span class="tag kind">${esc(tagName(state.feed.tags, "cuisines", r.cuisine))}</span>`,
    ...(r.courses || []).map((c) => `<span class="tag kind">${esc(tagName(state.feed.tags, "courses", c))}</span>`),
    r.savingsPct >= 5 ? `<span class="tag deal">比平时省 ${r.savingsPct}%</span>` : "",
    r.mainRealDealCount ? `<span class="tag deal">主料特价 ×${r.mainRealDealCount}</span>` : "",
    r.halal ? `<span class="tag halal">${r.hasMeat ? "无猪肉·肉需认准清真" : "清真友好"}</span>` : "",
    p.fav ? `<span class="tag liked">已收藏</span>` : p.like ? `<span class="tag liked">喜欢</span>` : "",
    p.stars ? `<span class="tag">我的评分 ${"★".repeat(p.stars)}</span>` : "",
  ].join("");
  return `<article class="card">
    <div class="card-head" data-open="${r.id}">
      <div class="emoji">${r.emoji}</div>
      <div style="flex:1">
        <h3>${esc(r.zh)}</h3><div class="en">${esc(r.en)}</div>
        <div class="stats"><span>蛋白质 <b>${r.proteinPerServing}g</b>/份</span><span><b>${r.kcalPerServing}</b> kcal/份</span><span>⏱ ${r.minutes} 分钟</span></div>
      </div>
    </div>
    <div class="price">${added
      ? `<span class="now in">已计入菜单</span><span class="per">占菜单 ${money(marginalCost(state.shortlist, r.id, servingsFor(r.id), state.feed))}</span>`
      : `<span class="now">+${money(marginalCost(state.shortlist, r.id, n, state.feed))}</span><span class="per">加入后菜单总价增加（${n} 人份，已扣除和其他菜共用的食材）</span>`}</div>
    <div class="per" style="font-size:12px;color:var(--muted);margin-top:-4px">单独做这道：整包采购 ${money(c.basket)} · 实际用量 ${money(c.used)}${c.usual > c.used + 0.01 ? `（平时 ${money(c.usual)}）` : ""}</div>
    <div class="tags">${tags}</div>
    <div class="actions">
      <button class="btn ${added ? "added" : "primary"}" data-add="${r.id}">${added ? "✓ 已在备选" : "＋ 加入备选"}</button>
      <button class="btn" data-open="${r.id}">看做法</button>
    </div>
  </article>`;
}

function renderRecipes() {
  const all = state.feed.recipes;
  const hidden = all.filter((r) => state.prefs[r.id]?.like === false).length;
  const list = rankRecipes(filterRecipes(all, state.filters, state.prefs), state.prefs,
    { proteinFirst: state.filters.proteinFirst });
  $("#menubar").innerHTML = menuBar();
  $("#view-recipes").innerHTML = `
    <div class="count">今天为你挑了 ${list.length} 道（共 ${all.length} 道）${hidden ? ` · 已隐藏不喜欢的 ${hidden} 道 <a href="#" data-unhide>恢复</a>` : ""}</div>
    ${list.length ? `<div class="list">${list.map(card).join("")}</div>`
      : `<div class="empty">没有符合条件的食谱。<br>试试放宽「打折要求」，或换一个菜系。</div>`}`;
}

function menuBar() {
  const entries = state.shortlist.filter((e) => recipeById(e.recipeId));
  if (!entries.length) {
    return `<div class="menubar empty-bar">还没选菜。点「加入备选」后，这里显示<b>整个菜单</b>的总价。</div>`;
  }
  const l = shoppingList(entries, state.feed);
  const servings = entries.reduce((s, e) => s + e.servings, 0);
  return `<button class="menubar" data-tab="shortlist">
    <span>我的菜单 · ${entries.length} 道菜 · 共 ${servings} 份<br><small>${l.saving > 0.01 ? `比平时省 ${money(l.saving)} · ` : ""}平均每份 ${money(l.total / servings)}</small></span>
    <span class="mtotal">${money(l.total)} <small>看清单 ›</small></span></button>`;
}

function renderFavs() {
  const favs = state.feed.recipes.filter((r) => state.prefs[r.id]?.fav);
  $("#view-favs").innerHTML = favs.length
    ? `<div class="count">收藏的菜会在今日食谱里排得更靠前。</div><div class="list">${favs.map(card).join("")}</div>`
    : `<div class="empty">还没有收藏。<br>做完一道菜后点「喜欢」或「收藏」。</div>`;
}

// ------------------------------------------------------------ shortlist
function renderShortlist() {
  const el = $("#view-shortlist");
  const entries = state.shortlist.filter((e) => recipeById(e.recipeId));
  if (!entries.length) {
    el.innerHTML = `<div class="empty">备选是空的。<br>在食谱里点「加入备选」，这里会自动合并成一张采购清单。</div>`;
    return;
  }
  const list = shoppingList(entries, state.feed);
  const left = list.items.filter((i) => !state.checked[i.productId]).length;
  el.innerHTML = `<div class="list">
    <div class="shop-sum">
      <div class="per" style="color:var(--muted);font-size:13px">整个菜单合计 · ${esc(state.feed.store)}</div>
      <div class="total">${money(list.total)} ${list.saving > 0.01 ? `<span class="tag deal" style="font-size:13px;vertical-align:middle">比平时省 ${money(list.saving)}</span>` : ""}</div>
      <div style="font-size:13px;color:var(--muted)">按整包计价 · 还剩 ${left} 样没拿</div>
      <div class="actions" style="margin-top:6px"><button class="btn primary" data-share>分享给 TA</button><button class="btn" data-clear>清空备选</button></div>
    </div>
    <div class="section-title">菜单</div>
    ${entries.map((e) => { const r = recipeById(e.recipeId); return `<div class="entry">
      <span>${r.emoji} ${esc(r.zh)}</span>
      <span class="mini"><button data-es="${r.id}" data-d="-1">−</button><span style="min-width:44px;text-align:center">${e.servings} 人</span><button data-es="${r.id}" data-d="1">＋</button>
      <button class="btn primary sm" data-cook="${r.id}">开始烹饪</button></span></div>`; }).join("")}
    <div class="section-title">采购清单（真打折的排前面）</div>
    ${list.items.map((i) => { const p = i.product; const done = !!state.checked[i.productId]; return `
      <label class="shop-item ${done ? "done" : ""}">
        <input type="checkbox" data-check="${i.productId}" ${done ? "checked" : ""}/>
        <div><div class="iname">${esc(p.zh)} ×${i.packs} <span class="meta">（需 ${i.grams}g）</span></div>
          <div class="meta">${esc(p.brand || "")} ${esc(p.name)} ${esc(p.size || "")}</div>
          <div class="meta">${dealText(p)} · 用于 ${i.usedBy.map(esc).join("、")}</div>
          ${p.url ? `<a class="meta" style="color:var(--green)" href="${esc(p.url)}" target="_blank" rel="noopener">在 Coles 查看 ↗</a>` : ""}</div>
        <div style="text-align:right"><b>${money(i.cost)}</b>${i.saving > 0.01 ? `<div class="meta" style="color:var(--red)">省 ${money(i.saving)}</div>` : ""}</div>
      </label>`; }).join("")}
    <p class="note">价格来自每周三更新的 Coles 线上价格，店内实际价格可能略有不同。整包价 = 需要的量向上取整到整包。</p>
  </div>`;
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
    <h2>${r.emoji} ${esc(r.zh)}</h2>
    <div class="stats"><span>蛋白质 <b>${r.proteinPerServing}g</b>/份</span><span><b>${r.kcalPerServing}</b> kcal/份</span><span>⏱ ${r.minutes} 分钟</span><span>${n} 人份 <b>${money(c.used)}</b></span></div>
    <h4>食材（${n} 人份）</h4>
    ${r.ingredients.map((l) => { const p = state.feed.products[l.productId]; return `<div class="ing">
      <div>${esc(p.zh)} ${l.main ? "<span class='tag'>主料</span>" : ""} · ${l.g * n}g<div class="pname">${esc(p.name)} ${esc(p.size || "")}</div>${dealText(p)}</div>
      <div class="right">${money(p.price)}${p.wasPrice ? ` <s class="pname">${money(p.wasPrice)}</s>` : ""}<div class="pname">${money(p.unitPriceKg)}/kg</div>${p.url ? `<a href="${esc(p.url)}" target="_blank" rel="noopener">Coles ↗</a>` : ""}</div></div>`; }).join("")}
    <div class="note">家里常备（不计价）：${r.pantry.map(esc).join("、")}</div>
    ${r.hasMeat && r.halal ? `<div class="note">本菜不含猪肉和酒。肉类请选择带清真认证标志的产品。</div>` : ""}
    <h4>做法</h4><ol class="steps">${r.steps.map((s) => `<li>${esc(s)}</li>`).join("")}</ol>
    <div class="actions" style="margin-top:18px">
      <button class="btn ${added ? "added" : "primary"}" data-add="${r.id}">${added ? "✓ 已在备选" : "＋ 加入备选"}</button>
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
    toast("已移出备选");
  } else {
    state.shortlist.push({ recipeId: id, servings: state.filters.servings });
    toast(`已加入备选（${state.filters.servings} 人份）`);
  }
  persist(); render();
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
    <h2>分享菜单</h2><p class="sub">把这个链接发给 TA，TA 用超市助手打开后可以把菜单加入自己的备选。</p>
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
      <button class="btn primary" data-import>加入我的备选</button><button class="btn" data-close>先不用</button>
    </div></div>`);
  checkIncomingShare.pending = incoming;
}

document.addEventListener("click", (e) => {
  const t = e.target.closest("[data-open],[data-add],[data-cook],[data-step],[data-done],[data-star],[data-like],[data-fav],[data-close],[data-share],[data-clear],[data-es],[data-unhide],[data-tab],[data-import]");
  if (!t) { if (e.target.id === "sheet") closeSheet(); return; }
  const d = t.dataset;
  if (d.tab) { state.tab = d.tab; render(); window.scrollTo(0, 0); }
  else if (d.open) openDetail(d.open);
  else if (d.add) { toggleShortlist(d.add); if (!$("#sheet").hidden) openDetail(d.add); }
  else if (d.cook) startCooking(d.cook, 0);
  else if (d.step) startCooking(d.step, Number(d.i));
  else if (d.done) {
    const r = completeCooking(state.shortlist, state.checked, d.done, state.feed);
    const wasListed = r.shortlist.length < state.shortlist.length;
    state.shortlist = r.shortlist; state.checked = r.checked; persist();
    openRating.counted = null; openRating(d.done);
    if (wasListed) toast("这道菜已完成，已从备选移除");
  } else if (d.import !== undefined) {
    const r = mergeShortlist(state.shortlist, checkIncomingShare.pending || [], state.feed);
    state.shortlist = r.shortlist; persist(); closeSheet();
    state.tab = "shortlist"; render();
    toast(r.added ? `已加入 ${r.added} 道菜` : "这些菜已经在你的备选里");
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
  for (const v of ["recipes", "shortlist", "favs"]) $(`#view-${v}`).hidden = state.tab !== v;
  document.querySelectorAll(".tabs button").forEach((b) => b.classList.toggle("active", b.dataset.tab === state.tab));
  $("#filters").hidden = state.tab !== "recipes";
  $("#menubar").hidden = state.tab === "shortlist";
  const badge = $("#shortlist-badge");
  badge.hidden = !state.shortlist.length; badge.textContent = state.shortlist.length;
  if (state.tab === "recipes") renderRecipes();
  if (state.tab === "shortlist") renderShortlist();
  if (state.tab === "favs") { renderFavs(); $("#menubar").innerHTML = menuBar(); }
}

async function init() {
  state.feed = window.__FEED__ || (await (await fetch("data/today.json", { cache: "no-cache" })).json());
  const d = new Date(state.feed.generatedAt);
  $("#store-line").innerHTML = `${esc(state.feed.store)} · ${d.toLocaleDateString("zh-CN", { month: "long", day: "numeric" })} 更新${state.feed.isSample ? '<span class="sample">示例价格</span>' : ""}`;
  // Drop shortlist entries whose recipe is not in today's feed.
  state.shortlist = state.shortlist.filter((e) => recipeById(e.recipeId));
  persist(); render();
  checkIncomingShare();
  window.addEventListener("hashchange", checkIncomingShare);
}

init().catch((err) => { $("#view-recipes").innerHTML = `<div class="empty">加载失败：${esc(err.message)}</div>`; });
