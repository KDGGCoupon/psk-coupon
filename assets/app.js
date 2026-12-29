"use strict";
const $ = (s) => document.querySelector(s);

const PROMOS = [
  { text: "透過 ShopBack 在必勝客購物享現金回饋，用我的連結註冊再拿 NT$50 獎勵（推薦連結）",
    url: "https://app.shopback.com/LSrhtH7f88b" },
  { text: "新朋友限定大禮包！註冊 PK 雙饗卡 APP 輸入推薦碼 0XW2PD，領肯德基＋必勝客優惠券結帳現折（推薦連結）",
    url: "https://pkcardtw.app.link?%24identity_id=1608322900493404806&Channel=member&Feature=invite&Campaign=app_invite_experiment&Type=0&Duration=0&source=android&data=eyIkY2Fub25pY2FsX2lkZW50aWZpZXIiOiJpbnZpdGVcLzBYVzJQRCIsIiRwdWJsaWNseV9pbmRleGFibGUiOiJ0cnVlIiwicmVmZXJyYWxVc2VyTmFtZSI6IiIsInJlZmVycmFsQ29kZSI6IjBYVzJQRCIsImludml0ZSI6InRydWUifQ%3D%3D&openExternalBrowser=1" },
];

// 篩選分類（使用者定案 2026-12-25）：1怎麼吃 2比薩種類 3小菜種類 4送飲料 5優惠型態 6價格 7排除
// 邏輯：同組（子組）內多選是「或」，跨組是「且」；排除組是「都不要」；送飲料/價格為單選。
// 關鍵字比對名稱+餐點內容；口味/小菜出現在可選清單中也算有（必勝客多為多選一）。
const DRINK_RE = /可樂|七喜|汽水|飲料|紅茶|綠茶|雪碧|百事/;
const GROUPS = [
  { id: "howChannel", title: "1. 怎麼吃", sub: "通路", options: [
    ["外帶", (c) => c.channels.includes("pickup")],
    ["外送", (c) => c.channels.includes("delivery")],
    ["APP專屬", (c) => c.channels.includes("app") || c.restrictions.includes("APP專屬")],
  ]},
  { id: "howLimit", sub: "時段・上架", options: [
    ["平日限定", (c) => c.restrictions.includes("平日限定")],
    ["晚間限定", (c) => c.restrictions.includes("晚間限定")],
    ["假日可用", (c) => !c.restrictions.includes("平日限定")],
    ["官網上架", (c) => c.listed],
  ]},
  { id: "pizzaSize", title: "2. 比薩種類", sub: "尺寸", options: [
    ["大比薩 13吋", /大比薩|13吋/], ["中比薩 9吋", /小比薩|9吋/], ["個人比薩 6吋", /個人比薩|6吋/],
  ]},
  { id: "pizzaCrust", sub: "餅皮", options: [
    ["芝心餅皮", /芝心(?!腸)/], ["鬆厚", /鬆厚/], ["薄脆", /薄脆/], ["火山", /火山/],
  ]},
  { id: "pizzaFlavor", sub: "口味", options: [
    ["海鮮", /海鮮|章魚燒|明太子|鱈魚|蝦/], ["夏威夷", /夏威夷/], ["總匯", /總匯/],
    ["日式照燒雞", /照燒雞/], ["牛肉", /牛/], ["豬肉", /豬/],
    ["蔬食/奶素", /彩蔬|奶素|鮮菇/], ["泡菜", /泡菜/], ["辣味", /辣|墨西哥/],
  ]},
  { id: "sides", title: "3. 小菜種類", options: [
    ["烤雞/腿排", /烤雞|紙包雞|腿排|雞翅/], ["雞球/雞柳", /雞球|雞柳|雞塊|雞軟骨/],
    ["QQ球", /QQ球/], ["薯類", /薯金幣|薯條|薯塊/], ["義大利麵", /義大利麵|筆管麵/],
    ["燉飯", /燉飯/], ["鱈魚塊", /鱈魚/], ["德國芝心腸", /芝心腸/],
    ["濃湯", /濃湯/], ["甜點", /巧克力|布朗尼|蛋糕|甜點/],
  ]},
  { id: "drink", title: "4. 有沒有送飲料", single: true, options: [
    ["送飲料", (c) => DRINK_RE.test(hay(c))],
    ["不送飲料", (c) => !DRINK_RE.test(hay(c))],
  ]},
  { id: "deal", title: "5. 優惠型態", options: [
    ["買一送一/買送", /買一送一|買大送大|買1送1|買[^，。]{0,12}送/],
    ["半價/折扣", /半價|\d+\s*折/],
    ["套餐組", /套餐|超值組|組合餐|分享餐|雙人|三人|四人/],
  ]},
  { id: "price", title: "6. 價格", single: true, options: [
    ["$200 以下", (c) => c.price != null && c.price <= 200],
    ["$201–400", (c) => c.price != null && c.price >= 201 && c.price <= 400],
    ["$401–600", (c) => c.price != null && c.price >= 401 && c.price <= 600],
    ["$600 以上", (c) => c.price != null && c.price > 600],
  ]},
  { id: "exclude", title: "7. 不想要的（排除）", exclude: true, options: [
    ["不要海鮮", /海鮮|章魚燒|明太子|鱈魚|蝦/], ["不要辣", /辣|墨西哥/],
    ["不要芝心", /芝心(?!腸)/], ["不要烤雞", /烤雞|紙包雞|腿排/],
    ["不要QQ球", /QQ球/], ["不要薯類", /薯金幣|薯條|薯塊/],
    ["不要飲料", DRINK_RE], ["不要甜點", /巧克力|布朗尼|蛋糕|甜點/],
  ]},
];
const SORTS = [["金額低→高", "price"], ["金額高→低", "priceDesc"], ["代碼排序", "code"]];
const PAGE = 60;

const state = { q: "", sel: {}, sort: "price", dedupe: true, shown: PAGE };
for (const g of GROUPS) state.sel[g.id] = new Set();
let ALL = [];

const hay = (c) => c.name + " " + c.items;
const matchOpt = (opt, c) => opt[1] instanceof RegExp ? opt[1].test(hay(c)) : opt[1](c);
// 站長規則（2026-12-28）：平日若有 199 元披薩，置頂放大。
const TAIPEI_WEEKDAY = new Intl.DateTimeFormat("en-US", {
  timeZone: "Asia/Taipei", weekday: "short",
}).format(new Date());
const IS_WEEKDAY = !["Sat", "Sun"].includes(TAIPEI_WEEKDAY);
const isFeatured = (c) => IS_WEEKDAY && c.price === 199 &&
  c.restrictions.includes("平日限定") && /比薩|披薩/.test(hay(c));

function dedupeKey(c) {
  return c.items.replace(/[\s　]/g, "") + "|" + c.price + "|" + c.channels.join(",");
}
function deduped(list) {
  const seen = new Map();
  for (const c of list) {
    const k = dedupeKey(c);
    const prev = seen.get(k);
    if (!prev || (c.listed && !prev.listed)) seen.set(k, c);
  }
  return [...seen.values()];
}

function filtered() {
  let list = ALL;
  if (state.q) {
    const q = state.q.toLowerCase();
    list = list.filter((c) => hay(c).toLowerCase().includes(q) || c.code.includes(q));
  }
  for (const g of GROUPS) {
    const sel = state.sel[g.id];
    if (!sel.size) continue;
    const opts = g.options.filter((o) => sel.has(o[0]));
    list = g.exclude
      ? list.filter((c) => !opts.some((o) => matchOpt(o, c)))
      : list.filter((c) => opts.some((o) => matchOpt(o, c)));
  }
  const before = list.length;
  if (state.dedupe) list = deduped(list);
  const by = {
    price: (a, b) => (a.price ?? 1e9) - (b.price ?? 1e9),
    priceDesc: (a, b) => (b.price ?? -1) - (a.price ?? -1),
    code: (a, b) => a.code < b.code ? -1 : 1,
  }[state.sort];
  return {
    list: [...list].sort((a, b) =>
      Number(isFeatured(b)) - Number(isFeatured(a)) || by(a, b)),
    before,
  };
}

function chip(label, active, onClick, count, cls) {
  const b = document.createElement("button");
  b.className = "chip" + (active ? " active" : "") + (cls ? " " + cls : "");
  b.innerHTML = label + (count != null ? `<small>${count}</small>` : "");
  b.onclick = () => { onClick(); state.shown = PAGE; render(); };
  return b;
}

function renderChips() {
  const box = $("#filters"); box.innerHTML = "";
  for (const g of GROUPS) {
    const sec = document.createElement("section");
    sec.className = "filter-group";
    if (g.title) {
      const h = document.createElement("h2"); h.textContent = g.title; sec.append(h);
    }
    if (g.sub) {
      const p = document.createElement("p"); p.className = "filter-sub"; p.textContent = g.sub; sec.append(p);
    }
    const chips = document.createElement("div"); chips.className = "chips";
    for (const opt of g.options) {
      const n = ALL.filter((c) => matchOpt(opt, c)).length;
      if (!n) continue; // 無資料品項自動隱藏
      chips.append(chip(opt[0], state.sel[g.id].has(opt[0]), () => {
        const sel = state.sel[g.id];
        if (sel.has(opt[0])) sel.delete(opt[0]);
        else { if (g.single) sel.clear(); sel.add(opt[0]); }
      }, n, g.exclude ? "exclude" : ""));
    }
    if (chips.children.length) { sec.append(chips); box.append(sec); }
  }
  const sc = $("#sortChips"); sc.innerHTML = "";
  for (const [label, val] of SORTS)
    sc.append(chip(label, state.sort === val, () => state.sort = val));
}

async function copyText(t) {
  try { await navigator.clipboard.writeText(t); return true; }
  catch { return false; }
}

function card(c) {
  const el = document.createElement("article");
  el.className = "card" + (isFeatured(c) ? " featured" : "");
  const tags = [];
  if (c.listed) tags.push("官網上架");
  if (c.channels.includes("pickup") && c.channels.includes("delivery")) tags.push("外帶・外送");
  else if (c.channels.includes("pickup")) tags.push("外帶");
  else if (c.channels.includes("delivery")) tags.push("外送");
  for (const r of c.restrictions) tags.push(r);
  el.innerHTML = `
    ${isFeatured(c) ? `<div class="featured-badge">🔥 平日 $199 大比薩</div>` : ""}
    <div class="card-top"><div class="card-name"></div>
      ${c.priceNote ? `<div class="discount"></div>` : ""}</div>
    <p class="items"></p>
    <div class="tags">${tags.map((t) => `<span class="tag">${t}</span>`).join("")}</div>
    <div class="price-row">
      ${c.price != null ? `<span class="price">$${c.price}${c.priceNote === "起" ? " 起" : ""}</span>` : ""}
    </div>
    <div class="code-row"><div class="code">${c.code}</div>
      <button class="copy-btn">複製代碼</button></div>
    <button class="order-btn">前往點餐 ↗<small>同時複製代碼，到官網貼上即可</small></button>`;
  el.querySelector(".card-name").textContent = c.name || c.code;
  el.querySelector(".items").textContent = c.items;
  if (c.priceNote) el.querySelector(".discount").textContent = c.priceNote;
  const copyBtn = el.querySelector(".copy-btn");
  copyBtn.onclick = async () => {
    if (await copyText(c.code)) {
      copyBtn.textContent = "已複製 ✓"; copyBtn.classList.add("done");
      setTimeout(() => { copyBtn.textContent = "複製代碼"; copyBtn.classList.remove("done"); }, 2000);
    }
  };
  const orderBtn = el.querySelector(".order-btn");
  orderBtn.onclick = async () => {
    const ok = await copyText(c.code);
    if (ok) {
      orderBtn.innerHTML = "代碼已複製，貼上即可 ✓<small>已複製 " + c.code + "，在官網優惠券頁貼上輸入</small>";
      orderBtn.classList.add("done");
    }
    window.open("https://www.pizzahut.com.tw/promotions/?mode=cpSch&type=plu", "_blank", "noopener");
  };
  return el;
}

function render() {
  renderChips();
  const { list, before } = filtered();
  $("#dedupeInfo").textContent = state.dedupe && before !== list.length
    ? `（${before} → ${list.length} 張）` : "";
  $("#resultCount").textContent = `共找到 ${list.length} 張優惠券`;
  const activeCount = (state.q ? 1 : 0) +
    Object.values(state.sel).reduce((a, set) => a + set.size, 0);
  const clear = $("#clearAll");
  clear.hidden = !activeCount;
  clear.textContent = "清除全部" + (activeCount ? `（${activeCount}）` : "");
  const box = $("#cards"); box.innerHTML = "";
  for (const c of list.slice(0, state.shown)) box.append(card(c));
  $("#loadMore").hidden = list.length <= state.shown;
  $("#emptyMsg").hidden = list.length > 0;
}

function initBanner() {
  if (localStorage.getItem("promoBannerClosed")) return;
  const banner = $("#promoBanner"), link = $("#bannerLink"), dots = $("#bannerDots");
  banner.hidden = false;
  let idx = 0, timer;
  PROMOS.forEach((_, i) => {
    const d = document.createElement("button");
    d.setAttribute("aria-label", "顯示第 " + (i + 1) + " 則推薦");
    d.onclick = () => { show(i); restart(); };
    dots.append(d);
  });
  function show(i) {
    idx = i;
    link.textContent = PROMOS[i].text;
    link.href = PROMOS[i].url;
    [...dots.children].forEach((d, j) => d.classList.toggle("active", j === i));
  }
  function restart() {
    clearInterval(timer);
    if (!matchMedia("(prefers-reduced-motion: reduce)").matches)
      timer = setInterval(() => show((idx + 1) % PROMOS.length), 6000);
  }
  banner.addEventListener("mouseenter", () => clearInterval(timer));
  banner.addEventListener("mouseleave", restart);
  $("#bannerClose").onclick = () => {
    banner.hidden = true;
    localStorage.setItem("promoBannerClosed", "1");
  };
  show(0); restart();
}

async function init() {
  initBanner();
  $("#searchInput").addEventListener("input", (e) => {
    state.q = e.target.value.trim(); state.shown = PAGE; render();
  });
  $("#dedupeToggle").addEventListener("change", (e) => {
    state.dedupe = e.target.checked; state.shown = PAGE; render();
  });
  $("#clearAll").onclick = () => {
    Object.assign(state, { q: "", shown: PAGE });
    for (const set of Object.values(state.sel)) set.clear();
    $("#searchInput").value = "";
    render();
  };
  $("#loadMore").onclick = () => { state.shown += PAGE; render(); };
  try {
    const res = await fetch("data/coupons.json");
    const data = await res.json();
    ALL = data.coupons || [];
    const d = new Date(data.updatedAt);
    $("#metaInfo").textContent =
      `目前共有 ${ALL.length} 張優惠券・更新於 ${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`;
  } catch {
    $("#metaInfo").textContent = "資料載入失敗，請重新整理";
  }
  render();
}
init();
