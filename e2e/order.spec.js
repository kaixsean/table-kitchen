// US-1 前端 E2E（E1–E10），情境見 docs/US-1-測試情境.md
//
// 頁面元素約定：
//   #staff                員工下拉選單（value 為員工編號）
//   #sim-time, #apply-time 模擬現在時間的輸入欄與套用按鈕（格式 YYYY-MM-DD HH:mm:ss）
//   [data-item="<品項 id>"] 品項卡片；目前員工實際訂購的那張卡片帶有 class "ordered"，外觀與其他卡片不同。內含：
//       .remaining        剩餘份數（純數字）
//       .order-btn        訂購按鈕，不可訂時為 disabled
//       .status           不可訂的原因：已訂購（自己訂的那項）／已截止／額滿／本餐已訂（同餐其他品項）
//   #message              操作結果訊息，data-type 為 success 或 error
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

test('E1 16:00:00 起，隔天品項按鈕停用並標示「已截止」', async ({ page, request }) => {
  await resetAt(request, '2026-12-08 16:00:00');
  await openAs(page, 'S001');

  for (const id of ['M1209A', 'M1209B', 'M1209C', 'M1209D', 'M1209E']) {
    await expect(card(page, id).locator('.order-btn')).toBeDisabled();
    await expect(card(page, id).locator('.status')).toHaveText('已截止');
  }
});

test('E2 15:59:59 時，隔天品項仍可訂', async ({ page, request }) => {
  await resetAt(request, '2026-12-08 15:59:59');
  await openAs(page, 'S001');

  await expect(card(page, 'M1209B').locator('.order-btn')).toBeEnabled();
  await expect(card(page, 'M1209B').locator('.status')).toHaveText('');
});

test('E3 已額滿品項顯示剩餘 0、標示「額滿」且按鈕停用', async ({ page, request }) => {
  // M1208C 限量 3，種子已有 4 筆
  await resetAt(request, '2026-12-07 10:00:00');
  await openAs(page, 'S001');

  const c = card(page, 'M1208C');
  await expect(c.locator('.remaining')).toHaveText('0');
  await expect(c.locator('.status')).toHaveText('額滿');
  await expect(c.locator('.order-btn')).toBeDisabled();
});

test('E4 已訂同日同餐時：訂的那項標示「已訂購」並顯示取消按鈕，同餐其他品項標示「本餐已訂」並停用', async ({ page, request }) => {
  // 種子：S033 已訂 12/9 午餐 M1209A
  await resetAt(request, '2026-12-08 10:00:00');
  await openAs(page, 'S033');

  // 先等 S033 的菜單載入完成，避免檢查到選員工前的畫面
  await expect(card(page, 'M1209A').locator('.status')).toHaveText('已訂購');
  // US-2 起，自己訂的那項以可按的「取消」取代「訂購」
  await expect(card(page, 'M1209A').locator('.cancel-btn')).toBeEnabled();
  await expect(card(page, 'M1209A').locator('.order-btn')).toHaveCount(0);
  for (const id of ['M1209B', 'M1209C']) {
    await expect(card(page, id).locator('.order-btn')).toBeDisabled();
    await expect(card(page, id).locator('.status')).toHaveText('本餐已訂');
  }
  // 同一天晚餐不受影響
  await expect(card(page, 'M1209D').locator('.order-btn')).toBeEnabled();
});

test('E5 訂購成功：顯示成功訊息、剩餘減 1、同餐其他品項停用', async ({ page, request }) => {
  await resetAt(request, '2026-12-08 10:00:00');
  await openAs(page, 'S001');

  const c = card(page, 'M1209B');
  await expect(c.locator('.remaining')).toHaveText('30');
  await c.locator('.order-btn').click();

  await expect(page.locator('#message')).toHaveAttribute('data-type', 'success');
  await expect(page.locator('#message')).toContainText('咖哩雞飯');
  await expect(c.locator('.remaining')).toHaveText('29');
  // US-2：自己訂的那張卡片改為「取消」按鈕，不再有訂購按鈕
  await expect(c.locator('.order-btn')).toHaveCount(0);
  await expect(c.locator('.cancel-btn')).toBeVisible();
  await expect(c.locator('.status')).toHaveText('已訂購');
  await expect(card(page, 'M1209A').locator('.order-btn')).toBeDisabled();
  await expect(card(page, 'M1209A').locator('.status')).toHaveText('本餐已訂');
});

test('E6 畫面未更新時送出逾期訂單：顯示後端拒絕原因並重新整理狀態', async ({ page, request }) => {
  await resetAt(request, '2026-12-08 15:59:59');
  await openAs(page, 'S001');
  const c = card(page, 'M1209B');
  await expect(c.locator('.order-btn')).toBeEnabled();

  // 畫面開著的期間過了截止時間
  await request.put('/api/clock', { data: { now: '2026-12-08 16:00:00' } });
  await c.locator('.order-btn').click();

  await expect(page.locator('#message')).toHaveAttribute('data-type', 'error');
  await expect(page.locator('#message')).toContainText('截止');
  await expect(c.locator('.order-btn')).toBeDisabled();
  await expect(c.locator('.status')).toHaveText('已截止');
  await expect(c.locator('.remaining')).toHaveText('30');
});

test('E7 訂走最後一份後，剩餘顯示 0，其他同仁看到「額滿」', async ({ page, request }) => {
  // M1209E 限量 10，種子已有 1 筆（S042）；再用 API 訂 8 筆，剩 1 份
  await resetAt(request, '2026-12-08 10:00:00');
  for (const staff of ['S001', 'S002', 'S003', 'S004', 'S005', 'S006', 'S007', 'S008']) {
    const res = await request.post('/api/orders', { data: { staff, item: 'M1209E' } });
    expect(res.status()).toBe(201);
  }
  await openAs(page, 'S009');

  const c = card(page, 'M1209E');
  await expect(c.locator('.remaining')).toHaveText('1');
  await c.locator('.order-btn').click();

  await expect(page.locator('#message')).toHaveAttribute('data-type', 'success');
  await expect(c.locator('.remaining')).toHaveText('0');
  // 訂到的本人看到的是「已訂購」
  await expect(c.locator('.status')).toHaveText('已訂購');

  // 換另一位同仁看，是額滿
  await page.locator('#staff').selectOption('S010');
  await expect(c.locator('.order-btn')).toBeDisabled();
  await expect(c.locator('.status')).toHaveText('額滿');
});

test('E8 在頁面上設定模擬時間，菜單依新時間更新', async ({ page, request }) => {
  await resetAt(request, '2026-12-08 15:59:59');
  await openAs(page, 'S001');
  await expect(card(page, 'M1209B').locator('.order-btn')).toBeEnabled();

  await page.locator('#sim-time').fill('2026-12-08 16:00:00');
  await page.locator('#apply-time').click();

  await expect(card(page, 'M1209B').locator('.order-btn')).toBeDisabled();
  await expect(card(page, 'M1209B').locator('.status')).toHaveText('已截止');
});

test('E9 過了截止時間，自己訂的那項仍標示「已訂購」，其他品項標示「已截止」', async ({ page, request }) => {
  // 種子：S033 已訂 12/9 午餐 M1209A
  await resetAt(request, '2026-12-08 16:00:00');
  await openAs(page, 'S033');

  await expect(card(page, 'M1209A').locator('.status')).toHaveText('已訂購');
  await expect(card(page, 'M1209B').locator('.status')).toHaveText('已截止');
});

test('E10 自己訂購的品項卡片以不同外觀顯示，其他卡片與其他同仁不受影響', async ({ page, request }) => {
  await resetAt(request, '2026-12-08 10:00:00');
  await openAs(page, 'S001');

  const target = card(page, 'M1209B');
  const sameMeal = card(page, 'M1209A');
  await expect(target).not.toHaveClass(/\bordered\b/);

  // 樣式比較：背景色與邊框色
  const look = (locator) => locator.evaluate((el) => {
    const s = getComputedStyle(el);
    return { background: s.backgroundColor, border: s.borderTopColor };
  });
  const before = await look(target);

  await target.locator('.order-btn').click();
  await expect(page.locator('#message')).toHaveAttribute('data-type', 'success');

  // 訂的那張卡片換上「已訂購」外觀
  await expect(target).toHaveClass(/\bordered\b/);
  const after = await look(target);
  expect(after).not.toEqual(before);

  // 同餐其他品項（本餐已訂）不使用已訂購外觀
  await expect(sameMeal).not.toHaveClass(/\bordered\b/);
  expect(await look(sameMeal)).not.toEqual(after);

  // 換另一位同仁看，同一張卡片不是已訂購外觀
  await page.locator('#staff').selectOption('S002');
  await expect(target.locator('.order-btn')).toBeEnabled();
  await expect(target).not.toHaveClass(/\bordered\b/);
});
