// US-4 取餐登記 E2E（E25–E32），情境見 docs/US-4-測試情境.md
//
// 頁面元素約定（/pickup.html）：
//   #current-meal        目前時段：午餐／晚餐／非取餐時段
//   #pickup-form         表單；#pickup-staff 員工編號輸入框；#pickup-btn 登記按鈕
//   #pickup-dialog       登記結果彈出視窗（<dialog>），data-type 為 success 或 error
//     .pickup-name / .pickup-meal / .pickup-item   成功時的姓名、餐別、品項
//     .pickup-message                              失敗時的訊息
//     #pickup-close                                關閉
//   #pickup-list [data-order="<訂單編號>"] .order-status   今日取餐狀況
//   首頁 #pickup-link    連到 /pickup.html
import { test, expect } from '@playwright/test';

async function resetAt(request, now) {
  expect((await request.post('/api/admin/reset')).ok()).toBeTruthy();
  expect((await request.put('/api/clock', { data: { now } })).ok()).toBeTruthy();
}

async function register(page, staff) {
  await page.locator('#pickup-staff').fill(staff);
  await page.locator('#pickup-btn').click();
  await expect(page.locator('#pickup-dialog')).toBeVisible();
}

async function closeDialog(page) {
  await page.locator('#pickup-close').click();
  await expect(page.locator('#pickup-dialog')).toBeHidden();
}

const dialog = (page) => page.locator('#pickup-dialog');
const rowStatus = (page, id) => page.locator(`#pickup-list [data-order="${id}"] .order-status`);

test('E25 首頁有連結到取餐登記頁', async ({ page, request }) => {
  await resetAt(request, '2026-12-08 12:00:00');
  await page.goto('/');

  await page.locator('#pickup-link').click();

  await expect(page).toHaveURL(/\/pickup\.html$/);
  await expect(page.locator('#pickup-staff')).toBeVisible();
});

test('E26 輸入員編，彈出該員工這一餐的餐點，清單變已取餐', async ({ page, request }) => {
  await resetAt(request, '2026-12-08 12:00:00');
  await page.goto('/pickup.html');
  await expect(rowStatus(page, 'O031')).toHaveText('已訂');

  await register(page, 'S011');

  await expect(dialog(page)).toHaveAttribute('data-type', 'success');
  await expect(dialog(page).locator('.pickup-name')).toHaveText('同仁11（虛構）');
  await expect(dialog(page).locator('.pickup-meal')).toHaveText('午餐');
  await expect(dialog(page).locator('.pickup-item')).toHaveText('素三杯飯');
  await closeDialog(page);
  await expect(rowStatus(page, 'O031')).toHaveText('已取餐');
});

test('E27 已取過再登記被拒', async ({ page, request }) => {
  await resetAt(request, '2026-12-08 12:00:00');
  await page.goto('/pickup.html');
  await register(page, 'S011');
  await closeDialog(page);

  await register(page, 'S011');

  await expect(dialog(page)).toHaveAttribute('data-type', 'error');
  await expect(dialog(page).locator('.pickup-message')).toContainText('已取');
});

test('E28 日期不符與查無今日紀錄分別提示', async ({ page, request }) => {
  await resetAt(request, '2026-12-08 12:00:00');
  await page.goto('/pickup.html');

  await register(page, 'S033');
  await expect(dialog(page)).toHaveAttribute('data-type', 'error');
  await expect(dialog(page).locator('.pickup-message')).toContainText('日期不符');
  await closeDialog(page);

  await register(page, 'S001');
  await expect(dialog(page)).toHaveAttribute('data-type', 'error');
  await expect(dialog(page).locator('.pickup-message')).toContainText('查無今日');
});

test('E29 非取餐時段：沒有訂單列出時段，有今天晚餐單提示晚餐時段', async ({ page, request }) => {
  await resetAt(request, '2026-12-08 15:00:00');
  await page.goto('/pickup.html');
  await expect(page.locator('#current-meal')).toHaveText('非取餐時段');

  await register(page, 'S001');
  await expect(dialog(page)).toHaveAttribute('data-type', 'error');
  await expect(dialog(page).locator('.pickup-message')).toContainText('時段');
  await closeDialog(page);

  await register(page, 'S044');
  await expect(dialog(page)).toHaveAttribute('data-type', 'error');
  await expect(dialog(page).locator('.pickup-message')).toHaveText('餐別不符（此為晚餐訂單，請於 17:00–20:00 領取）');
});

test('E30 過了取餐時間沒取的人顯示未取餐', async ({ page, request }) => {
  await resetAt(request, '2026-12-08 14:00:01');
  await page.goto('/pickup.html');

  for (const id of ['O030', 'O031', 'O032', 'O033', 'O036']) {
    await expect(rowStatus(page, id)).toHaveText('未取餐');
  }
  await expect(rowStatus(page, 'O037')).toHaveText('已訂');
});

test('E31 依現在時間顯示目前時段', async ({ page, request }) => {
  await resetAt(request, '2026-12-08 12:00:00');
  await page.goto('/pickup.html');
  await expect(page.locator('#current-meal')).toHaveText('午餐');

  await resetAt(request, '2026-12-08 18:00:00');
  await page.goto('/pickup.html');
  await expect(page.locator('#current-meal')).toHaveText('晚餐');
});

test('E32 只訂了今天另一餐：提示餐別不符與正確時段', async ({ page, request }) => {
  await resetAt(request, '2026-12-08 12:00:00');
  await page.goto('/pickup.html');

  await register(page, 'S044');

  await expect(dialog(page)).toHaveAttribute('data-type', 'error');
  await expect(dialog(page).locator('.pickup-message')).toContainText('晚餐');
  await expect(dialog(page).locator('.pickup-message')).toContainText('17:00');
});
