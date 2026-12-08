# US-2 取消訂單：測試情境與實作計畫

## Context
US-1（訂餐）已完成並 commit。依需求清單順序進行 US-2：同仁在截止前可取消自己的訂單並釋出名額；截止後、或下拉選單身分與訂單員工不符時要拒絕。沿用 US-1 的做法：先列測試情境 → 寫測試（應失敗）→ commit → 實作（實作時不看測試）→ commit。

已定案：
- 取消入口：「已訂購」卡片上的按鈕變成「取消」＋ 上方「我的訂單」清單（每筆有取消按鈕，截止後停用）
- 身分不符：後端比對下拉選單員工與訂單員工，不符回 403；前端只顯示自己的單，錯誤訊息以 E2E 改寫請求的方式驗證

## 驗收條件（使用者訂定）

| # | 驗收條件 | 對應測試 |
|---|---|---|
| 1 | 不能取消別人的訂單 | R12、A15、E16 |
| 2 | 可以取消自己的訂單 | R10、A12、A13、A16、E11、E12、E13 |
| 3 | 截止前才可以取消，截止後無法取消 | R10、R11、R14、A14、E14、E15 |
| 4 | 成功取消後，餐點數量恢復（加回一份） | A12、A16、A18、E12、E13、E17 |
| 5 | 只有狀態為「已訂」的訂單可以取消（12-08 決策） | R15、A20 |

其餘測試（R13、A17、A19）為輔助：重複取消、輸入錯誤、我的訂單清單與 `orderId` 欄位。

## 規則（依 README 決策紀錄）
- 截止與 US-1 相同：供餐前一日曆天 16:00:00（含）起拒絕取消（沿用 `src/rules.js` 的 `deadlineOf`／`isExpired`）。
- 比對「目前下拉選單員工編號」與「訂單員工編號」，不符拒絕。
- 取消 = 把訂單狀態改成「已取消」（保留紀錄，供 US-5 扣款判斷），不刪除。
- 取消後名額釋出：`remainingOf` 本來就不算已取消，不需改規則。
- 取消後可重新訂同日同餐（US-1 決策，`findDuplicate` 已排除已取消）。
- 只有狀態為「已訂」的訂單可取消（12-08 決策：僅限「已訂購」且未超過截止時間）。「已取餐／未取餐」即使時間在截止前（例如模擬時間調回過去）也拒絕。
- 檢查順序：訂單不存在 → 身分不符 → 已取消 → 逾期 → 狀態非已訂；同時違反回報一項即可。

## 介面約定（測試依此撰寫）
- `src/rules.js` 新增 `validateCancel({ staffId, order, item, now })` → `{ ok }` 或 `{ ok:false, code, message }`
- `POST /api/orders/:id/cancel`，body `{ staff }`
  - 200 `{ order, item }`（item 為更新後的菜單狀態）
  - 400 `BAD_REQUEST`（缺 staff）／404 `ORDER_NOT_FOUND`／403 `NOT_OWNER`／409 `ALREADY_CANCELLED`／409 `DEADLINE_PASSED`／409 `NOT_CANCELLABLE`（狀態非已訂）
- `GET /api/orders?staff=` → 該員工的訂單（含 `itemName`、`date`、`meal`、`price`、`status`、`deadline`、`cancellable`），依供餐日排序；不帶 staff 回空陣列
- `GET /api/menu` 的品項多一個 `orderId`（`ordered` 為 true 時為該訂單編號，否則 null）
- 前端元素：
  - 卡片 `[data-item]` 上 `ordered` 時顯示 `.cancel-btn`（取代 `.order-btn`），逾期時停用
  - `#my-orders` 清單，每筆 `[data-order="<訂單編號>"]`，內含 `.order-status`（狀態文字）、`.cancel-btn`（僅「已訂」顯示，逾期停用）
  - 結果訊息沿用 `#message`（`data-type` success／error）

## 測試情境

### 規則單元測試 `tests/cancel.test.js`（與 API 測試同檔）
| # | 情境 | 預期 |
|---|---|---|
| R10 | 本人「已訂」，now 12-08 15:59:59 取消 12/9 的單 | ok |
| R11 | now 12-08 16:00:00／16:00:01 | `DEADLINE_PASSED` |
| R12 | 下拉選單員工與訂單員工不同（截止前） | `NOT_OWNER` |
| R13 | 訂單已是「已取消」 | `ALREADY_CANCELLED` |
| R14 | 「已取餐」的過去訂單 | 被拒（`DEADLINE_PASSED`） |
| R15 | 本人「已取餐」／「未取餐」，時間在截止前 | `NOT_CANCELLABLE` |

### API 測試 `tests/cancel.test.js`（新檔）
| # | 情境 | 預期 |
|---|---|---|
| A12 | now 12-08 10:00，S001 訂 M1209B 後取消 | 200，狀態「已取消」，訂單仍在（未刪除），剩餘 29 → 30，`ordered` 變 false |
| A13 | 取消後再訂同日同餐 | 201 |
| A14 | 12-08 16:00:00 取消 | 409 `DEADLINE_PASSED`，狀態與剩餘不變 |
| A15 | S002 取消 S001 的單 | 403 `NOT_OWNER`，狀態與剩餘不變 |
| A16 | 種子：S033 取消 O034（M1209A），now 12-08 10:00 | 200，M1209A 剩餘 39 → 40 |
| A17 | 訂單不存在／缺 staff／重複取消 | 404 `ORDER_NOT_FOUND`／400／409 `ALREADY_CANCELLED` |
| A18 | quota=1 測試資料：S001 訂滿後取消 | 剩餘 0 → 1、`full` 變 false，S002 可訂 |
| A19 | `GET /api/orders?staff=S033` | 只含 S033 的單，欄位齊全，`cancellable` 依截止時間；`GET /api/menu?staff=S033` 的 M1209A `orderId` 為 O034 |
| A20 | 模擬時間 12-01 10:00：S037 取消種子 O002（已取餐）、S044 取消 O008（未取餐） | 409 `NOT_CANCELLABLE`，狀態不變；我的訂單 `cancellable` 為 false |

### E2E `e2e/cancel.spec.js`（新檔）
| # | 情境 | 預期 |
|---|---|---|
| E11 | S001 訂 M1209B | 卡片按鈕變「取消」且可按；我的訂單出現該筆，狀態「已訂」 |
| E12 | 在卡片按「取消」 | 成功訊息、剩餘 29 → 30、卡片恢復一般外觀可再訂、同餐其他品項恢復可訂；我的訂單該筆狀態「已取消」且無取消按鈕 |
| E13 | S033 從我的訂單取消種子 O034 | 同 E12 的效果（M1209A 剩餘 39 → 40） |
| E14 | 12-08 16:00:00 選 S033 | 卡片與我的訂單的取消按鈕皆停用 |
| E15 | 15:59:59 開頁，改時間到 16:00:00 後按取消（畫面過期） | 顯示後端錯誤（含「截止」），畫面更新為不可取消，狀態仍「已訂」 |
| E16 | S001 開頁，攔截取消請求把 staff 改成 S002 | 顯示「只能取消自己的訂單」錯誤；切換成 S002 時我的訂單不顯示 S001 的單 |
| E17 | M1209E 訂到 0（同 E7），S009 取消 | 剩餘 0 → 1；切換 S010 可訂 |

## 實作結構（測試 commit 後再做，實作時不看測試）
- `src/rules.js`：新增 `validateCancel`；匯出 `findOrderOf`（或在 app 內）供 `orderId` 使用
- `src/app.js`：新增 `GET /api/orders`、`POST /api/orders/:id/cancel`；`menuView` 加 `orderId`
- `public/index.html`：新增 `#my-orders` 區塊
- `public/app.js`：卡片依 `ordered` 顯示取消按鈕；載入並渲染我的訂單；取消後重新取得菜單與訂單
- `public/style.css`：我的訂單清單、取消按鈕樣式

## 執行順序與 commit
1. 新增 `docs/US-2-測試情境.md`（本計畫的規則、介面、情境）
2. 寫 R10–R14、A12–A19、E11–E17，跑一次確認新測試失敗、既有測試仍通過
3. 回報並等使用者指示 commit：`test: US-2 取消訂單測試`、`docs: US-2 測試情境`
4. 使用者指示後再實作（不看測試）→ 全綠 → `feat: US-2 取消訂單 API 與頁面`

## 驗證
- `npm test`：既有 39 個＋新增全綠
- `npm run test:e2e`：E1–E17 全綠
- 手動：模擬時間 12-08 10:00 選 S033，在卡片或我的訂單取消 M1209A，看剩餘回升、可改訂其他品項；切 16:00:00 看取消按鈕停用
