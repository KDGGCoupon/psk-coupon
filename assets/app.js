"use strict";
const $ = (s) => document.querySelector(s);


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
    ["NT$200 以下", (c) => c.price != null && c.price <= 200],
    ["NT$201–400", (c) => c.price != null && c.price >= 201 && c.price <= 400],
    ["NT$401–600", (c) => c.price != null && c.price >= 401 && c.price <= 600],
    ["NT$600 以上", (c) => c.price != null && c.price > 600],
  ]},
  { id: "exclude", title: "7. 不想要的（排除）", exclude: true, options: [
    ["不要海鮮", /海鮮|章魚燒|明太子|鱈魚|蝦/], ["不要辣", /辣|墨西哥/],
    ["不要芝心", /芝心(?!腸)/], ["不要烤雞", /烤雞|紙包雞|腿排/],
    ["不要QQ球", /QQ球/], ["不要薯類", /薯金幣|薯條|薯塊/],
    ["不要飲料", DRINK_RE], ["不要甜點", /巧克力|布朗尼|蛋糕|甜點/],
  ]},
];
const SORTS = [["精選推薦", "featured"], ["金額低→高", "price"], ["金額高→低", "priceDesc"], ["代碼排序", "code"]];
const PAGE = 60;

const DAYS = [["全部", null], ["平日可用", "weekday"], ["假日可用", "holiday"]];
const state = { q: "", sel: {}, day: null, sort: "featured", dedupe: true, shown: PAGE, quick: null, todayOnly: false };
const openGroups = new Set(window.innerWidth >= 768 ? ["1. 怎麼吃", "2. 比薩種類"] : []); // 手機預設全收合，桌面展開前兩區
for (const g of GROUPS) state.sel[g.id] = new Set();
let ALL = [];
let dataLoaded = false;
// 分享連結落地：?code=代碼（單券）／?q=關鍵字（搜尋）／?quick=快速組合／?f=篩選條件
let sharedCode = null;
let sharedLanding = null; // { type: "coupon"|"search"|"filter"|"invalid", label?: string }

// 外送費分開呈現：一般規則（實付滿 NT$3,000 免外送費、未滿 NT$49）寫在頁面提醒；
// 券面外送費文字是券別條件，不用一般規則覆蓋改寫券面原文，顯示時先收起該句，
// 避免舊門檻與現行一般規則混在一起誤導，實際外送費以官網結帳頁為準。
// 最高價值/最高市值/現省金額沒有可核對的計算基礎（口味/升級條件）時不作比較宣稱，顯示時收起，
// 也不再衍生省額或省幾%。比蕯餅皮為券面錯字（同券其他處寫比薩），顯示更正為比薩餅皮。
function cleanClaimText(t) {
  return String(t || "")
    .replace(/比蕯餅皮/g, "比薩餅皮")
    .replace(/[（(]\s*(?:最高價值|最高市值)\s*(?:NT\$|\$)?\s*[\d,]+\s*元?\s*[）)]/g, "")
    .replace(/(?:最高價值|最高市值)\s*(?:NT\$|\$)?\s*[\d,]+\s*元?/g, "")
    .replace(/[（(]\s*(?:最多|最高)?(?:再)?(?:現)?省\s*(?:NT\$|\$)\s*[\d,]+\s*元?\s*[）)]/g, "")
    .replace(/(?:最多|最高)?(?:再)?現省\s*(?:NT\$|\$)?\s*[\d,]+\s*元?/g, "")
    .replace(/\*?\s*外送服務為限區服務[，,][^。]*外送服務費用。?/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}
const hay = (c) => c.name + " " + c.items;
// 券名顯示：只去掉標題開頭與代碼框相同的代碼前綴（如 1601085度c → 85度c），
// 名稱中間或本身的數字不動；代碼框另外保留完整代碼。
function displayName(c) {
  const name = String((c && c.name) || "").replace(/\s+/g, " ").trim();
  const code = String((c && c.code) || "");
  if (code && name.startsWith(code)) {
    const rest = name.slice(code.length).replace(/^[\s\-–—:：・]+/, "").trim();
    if (rest) return rest;
  }
  return name || code;
}
// 資料更新日（讀 coupons.json 的 updatedAt，格式 M/D）只是本站資料更新時間，
// 不等於官方效期，也不等於每張券都在架；官方在架核對只看 listed，效期只看 endDate。
let DATA_UPDATED_LABEL = "";
function updatedLabel(updatedAt) {
  const m = String(updatedAt || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${Number(m[2])}/${Number(m[3])}` : "";
}
// 內文開頭只寫「外帶」卻標可外送：通路待確認，不進外送篩選
const channelUncertain = (c) => /^外帶(?![/／・、或及和])/.test((c.items || "").trim()) && c.channels.includes("delivery");
const matchOpt = (opt, c) => opt[1] instanceof RegExp ? opt[1].test(hay(c)) : opt[1](c);
// 規則（2026-12-28）：平日若有 199 元披薩，置頂放大。
// R6（2027-01-01）：週末與國定假日（含補假日）平日限定券不適用，精選排序降到最後、卡片灰標。
// 2027 國定假日清單依行政院人事行政總處 116 年政府行政機關辦公日曆表（含補假日）；
// 平日限定券於假日能否使用以必勝客官網為準，本站先以假日不適用處理，避免假日推到不能用的券。
const TW_HOLIDAYS_2027 = new Set([
  "2027-01-01", // 開國紀念日
  "2027-02-04", "2027-02-05", "2027-02-06", "2027-02-07", "2027-02-08", "2027-02-09", "2027-02-10", // 農曆春節（含補假）
  "2027-02-28", "2027-03-01", // 和平紀念日（3/1 補假）
  "2027-04-04", "2027-04-05", "2027-04-06", // 兒童節、清明節（4/6 補假）
  "2027-04-30", "2027-05-01", // 勞動節（4/30 補假）
  "2027-06-09", // 端午節
  "2027-09-15", // 中秋節
  "2027-09-28", // 教師節
  "2027-10-10", "2027-10-11", // 國慶日（10/11 補假）
  "2027-10-25", // 光復節
  "2027-12-24", "2027-12-25", // 行憲紀念日（12/24 補假）
  "2027-12-31", // 2028 開國紀念日補假
]);
const TAIPEI_TODAY = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Taipei" });
const TAIPEI_WEEKDAY = new Intl.DateTimeFormat("en-US", {
  timeZone: "Asia/Taipei", weekday: "short",
}).format(new Date());
const IS_HOLIDAY_TODAY = ["Sat", "Sun"].includes(TAIPEI_WEEKDAY) || TW_HOLIDAYS_2027.has(TAIPEI_TODAY);
const IS_WEEKDAY = !IS_HOLIDAY_TODAY;
const isWeekdayOnly = (c) => (c.restrictions || []).includes("平日限定");
const holidayUnavailable = (c) => IS_HOLIDAY_TODAY && isWeekdayOnly(c);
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
  }
  return c;
}
const CP_CURATED=["94199","16423","16696","16187","16395","16596","16349","16611","16193"]; // 94199 平日 NT$199 大比薩，CP之王第一名，僅平日使用
function matchQuick(c, q) {
  ensureParsed(c);
  if (q.pocket) return pocketHas(c.code);
  return q.cp
    ? CP_CURATED.includes(c.code)
    : Object.entries(q.cond).every(([k, v]) => c.pz[k] === v);
}

function dedupeKey(c) {
  const norm = (t) => (t || "").replace(/[\s　]/g, "")
    .split("+").map((part) => part.split("或").sort().join("或")).sort().join("+");
  return norm(c.items) + "|" + c.price + "|" + (c.channels || []).join(",");
}
function deduped(list) {
  const groups = new Map();
  for (const c of list) {
    const k = dedupeKey(c);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(c);
  }
  return [...groups.values()].map((g) => {
    const best = g.find((c) => c.listed) || g[0];
    best._altCodes = g.filter((c) => c.code !== best.code).map((c) => c.code);
    return best;
  });
}

function filtered() {
  let list = ALL;
  if (sharedCode) list = list.filter((c) => c.code === sharedCode);
  else if (state.q) {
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
  if (state.todayOnly && IS_HOLIDAY_TODAY) list = list.filter((c) => !isWeekdayOnly(c));
  if (state.day === "weekday") list = list.filter((c) => !c.restrictions.includes("假日限定"));
  const quickDef = QUICK.find((q) => q.id === state.quick);
  if (quickDef) list = list.filter((c) => matchQuick(c, quickDef));
  const before = list.length;
  if (state.dedupe) list = deduped(list);
  const featuredScore = (c) => (isFeatured(c) ? 100 : 0) + (CP_CURATED.includes(c.code) ? 60 : 0)
    + (c.pz && c.pz.personal === 1 ? 30 : 0) + (c.pz && (c.pz.personal === 2 || c.pz.big === 1) ? 22 : 0)
    + (c.pz && c.pz.big > 0 ? 12 : 0);
  const by = {
    featured: (a, b) => featuredScore(b) - featuredScore(a) || (a.price ?? 1e9) - (b.price ?? 1e9),
    price: (a, b) => (a.price ?? 1e9) - (b.price ?? 1e9),
    priceDesc: (a, b) => (b.price ?? -1) - (a.price ?? -1),
    code: (a, b) => a.code < b.code ? -1 : 1,
  }[state.sort];
  // 折扣王強制依折數低到高；取消後回到使用者原本排序（平日199置頂優先）
  // R6：假日預設精選排序平日限定降到最後（置頂前段不得是今天不能用的券）；CP之王假日同樣降序
  const sorted = quickDef && quickDef.pocket ? [...list].sort((a,b)=>pocketList().indexOf(a.code)-pocketList().indexOf(b.code))
    : quickDef && quickDef.cp
    ? [...list].sort((a, b) => Number(holidayUnavailable(a)) - Number(holidayUnavailable(b))
        || CP_CURATED.indexOf(a.code) - CP_CURATED.indexOf(b.code))
    : state.sort === "featured"
    ? [...list].sort((a, b) => Number(holidayUnavailable(a)) - Number(holidayUnavailable(b))
        || Number(isFeatured(b)) - Number(isFeatured(a)) || by(a, b))
    : [...list].sort((a, b) =>
        Number(isFeatured(b)) - Number(isFeatured(a)) || by(a, b));
  return { list: sorted, before };
}

function chip(label, active, onClick, count, cls) {
  const b = document.createElement("button");
  b.className = "chip" + (active ? " active" : "") + (cls ? " " + cls : "");
  b.innerHTML = label + (count != null ? `<small>${count}</small>` : "");
  b.onclick = () => { sharedCode = null; sharedLanding = null; onClick(); state.shown = PAGE; render(); };
  return b;
}

const SITE_KEY = "psk";
function snapshotState() {
  const sel = {}; for (const [k, v] of Object.entries(state.sel)) sel[k] = [...v];
  return { q: state.q, sel, day: state.day, sort: state.sort, quick: state.quick, dedupe: state.dedupe };
}
function applySnapshot(s) {
  if (!s) return;
  state.q = s.q || "";
  for (const g of GROUPS) state.sel[g.id] = new Set((s.sel && s.sel[g.id]) || []);
  state.day = s.day || null; state.sort = s.sort || "featured"; state.quick = s.quick || null;
  state.dedupe = s.dedupe !== false;
  const t = $("#dedupeToggle"); if (t) t.checked = state.dedupe;
}
function hasActiveFilter(s) {
  return Boolean(s.q || s.day || s.quick || Object.values(s.sel || {}).some((a) => a.length));
}
function autoFilterName(s) {
  const parts = [];
  const q = QUICK.find((x) => x.id === s.quick);
  if (q) parts.push(q.name || q.label);
  for (const a of Object.values(s.sel || {})) parts.push(...a);
  if (s.day) parts.push(s.day === "holiday" ? "假日" : "平日");
  if (s.q) parts.push(s.q);
  return (parts.join("・") || "常用篩選").slice(0, 18);
}
// 常用篩選：存條件（上限5組）、自動命名、網址參數分享、記住上次
const SAVED_KEY = SITE_KEY + "_saved_presets_v1";
const LAST_KEY = SITE_KEY + "_last_filters_v1";
function scrollToResults() {
  requestAnimationFrame(() => {
    const el = $("#resultRow");
    if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
  });
}
function savedList() {
  try { const a = JSON.parse(localStorage.getItem(SAVED_KEY) || "[]"); return Array.isArray(a) ? a.slice(0, 5) : []; }
  catch { return []; }
}
function encodeFilter(snap) {
  return btoa(unescape(encodeURIComponent(JSON.stringify(snap)))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function decodeFilter(v) {
  try {
    let b64 = String(v || "").replace(/-/g, "+").replace(/_/g, "/");
    while (b64.length % 4) b64 += "=";
    return JSON.parse(decodeURIComponent(escape(atob(b64))));
  } catch { return null; }
}
// 只接受本站認得的篩選值；口袋名單是個人收藏，不能當分享條件（對方打開會看到自己的）
function sanitizeSnapshot(s) {
  if (!s || typeof s !== "object" || Array.isArray(s)) return null;
  if (s.quick === "pocket") return null;
  const sel = {};
  for (const g of GROUPS) {
    const raw = s.sel && Array.isArray(s.sel[g.id]) ? s.sel[g.id] : [];
    const valid = new Set(g.options.map((o) => o[0]));
    sel[g.id] = [...new Set(raw.filter((v) => typeof v === "string" && valid.has(v)))];
  }
  return {
    q: typeof s.q === "string" ? s.q.trim().slice(0, 100) : "",
    sel,
    day: ["weekday", "holiday"].includes(s.day) ? s.day : null,
    sort: SORTS.some(([, v]) => v === s.sort) ? s.sort : "featured",
    quick: QUICK.some((q) => q.id === s.quick && !q.pocket) ? s.quick : null,
    dedupe: s.dedupe !== false,
  };
}
const SHARE_BASE = "https://psk.kdggcoupon.com/";
const SLUG_WORDS = { "海鮮": "seafood", "夏威夷": "hawaiian", "總匯": "supreme", "買一送一": "bogo",
  "大比薩": "large", "個人": "personal", "外帶": "pickup", "外送": "delivery", "平日": "weekday",
  "假日": "holiday", "芝心": "cheese", "烤雞": "chicken", "飲料": "drink", "半價": "halfprice" };
function slugContent(text) {
  const t = String(text || "").trim();
  for (const [word, slug] of Object.entries(SLUG_WORDS)) if (t.includes(word)) return slug;
  const ascii = t.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
  if (ascii) return ascii.slice(0, 40);
  let h = 0; for (const ch of t) h = ((h * 31) + ch.codePointAt(0)) >>> 0;
  return "x" + h.toString(36);
}
function withShareUtm(url, content) {
  const u = new URL(url, SHARE_BASE);
  u.searchParams.set("utm_source", "share");
  u.searchParams.set("utm_medium", "community");
  u.searchParams.set("utm_campaign", "2027jan_psk_" + content);
  return u.toString();
}
function trackShare(contentType, contentId, content) {
  if (typeof gtag === "function")
    gtag("event", "share_click", { site: location.hostname, content_type: contentType,
      content_id: contentId, campaign: "2027jan_psk_" + content });
}
function showManualCopy(text) {
  document.querySelector(".manual-copy-modal")?.remove();
  const box = document.createElement("div"); box.className = "report-modal manual-copy-modal";
  box.innerHTML = `<div class="report-card manual-copy-card" role="dialog" aria-modal="true" aria-label="手動複製分享內容">
    <h3>複製失敗，請手動複製</h3>
    <p>長按下方文字全選複製（電腦可按 Ctrl／⌘ + C），再貼給朋友。</p>
    <textarea class="manual-copy-text" readonly rows="6"></textarea>
    <button type="button" class="report-close">關閉</button></div>`;
  box.querySelector(".manual-copy-text").value = text;
  document.body.append(box);
  const ta = box.querySelector(".manual-copy-text");
  const closeBox = () => { document.removeEventListener("keydown", onKey); box.remove(); };
  const onKey = (e) => { if (e.key === "Escape") closeBox(); };
  document.addEventListener("keydown", onKey);
  box.querySelector(".report-close").onclick = closeBox;
  box.onclick = (e) => { if (e.target === box) closeBox(); };
  ta.focus(); ta.select();
}
// 複製分享文案；失敗時跳手動複製視窗，不讓使用者拿到空白
async function copyShareText(btn, text, originalLabel) {
  const ok = await copyText(text);
  btn.textContent = ok ? "✅ 已複製，可貼給朋友" : "複製失敗，請手動複製";
  if (!ok) showManualCopy(text);
  setTimeout(() => { btn.textContent = originalLabel; }, 2200);
  return ok;
}
function snapContent(snap) {
  if (snap.quick) return "filter_" + snap.quick.toLowerCase();
  if (snap.q && !snap.day && !Object.values(snap.sel || {}).some((a) => a.length))
    return "search_" + slugContent(snap.q);
  return "filter_" + slugContent(autoFilterName(snap));
}
// 分享網址：純搜尋用 ?q=、純快速組合用 ?quick=（好讀也耐用），混合條件用 ?f=
function filterShareUrl(snap) {
  if (snap && snap.quick === "pocket") return withShareUtm(SHARE_BASE, "pocket");
  const s = sanitizeSnapshot(snap) || snap;
  const u = new URL(SHARE_BASE);
  const hasSel = Object.values(s.sel || {}).some((a) => a.length);
  if (s.q && !s.quick && !s.day && !hasSel) u.searchParams.set("q", s.q);
  else if (s.quick && !s.q && !s.day && !hasSel) u.searchParams.set("quick", s.quick);
  else u.searchParams.set("f", encodeFilter(s));
  return withShareUtm(u.toString(), snapContent(s));
}
function couponShareUrl(c) {
  const u = new URL(SHARE_BASE);
  u.searchParams.set("code", c.code);
  return withShareUtm(u.toString(), "coupon_" + slugContent(c.code));
}
// 三種日期/狀態分開：資料更新日（頁首）／官方在架核對（listed）／官方效期（endDate）。
function listedText(c) {
  return c && c.listed
    ? "官網清單在架" + (DATA_UPDATED_LABEL ? "（" + DATA_UPDATED_LABEL + " 核對）" : "")
    : "官方在架狀態未確認（未見於官網清單）";
}
function validityText(c) {
  const expiry = c && c.endDate ? "官方效期至 " + c.endDate : "官方效期：官方未提供";
  return expiry + "・" + listedText(c) + "（以官網與門市為準）";
}
function isFromPrice(c) {
  if (!c || c.price == null) return false;
  if (c.priceNote === "起") return true;
  const pat = new RegExp("\\$\\s*" + c.price + "\\s*元?\\s*起");
  return pat.test((c.name || "") + " " + (c.items || ""));
}
function priceText(c) {
  if (c.price != null) return "NT$" + c.price + (isFromPrice(c) ? " 起" : "");
  return c.priceNote && c.priceNote !== "起"
    ? "價格未提供（實際金額依口味與結帳而異）" : "價格未提供";
}
function renderSavedFilters(box) {
  if (!hasActiveFilter(snapshotState()) && !savedList().length) return;
  const saveBtn = document.createElement("button");
  saveBtn.type = "button"; saveBtn.className = "qbtn save-filter-btn";
  saveBtn.innerHTML = "💾 存目前篩選<small>常用條件・上限5組</small>";
  saveBtn.onclick = () => {
    const snap = snapshotState();
    if (!hasActiveFilter(snap)) { saveBtn.innerHTML = "先選條件再存<small>例如快速組合或品項</small>"; return; }
    const list = savedList().filter((x) => JSON.stringify(x.filters || x.snap) !== JSON.stringify(snap));
    if (list.length >= 5 && !confirm("常用篩選已滿 5 組，要刪除最舊一組並存這組嗎？")) return;
    list.unshift({ id: "preset_" + Date.now(), name: autoFilterName(snap), filters: snap, createdAt: Date.now() });
    try { localStorage.setItem(SAVED_KEY, JSON.stringify(list.slice(0, 5))); } catch {}
    render();
  };
  box.append(saveBtn);
  for (const item of savedList()) {
    const cell = document.createElement("div"); cell.className = "saved-cell";
    const b = document.createElement("button");
    b.type = "button"; b.className = "qbtn saved-qbtn";
    b.innerHTML = "⭐ " + item.name + "<small>點一下套用常用篩選</small>";
    b.onclick = () => {
      sharedCode = null; sharedLanding = null;
      applySnapshot(item.filters || item.snap);
      const snap = item.filters || item.snap;
      history.replaceState(null, "", location.pathname + "?f=" + encodeFilter(snap));
      state.shown = PAGE; render(); scrollToResults();
    };
    const actions = document.createElement("div"); actions.className = "saved-actions";
    const share = document.createElement("button"); share.type = "button"; share.textContent = "分享";
    share.onclick = async () => {
      const snap = item.filters || item.snap;
      if (snap.quick === "pocket") {
        trackShare("pocket", "pocket", "pocket");
        await copyShareText(share, pocketShareText(), "分享");
        return;
      }
      const url = filterShareUrl(snap);
      const text = filterShareText(snap, url);
      trackShare(snap.q && !snap.quick ? "search" : "filter", snap.quick || "filter", snapContent(snap));
      if (navigator.share) {
        try { await navigator.share({ title: "必勝客優惠｜PSK 必省客", text, url }); return; }
        catch (e) { if (e && e.name === "AbortError") return; }
      }
      await copyShareText(share, text, "分享");
    };
    const del = document.createElement("button"); del.type = "button"; del.textContent = "刪除";
    del.onclick = () => {
      const list = savedList().filter((x) => JSON.stringify(x.filters || x.snap) !== JSON.stringify(item.filters || item.snap));
      try { localStorage.setItem(SAVED_KEY, JSON.stringify(list)); } catch {}
      render();
    };
    const rename = document.createElement("button"); rename.type = "button"; rename.textContent = "改名";
    rename.onclick = () => {
      const name = prompt("常用篩選名稱", item.name);
      if (!name || !name.trim()) return;
      const list = savedList().map((x) => x.id === item.id ? { ...x, name: name.trim().slice(0, 24) } : x);
      try { localStorage.setItem(SAVED_KEY, JSON.stringify(list)); } catch {}
      render();
    };
    actions.style.gridTemplateColumns = "1fr 1fr 1fr";
    actions.append(share, rename, del); cell.append(b, actions); box.append(cell);
  }
  const sec = box.closest("section");
  if (sec && !sec.querySelector(".filter-count-note")) {
    const note = document.createElement("p"); note.className = "filter-count-note";
    note.textContent = "篩選旁數字為全站張數；常用篩選存的是條件，代碼更新後會自動找最新結果。";
    sec.append(note);
  }
}
function restoreInitialFilter() {
  const params = new URLSearchParams(location.search);
  const codeParam = (params.get("code") || "").trim();
  const qParam = (params.get("q") || "").trim().slice(0, 100);
  const quickParam = (params.get("quick") || "").trim();
  const fromUrl = params.get("f");
  // 分享連結一律從乾淨狀態還原，不疊加這支手機上次的篩選，避免券被自己的舊條件擋掉
  if (codeParam) {
    if (/^[A-Za-z0-9-]{1,20}$/.test(codeParam)) {
      sharedCode = codeParam; state.q = codeParam;
      sharedLanding = { type: "coupon", label: codeParam };
    } else sharedLanding = { type: "invalid", label: "這張優惠券" };
  } else if (fromUrl) {
    const snap = sanitizeSnapshot(decodeFilter(fromUrl));
    if (snap) { applySnapshot(snap); sharedLanding = { type: "filter", label: autoFilterName(snap) }; }
    else sharedLanding = { type: "invalid", label: "這組篩選" };
  } else if (quickParam) {
    const q = QUICK.find((x) => x.id === quickParam && !x.pocket);
    if (q) { state.quick = q.id; sharedLanding = { type: "filter", label: q.name }; }
    else sharedLanding = { type: "invalid", label: "這組篩選" };
  } else if (qParam) {
    state.q = qParam;
    sharedLanding = { type: "search", label: qParam };
  } else {
    try {
      const snap = sanitizeSnapshot(JSON.parse(localStorage.getItem(LAST_KEY) || "null"))
        || JSON.parse(localStorage.getItem(LAST_KEY) || "null");
      if (snap) applySnapshot(snap);
    } catch {}
  }
  const input = $("#searchInput"); if (input) input.value = state.q || "";
  const clear = $("#searchClear"); if (clear) clear.hidden = !state.q;
}
function persistLastFilter() {
  // 分享落地不覆寫使用者自己上次的篩選；他動手改條件後才重新記錄
  if (!sharedLanding) {
    try { localStorage.setItem(LAST_KEY, JSON.stringify(snapshotState())); } catch {}
  }
  const clear = $("#searchClear"); if (clear) clear.hidden = !state.q;
}
function clearAllFilters() {
  Object.assign(state, { q: "", shown: PAGE, quick: null, day: null, sort: "featured", todayOnly: false });
  sharedCode = null; sharedLanding = null;
  history.replaceState(null, "", location.pathname);
  for (const set of Object.values(state.sel)) set.clear();
  const input = $("#searchInput"); if (input) input.value = "";
  render();
}
function relaxFilters() {
  sharedCode = null; sharedLanding = null;
  state.quick = null; state.day = null; state.todayOnly = false;
  if (state.excludes) state.excludes.clear();
  if (state.price !== undefined) state.price = null;
  if (state.sel) for (const id of ["exclude", "price", "drink"]) if (state.sel[id]) state.sel[id].clear();
  state.shown = PAGE; render(); scrollToResults();
}
function wireCommonControls() {
  const input = $("#searchInput"), clear = $("#searchClear");
  if (clear && input) clear.onclick = () => {
    sharedCode = null; sharedLanding = null;
    input.value = ""; state.q = ""; state.shown = PAGE; render(); input.focus();
  };
  const jump = document.querySelector(".jump-coupons");
  if (jump) {
    const update = () => {
      const dedupe = document.querySelector(".dedupe-row");
      const result = $("#resultRow");
      const nearDedupe = dedupe && dedupe.getBoundingClientRect().bottom > 0
        && dedupe.getBoundingClientRect().top < window.innerHeight;
      const nearResult = result && result.getBoundingClientRect().top < window.innerHeight * 0.65;
      jump.classList.toggle("hide", Boolean(nearDedupe || nearResult));
    };
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update); update();
  }
  if (window.innerWidth >= 768)
    document.querySelectorAll("details.collapsible").forEach((d, i) => { if (i < 2) d.open = true; });
}

function renderQuick() {
  const box = $("#quickBtns"); if (!box) return;
  box.innerHTML = "";
  renderSavedFilters(box);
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
    b.className = "qbtn" + (q.pocket ? " pocket-qbtn" : "") + (q.id === "big1small1" ? " long" : "") + (state.quick === q.id ? " active" : "");
    b.innerHTML = `<span class="q-label">${q.label}</span><small>${n} 張</small>`;
    b.onclick = () => {
      sharedCode = null; sharedLanding = null;
      state.quick = state.quick === q.id ? null : q.id;
      state.shown = PAGE;
      if (typeof gtag === "function")
        gtag("event", "quick_combo_click", { combo: q.name, site: location.hostname });
      render(); scrollToResults();
    };
    if (q.pocket) pocketRow.classList.toggle("compact", n === 0);
    (q.pocket ? pocketRow : box).append(b);
  }
  // 存篩選後補齊快速組合末列缺格（4 欄）：加寬「存目前篩選」湊滿整列
  const saveBtn = box.querySelector(".save-filter-btn");
  if (saveBtn) {
    const quickCount = box.querySelectorAll(":scope > .qbtn:not(.save-filter-btn)").length;
    const cells = 2 + box.querySelectorAll(".saved-cell").length * 2 + quickCount;
    const rem = cells % 4;
    if (rem) {
      saveBtn.style.gridColumn = "span " + Math.min(4, 2 + (4 - rem));
      if (rem === 1) {
        const last = box.querySelector(":scope > .qbtn:last-child");
        if (last) last.style.gridColumn = "span 2";
      }
    }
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
        dn.textContent = "🛵 一般外送費規則：實付滿 NT$3,000 免外送費，未滿收 NT$49。券別條件：個別券面外送文字可能與一般規則不同，實際外送費以官網結帳頁為準。標「通路待確認」的券通路未確認，不會出現在外帶／外送篩選。";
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
  if (sb) { const n = state.sort !== "featured" ? 1 : 0; sb.hidden = !n; sb.textContent = n ? "已選 1" : ""; }
}

async function copyText(t) {
  try { await navigator.clipboard.writeText(t); return true; }
  catch {
    const ta = document.createElement("textarea");
    ta.value = t; ta.style.position = "fixed"; ta.style.opacity = "0";
    document.body.appendChild(ta); ta.select();
    let ok = false; try { ok = document.execCommand("copy"); } catch {}
    ta.remove(); return ok;
  }
}

function cleanDisplayItems(t){
  let s=cleanClaimText(t);
  while(s.endsWith(")")&&s.split(")").length>s.split("(").length)s=s.slice(0,-1).trimEnd();
  while(s.endsWith("）")&&s.split("）").length>s.split("（").length)s=s.slice(0,-1).trimEnd();
  return s;
}

// 展開內文排版：主餐/搭配口味分行條列，固定條款退小字
function formatDetail(raw) {
  let s = cleanDisplayItems(raw || "");
  const noteMark = s.search(/\(因比|（因比|\*外送服務|外送服務為限區|實際供應以門市|必勝客保有|各項優惠|優惠不得併用|不得併用|一筆訂單限|造成不[便敬]請見諒|！第一個|!第一個/);
  let notes = [];
  if (noteMark >= 0) {
    const tail = s.slice(noteMark); s = s.slice(0, noteMark);
    notes = tail.replace(/^[*＊\s]+/, "").split(/[。；;]/)
      .map((t) => t.replace(/^[（()）*＊\s]+|[）)]$/g, "").trim()).filter((t) => t.length > 3);
    notes = [...new Set(notes)].slice(0, 6);
  }
  s = s.split(/=NT\$|=\$|＝NT\$|＝\$/)[0].trim().replace(/[。\s]+$/, "");
  const lines = [];
  for (const seg0 of s.split(/[+＋]/)) {
    const seg = seg0.trim().replace(/[。\s]+$/, "");
    if (!seg) continue;
    const colon = seg.search(/[:：]/);
    if (colon > 0) {
      const title = seg.slice(0, colon).trim();
      const opts = seg.slice(colon + 1).split("或").map((t) => t.trim()).filter(Boolean);
      lines.push({ title, options: opts.length > 1 ? opts : [] , single: opts.length === 1 ? opts[0] : ""});
    } else if (seg.includes("或")) {
      const choose = (seg.match(/[（(](\d+選\d+)[）)]/) || [])[1] || "";
      const opts = seg.replace(/[（(]\d+選\d+[）)]/, "").split("或").map((t) => t.trim()).filter(Boolean);
      lines.push({ title: choose ? `可選其一（${choose}）` : "可選其一", options: opts, single: "" });
    } else {
      lines.push({ title: seg, options: [], single: "" });
    }
  }
  return { lines, notes };
}
function detailEl(c) {
  const { lines, notes } = formatDetail(c.items);
  const box = document.createElement("div"); box.className = "items-detail"; box.hidden = true;
  lines.forEach((ln, i) => {
    const row = document.createElement("div"); row.className = "detail-main";
    const icon = /比薩|披薩/.test(ln.title) ? "🍕 " : i === 0 ? "🎁 " : "➕ ";
    const head = document.createElement("div"); head.className = "detail-head";
    head.textContent = icon + ln.title + (ln.single ? "：" + ln.single : "");
    row.append(head);
    if (ln.options.length) {
      const ul = document.createElement("ul"); ul.className = "detail-options";
      for (const o of ln.options) { const li = document.createElement("li"); li.textContent = o; ul.append(li); }
      row.append(ul);
    }
    box.append(row);
  });
  if (notes.length) {
    const n = document.createElement("div"); n.className = "detail-notes";
    n.textContent = notes.join("。") + "。";
    box.append(n);
  }
  return box;
}
function shareCouponText(c) {
  const price = priceText(c);
  const title = displayName(c);
  const deal = (c.priceNote && c.priceNote !== "起") ? c.priceNote + "・" : "";
  const channel = channelUncertain(c) || !c.channels.length || c.restrictions.includes("通路待確認")
    ? "通路待確認"
    : [c.channels.includes("pickup") ? "外帶" : "", c.channels.includes("delivery") ? "外送" : "",
       c.channels.includes("app") ? "APP專屬" : ""].filter(Boolean).join("・");
  const limits = [...new Set(c.restrictions.filter((r) => r !== "通路待確認"))];
  if (holidayUnavailable(c)) limits.push("今天假日不適用");
  const conditions = [channel, ...limits].filter(Boolean).join("・");
  return [
    title ? `必勝客 ${title}` : "必勝客優惠代碼（PSK 必省客）",
    `${deal}${price}・代碼 ${c.code}${conditions ? "・" + conditions : ""}`,
    validityText(c),
    couponShareUrl(c),
  ].join("\n");
}
function filterShareText(snap, url, count) {
  const name = autoFilterName(snap);
  const isSearchOnly = snap.q && !snap.quick && !snap.day
    && !Object.values(snap.sel || {}).some((a) => a.length);
  const head = isSearchOnly
    ? `🔎 必勝客優惠搜尋「${snap.q}」（PSK 必省客）`
    : `🍕 必勝客優惠「${name}」（PSK 必省客）`;
  return [
    head + (count != null ? `共 ${count} 張` : ""),
    "官方效期未提供之券以官網與門市為準；平日／假日限定請看卡片標示",
    url,
  ].join("\n");
}

// R6：口袋名單分享（精簡摘要一鍵複製）＋假日「只看今天可用」一鍵
function pocketShareText() {
  const codes = pocketList();
  const lines = [`⭐ 我的口袋名單（PSK 必省客）共 ${codes.length} 張`];
  for (const code of codes) {
    const c = ALL.find((x) => x.code === code);
    if (!c) { lines.push(`• ${code}（已不在清單中）`); continue; }
    const price = priceText(c);
    let name = displayName(c);
    if (name.length > 26) name = name.slice(0, 26) + "…";
    const notes = [isWeekdayOnly(c) ? (IS_HOLIDAY_TODAY ? "平日限定・今天假日不適用" : "平日限定") : "",
      c.endDate ? "官方效期至 " + c.endDate : "官方效期未提供"].filter(Boolean).join("・");
    const deal = (c.priceNote && c.priceNote !== "起") ? c.priceNote + "・" : "";
    lines.push(`• ${deal}${price}・代碼 ${code}${name ? " " + name : ""}${notes ? "（" + notes + "）" : ""}`);
  }
  lines.push(withShareUtm(SHARE_BASE, "pocket"));
  return lines.join("\n");
}
function topBar(id, cls) {
  let bar = document.getElementById(id);
  if (!bar) {
    bar = document.createElement("div"); bar.id = id; bar.className = cls;
    const row = $("#resultRow");
    if (row && row.parentNode) row.parentNode.insertBefore(bar, row);
  }
  return bar;
}
function renderTopBars() {
  const shareBar = topBar("pocketShareBar", "pocket-share-bar");
  if (shareBar) {
    shareBar.hidden = state.quick !== "pocket";
    if (!shareBar.hidden) {
      const n = pocketList().length;
      shareBar.innerHTML = "";
      const b = document.createElement("button"); b.type = "button"; b.className = "pocket-share-btn";
      b.textContent = n ? `📤 分享口袋名單（${n} 張）` : "📤 分享口袋名單（先收藏幾張券）";
      b.disabled = !n;
      b.onclick = async () => {
        trackShare("pocket", "pocket", "pocket");
        if (typeof gtag === "function") gtag("event", "pocket_share_click", { site: location.hostname, count: n });
        await copyShareText(b, pocketShareText(), `📤 分享口袋名單（${pocketList().length} 張）`);
      };
      const hint = document.createElement("small"); hint.textContent = "一鍵複製代碼＋價格摘要";
      shareBar.append(b, hint);
    }
  }
  const holBar = topBar("holidayBar", "holiday-bar");
  if (holBar) {
    holBar.hidden = !IS_HOLIDAY_TODAY;
    if (!holBar.hidden) {
      const usable = ALL.filter((c) => !isWeekdayOnly(c));
      const n = state.dedupe ? deduped(usable).length : usable.length;
      holBar.innerHTML = "";
      const txt = document.createElement("span"); txt.className = "holiday-bar-text";
      txt.textContent = "📅 今天是假日，平日限定券不適用";
      const b = document.createElement("button"); b.type = "button";
      b.className = "today-only-btn" + (state.todayOnly ? " active" : "");
      b.setAttribute("aria-pressed", String(state.todayOnly));
      b.textContent = state.todayOnly ? `✅ 只看今天可用中（${n} 張）✕ 取消` : `✅ 只看今天可用（${n} 張）`;
      b.onclick = () => {
        sharedCode = null; sharedLanding = null;
        state.todayOnly = !state.todayOnly; state.shown = PAGE;
        if (typeof gtag === "function") gtag("event", "today_only_click", { site: location.hostname, on: state.todayOnly });
        render();
      };
      holBar.append(txt, b);
    }
  }
}

function card(c) {
  const el = document.createElement("article");
  el.className = "card" + (isFeatured(c) ? " featured" : "") + (holidayUnavailable(c) ? " holiday-off" : "")
    + (sharedCode === c.code ? " shared-target" : "");
  el.id = "coupon-" + c.code;
  const tags = [];
  if (c.listed) tags.push("官網上架");
  if (/通路標示矛盾/.test(c.items || "")) tags.push("⚠️ 通路標示矛盾・待核");
  if (channelUncertain(c) || !c.channels.length || c.restrictions.includes("通路待確認")) tags.push("⚠️ 通路待確認");
  else if (c.channels.includes("pickup") && c.channels.includes("delivery")) tags.push("外帶・外送");
  else if (c.channels.includes("pickup")) tags.push("外帶");
  else if (c.channels.includes("delivery")) tags.push("外送");
  for (const r of c.restrictions) if (r !== "通路待確認" && !tags.includes(r)) tags.push(r);
  if (/會員/.test(hay(c)) && !tags.some((t) => t.includes("會員"))) tags.push("會員限定");
  const isCpWeekday199 = state.quick === "cpKing" && c.code === "94199";
  el.innerHTML = `
    ${sharedCode === c.code ? `<div class="shared-badge">🔗 分享連結的優惠券</div>` : ""}${holidayUnavailable(c) ? `<div class="holiday-off-badge">🚫 今天假日不適用（平日限定）</div>` : isCpWeekday199 ? `<div class="featured-badge">👑 CP之王・平日使用</div>` : isFeatured(c) ? `<div class="featured-badge">🔥 平日 NT$199 大比薩</div>` : ""}
    <div class="price-row price-first">
      ${c.price != null ? `<span class="price">NT$${c.price}${isFromPrice(c) ? " 起" : ""}</span>` : `<span class="price-varies">${priceText(c)}</span>`}
      ${c.priceNote && c.priceNote !== "起" ? `<span class="discount"></span>` : ""}
      <button class="pocket-btn" type="button" aria-label="加入我的口袋名單">☆</button>
    </div>
    <div class="dates-row${c.endDate ? "" : " muted checked-note"}">📅 ${c.endDate ? `官方效期至 ${c.endDate}` : "官方效期：官方未提供"}・${listedText(c)}${isCpWeekday199 && !IS_HOLIDAY_TODAY ? "・⚠️ 平日使用，週末不適用" : ""}</div>
    <div class="card-name"></div>
    <p class="items"></p>
    <div class="detail-slot"></div>
    ${(displayName(c).length > 28 || (c.items || "").length > 40 || /[+＋或]/.test(c.items || "")) ? `<button class="expand-btn" type="button" aria-expanded="false">展開全文 ▾</button>` : ""}
    <div class="tags">${tags.map((t) => `<span class="tag${t.includes("待確認") ? " warn" : ""}">${t}</span>`).join("")}</div>
    <div class="code-row"><button class="code" type="button" title="點一下複製代碼">${c.code}</button></div>
    ${c._altCodes && c._altCodes.length ? `<div class="alt-codes">同內容備用代碼：${c._altCodes.map((code) => `<button type="button" data-alt-code="${code}">${code}</button>`).join("")}</div>` : ""}
    <button class="order-btn">${holidayUnavailable(c) ? "複製代碼（平日再用）" : "複製代碼並前往點餐 ↗"}</button>
    <div class="card-actions"><button class="share-btn" type="button">🔗 分享這張券</button><button class="report-btn" type="button">優惠碼不能用？點此回報</button></div>`;
  el.querySelector(".card-name").textContent = displayName(c); el.querySelector(".card-name").title = displayName(c);
  el.querySelector(".items").textContent = cleanDisplayItems(c.items);
  const detail = detailEl(c);
  el.querySelector(".detail-slot").append(detail);
  const expandBtn = el.querySelector(".expand-btn");
  if (expandBtn) expandBtn.onclick = () => {
    const open = el.classList.toggle("expanded");
    detail.hidden = !open;
    expandBtn.textContent = open ? "收起全文 ▴" : "展開全文 ▾";
    expandBtn.setAttribute("aria-expanded", String(open));
  };
  const shareBtn = el.querySelector(".share-btn");
  shareBtn.onclick = async () => {
    trackShare("coupon", c.code, "coupon_" + slugContent(c.code));
    await copyShareText(shareBtn, shareCouponText(c), "🔗 分享這張券");
  };
  if (c.priceNote && c.priceNote !== "起") el.querySelector(".discount").textContent = c.priceNote;
  const pocketBtn = el.querySelector(".pocket-btn");
  const syncPocket = () => { const on = pocketHas(c.code); pocketBtn.textContent = on ? "★" : "☆"; pocketBtn.classList.toggle("on", on); pocketBtn.setAttribute("aria-label", on ? "從我的口袋名單移除" : "加入我的口袋名單"); };
  syncPocket();
  pocketBtn.onclick = () => { pocketToggle(c.code); if (state.quick === "pocket") render(); else { syncPocket(); renderQuick(); } };
  const codeEl = el.querySelector(".code");
  const copyCodeOnly = async () => {
    const ok = await copyText(c.code);
    codeEl.textContent = ok ? "已複製 " + c.code : c.code;
    if (!ok) showManualCopy(c.code);
    setTimeout(() => { codeEl.textContent = c.code; }, 1400);
  };
  codeEl.onclick = copyCodeOnly;
  codeEl.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); copyCodeOnly(); } };
  el.querySelectorAll("[data-alt-code]").forEach((b) => b.onclick = async () => {
    b.textContent = (await copyText(b.dataset.altCode)) ? "已複製 " + b.dataset.altCode : b.dataset.altCode;
  });
  el.querySelector(".report-btn").onclick = () => openReport("PSK", c);
  const orderBtn = el.querySelector(".order-btn");
  orderBtn.onclick = async () => {
    if (holidayUnavailable(c)) {
      const okOff = await copyText(c.code);
      orderBtn.textContent = okOff ? "已複製 " + c.code + "（平日再用）" : "複製失敗，請長按代碼複製";
      if (!okOff) showManualCopy(c.code);
      setTimeout(() => { orderBtn.textContent = "複製代碼（平日再用）"; }, 1800);
      return;
    }
    const ok = await copyText(c.code);
    if (ok) {
      orderBtn.innerHTML = "直接開啟這張券 ✓<small>代碼 " + c.code + " 已複製備用</small>";
      orderBtn.classList.add("done");
    }
    window.open("/go/pizzahut?c=" + encodeURIComponent(c.code), "_blank", "noopener");
  };
  return el;
}


function openReport(site,c){
  const key="report_cooldown_"+site+"_"+c.code;
  const last=+localStorage.getItem(key)||0;
  if(Date.now()-last<86400000){alert("這張券今天已回報過，謝謝你，站長會檢查。");return;}
  const reasons=["不能用","價格錯","過期","其他"];
  const box=document.createElement("div");box.className="report-modal";
  box.innerHTML=`<div class="report-card" role="dialog" aria-label="回報優惠碼問題"><h3>回報 ${c.code}</h3><p>選一個原因送出，不用登入、不用填個資。</p><div class="report-reasons">${reasons.map(r=>`<button type="button" data-r="${r}">${r}</button>`).join("")}</div><input type="text" class="report-hp" tabindex="-1" autocomplete="off" aria-hidden="true"><button type="button" class="report-close">取消</button><p class="report-status"></p></div>`;
  document.body.append(box);
  const closeBox=()=>{document.removeEventListener("keydown",onKey);box.remove();};
  const onKey=e=>{if(e.key==="Escape")closeBox();};
  document.addEventListener("keydown",onKey);
  box.querySelector(".report-close").onclick=closeBox;
  box.onclick=e=>{if(e.target===box)closeBox();};
  box.querySelectorAll("[data-r]").forEach(b=>b.onclick=async()=>{
    if(box.querySelector(".report-hp").value)return;
    const status=box.querySelector(".report-status");status.textContent="送出中…";
    box.querySelectorAll("button").forEach(x=>x.disabled=true);
    try{
      const res=await fetch("https://formsubmit.co/ajax/huang-muse-9741@muse.ai",{method:"POST",headers:{"Content-Type":"application/json",Accept:"application/json"},body:JSON.stringify({_subject:`【${site}回報】代碼 ${c.code} ${b.dataset.r}`,site,code:c.code,reason:b.dataset.r,name:c.name||"",price:c.price??"",endDate:c.endDate||"",page:location.href,_captcha:"false",_template:"table"})});
      const data=await res.json().catch(()=>({}));
      if(!res.ok||String(data.success)==="false")throw new Error(data.message||res.status);
      localStorage.setItem(key,String(Date.now()));
      status.textContent="已送出，謝謝回報，站長會檢查。";
      setTimeout(closeBox,1600);
    }catch(err){
      status.textContent="送出失敗，請稍後再試，或記下代碼 "+c.code+" 告訴站長。";
      box.querySelectorAll("button").forEach(x=>x.disabled=false);
    }
  });
}

// 分享落地提示：找到直接顯示；失效／找不到給回全部與熱門入口，不讓人卡在空白頁
function renderSharedNotice(listLength) {
  const box = $("#sharedNotice");
  if (!box) return;
  box.innerHTML = ""; box.classList.remove("warn");
  if (!sharedLanding) { box.hidden = true; return; }
  box.hidden = false;
  const msg = document.createElement("p"); msg.className = "shared-notice-text";
  const actions = document.createElement("div"); actions.className = "shared-notice-actions";
  const addAction = (label, fn) => {
    const b = document.createElement("button"); b.type = "button"; b.textContent = label;
    b.onclick = fn; actions.append(b);
  };
  const addHomeActions = () => {
    addAction("看全部優惠", () => { clearAllFilters(); scrollToResults(); });
    addAction("👑 看 CP之王", () => {
      clearAllFilters(); state.quick = "cpKing";
      history.replaceState(null, "", location.pathname + "?quick=cpKing");
      render(); scrollToResults();
    });
  };
  if (!dataLoaded) {
    msg.textContent = "⚠️ 優惠資料載入失敗，無法確認這個分享連結是否還有效，請重新整理再試。";
    addHomeActions();
  } else if (sharedLanding.type === "invalid") {
    box.classList.add("warn");
    msg.textContent = `⚠️ ${sharedLanding.label}的分享連結已失效或格式不正確，先看目前的優惠吧。`;
    addHomeActions();
  } else if (sharedLanding.type === "coupon" && !listLength) {
    box.classList.add("warn");
    msg.textContent = `⚠️ 代碼 ${sharedLanding.label} 已失效或不在最新清單中，可能已下架。先看其他還能用的優惠：`;
    addHomeActions();
  } else if (!listLength) {
    box.classList.add("warn");
    msg.textContent = sharedLanding.type === "search"
      ? `⚠️ 分享的搜尋「${sharedLanding.label}」目前找不到優惠，可能已下架或換了關鍵字。`
      : `⚠️ 分享的篩選「${sharedLanding.label}」目前找不到優惠，可能已下架或條件已變更。`;
    addHomeActions();
  } else {
    box.classList.remove("warn");
    const c = sharedLanding.type === "coupon" ? ALL.find((x) => x.code === sharedCode) : null;
    msg.textContent = sharedLanding.type === "coupon"
      ? `🔗 已開啟分享的優惠券，代碼 ${sharedLanding.label} 直接顯示在下方。${validityText(c)}。`
      : sharedLanding.type === "search"
        ? `🔎 已開啟分享的搜尋「${sharedLanding.label}」，共 ${listLength} 張，直接顯示在下方。`
        : `🔗 已開啟分享的篩選「${sharedLanding.label}」，共 ${listLength} 張，直接顯示在下方。`;
    addAction("知道了", () => { sharedLanding = null; render(); });
  }
  box.append(msg);
  if (actions.children.length) box.append(actions);
}
function wireShareResults() {
  const btn = $("#shareResults");
  if (!btn || btn.dataset.wired) return;
  btn.dataset.wired = "1";
  btn.onclick = async () => {
    const original = "🔗 分享目前結果";
    if (sharedCode) {
      const c = ALL.find((x) => x.code === sharedCode);
      if (c) {
        trackShare("coupon", c.code, "coupon_" + slugContent(c.code));
        await copyShareText(btn, shareCouponText(c), original);
        return;
      }
    }
    if (state.quick === "pocket") {
      trackShare("pocket", "pocket", "pocket");
      await copyShareText(btn, pocketShareText(), original);
      return;
    }
    const snap = snapshotState();
    if (!hasActiveFilter(snap)) {
      trackShare("home", "home", "home");
      await copyShareText(btn,
        ["🍕 必勝客優惠代碼整理（PSK 必省客）", "官方效期未提供之券以官網與門市為準",
         withShareUtm(SHARE_BASE, "home")].join("\n"), original);
      return;
    }
    const url = filterShareUrl(snap);
    const count = filtered().list.length;
    trackShare(snap.q && !snap.quick && !snap.day ? "search" : "filter",
      snap.quick || "filter", snapContent(snap));
    await copyShareText(btn, filterShareText(snap, url, count), original);
  };
}

function render() {
  if (dataLoaded) { const ssr = document.getElementById("ssrSummary"); if (ssr) ssr.remove(); } // SEO P0 水合：互動清單接手後移除 SSR 摘要，避免重複
  renderChips();
  renderTopBars();
  const { list, before } = filtered();
  $("#dedupeInfo").textContent = state.dedupe && before !== list.length
    ? `（${before} → ${list.length} 張）` : "";
  $("#resultCount").textContent = `共找到 ${list.length} 張優惠券`;
  wireShareResults();
  renderSharedNotice(list.length);
  const activeCount = (state.q ? 1 : 0) + (state.quick ? 1 : 0) + (state.day ? 1 : 0) + (state.todayOnly ? 1 : 0) +
    Object.values(state.sel).reduce((a, set) => a + set.size, 0);
  const clear = $("#clearAll");
  clear.hidden = !activeCount;
  clear.textContent = "清除全部" + (activeCount ? `（${activeCount}）` : "");
  const box = $("#cards"); box.innerHTML = "";
  for (const c of list.slice(0, state.shown)) box.append(card(c));
  if (state.quick === "pocket") {
    const expired = pocketList().filter((code) => !ALL.some((c) => c.code === code));
    for (const code of expired) {
      const el = document.createElement("article"); el.className = "card expired";
      el.innerHTML = `<div class="card-name">已不在清單中的代碼 ${code}</div><p class="items">這張券已不在最新清單中。</p>`;
      box.append(el);
    }
    if (expired.length) {
      const btn = document.createElement("button"); btn.type = "button"; btn.className = "order-btn";
      btn.textContent = "清除已不在清單中的（" + expired.length + " 張）";
      btn.onclick = () => { pocketSave(pocketList().filter((code) => ALL.some((c) => c.code === code))); render(); };
      box.append(btn);
    }
  }
  $("#loadMore").hidden = !list.length || list.length <= state.shown;
  const emptyEl = $("#emptyMsg");
  emptyEl.hidden = list.length > 0;
  if (!list.length) {
    emptyEl.innerHTML = "";
    const msg = document.createElement("div");
    msg.textContent = sharedLanding && sharedLanding.type === "coupon"
      ? `代碼 ${sharedLanding.label} 已失效或不在最新清單中，請用上方按鈕看其他優惠。`
      : sharedLanding && sharedLanding.type === "invalid"
        ? "這個分享連結已失效或格式不正確，請用上方按鈕看目前的優惠。"
        : state.quick === "pocket"
          ? (pocketList().length ? "口袋名單裡沒有符合目前搜尋／篩選的券，清除條件再看。" : "口袋名單還是空的，點券卡右上角的 ☆ 就能收藏，下次打開直接看。")
          : "目前 0 張，條件可能太嚴格。";
    emptyEl.append(msg);
    if (state.quick !== "pocket" && !(sharedLanding && ["coupon", "invalid"].includes(sharedLanding.type))) {
      const relax = document.createElement("button"); relax.type = "button";
      relax.textContent = "放寬條件再找"; relax.onclick = relaxFilters; emptyEl.append(relax);
    }
  }
  persistLastFilter();
}


async function init() {
  wireCommonControls(); restoreInitialFilter();
  $("#searchInput").addEventListener("input", (e) => {
    sharedCode = null; sharedLanding = null;
    state.q = e.target.value.trim(); state.shown = PAGE; render();
  });
  $("#dedupeToggle").addEventListener("change", (e) => {
    state.dedupe = e.target.checked; state.shown = PAGE; render();
  });
  $("#clearAll").onclick = clearAllFilters;
  $("#loadMore").onclick = () => { state.shown += PAGE; render(); };
  try {
    const res = await fetch("data/coupons.json",{cache:"no-cache"});
    const data = await res.json();
    const EXPIRED_CODES = new Set(["16430","16431","16432","16184","16185","16186"]); // LINE購物至2026/12/30，查證已過期下架
    ALL = (data.coupons || []).filter((c) => !EXPIRED_CODES.has(String(c.code)))
      .map((c) => ensureParsed(c));
    dataLoaded = true;
    DATA_UPDATED_LABEL = updatedLabel(data.updatedAt);
    // 首頁更新日直接讀資料 updatedAt 的日期段，與 SSR 同步，不受瀏覽器時區換算影響。
    const STALE_HOURS = 36;
    const lastSuccess = data.last_success_at ? new Date(data.last_success_at) : null;
    if (lastSuccess && !isNaN(lastSuccess)) {
      const fmt = new Intl.DateTimeFormat("zh-TW",{timeZone:"Asia/Taipei",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hour12:false});
      const label = fmt.format(lastSuccess).replace(/\//g,"/");
      const ageH = Math.max(0, Math.round((Date.now()-lastSuccess)/36e5));
      $("#metaInfo").textContent = ageH > STALE_HOURS
        ? `共 ${ALL.length} 張優惠券・資料更新延遲，目前顯示的是 ${label} 更新的資料（資料更新日不等於官方效期）；優惠可能已變動，請以必勝客官方資訊為準。`
        : `共 ${ALL.length} 張優惠券・資料更新日：${label}（距今約 ${ageH} 小時，資料更新日不等於官方效期）`;
    } else {
      $("#metaInfo").textContent = `共 ${ALL.length} 張優惠券・更新時間尚未確認`;
    }
  } catch {
    $("#metaInfo").textContent = "資料載入失敗，請重新整理";
  }
  render();
  if (sharedLanding) scrollToResults();
}
init();
