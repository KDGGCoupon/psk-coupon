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
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from pathlib import Path

BASE = "https://www.pizzahut.com.tw"
HEADERS = {
    "User-Agent": "Mozilla/5.0 (compatible; coupon-collector/1.0)",
    "Referer": BASE + "/promotions/?mode=cpSch&type=plu",
}
CONCURRENCY = 8
KNOWN_RANGES = [(16000, 17000), (92000, 95000)]
ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "data" / "coupons.json"
TZ = timezone(timedelta(hours=8))


def fetch(url, data=None, retries=3):
    for attempt in range(retries):
        req = urllib.request.Request(url, data=data, headers=HEADERS)
        try:
            with urllib.request.urlopen(req, timeout=30) as resp:
                return resp.read().decode("utf-8", "replace")
        except urllib.error.HTTPError as e:
            if e.code in (429, 500, 502, 503, 504) and attempt < retries - 1:
                time.sleep(2 ** attempt * 3)
                continue
            return None
        except Exception:
            if attempt < retries - 1:
                time.sleep(1 + attempt * 2)
                continue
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
    with ThreadPoolExecutor(CONCURRENCY) as ex:
        for code, result in ex.map(check_code, codes):
            if result:
                valid[code] = result
    return valid


def listed_codes():
    text = fetch(BASE + "/promotions/?mode=cpSch&type=plu") or ""
    return set(re.findall(r'data-plu="(\d{5})"', text))


PRICE_RE = re.compile(r"\$\s*([\d,]+)\s*(起)?")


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
    for line in lines[1:10]:  # lines[0] 是 <title>
        pm = re.fullmatch(r"\$\s*([\d,]+)", line)
        if pm:
            if price is None:
                price = int(pm.group(1).replace(",", ""))
            continue
        if line.startswith(name) or "Pizza Hut" in line or line in ("套餐說明", "注意事項"):
            continue
        if len(line) > 8 and not items:
            items = line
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
    page = fetch(f"{BASE}/order/?mode=step_2&type_id=1025&cno={code}")
    if not page:
        return None
    return parse_detail(code, page)


def main():
    t0 = time.time()
    listed = listed_codes()
    print(f"官網上架代碼 {len(listed)} 組: {sorted(listed)}", flush=True)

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
    print(f"有效代碼 {len(valid)} 組，抓明細中…", flush=True)

    coupons = []
    with ThreadPoolExecutor(CONCURRENCY) as ex:
        for item in ex.map(detail, sorted(valid)):
            if item:
                item["listed"] = item["code"] in listed
                coupons.append(item)
    coupons.sort(key=lambda c: (c["price"] is None, c["price"] or 0, c["code"]))
    print(f"明細完成 {len(coupons)} 張，耗時 {time.time()-t0:.0f}s", flush=True)

    if len(coupons) < 20:
        print("結果異常（<20 張），不覆寫舊資料", file=sys.stderr)
        return 1
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps({
        "updatedAt": datetime.now(TZ).isoformat(timespec="seconds"),
        "count": len(coupons),
        "coupons": coupons,
    }, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"已寫入 {OUT}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
