#!/usr/bin/env python3
"""掃描台灣必勝客官網優惠代碼系統，產生 data/coupons.json。

接口（2026-12-25 實測）：
1. 驗證代碼：POST https://www.pizzahut.com.tw/order/?m=ajax
   參數 mode=get_dgtAll, type_id='', dType=plu, txtPLU=<5位數代碼>
   有效回 {"success":true,"data":{type_id:1025,p_id:...,local:1}}
   無效回 {"errCode":101,"errMsg":"代碼輸入錯誤..."}
2. 明細：GET /order/?mode=step_2&type_id=1025&cno=<代碼>
   HTML title 為「名稱 / $價格」，內文有套餐內容；
   外帶/外送/平日/晚間/APP 限制寫在名稱與內容文字中，據此標記。
3. 官網上架清單：GET /promotions/?mode=cpSch&type=plu
   頁面 data-plu 屬性為官方主推代碼，標記 listed。

掃描策略：已知熱區（16000-16999、92000-94999）全掃，
其餘區間每 100 組抽樣，抽中有效代碼的千位區間再全掃。
節流：併發 8、429/5xx 指數退避；結果異常（<20 張）不覆寫舊檔。
"""
import html as html_mod
import json
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import http.cookiejar
import random
import os
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timedelta, timezone
from pathlib import Path

BASE = "https://www.pizzahut.com.tw"
HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    "Accept": "application/json, text/javascript, */*; q=0.01",
    "Accept-Language": "zh-TW,zh;q=0.9,en;q=0.8",
    "Referer": BASE + "/promotions/?mode=cpSch&type=plu",
    "X-Requested-With": "XMLHttpRequest",
    "Origin": BASE,
}
# GitHub Actions 首次掃描約 31 秒就失敗，研判併發太高或特徵太明顯被擋；
# 降併發、加隨機間隔與較長退避，寧可掃慢一點也要掃完。
CONCURRENCY = 3
_cookie_jar = http.cookiejar.CookieJar()
_opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(_cookie_jar))
KNOWN_RANGES = [(16000, 17000), (92000, 95000)]
ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "data" / "coupons.json"
# 進度檔：掃描/明細中斷（逾時、被終止）時保留，下一輪只補沒抓完的，
# 不必從頭重掃 5,000 組。成功寫出 coupons.json 後刪除。
CHECKPOINT = ROOT / "data" / ".fetch-checkpoint.json"
CHECKPOINT_MAX_AGE = timedelta(hours=12)
TZ = timezone(timedelta(hours=8))
EXPIRED_CODES = {"16430", "16431", "16432", "16184", "16185", "16186"}


def fetch(url, data=None, retries=3, timeout=30):
    # 有限重試：僅 429/5xx/網路暫時錯誤，最多 3 次總嘗試；401/403/404 不重試
    for attempt in range(retries):
        req = urllib.request.Request(url, data=data, headers=HEADERS)
        try:
            time.sleep(random.uniform(0.05, 0.35))
            with _opener.open(req, timeout=timeout) as resp:
                return resp.read().decode("utf-8", "replace")
        except urllib.error.HTTPError as e:
            if e.code in (429, 500, 502, 503, 504) and attempt < retries - 1:
                wait = min(60, 2 ** attempt * 5) + random.uniform(0, 3)
                if e.code == 429:
                    try:
                        wait = min(60, float(e.headers.get("Retry-After") or wait))
                    except Exception:
                        pass
                time.sleep(wait)
                continue
            print(f"HTTP {e.code} 不重試：{url}", file=sys.stderr)
            return None
        except Exception as e:
            if attempt < retries - 1:
                time.sleep(1 + attempt * 2 + random.uniform(0, 1))
                continue
            print(f"連線失敗（已嘗試 {retries} 次）：{type(e).__name__}", file=sys.stderr)
            return None
    return None

def check_code(code):
    body = urllib.parse.urlencode(
        {"mode": "get_dgtAll", "type_id": "", "dType": "plu", "txtPLU": str(code)}
    ).encode()
    text = fetch(BASE + "/order/?m=ajax", data=body)
    if not text:
        return code, None
    try:
        d = json.loads(text)
    except json.JSONDecodeError:
        return code, None
    if d.get("success"):
        return code, d.get("data") or {}
    return code, False


def scan(codes):
    valid = {}
    failed = 0
    with ThreadPoolExecutor(CONCURRENCY) as ex:
        for code, result in ex.map(check_code, codes):
            if result:
                valid[code] = result
            elif result is None:
                failed += 1
    if failed:
        print(f"  其中 {failed} 組連線失敗（非無效代碼）", flush=True)
    return valid


def listed_codes():
    text = fetch(BASE + "/promotions/?mode=cpSch&type=plu") or ""
    return set(re.findall(r'data-plu="(\d{5})"', text))


PRICE_RE = re.compile(r"\$\s*([\d,]+)\s*(起)?")

# 明細頁第一行只有加碼文案、解析不到套餐內容時的查證品項
# （2027-01-01 依必勝客官方代碼頁查證；套用條件見 parse_detail）。
VERIFIED_ITEMS_FIX = {
    "93015": "3個大比薩(20種以上口味任選)$888起！第一個大比薩限定$565～$799口味；第二、三個大比薩可選$620以上口味，超過$620部分需補差價；限時加碼再送1.25L可樂1瓶。",
    "93020": "外帶買大比薩，送2個小比薩+副食5選2+可樂1.25L（若小比薩選擇$410(含)以上需另外加價）；限時加碼再送1.25L可樂1瓶。",
    "93021": "外送買大送小，加碼再送小比薩（若小比薩選擇$410(含)以上需另外加價）；限時加碼再送1.25L可樂1瓶。",
    "93039": "限時折扣！3個大比薩(20種以上口味任選)$799起！第一個大比薩限定$565～$790口味；第二、三個大比薩可選$620以上口味，超過$620部分需補差價；限時加碼再送1.25L可樂1瓶。",
    "93043": "外帶買大比薩送大比薩，加碼再送副食5選1+1.25L飲料（和風鱈魚塊5塊/黃金雞柳條4條/德國芝心腸3個/黃金雞軟骨大份/QQ球10顆）；限時加碼再送1.25L可樂1瓶。",
}


def balance_parentheses(s):
    """移除無配對的右括號（官網券面偶有括號格式錯，2027-01-02 稽核 6 筆）。"""
    pairs = {")": "(", "）": "（"}
    stack, out = [], []
    for ch in s or "":
        if ch in ("(", "（"):
            stack.append(ch)
            out.append(ch)
        elif ch in pairs:
            if stack and stack[-1] == pairs[ch]:
                stack.pop()
                out.append(ch)
        else:
            out.append(ch)
    return "".join(out)


def parse_detail(code, page):
    title_m = re.search(r"<title>([^<]*)</title>", page)
    title = html_mod.unescape(title_m.group(1)) if title_m else ""
    title = re.sub(r"\s*\|\s*Pizza Hut.*$", "", title).strip()
    body = re.sub(r"<script.*?</script>", "", page, flags=re.S)
    body = re.sub(r"<style.*?</style>", "", body, flags=re.S)
    lines = [l.strip() for l in re.sub(r"<[^>]+>", "\n", body).splitlines() if l.strip()]
    lines = [html_mod.unescape(l) for l in lines]

    name = title
    price = None
    price_note = None
    m = re.search(r"/\s*\$\s*([\d,]+)\s*(起)?\s*$", title)
    if m:
        price = int(m.group(1).replace(",", ""))
        price_note = "起" if m.group(2) else None
        name = title[: m.start()].strip()
    # 內文前幾行找價格與內容
    items = ""
    promo = ""
    for line in lines[1:10]:  # lines[0] 是 <title>
        pm = re.fullmatch(r"\$\s*([\d,]+)", line)
        if pm:
            if price is None:
                price = int(pm.group(1).replace(",", ""))
            continue
        if line.startswith(name) or "Pizza Hut" in line or line in ("套餐說明", "注意事項"):
            continue
        if len(line) > 8 and not items:
            # 「限時加碼再送…可樂」只是加碼文案、不是套餐內容
            # （2027-01-01 Cue 稽核：93015/93020/93021/93039/93043
            # 品項只剩這句），先收起來，繼續找真正的內容行再併上。
            if line.startswith("限時加碼"):
                promo = line
                continue
            items = line
    if promo and items and promo not in items:
        items = items.rstrip("。；; ") + "；" + promo
    if price is None:
        pm = re.search(r"\$([\d,]+)元起", items + " " + name)
        if pm:
            price = int(pm.group(1).replace(",", ""))
            price_note = "起"
    if price is None:
        pm = PRICE_RE.search(name)
        if pm:
            price = int(pm.group(1).replace(",", ""))
            price_note = "起" if pm.group(2) else price_note
    if price_note is None and re.search(r"\$[\d,]+起", name):
        price_note = "起"
    for kw in ("半價", "買一送一", "買大送大", "買一送二", "買大送小"):
        if kw in name:
            price_note = kw
            break
    else:
        dm = re.search(r"(\d+(?:\.\d+)?折)", name)
        if dm:
            price_note = dm.group(1)

    # 外送費分開呈現：一般規則（實付滿 NT$3,000 免外送費、未滿 NT$49）
    # 由頁面提醒說明；券面外送費文字是券別條件，保留原文不覆蓋改寫，
    # 前台顯示時收起該句並註明以結帳頁為準。
    # 比蕯餅皮為券面錯字（同券其他處寫比薩，2027-01-02 比對 16010 原券），更正為比薩餅皮。
    items = items.replace("比蕯餅皮", "比薩餅皮")
    items = re.sub(r"\{([^{}]*)\}", r"(\1)", items).replace("{}", "").replace("()", "")
    items = items.replace("=}", "=").replace("}", "").replace("{", "")
    items = balance_parentheses(items)
    name = balance_parentheses(name)
    text_all = name + " " + items + " " + " ".join(lines[:12])
    channels = []
    if "外帶" in text_all:
        channels.append("pickup")
    if "外送" in text_all:
        channels.append("delivery")
    restrictions = []
    if "平日" in text_all:
        restrictions.append("平日限定")
    if "晚間" in text_all or "17:00" in text_all:
        restrictions.append("晚間限定")
    if "APP" in text_all.upper() or "App" in text_all:
        restrictions.append("APP專屬")
        if "app" not in channels:
            channels.append("app")
    if "週末" in text_all or "假日" in text_all:
        restrictions.append("假日適用")
    if not channels:
        restrictions.append("通路待確認")
    # 官網明細頁品項不完整、經查證官方頁後的人工更正
    # （2027-01-01 Cue 稽核查證）。僅在解析出的品項仍只有
    # 「限時加碼…可樂」加碼文案時套用；官網頁面一改、解析得到
    # 真正內容就不再套用，回到解析值。
    verified_items = VERIFIED_ITEMS_FIX.get(str(code))
    if verified_items and (not items or items.startswith("限時加碼")):
        items = verified_items
    # 94700（2027-01-01 查證）：標題寫「外送限定」、內容寫
    # 「外送到家」，套餐說明卻寫「限定外帶」，官網自相矛盾；
    # 兩邊都還在時不猜通路，標通路待確認並註明矛盾與
    # 期間限定比薩不適用。官網改掉任一邊就回到一般判斷。
    full_text = " ".join(lines)
    if str(code) == "94700" and "外送限定" in name and "限定外帶" in full_text:
        channels = []
        if "通路待確認" not in restrictions:
            restrictions.append("通路待確認")
        note = "（期間限定比薩不適用此優惠；本站註：官網通路標示矛盾：標題寫外送限定、說明寫限定外帶，以結帳頁為準）"
        if "期間限定比薩不適用" not in items:
            items = items.rstrip("。") + "。" + note
    if price is not None and price_note is None and re.search(
            rf"\$\s*{price}\s*元?\s*起", name + " " + items):
        price_note = "起"
    return {
        "code": str(code),
        "name": name,
        "items": items,
        "price": price,
        "priceNote": price_note,
        "channels": channels,
        "restrictions": restrictions,
    }


def detail(code):
    # 明細頁失敗就先跳過（有進度檔可下一輪補），不要一張卡住整批：
    # 重試次數與逾時都比驗證代碼短。
    page = fetch(f"{BASE}/order/?mode=step_2&type_id=1025&cno={code}",
                 retries=3, timeout=20)
    if not page:
        return None
    return parse_detail(code, page)


def save_checkpoint(listed, valid_codes, details):
    CHECKPOINT.parent.mkdir(parents=True, exist_ok=True)
    tmp = CHECKPOINT.with_suffix(".tmp")
    tmp.write_text(json.dumps({
        "savedAt": datetime.now(TZ).isoformat(timespec="seconds"),
        "listed": sorted(listed),
        "valid": sorted(valid_codes),
        "details": details,
    }, ensure_ascii=False), encoding="utf-8")
    tmp.replace(CHECKPOINT)


def load_checkpoint():
    """回傳未過期的進度檔內容，沒有或過期回 None。"""
    try:
        data = json.loads(CHECKPOINT.read_text(encoding="utf-8"))
        saved = datetime.fromisoformat(data["savedAt"])
    except Exception:
        return None
    if datetime.now(TZ) - saved > CHECKPOINT_MAX_AGE or not data.get("valid"):
        return None
    return data


def old_details():
    """上一版 coupons.json 的明細，明細頁暫時抓不到時墊底（線上本來就顯示這版）。"""
    try:
        data = json.loads(OUT.read_text(encoding="utf-8"))
        return {c["code"]: c for c in data.get("coupons", [])}
    except Exception:
        return {}


SITEMAP = ROOT / "sitemap.xml"


def update_sitemap_home_lastmod(date_str):
    """SEO P1：首頁主要內容（優惠清單）實質變更時才更新 sitemap 首頁 lastmod；
    落地頁與無關頁面不動，不用 priority/changefreq。"""
    try:
        text = SITEMAP.read_text(encoding="utf-8")
    except Exception:
        return
    new = re.sub(
        r"(<loc>https://psk\.kdggcoupon\.com/</loc>\s*<lastmod>)[^<]+(</lastmod>)",
        r"\g<1>" + date_str + r"\g<2>", text, count=1)
    # 順便清掉舊 priority/changefreq（若殘留）
    new = re.sub(r"\s*<(?:priority|changefreq)>[^<]*</(?:priority|changefreq)>", "", new)
    if new != text:
        SITEMAP.write_text(new, encoding="utf-8")
        print(f"sitemap 首頁 lastmod 更新為 {date_str}")


def main():
    t0 = time.time()
    fetch(BASE + "/promotions/?mode=cpSch&type=plu")  # 先拿 session cookie
    listed = listed_codes()
    print(f"官網上架代碼 {len(listed)} 組: {sorted(listed)}", flush=True)

    checkpoint = load_checkpoint()
    if checkpoint:
        valid_codes = [int(c) for c in checkpoint["valid"]]
        details = dict(checkpoint.get("details") or {})
        print(f"接續上次進度：有效代碼 {len(valid_codes)} 組、"
              f"明細已抓 {len(details)} 張，只補剩下的…", flush=True)
    else:
        known = set()
        for lo, hi in KNOWN_RANGES:
            known.update(range(lo, hi))
        sample = [c for c in range(10000, 100000, 100) if c not in known]
        print(f"抽樣 {len(sample)} 組探測新熱區…", flush=True)
        hits = scan(sample)
        extra_ranges = set()
        for code in hits:
            lo = code // 1000 * 1000
            if not any(a <= code < b for a, b in KNOWN_RANGES):
                extra_ranges.add((lo, lo + 1000))
        codes = set(known)
        for lo, hi in extra_ranges:
            codes.update(range(lo, hi))
        print(f"全掃 {len(codes)} 組（額外熱區 {sorted(extra_ranges)}）…", flush=True)
        valid = scan(sorted(codes))
        valid.update(hits)
        for c in listed:
            if int(c) not in valid:
                code, result = check_code(int(c))
                if result:
                    valid[code] = result
        valid_codes = sorted(valid)
        details = {}
        # 掃描一完成就存進度，之後抓明細中斷也不必重掃
        save_checkpoint(listed, valid_codes, details)
    print(f"有效代碼 {len(valid_codes)} 組，抓明細中…", flush=True)

    missing = [c for c in valid_codes if str(c) not in details]
    done_since_save = 0
    with ThreadPoolExecutor(CONCURRENCY) as ex:
        futures = {ex.submit(detail, c): c for c in missing}
        for fut in as_completed(futures):
            item = fut.result()
            if item:
                details[item["code"]] = item
                done_since_save += 1
                if done_since_save >= 25:
                    save_checkpoint(listed, valid_codes, details)
                    done_since_save = 0
    save_checkpoint(listed, valid_codes, details)

    # 明細頁暫時抓不到、但上一版有的代碼，用上一版明細墊底；
    # 全新代碼沒抓到明細就不硬湊，留進度檔下一輪補。
    fallback = old_details()
    coupons, used_fallback = [], 0
    for code in valid_codes:
        if str(code) in EXPIRED_CODES:
            continue
        item = details.get(str(code))
        if item is None and str(code) in fallback:
            item = dict(fallback[str(code)])
            used_fallback += 1
        if item:
            item = dict(item)
            item["listed"] = item["code"] in listed
            coupons.append(item)
    coupons.sort(key=lambda c: (c["price"] is None, c["price"] or 0, c["code"]))
    print(f"明細完成 {len(coupons)}/{len(valid_codes)} 張"
          f"（上一版墊底 {used_fallback} 張），耗時 {time.time()-t0:.0f}s", flush=True)

    # 明細沒抓齊不覆寫：寧可線上維持上一版，也不要推一份缺很多張的資料。
    if len(coupons) < 300 or len(coupons) < len(valid_codes) * 0.9:
        print(f"明細未抓齊（{len(coupons)}/{len(valid_codes)}），"
              "不覆寫舊資料，進度保留下一輪補", file=sys.stderr)
        return 1
    # 發佈前驗證：空集合、重複代碼、必要欄位/型別錯誤都不發佈，保留 last-known-good
    codes = [c.get("code") for c in coupons]
    if not coupons or len(set(codes)) != len(codes) or any(
        not c.get("code") or not c.get("name") or not (c.get("price") is None or isinstance(c.get("price"), (int, float)))
        for c in coupons):
        print("驗證失敗（空/重複/欄位），不覆寫舊資料", file=sys.stderr)
        return 1
    OUT.parent.mkdir(parents=True, exist_ok=True)
    now = datetime.now(TZ)
    old_coupons = list(fallback.values())
    run_url = None
    if os.environ.get("GITHUB_RUN_ID") and os.environ.get("GITHUB_REPOSITORY"):
        run_url = f"{os.environ.get('GITHUB_SERVER_URL','https://github.com')}/{os.environ['GITHUB_REPOSITORY']}/actions/runs/{os.environ['GITHUB_RUN_ID']}"
    payload = json.dumps({
        "updatedAt": now.isoformat(timespec="seconds"),
        "last_success_at": now.astimezone(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z"),
        "source_run_url": run_url,
        "count": len(coupons),
        "coupons": coupons,
    }, ensure_ascii=False, indent=1)
    tmp = OUT.with_suffix(".json.tmp")
    tmp.write_text(payload, encoding="utf-8")
    json.loads(tmp.read_text(encoding="utf-8"))  # 可完整解析才切換
    os.replace(tmp, OUT)  # 原子發佈
    # 優惠內容實質變更（不含 updatedAt）才更新 sitemap 首頁 lastmod
    def _norm(rows):
        return sorted(json.dumps(r, ensure_ascii=False, sort_keys=True) for r in rows)
    if _norm(old_coupons) != _norm(coupons):
        update_sitemap_home_lastmod(now.date().isoformat())
    CHECKPOINT.unlink(missing_ok=True)
    print(f"已寫入 {OUT}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
