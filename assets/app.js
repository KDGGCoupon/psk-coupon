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
    ["外送", (c) => c.channels.includes("delivery") && !channelUncertain(c)],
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

const DAYS = [["全部", null], ["平日可用", "weekday"], ["假日可用", "holiday"]];
const state = { q: "", sel: {}, day: null, sort: "price", dedupe: true, shown: PAGE, quick: null };
const openGroups = new Set(["1. 怎麼吃", "2. 比薩種類"]); // 前兩區預設展開，其餘收合；重新渲染不跳回關閉
for (const g of GROUPS) state.sel[g.id] = new Set();
let ALL = [];

// 官網券內文仍有舊外送門檻；現行規則為實付滿 $3,000 免外送費，未滿收 $49。
const fixDeliveryText = (t) => (t || "").replace(
  /購買商品實際付款金額滿\$399，外送服務一律免費；購買商品實際付款金額未滿\$399，酌收官網定價外送服務費用/g,
  "購買商品實際付款金額滿$3,000，外送服務一律免費；購買商品實際付款金額未滿$3,000，酌收$49外送服務費用"
);
const hay = (c) => c.name + " " + c.items;
// 內文開頭只寫「外帶」卻標可外送：通路待確認，不進外送篩選
const channelUncertain = (c) => /^外帶(?![/／・、或及和])/.test((c.items || "").trim()) && c.channels.includes("delivery");
const matchOpt = (opt, c) => opt[1] instanceof RegExp ? opt[1].test(hay(c)) : opt[1](c);
// 站長規則（2026-12-28）：平日若有 199 元披薩，置頂放大。
const TAIPEI_WEEKDAY = new Intl.DateTimeFormat("en-US", {
  timeZone: "Asia/Taipei", weekday: "short",
}).format(new Date());
const IS_WEEKDAY = !["Sat", "Sun"].includes(TAIPEI_WEEKDAY);
const isFeatured = (c) => IS_WEEKDAY && c.price === 199 &&
  c.restrictions.includes("平日限定") && /比薩|披薩/.test(hay(c));

// 快速組合（2026-12-30）：大披=大比薩13吋、小披=中比薩9吋/芝心小10吋、個人=6吋；
// 剛好模式，沒寫到的尺寸不限。折扣王=售價/官網標註價值<=0.30。
const CN={'一':1,'二':2,'兩':2,'三':3,'四':4};
function cleanText(t){
  t=t.split(/\(因比|（因比|\*外送服務|外送服務為限區|實際供應以門市|必勝客保有|！第一個|!第一個/)[0];
  return t.replace(/[\(（][^\)）]*[\)）]/g,'');
}
const EVENT_RE=/(?:(\d+|一|二|兩|三|四)\s*個\s*)?(?:(13|10|9|6)\s*吋[^，。+=/：:]{0,22}?比薩|(個人[^，。+=/：:]{0,10}?比薩)|(?:鬆厚|芝心|薄脆)?([大小])(?:鬆厚|芝心|薄脆)?比薩)(?:\s*(\d+|一|二|兩|三|四)\s*個)?/g;
function countText(t){
  const c={big:0,small:0,personal:0};let m;EVENT_RE.lastIndex=0;
  while((m=EVENT_RE.exec(t))){
    const size=m[2]?({'13':'big','9':'small','10':'small','6':'personal'})[m[2]]
      :m[3]?'personal':(m[4]==='大'?'big':'small');
    const q=m[1]||m[5];
    c[size]+=q?(isNaN(+q)?CN[q]:+q):1;
  }
  return c;
}
const ZONE_RE=/(?:[A-D]區|紅區|白區|藍區|黃區|綠區)/g;
function parsePizza(c){
  let t=cleanText(c.items||'');
  const extra={big:0,small:0,personal:0};
  const m=t.match(/享\s*(個人[^，。+=]{0,10}?比薩|大比薩|小比薩)\s*第2件/);
  if(m){extra[m[1].startsWith('個人')?'personal':m[1].startsWith('大')?'big':'small']++;
    t=t.slice(0,m.index)+t.slice(m.index+m[0].length);}
  if(/買大送小/.test(t))return{big:1,small:1,personal:0};
  if(/買大比薩送大比薩/.test(t))return{big:2,small:0,personal:0};
  let idx=-1,zm;ZONE_RE.lastIndex=0;
  while((zm=ZONE_RE.exec(t))){
    const rest=t.slice(zm.index+zm[0].length,zm.index+zm[0].length+45);
    if(/^\s*\+/.test(rest))continue;
    EVENT_RE.lastIndex=0;
    if(rest.startsWith(':')||rest.startsWith('：')||EVENT_RE.test(rest)){idx=zm.index;break;}
  }
  let total;
  if(idx>0){
    const hc=countText(t.slice(0,idx)),zc=countText(t.slice(idx));
    const hs=hc.big+hc.small+hc.personal,zs=zc.big+zc.small+zc.personal;
    if(hs>0&&hs===zs)total=hc;
    else if(hs===0)total=zc;
    else if(zs===0)total=hc;
    else total={big:hc.big+zc.big,small:hc.small+zc.small,personal:hc.personal+zc.personal};
  }else total=countText(t);
  return{big:total.big+extra.big,small:total.small+extra.small,personal:total.personal+extra.personal};
}
function officialValue(c){
  const ms=[...(c.items||'').matchAll(/(?:最高價值|最高市值|原價|市價)\s*(?:NT\$|\$)?\s*([\d,]+)/g)]
    .map(m=>Number(m[1].replace(/,/g,''))).filter(v=>v>0);
  return ms.length?Math.max(...ms):null;
}
// 我的口袋名單：收藏存手機 localStorage，上限20
const POCKET_KEY="psk_pocket";
function pocketList(){try{const a=JSON.parse(localStorage.getItem(POCKET_KEY)||"[]");return Array.isArray(a)?a.slice(0,20):[];}catch{return[];}}
function pocketSave(a){try{localStorage.setItem(POCKET_KEY,JSON.stringify(a.slice(0,20)));}catch{}}
function pocketHas(code){return pocketList().includes(code);}
function pocketToggle(code){let a=pocketList();if(a.includes(code))a=a.filter(x=>x!==code);else{a.unshift(code);a=a.slice(0,20);}pocketSave(a);return a;}
const QUICK = [
  { id: "pocket", label: "⭐ 我的口袋名單", name: "我的口袋名單", pocket: true },
  { id: "cpKing", label: "👑 CP之王", name: "CP之王", cp: true },
  { id: "big1", label: "🍕 1大披", name: "1大披", cond: { big: 1 } },
  { id: "big1small1", label: "🍕 1大披1小披", name: "1大披1小披", cond: { big: 1, small: 1 } },
  { id: "big2", label: "🍕 2大披", name: "2大披", cond: { big: 2 } },
  { id: "small2", label: "🍕 2小披", name: "2小披", cond: { small: 2 } },
  { id: "big3", label: "🍕 3大披", name: "3大披", cond: { big: 3 } },
  { id: "personal1", label: "🍕 1個人", name: "1個人", cond: { personal: 1 } },
  { id: "personal2", label: "🍕 2個人", name: "2個人", cond: { personal: 2 } },
];
function ensureParsed(c) {
  if (!c.pz) {
    c.pz = parsePizza(c);
    c.officialValue = officialValue(c);
    c.discountRatio = (c.officialValue && c.price != null)
      ? c.price / c.officialValue : null;
  }
  return c;
}
const CP_CURATED=["94199","16423","16696","16187","16395","16596","16349","16611","16193"]; // 94199 平日 $199 大比薩，CP之王第一名，僅平日使用
function matchQuick(c, q) {
  ensureParsed(c);
  if (q.pocket) return pocketHas(c.code);
  return q.cp
    ? CP_CURATED.includes(c.code)
    : Object.entries(q.cond).every(([k, v]) => c.pz[k] === v);
}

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
  if (state.day === "holiday") list = list.filter((c) => !c.restrictions.includes("平日限定"));
  if (state.day === "weekday") list = list.filter((c) => !c.restrictions.includes("假日限定"));
  const quickDef = QUICK.find((q) => q.id === state.quick);
  if (quickDef) list = list.filter((c) => matchQuick(c, quickDef));
  const before = list.length;
  if (state.dedupe) list = deduped(list);
  const by = {
    price: (a, b) => (a.price ?? 1e9) - (b.price ?? 1e9),
    priceDesc: (a, b) => (b.price ?? -1) - (a.price ?? -1),
    code: (a, b) => a.code < b.code ? -1 : 1,
  }[state.sort];
  // 折扣王強制依折數低到高；取消後回到使用者原本排序（平日199置頂優先）
  const sorted = quickDef && quickDef.pocket ? [...list].sort((a,b)=>pocketList().indexOf(a.code)-pocketList().indexOf(b.code))
    : quickDef && quickDef.cp
    ? [...list].sort((a, b) => CP_CURATED.indexOf(a.code) - CP_CURATED.indexOf(b.code))
    : [...list].sort((a, b) =>
        Number(isFeatured(b)) - Number(isFeatured(a)) || by(a, b));
  return { list: sorted, before };
}

function chip(label, active, onClick, count, cls) {
  const b = document.createElement("button");
  b.className = "chip" + (active ? " active" : "") + (cls ? " " + cls : "");
  b.innerHTML = label + (count != null ? `<small>${count}</small>` : "");
  b.onclick = () => { onClick(); state.shown = PAGE; render(); };
  return b;
}

function renderQuick() {
  const box = $("#quickBtns"); if (!box) return;
  box.innerHTML = "";
  // ⭐ 我的口袋名單：搜尋框上方自己一排（最上面）
  let pocketRow = $("#pocketRow");
  if (!pocketRow) {
    pocketRow = document.createElement("div");
    pocketRow.id = "pocketRow"; pocketRow.className = "pocket-row";
    const sb = document.querySelector(".searchbar");
    if (sb && sb.parentNode) sb.parentNode.insertBefore(pocketRow, sb);
    else { const sec = box.closest("section") || box; sec.parentNode.insertBefore(pocketRow, sec); }
  }
  pocketRow.innerHTML = "";
  for (const q of QUICK) {
    const n = deduped(ALL.filter((c) => matchQuick(c, q))).length;
    const b = document.createElement("button");
    b.type = "button";
    b.className = "qbtn" + (q.pocket ? " pocket-qbtn" : "") + (state.quick === q.id ? " active" : "");
    b.innerHTML = q.label + `<small>${n} 張</small>`;
    b.onclick = () => {
      state.quick = state.quick === q.id ? null : q.id;
      state.shown = PAGE;
      if (typeof gtag === "function")
        gtag("event", "quick_combo_click", { combo: q.name, site: location.hostname });
      render();
    };
    (q.pocket ? pocketRow : box).append(b);
  }
}

function renderChips() {
  renderQuick();
  const box = $("#filters"); box.innerHTML = "";
  // 依 title 分組收合：1怎麼吃（含平日/假日）→2比薩→3小菜→4飲料→5型態→6價格→7排除
  let cur = null, curBody = null, curBadge = null, curIds = [];
  const flushBadge = () => {
    if (!curBadge) return;
    let n = curIds.reduce((a, id) => a + state.sel[id].size, 0);
    if (curIds.includes("howChannel") && state.day) n += 1;
    curBadge.hidden = !n; curBadge.textContent = n ? `已選 ${n}` : "";
  };
  for (const g of GROUPS) {
    if (g.title) {
      flushBadge();
      cur = document.createElement("details");
      cur.className = "filter-group collapsible";
      cur.open = openGroups.has(g.title);
      cur.addEventListener("toggle", () => cur.open ? openGroups.add(g.title) : openGroups.delete(g.title));
      const sum = document.createElement("summary");
      sum.textContent = g.title;
      curBadge = document.createElement("span"); curBadge.className = "sel-badge"; curBadge.hidden = true;
      sum.append(curBadge); cur.append(sum);
      curBody = document.createElement("div"); cur.append(curBody);
      curIds = [];
      box.append(cur);
      if (g.id === "howChannel") {
        const p = document.createElement("p"); p.className = "filter-sub"; p.textContent = "平日・假日"; curBody.append(p);
        const dc = document.createElement("div"); dc.className = "chips";
        for (const [label, val] of DAYS) {
          const n = val === "holiday" ? ALL.filter((c) => !c.restrictions.includes("平日限定")).length
            : val === "weekday" ? ALL.length : null;
          dc.append(chip(label, state.day === val, () => state.day = val, n));
        }
        curBody.append(dc);
        const dn = document.createElement("p"); dn.className = "delivery-note";
        dn.textContent = "🛵 必勝客外送：實付滿 $3,000 免外送費，未滿收 $49（以官網結帳為準）。標「通路待確認」的券內文寫外帶、能否外送未確認，不會出現在外送篩選。";
        curBody.append(dn);
      }
    }
    curIds.push(g.id);
    if (g.sub) {
      const p = document.createElement("p"); p.className = "filter-sub"; p.textContent = g.sub; curBody.append(p);
    }
    const chips = document.createElement("div"); chips.className = "chips";
    for (const opt of g.options) {
      const n = ALL.filter((c) => matchOpt(opt, c)).length;
      if (!n) continue;
      chips.append(chip(opt[0], state.sel[g.id].has(opt[0]), () => {
        const sel = state.sel[g.id];
        if (sel.has(opt[0])) sel.delete(opt[0]);
        else { if (g.single) sel.clear(); sel.add(opt[0]); }
      }, n, g.exclude ? "exclude" : ""));
    }
    if (chips.children.length) curBody.append(chips);
  }
  flushBadge();
  const sc = $("#sortChips"); sc.innerHTML = "";
  for (const [label, val] of SORTS)
    sc.append(chip(label, state.sort === val, () => state.sort = val));
  const sb = $("#sortBadge");
  if (sb) { const n = state.sort !== "price" ? 1 : 0; sb.hidden = !n; sb.textContent = n ? "已選 1" : ""; }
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
  if (channelUncertain(c) || !c.channels.length) tags.push("⚠️ 通路待確認");
  else if (c.channels.includes("pickup") && c.channels.includes("delivery")) tags.push("外帶・外送");
  else if (c.channels.includes("pickup")) tags.push("外帶");
  else if (c.channels.includes("delivery")) tags.push("外送");
  for (const r of c.restrictions) tags.push(r);
  const isCpWeekday199 = state.quick === "cpKing" && c.code === "94199";
  el.innerHTML = `
    ${isCpWeekday199 ? `<div class="featured-badge">👑 CP之王・平日使用</div>` : isFeatured(c) ? `<div class="featured-badge">🔥 平日 $199 大比薩</div>` : ""}
    <div class="price-row price-first">
      ${c.price != null ? `<span class="price">$${c.price}${c.priceNote === "起" ? " 起" : ""}</span>` : `<span class="price-varies">價格依所選商品而定</span>`}
      ${c.priceNote && c.priceNote !== "起" ? `<span class="discount"></span>` : ""}
      ${state.quick === "discountKing" && c.discountRatio != null
        ? `<span class="quick-discount">約 ${(c.discountRatio * 10).toFixed(1)} 折起（依官網最高價值 $${c.officialValue.toLocaleString()}）</span>` : ""}
      <button class="pocket-btn" type="button" aria-label="加入我的口袋名單">☆</button>
    </div>
    <div class="dates-row muted">📅 效期未提供（以官網為準）${isCpWeekday199 ? "・⚠️ 平日使用，週末不適用" : ""}</div>
    <div class="card-name"></div>
    <p class="items"></p>
    <div class="tags">${tags.map((t) => `<span class="tag${t.includes("待確認") ? " warn" : ""}">${t}</span>`).join("")}</div>
    <div class="code-row"><div class="code">${c.code}</div></div>
    <button class="order-btn">複製代碼並前往點餐 ↗</button>`;
  el.querySelector(".card-name").textContent = c.name || c.code; el.querySelector(".card-name").title = c.name || c.code;
  el.querySelector(".items").textContent = c.items;
  if (c.priceNote && c.priceNote !== "起") el.querySelector(".discount").textContent = c.priceNote;
  const pocketBtn = el.querySelector(".pocket-btn");
  const syncPocket = () => { const on = pocketHas(c.code); pocketBtn.textContent = on ? "★" : "☆"; pocketBtn.classList.toggle("on", on); pocketBtn.setAttribute("aria-label", on ? "從我的口袋名單移除" : "加入我的口袋名單"); };
  syncPocket();
  pocketBtn.onclick = () => { pocketToggle(c.code); if (state.quick === "pocket") render(); else { syncPocket(); renderQuick(); } };
  const orderBtn = el.querySelector(".order-btn");
  orderBtn.onclick = async () => {
    const ok = await copyText(c.code);
    if (ok) {
      orderBtn.innerHTML = "直接開啟這張券 ✓<small>代碼 " + c.code + " 已複製備用</small>";
      orderBtn.classList.add("done");
    }
    window.open("/go/pizzahut?c=" + encodeURIComponent(c.code), "_blank", "noopener");
  };
  return el;
}

function render() {
  renderChips();
  const { list, before } = filtered();
  $("#dedupeInfo").textContent = state.dedupe && before !== list.length
    ? `（${before} → ${list.length} 張）` : "";
  $("#resultCount").textContent = `共找到 ${list.length} 張優惠券`;
  const activeCount = (state.q ? 1 : 0) + (state.quick ? 1 : 0) + (state.day ? 1 : 0) +
    Object.values(state.sel).reduce((a, set) => a + set.size, 0);
  const clear = $("#clearAll");
  clear.hidden = !activeCount;
  clear.textContent = "清除全部" + (activeCount ? `（${activeCount}）` : "");
  const box = $("#cards"); box.innerHTML = "";
  for (const c of list.slice(0, state.shown)) box.append(card(c));
  $("#loadMore").hidden = !list.length || list.length <= state.shown;
  const emptyEl = $("#emptyMsg");
  emptyEl.hidden = list.length > 0;
  if (!list.length) emptyEl.textContent = state.quick === "pocket" ? "口袋名單還是空的，點券卡右上角的 ☆ 就能收藏，下次打開直接看。" : "找不到符合的優惠券，試著清除部分篩選。";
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
    Object.assign(state, { q: "", shown: PAGE, quick: null, day: null, sort: "price" });
    for (const set of Object.values(state.sel)) set.clear();
    $("#searchInput").value = "";
    render();
  };
  $("#loadMore").onclick = () => { state.shown += PAGE; render(); };
  try {
    const res = await fetch("data/coupons.json",{cache:"no-cache"});
    const data = await res.json();
    const EXPIRED_CODES = new Set(["16430","16431","16432","16184","16185","16186"]); // LINE購物至2026/12/30，Cue查證已過期下架
    ALL = (data.coupons || []).filter((c) => !EXPIRED_CODES.has(String(c.code)))
      .map((c) => { c.items = fixDeliveryText(c.items); return ensureParsed(c); });
    const d = new Date(data.updatedAt);
    $("#metaInfo").textContent =
      `目前共有 ${ALL.length} 張優惠券・更新於 ${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`;
  } catch {
    $("#metaInfo").textContent = "資料載入失敗，請重新整理";
  }
  render();
}
init();
