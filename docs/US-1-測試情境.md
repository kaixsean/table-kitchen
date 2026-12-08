# US-1 菜單與訂餐：測試情境與實作計畫

## Context
專案目前只有需求文件與 `data/*.json`，沒有程式碼。第一步是 US-1：同仁從下拉選單選身分後訂餐，系統要擋下「逾期／額滿／同日同餐重複」，成功後剩餘份數減 1。使用者要求先建立測試情境（測試先行），前後端都要處理：後端拒絕，前端顯示錯誤訊息並在 UI 上直接停用按鈕。

已定案：Node + Express + 原生 HTML/JS；資料放記憶體（啟動時從 `data/*.json` 載入）；時鐘可注入 + 網頁上有「模擬現在時間」；測試涵蓋後端 API（Vitest + Supertest）與前端 E2E（Playwright）。

依 AGENT.md「一次只做一個 US」：US-6 的異常單排除先不做，剩餘份數暫依決策紀錄＝quota − 非「已取消」訂單數，負數顯示為 0。

## 規則（依 README 決策紀錄）
- 截止：供餐日前一日曆天 16:00:00（含）起拒絕。時間一律以台北時間的牆上時鐘字串比較（`YYYY-MM-DD HH:mm:ss`），避免時區問題。
- 額滿：`remaining = max(0, quota − 該品項非已取消訂單數)`，為 0 則拒絕。
- 重複：同員工、同供餐日、同餐別已有非「已取消」訂單則拒絕；取消過可重訂。
- 同時違反多條時回報一項即可；檢查順序：逾期 → 額滿 → 重複。
- 成功：新增訂單 `{id: O041…, staff, item, ordered_at: now, status: "已訂"}`。

## 測試情境

### 後端 – 規則單元測試 `tests/rules.test.js`
| # | 情境 | 預期 |
|---|---|---|
| R1 | M1209A 截止點 | `2026-12-08 16:00:00` |
| R2 | 週一 12/14 的截止（日曆天） | `2026-12-13 16:00:00`（週日） |
| R3 | now = 12-08 15:59:59 | 未逾期 |
| R4 | now = 12-08 16:00:00 / 16:00:01 | 逾期 |
| R5 | 剩餘 = quota − 非取消數；已取消不算 | 正確數值 |
| R6 | 訂單數超過 quota（如種子 M1208C 3 份 4 單） | 剩餘 0 |
| R7 | 同日同餐已有「已訂／已取餐／未取餐」 | 重複 |
| R8 | 同日同餐只有「已取消」 | 不算重複 |
| R9 | 同日不同餐、或不同日同餐 | 不算重複 |

### 後端 – API 測試 `tests/api.test.js`（以 `createApp({data, clock})` 注入資料與時間）
| # | 情境 | 預期 |
|---|---|---|
| A1 | `GET /api/menu?staff=S001` | 每項含 `remaining`、`deadline`、`expired`、`full`、`alreadyOrdered`（同餐已訂）、`ordered`（就是訂的這項） |
| A2 | now 12-08 15:59:59，S001 訂 M1209B | 201，M1209B 剩餘 30 → 29 |
| A3 | now 12-08 16:00:00，S001 訂 M1209B | 409 `DEADLINE_PASSED`，剩餘不變，未新增訂單 |
| A4 | 測試資料 quota=1，第一人訂成功、第二人訂 | 第一筆 201 後剩餘 0、`full: true`；第二筆 409 `SOLD_OUT` |
| A5 | 種子資料 now 12-07 10:00，訂 M1208C | 409 `SOLD_OUT` |
| A6 | 種子 S033 已訂 M1209A，now 12-08 10:00 再訂 M1209B | 409 `DUPLICATE` |
| A7 | 先訂後把該單改成「已取消」，再訂同日同餐 | 201 |
| A8 | 同人同日訂午餐後再訂晚餐 | 皆 201 |
| A9 | 員工或品項不存在、缺欄位 | 400 `STAFF_NOT_FOUND`／404 `ITEM_NOT_FOUND`／400 |
| A10 | `PUT /api/clock` 設定模擬時間；格式錯誤 | 菜單依新時間判斷逾期；400 |
| A11 | `POST /api/admin/reset` | 訂單還原為種子資料 |

### 前端 – E2E `e2e/order.spec.js`（Playwright；每個測試前呼叫 `POST /api/admin/reset` 並設定模擬時間）
| # | 情境 | 預期 |
|---|---|---|
| E1 | 模擬時間 12-08 16:00:00，看 12/9 品項 | 按鈕停用，標示「已截止」 |
| E2 | 模擬時間 12-08 15:59:59 | 12/9 品項可訂 |
| E3 | 模擬時間 12-07 10:00，看 M1208C | 剩餘 0、按鈕停用、標示「額滿」 |
| E4 | 選 S033，看 12/9 午餐 | M1209A 標示「已訂購」，顯示可按的「取消」按鈕（US-2 起）；其他品項標示「本餐已訂」且停用 |
| E5 | 選 S001 訂 M1209B | 顯示成功訊息，剩餘 30 → 29，同餐其他按鈕變停用 |
| E6 | 畫面顯示可訂，但先改模擬時間過截止後再按（模擬畫面過期） | 顯示後端錯誤訊息「已過訂餐截止時間…」，畫面重新整理 |
| E7 | M1209E 用 API 訂到剩 1，再由畫面訂走最後一份 | 剩餘顯示 0；本人標示「已訂購」，換人看標示「額滿」 |
| E8 | 在頁面的模擬時間欄位輸入 16:00:00 並套用 | 12/9 品項變成已截止 |
| E9 | 16:00:00 後選 S033 | M1209A 仍標示「已訂購」，其他品項標示「已截止」 |
| E10 | S001 訂 M1209B 後，再切換成 S002 | 訂的那張卡片帶 `ordered` class，背景／邊框與原本及同餐其他卡片不同；換 S002 看則恢復一般外觀 |

E6 用來確認：即使 UI 沒擋住，前端也會顯示後端的拒絕原因。

## 實作結構
- `package.json`：express；dev 用 vitest、supertest、@playwright/test。scripts：`start`、`test`、`test:e2e`
- `src/rules.js`：純函式 `deadlineOf(item)`、`isExpired(item, now)`、`remainingOf(item, orders)`、`findDuplicate(staffId, item, orders, menu)`、`validateOrder(...)` → `{ok}` 或 `{code, message}`
- `src/clock.js`：`systemClock`（輸出台北時間字串）與可覆寫的 demo clock
- `src/store.js`：從 `data/*.json` 讀入，回傳可變的記憶體資料；`reset()` 重新載入
- `src/app.js`：`createApp({store, clock})`，路由：
  - `GET /api/staff`
  - `GET /api/menu?staff=` → 依現在時間計算每項狀態
  - `POST /api/orders {staff, item}` → 201 或 409 `{code, message}`
  - `GET/PUT /api/clock`（設定或清除模擬時間）、`POST /api/admin/reset`
- `src/server.js`：啟動（port 3000）
- `public/index.html`、`public/app.js`、`public/style.css`：員工下拉選單、模擬時間欄位、依日期／餐別分組的菜單卡片（名稱、素食標示、單價、剩餘），按鈕依 `ordered`／`expired`／`full`／`alreadyOrdered` 停用並依序標示「已訂購／已截止／額滿／本餐已訂」；訊息區顯示成功或後端錯誤，送出後重新取得菜單
- `playwright.config.js`：`webServer` 啟動 `npm start`
- 更新 `AGENT.md` 的「技術架構」與「開發指令」

## 執行順序
1. 建專案骨架與相依套件（`npm i`、`npx playwright install chromium`）
2. 先寫 R、A 系列測試（此時應失敗）→ 實作 `rules.js`、`store.js`、`app.js` 至全部通過
3. 寫 E 系列測試 → 實作前端至全部通過
4. 更新 AGENT.md，回報結果後再由使用者決定是否 commit

## 驗證
- `npm test`：R1–R9、A1–A11 全綠
- `npm run test:e2e`：E1–E10 全綠
- 手動：`npm start` 開 http://localhost:3000，把模擬時間切 15:59:59／16:00:00 示範截止前後、看 M1208C 額滿、選 S033 看重複擋下
