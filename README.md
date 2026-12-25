# PSK 必勝客優惠代碼

台灣必勝客優惠代碼整理站，邏輯比照 KDGG 肯德雞雞：每天自動掃描必勝客官網系統的 5 位數優惠代碼，整理成可搜尋、篩選的靜態頁面。非官方網站，與必勝客（富利餐飲）無關。

## 架構

- `index.html` + `assets/app.js` + `assets/style.css`：靜態站本體（手機優先、無框架）
- `data/coupons.json`：爬蟲產生的優惠券資料
- `scripts/fetch_coupons.py`：爬蟲（Python 3 標準函式庫，無第三方套件）
  - 驗證代碼：POST `https://www.pizzahut.com.tw/order/?m=ajax`（mode=get_dgtAll, dType=plu, txtPLU=代碼）
  - 明細：GET `/order/?mode=step_2&type_id=1025&cno=代碼` 解析名稱、價格、內容與外帶/外送/平日/APP 限制
  - 已知熱區 16000–16999、92000–94999 全掃，其餘每 100 組抽樣探測新熱區
  - 結果異常（<20 張）不覆寫舊資料
- `.github/workflows/update.yml`：每天台灣時間 00:00 自動更新資料並 commit

## 上線步驟（GitHub Pages）

兩種放法擇一：

### A. 同帳號新 repo（推薦，網址 kdggcoupon.github.io/psk-coupon/）

1. 到 https://github.com/new 建新 repo，名稱填 `psk-coupon`，選 Public
2. 把本資料夾所有檔案上傳（手機上傳要分批：根目錄、assets/、data/、scripts/、.github/workflows/，隱藏資料夾 .github 要另外傳 update.yml 到 `.github/workflows` 路徑）
3. repo 的 Settings → Pages → Deploy from a branch → main / (root) → Save
4. Settings → Actions → General → Workflow permissions 選 Read and write permissions → Save
5. 等一分鐘，開 https://kdggcoupon.github.io/psk-coupon/ 確認
6. `robots.txt`、`sitemap.xml` 已先以 psk-coupon 網址寫好；到 Google Search Console 新增資源並提交 sitemap

### B. 併入 KDGG 站（網址 kdggcoupon.github.io/psk/）

把本資料夾內容放進 KDGGCoupon.github.io repo 的 `psk/` 子資料夾；自動更新 workflow 要改路徑（working-directory 與 git add 路徑加 psk/ 前綴）。robots.txt/sitemap.xml 需改成 psk/ 網址。

## 篩選分類（2026-12-25 定案）

1. 怎麼吃（外帶/外送/APP專屬＋平日/晚間限定/官網上架）2. 比薩種類（尺寸/餅皮/口味）3. 小菜種類 4. 有沒有送飲料（單選）5. 優惠型態（買送/半價折扣/套餐組）6. 價格（單選）7. 排除（不要海鮮/辣/芝心等）。同組多選是「或」、跨組是「且」，chips 附張數、無資料自動隱藏。

## 之後可加

- 吉祥物 logo：圖片放 `assets/logo.png`，index.html 表頭註解處換上 img 標籤
- Google Analytics：評估 ID 加進 index.html 的 head（比照 KDGG）
