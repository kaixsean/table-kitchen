# US-5 月結扣款與匯出：測試情境與實作計畫

## Context
US-4（取餐登記）已完成。依需求清單順序進行 US-5：管理員選期間（含頭尾），系統依每筆訂單「單價 − 補助（最低 0）」算出每位員工的應扣款，並可下載 CSV。沿用前面的做法：先列測試情境 → 寫測試（應失敗）→ commit → 實作 → commit。

依 AGENT.md「一次只做一個 US」：US-6 的種子異常單（員工或品項不存在、重複單非首筆）排除先不做。本 US 的精確金額測試使用沒有異常單的期間（12/01–12/02、12/08–12/09），有異常單的期間只驗證不會出錯。

## 驗收條件（使用者訂定）

| # | 驗收條件 | 對應測試 |
|---|---|---|
| 1 | 按「下載 CSV」可下載 CSV 檔，內容含員工編號、姓名、單位、份數（應扣款總餐數）、扣款合計；未取照扣、已取消不扣 | S1–S5、A42、A43、A46、E33、E34 |
| 2 | 有管理員頁面可以處理月結 | A42、E33、E35 |
| 3 | 只有管理員能操作（下拉選單選「管理員」身分，不做帳密登入） | A44、E35 |

## 規則（依 README 需求清單與決策紀錄）
- 期間依「供餐日」篩選，包含頭尾兩天（12-08 決策）。
- 每筆扣款＝單價 − 補助，最低 0；補助依員工身分查 `data/subsidy.json`：正職 30、約聘 20、實習 0。
- 「已訂」「已取餐」「未取餐」都扣款，只有「已取消」不扣（12-08 決策）。
- 份數＝期間內該員工應扣款的訂單數；扣款合計＝這些訂單扣款的加總（12-08 決策）。
- 月結頁僅限下拉選單選定「管理員」身分時可操作，不做帳密登入（12-08 決策）。後端 API 也檢查身分，非管理員回 403。
- 以下為本 US 自訂，需求未規定：
  - 期間內沒有應扣款訂單的員工不列入。
  - 依員工編號排序。
  - CSV 為 UTF-8 加 BOM（Excel 開啟中文不亂碼），換行 `\r\n`，欄位含逗號、雙引號或換行時加雙引號。
  - CSV 檔名 `扣款_<起日>_<迄日>.csv`。
  - 起日晚於迄日回 400。

## 介面約定（測試依此撰寫）
- `src/store.js` 的 `loadSeed()` 與 store 增加 `subsidy`（讀 `data/subsidy.json`）。
- `src/settlement.js`：
  - `buildSettlement({ from, to, menu, staff, orders, subsidy })` → `{ from, to, rows, total }`
    - `rows`：`[{ staff, name, unit, count, amount }]`，依員工編號排序
    - `total`：`{ count, amount }`，所有列的加總
  - `toCsv(settlement)` → CSV 字串（含 BOM）。標題列：`員工編號,姓名,單位,份數,扣款合計`
- `GET /api/settlement?from=YYYY-MM-DD&to=YYYY-MM-DD&role=admin` → 200 上述 JSON
- `GET /api/settlement.csv?from=…&to=…&role=admin` → 200 `text/csv; charset=utf-8`，`Content-Disposition: attachment`，檔名如上
- 兩個 API 的錯誤：
  - 非管理員（`role` 不是 `admin`）→ 403 `FORBIDDEN`
  - 日期缺少或格式錯誤 → 400 `INVALID_DATE`
  - 起日晚於迄日 → 400 `INVALID_RANGE`
- 頁面 `/settlement.html`：
  - `#role`：身分下拉選單（「請選擇身分」、「管理員」與所有員工）；選「管理員」值為 `admin`
  - `#from`、`#to`：日期輸入框（`type="date"`）
  - `#calc-btn`：查詢；`#download-btn`：下載 CSV
  - 非管理員時，`#calc-btn`、`#download-btn`、`#from`、`#to` 停用，並顯示 `#admin-only`（「僅限管理員操作」）
  - `#settlement-table` 每列 `[data-staff="<員工編號>"]`，內含 `.count`、`.amount`；`#settlement-total` 顯示合計
- 首頁 `index.html` 加上連到 `/settlement.html` 的連結 `#settlement-link`。

## 測試資料（種子）
期間 12/01–12/02（沒有異常單）：

| 員工 | 身分 | 訂單 | 份數 | 扣款合計 |
|---|---|---|---|---|
| S007 | 正職 | O007 70（未取餐） | 1 | 40 |
| S012 | 約聘 | O011 80（已取餐）、O021 65（未取餐） | 2 | 105 |
| S018 | 正職 | O013 70 | 1 | 40 |
| S036 | 正職 | O019 75（未取餐） | 1 | 45 |
| S040 | 實習 | O022 65 | 1 | 65 |
| S047 | 約聘 | O009 70、O020 70、O027 65；O001（已取消）不算 | 3 | 145 |
| S048 | 正職 | O005 85 | 1 | 55 |
| S049 | 約聘 | O003 75 | 1 | 55 |
| S056 | 實習 | O023 70 | 1 | 70 |
| 合計 | | | 12 | 620 |

## 測試情境

### 規則單元測試 `tests/settlement.test.js`
| # | 情境 | 預期 |
|---|---|---|
| S1 | 12/01–12/02 種子資料 | 9 列，內容同上表，依員工編號排序，合計 12 份 620 元 |
| S2 | 未取照扣、已取消不扣 | S007、S036 的未取餐有扣；S047 的 O001（已取消）不算 |
| S3 | 補助依身分：正職 30、約聘 20、實習 0 | S048 85→55、S049 75→55、S056 70→70 |
| S4 | 期間含頭尾：12/01–12/01、12/02–12/02 | 兩段加總等於 12/01–12/02；只算 12/02 時 S012 為 1 份 45 |
| S5 | 單價低於補助（測試資料：單價 25 的正職） | 扣款 0，份數仍算 1 |
| S6 | `toCsv` | 開頭為 BOM；第一列為 `員工編號,姓名,單位,份數,扣款合計`；S012 列為 `S012,同仁12（虛構）,5A,2,105`；換行 `\r\n`；含逗號的姓名加雙引號 |
| S7 | 期間內沒有訂單（12/05–12/06） | `rows` 為空，合計 0 份 0 元 |

### API 測試 `tests/settlement.test.js`
| # | 情境 | 預期 |
|---|---|---|
| A42 | `GET /api/settlement?from=2026-12-01&to=2026-12-02&role=admin` | 200，同 S1 |
| A43 | `GET /api/settlement.csv`（同期間） | 200，`content-type` 含 `text/csv`，`content-disposition` 含 `attachment` 與 `扣款_2026-12-01_2026-12-02.csv`（URL 編碼），內容同 S6 |
| A44 | 不帶 role、`role=S001`、`role=` | JSON 與 CSV 都回 403 `FORBIDDEN` |
| A45 | 缺 from、`2026-13-01`、from 晚於 to | 400 `INVALID_DATE`／`INVALID_DATE`／`INVALID_RANGE` |
| A46 | now 12-08 10:00，S001（正職）訂 M1209B（85 元）後查 12/08–12/09；再取消後查 | 多一列 S001 1 份 55 元；取消後 S001 不在名單 |
| A47 | 有異常種子單的 12/03–12/05 | 200，不出錯（異常單的排除留到 US-6 驗證） |

### E2E `e2e/settlement.spec.js`
| # | 情境 | 預期 |
|---|---|---|
| E33 | 開 `/settlement.html`，身分選「管理員」，期間 12/01–12/02，按查詢 | 表格 9 列，S012 份數 2、扣款 105；合計 12 份 620 元 |
| E34 | 承 E33，按「下載 CSV」 | 下載檔名 `扣款_2026-12-01_2026-12-02.csv`，內容第一列為標題、含 `S012,同仁12（虛構）,5A,2,105` |
| E35 | 身分未選或選一般員工 S001 | 查詢、下載、日期欄位都停用，顯示「僅限管理員操作」 |
| E36 | 首頁點 `#settlement-link` | 到 `/settlement.html` |

## 實作結構（測試 commit 後再做）
- `src/store.js`：載入 `subsidy`
- `src/settlement.js`：`buildSettlement`、`toCsv`
- `src/app.js`：`GET /api/settlement`、`GET /api/settlement.csv`
- `public/settlement.html`、`public/settlement.js`：身分、期間、查詢、表格、下載
- `public/style.css`：月結頁樣式
- `public/index.html`：`#settlement-link`

## 執行順序與 commit
1. 新增 `docs/US-5-測試情境.md`
2. 寫 S1–S7、A42–A47、E33–E36，確認新測試失敗、既有測試仍通過
3. 回報並等使用者指示 commit：`docs: US-5 測試情境`、`test: US-5 月結扣款與匯出`
4. 使用者指示後再實作 → 全綠 → `feat: US-5 月結扣款與匯出`

## 驗證
- `npm test`：既有 126 個＋新增全綠
- `npm run test:e2e`：E1–E36 全綠
- 手動：開月結頁選「管理員」、期間 12/01–12/02，看合計 12 份 620 元；下載 CSV 用 Excel 開啟，中文正常顯示
