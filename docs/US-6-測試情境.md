# US-6 種子資料檢查：測試情境與實作計畫

## Context
US-5（月結扣款）已完成。依需求清單順序進行 US-6：啟動或重置時檢查 `orders_seed.json` 的員工、品項、重複、限量問題，管理員在 `/admin.html` 看到問題清單；異常單（員工或品項不存在、重複單非首筆）不計入名額、備餐與扣款，且不可取餐；超量只列警示不排除。沿用前面的做法：先列測試情境 → 寫測試（應失敗）→ commit → 實作 → commit。

前面 US-1～US-5 都把異常單的排除留到本 US，本 US 要回頭讓名額、備餐單、取餐、月結都排除異常單。

## 驗收條件（使用者訂定）

| # | 驗收條件 | 對應測試 |
|---|---|---|
| 1 | 有管理介面可以列出問題清單 | C1、A48、A49、A51、E37、E38、E39 |
| 2 | 異常單（不存在、重複非首筆）不計入名額、備餐與扣款且不可取餐，並在清單列出 | C2、C6、C7、C9、A50、A52、A53、A54、E37、E40 |
| 3 | 重複單以 `ordered_at` 最早者為首筆 | C3、C4、C8 |
| 4 | 超量僅列警示不排除 | C5、A50、E37 |
| 5 | 明顯標示異常 | E37、E41 |

## 規則（依 README 需求清單與決策紀錄）
- 檢查時機：建立 store（伺服器啟動）與重置（`POST /api/admin/reset`）時。
- 異常單（排除）：
  - 員工不存在（`staff.json` 沒有該員工編號）
  - 品項不存在（`menu.json` 沒有該品項）
  - 重複單非首筆：同人、同日、同餐、狀態都不是「已取消」的訂單有兩筆以上時，`ordered_at` 最早者為首筆，其餘為異常。已取消的單不參與比對；員工或品項不存在的單也不參與（已經是異常）。
- 超過限量（警示，不排除）：排除異常單後，品項的非已取消訂單數大於 `quota`，列一筆警示，寫出超過幾份。
- 異常單的影響：
  - 不佔名額（剩餘份數不算）、不算同日同餐重複
  - 不列入廚房備餐單
  - 不列入月結扣款
  - 不能取餐登記，也不出現在今日取餐狀況，逾時也不標記未取餐
- 問題清單依類型排序：員工不存在 → 品項不存在 → 重複訂購 → 超過限量；同類依訂單編號或品項編號排序。
- 明顯標示：
  - 異常單：紅色、標籤「異常・已排除」，並寫出影響「不計入名額、備餐、扣款，不可取餐」
  - 超量：黃色、標籤「警示・未排除」
- 管理頁比照 US-5：下拉選單選「管理員」才能看，不做帳密登入；API 非管理員回 403。

## 介面約定（測試依此撰寫）
- `src/seedcheck.js`：`checkSeed({ menu, staff, orders })` → `{ issues, excluded }`
  - `excluded`：異常單的訂單編號陣列（依編號排序）
  - `issues`：`[{ type, label, order, staff, item, excluded, message }]`
    | type | label | order | excluded | 其他欄位 |
    |---|---|---|---|---|
    | `STAFF_NOT_FOUND` | 員工不存在 | 訂單編號 | true | |
    | `ITEM_NOT_FOUND` | 品項不存在 | 訂單編號 | true | |
    | `DUPLICATE` | 重複訂購 | 非首筆的訂單編號 | true | `first`：首筆編號 |
    | `OVER_QUOTA` | 超過限量 | null | false | `quota`、`count`、`over` |
- store：建立與 `reset()` 時執行 `checkSeed`，把異常單標記 `anomaly: true`，並保存 `store.issues`。
- `GET /api/admin/issues?role=admin` → 200 `{ issues, excluded }`；非管理員 403 `FORBIDDEN`。
- 頁面 `/admin.html`：
  - `#role`：身分下拉選單（「請選擇身分」、「管理員」值為 `admin`、所有員工）
  - 非管理員：顯示 `#admin-only`（「僅限管理員操作」），不顯示清單
  - `#issue-list`：每筆 `[data-issue-type="<type>"]`，內含 `.issue-label`、`.issue-badge`、`.issue-message`
    - 異常單：class `excluded`，`.issue-badge` 文字「異常・已排除」，`.issue-effect` 文字「不計入名額、備餐、扣款，不可取餐」
    - 超量：class `warning`，`.issue-badge` 文字「警示・未排除」
  - `#issue-summary`：問題總數與排除筆數
- 首頁 `index.html` 加上連到 `/admin.html` 的連結 `#admin-link`。

## 測試資料（種子）
| 類型 | 訂單 | 內容 | 排除 |
|---|---|---|---|
| 員工不存在 | O040 | S061 訂 12/03 午餐 M1203B | 是 |
| 品項不存在 | O039 | S006 訂 M1205A | 是 |
| 重複訂購 | O038 | S037 12/04 午餐 M1204C，首筆為 O002（`ordered_at` 較早） | 是 |
| 超過限量 | — | M1208C 素三杯飯 12/08 午餐，限量 3、有效 4，超過 1 | 否 |

排除前後的差異：

| 項目 | 排除前 | 排除後 |
|---|---|---|
| M1203B 剩餘份數 | 29 | 30 |
| M1204C 剩餘份數 | 17 | 18 |
| M1208C 剩餘份數 | 0 | 0（超量不排除） |
| 12/03 午餐備餐 | 5 份（含 S061） | 4 份，M1203B 0 份 |
| 12/04 午餐備餐 M1204C | 3 份（S037 兩次） | 2 份 |
| 12/03–12/05 月結 S037 | 2 份 $80 | 1 份 $40 |
| 12/03–12/05 月結 S061 | 1 份 $85 | 不列入 |
| 12/03–12/05 月結合計 | 14 份 $685 | 12 份 $560 |

## 測試情境

### 規則單元測試 `tests/seedcheck.test.js`
| # | 情境 | 預期 |
|---|---|---|
| C1 | 種子資料 | `excluded` 為 `['O038', 'O039', 'O040']`；`issues` 4 筆，類型依序為員工不存在、品項不存在、重複訂購、超過限量 |
| C2 | 員工、品項不存在 | O040（S061）、O039（M1205A）各一筆，`excluded: true`，訊息含訂單與員工／品項編號 |
| C3 | 重複訂購以 `ordered_at` 最早為首筆 | O038 為非首筆、`first` 為 O002，訊息含 O002 |
| C4 | 測試資料：同人同日同餐 3 筆，`ordered_at` 與編號順序相反；另一筆已取消 | 最早的為首筆，其餘兩筆排除；已取消的不參與 |
| C5 | 超過限量 | M1208C：`quota` 3、`count` 4、`over` 1、`excluded: false`；排除異常單後才比較（測試資料：限量 1、一筆正常一筆重複 → 不算超量） |
| C6 | `remainingOf`、`findDuplicate` 遇到 `anomaly: true` 的訂單 | 不算名額、不算重複 |
| C7 | 測試資料：員工與品項皆不存在的一筆訂單 | 列 2 個問題（員工不存在、品項不存在），只排除 1 筆 |
| C8 | 測試資料：`ordered_at` 相同的兩筆；另一組重複為「已取餐」與「未取餐」 | 時間相同以編號小者為首筆；已取餐、未取餐也算重複，較晚者排除 |
| C9 | `markNoShows` 遇到 `anomaly: true` 的「已訂」訂單，時段已過 | 正常單標記「未取餐」，異常單維持「已訂」 |

### API 測試 `tests/seedcheck.test.js`
| # | 情境 | 預期 |
|---|---|---|
| A48 | `GET /api/admin/issues?role=admin` | 200，同 C1 |
| A49 | 不帶 role、`role=S001` | 403 `FORBIDDEN` |
| A50 | `GET /api/menu`（now 12-01 08:00） | M1203B 剩餘 30、M1204C 剩餘 18；M1208C 仍為 0 |
| A51 | 重置（`POST /api/admin/reset`）後 | 問題清單相同，異常單仍被排除 |
| A52 | `GET /api/kitchen?date=2026-12-03`、`2026-12-04` | 12/03 午餐 4 份、沒有 S061；12/04 午餐 M1204C 2 份、S037 只出現一次 |
| A53 | `GET /api/settlement?from=2026-12-03&to=2026-12-05&role=admin` | S037 1 份 $40、沒有 S061、合計 12 份 $560 |
| A54 | 測試資料：今天午餐 S001 有兩筆「已訂」（重複）；now 12:00 登記兩次 | 第一次 200 登記首筆；第二次 409 `ALREADY_PICKED_UP`（非首筆不能再取）；今日取餐狀況只列首筆 |

### E2E `e2e/admin.spec.js`
| # | 情境 | 預期 |
|---|---|---|
| E37 | 開 `/admin.html` 選「管理員」 | 清單 4 筆；3 筆有 `excluded` class、標籤「異常・已排除」、寫出影響；超過限量 1 筆有 `warning` class、標籤「警示・未排除」；摘要寫 4 個問題、排除 3 筆 |
| E38 | 未選或選一般員工 | 顯示「僅限管理員操作」，不顯示清單 |
| E39 | 首頁點 `#admin-link` | 到 `/admin.html` |
| E40 | 備餐單選 12/04 | 午餐素咖哩飯 2 份，名單 S037 只有一列 |
| E41 | 異常與警示外觀不同 | 異常列與警示列的背景色不同，且都和一般文字的背景不同 |

## 實作結構（測試 commit 後再做）
- `src/seedcheck.js`：`checkSeed`
- `src/store.js`：建立與重置時檢查並標記 `anomaly`、保存 `issues`
- `src/rules.js`：有效訂單排除 `anomaly`（名額、重複、本人已訂）
- `src/kitchen.js`、`src/settlement.js`、`src/pickup.js`：排除 `anomaly`
- `src/app.js`：`GET /api/admin/issues`
- `public/admin.html`、`public/admin.js`、`public/style.css`：管理頁
- `public/index.html`：`#admin-link`

## 執行順序與 commit
1. 新增 `docs/US-6-測試情境.md`
2. 寫 C1–C9、A48–A54、E37–E41，確認新測試失敗、既有測試仍通過
3. 回報並等使用者指示 commit：`docs: US-6 測試情境`、`test: US-6 種子資料檢查`
4. 使用者指示後再實作 → 全綠 → `feat: US-6 種子資料檢查`

## 驗證
- `npm test`：既有 143 個＋新增全綠
- `npm run test:e2e`：E1–E41 全綠
- 手動：開 `/admin.html` 選「管理員」看 4 筆問題，異常為紅色、警示為黃色；到備餐單看 12/04 素咖哩飯 2 份；月結查 12/03–12/05 合計 12 份 $560
