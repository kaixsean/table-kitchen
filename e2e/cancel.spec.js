// US-2 取消訂單 E2E（E11–E17），情境見 docs/US-2-測試情境.md
//
// 頁面元素約定（延續 order.spec.js）：
//   [data-item="<品項 id>"]  本人訂的那張卡片（class ordered）以 .cancel-btn 取代 .order-btn，逾期時停用
//   #my-orders               我的訂單清單（只列目前下拉選單員工的訂單）
//     [data-order="<訂單編號>"] 每筆訂單，內含：
//       .order-status        狀態文字：已訂／已取餐／未取餐／已取消
//       .cancel-btn          只有「已訂」顯示；逾期停用
//   #message                 操作結果訊息，data-type 為 success 或 error
import { test, expect } from '@playwright/test';

async function resetAt(request, now) {
  expect((await request.post('/api/admin/reset')).ok()).toBeTruthy();
  expect((await request.put('/api/clock', { data: { now } })).ok()).toBeTruthy();
}

async function openAs(page, staff) {
  await page.goto('/');
  await page.locator('#staff').selectOption(staff);
}

const card = (page, id) => page.locator(`[data-item="${id}"]`);
const row = (page, id) => page.locator(`#my-orders [data-order="${id}"]`);

async function orderViaUi(page, itemId) {
  await card(page, itemId).locator('.order-btn').click();
  await expect(page.locator('#message')).toHaveAttribute('data-type', 'success');
}

async function myOrderIds(request, staff) {
  const res = await request.get(`/api/orders?staff=${staff}`);
  return (await res.json()).map((o) => o.id);
}

test('E11 訂購後卡片按鈕變「取消」，我的訂單出現該筆', async ({ page, request }) => {
  await resetAt(request, '2026-12-08 10:00:00');
  await openAs(page, 'S001');
  await orderViaUi(page, 'M1209B');

  const c = card(page, 'M1209B');
  await expect(c.locator('.cancel-btn')).toBeEnabled();
  await expect(c.locator('.cancel-btn')).toHaveText('取消');
  await expect(c.locator('.order-btn')).toHaveCount(0);

  const [id] = await myOrderIds(request, 'S001');
  await expect(row(page, id)).toContainText('咖哩雞飯');
  await expect(row(page, id).locator('.order-status')).toHaveText('已訂');
  await expect(row(page, id).locator('.cancel-btn')).toBeEnabled();
});

test('E12 在卡片上取消：名額釋出、卡片恢復、同餐可再訂、清單顯示已取消', async ({ page, request }) => {
  await resetAt(request, '2026-12-08 10:00:00');
  await openAs(page, 'S001');
  await orderViaUi(page, 'M1209B');
  const [id] = await myOrderIds(request, 'S001');
  const c = card(page, 'M1209B');
  await expect(c.locator('.remaining')).toHaveText('29');

  await c.locator('.cancel-btn').click();

  await expect(page.locator('#message')).toHaveAttribute('data-type', 'success');
  await expect(page.locator('#message')).toContainText('取消');
  await expect(c.locator('.remaining')).toHaveText('30');
  await expect(c).not.toHaveClass(/\bordered\b/);
  await expect(c.locator('.order-btn')).toBeEnabled();
  await expect(c.locator('.status')).toHaveText('');
  await expect(card(page, 'M1209A').locator('.order-btn')).toBeEnabled();
  await expect(row(page, id).locator('.order-status')).toHaveText('已取消');
  await expect(row(page, id).locator('.cancel-btn')).toHaveCount(0);
});

test('E13 從我的訂單取消種子訂單 O034', async ({ page, request }) => {
  // 種子：S033 已訂 12/9 午餐 M1209A（O034）
  await resetAt(request, '2026-12-08 10:00:00');
  await openAs(page, 'S033');
  const c = card(page, 'M1209A');
  await expect(c.locator('.remaining')).toHaveText('39');
  await expect(row(page, 'O034').locator('.order-status')).toHaveText('已訂');

  await row(page, 'O034').locator('.cancel-btn').click();

  await expect(page.locator('#message')).toHaveAttribute('data-type', 'success');
  await expect(row(page, 'O034').locator('.order-status')).toHaveText('已取消');
  await expect(row(page, 'O034').locator('.cancel-btn')).toHaveCount(0);
  await expect(c.locator('.remaining')).toHaveText('40');
  await expect(c.locator('.order-btn')).toBeEnabled();
  await expect(card(page, 'M1209B').locator('.order-btn')).toBeEnabled();
});

test('E14 16:00:00 起，卡片與我的訂單的取消按鈕都停用', async ({ page, request }) => {
  await resetAt(request, '2026-12-08 16:00:00');
  await openAs(page, 'S033');

  await expect(card(page, 'M1209A').locator('.cancel-btn')).toBeDisabled();
  await expect(row(page, 'O034').locator('.cancel-btn')).toBeDisabled();
  await expect(row(page, 'O034').locator('.order-status')).toHaveText('已訂');
});

test('E15 畫面未更新時送出逾期取消：顯示後端拒絕原因並更新畫面', async ({ page, request }) => {
  await resetAt(request, '2026-12-08 15:59:59');
  await openAs(page, 'S033');
  const c = card(page, 'M1209A');
  await expect(c.locator('.cancel-btn')).toBeEnabled();

  await request.put('/api/clock', { data: { now: '2026-12-08 16:00:00' } });
  await c.locator('.cancel-btn').click();

  await expect(page.locator('#message')).toHaveAttribute('data-type', 'error');
  await expect(page.locator('#message')).toContainText('截止');
  await expect(c.locator('.cancel-btn')).toBeDisabled();
  await expect(c.locator('.remaining')).toHaveText('39');
  await expect(row(page, 'O034').locator('.order-status')).toHaveText('已訂');
  await expect(row(page, 'O034').locator('.cancel-btn')).toBeDisabled();
});

test('E16 身分不符：後端拒絕並顯示原因；切換身分後看不到別人的單', async ({ page, request }) => {
  await resetAt(request, '2026-12-08 10:00:00');
  await openAs(page, 'S001');
  await orderViaUi(page, 'M1209B');
  const [id] = await myOrderIds(request, 'S001');

  // 模擬送出的身分與訂單員工不符
  await page.route('**/api/orders/*/cancel', (route) =>
    route.continue({ postData: JSON.stringify({ staff: 'S002' }) }));
  await card(page, 'M1209B').locator('.cancel-btn').click();

  await expect(page.locator('#message')).toHaveAttribute('data-type', 'error');
  await expect(page.locator('#message')).toContainText('只能取消自己的訂單');
  await expect(row(page, id).locator('.order-status')).toHaveText('已訂');
  await expect(card(page, 'M1209B').locator('.remaining')).toHaveText('29');

  await page.unroute('**/api/orders/*/cancel');
  await page.locator('#staff').selectOption('S002');
  await expect(row(page, id)).toHaveCount(0);
  await expect(card(page, 'M1209B').locator('.cancel-btn')).toHaveCount(0);
});

test('E17 額滿品項取消後釋出名額，其他同仁可訂', async ({ page, request }) => {
  // M1209E 限量 10，種子已有 1 筆（S042）；API 訂 8 筆，S009 由畫面訂最後一份
  await resetAt(request, '2026-12-08 10:00:00');
  for (const staff of ['S001', 'S002', 'S003', 'S004', 'S005', 'S006', 'S007', 'S008']) {
    const res = await request.post('/api/orders', { data: { staff, item: 'M1209E' } });
    expect(res.status()).toBe(201);
  }
  await openAs(page, 'S009');
  await orderViaUi(page, 'M1209E');
  const c = card(page, 'M1209E');
  await expect(c.locator('.remaining')).toHaveText('0');

  await c.locator('.cancel-btn').click();
  await expect(page.locator('#message')).toHaveAttribute('data-type', 'success');
  await expect(c.locator('.remaining')).toHaveText('1');

  await page.locator('#staff').selectOption('S010');
  await expect(c.locator('.order-btn')).toBeEnabled();
  await expect(c.locator('.status')).toHaveText('');
});
