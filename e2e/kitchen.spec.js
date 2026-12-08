// US-3 廚房備餐單 E2E（E18–E24），情境見 docs/US-3-測試情境.md
//
// 頁面元素約定（/kitchen.html）：
//   #kitchen-date                 日期輸入框（type="date"），選取後載入備餐單
//   #print-btn                    列印按鈕，呼叫 window.print()
//   [data-meal="午餐|晚餐"]       各餐區塊，內含：
//     [data-item="<品項 id>"] .item-count   品項份數
//     .meal-total / .meal-headcount         份數合計 / 名單人數
//     [data-unit="<單位>"] [data-staff="<員工編號>"]  名單列，內含 .staff-id、.staff-name、.item-name
//     .no-meal                              沒有供餐時顯示「本餐無供餐」
//   .no-print                     列印時隱藏
//   首頁 #kitchen-link            連到 /kitchen.html
import { test, expect } from '@playwright/test';

async function resetAt(request, now) {
  expect((await request.post('/api/admin/reset')).ok()).toBeTruthy();
  expect((await request.put('/api/clock', { data: { now } })).ok()).toBeTruthy();
}

async function openKitchen(page, date) {
  await page.goto('/kitchen.html');
  await page.locator('#kitchen-date').fill(date);
  await page.locator('#kitchen-date').dispatchEvent('change');
}

const meal = (page, name) => page.locator(`[data-meal="${name}"]`);
const itemCount = (page, mealName, itemId) => meal(page, mealName).locator(`[data-item="${itemId}"] .item-count`);

test('E18 午餐、晚餐分開顯示各品項份數與合計', async ({ page, request }) => {
  await resetAt(request, '2026-12-08 10:00:00');
  await openKitchen(page, '2026-12-08');

  await expect(meal(page, '午餐')).toBeVisible();
  await expect(meal(page, '晚餐')).toBeVisible();
  await expect(itemCount(page, '午餐', 'M1208C')).toHaveText('4');
  await expect(itemCount(page, '午餐', 'M1208B')).toHaveText('1');
  await expect(itemCount(page, '午餐', 'M1208A')).toHaveText('0');
  await expect(meal(page, '午餐').locator('.meal-total')).toContainText('5');
  await expect(meal(page, '午餐').locator('.meal-headcount')).toContainText('5');
  await expect(itemCount(page, '晚餐', 'M1208E')).toHaveText('1');
  await expect(meal(page, '晚餐').locator('.meal-total')).toContainText('1');
  // 午餐的品項不會出現在晚餐區塊
  await expect(meal(page, '晚餐').locator('[data-item="M1208C"]')).toHaveCount(0);
});

test('E19 名單依單位分組，列出工號、姓名、品項；列數等於合計', async ({ page, request }) => {
  await resetAt(request, '2026-12-08 10:00:00');
  await openKitchen(page, '2026-12-08');

  const lunch = meal(page, '午餐');
  const pharmacy = lunch.locator('[data-unit="藥劑部"]');
  await expect(pharmacy.locator('[data-staff]')).toHaveCount(2);
  const s024 = pharmacy.locator('[data-staff="S024"]');
  await expect(s024.locator('.staff-id')).toHaveText('S024');
  await expect(s024.locator('.staff-name')).toHaveText('同仁24（虛構）');
  await expect(s024.locator('.item-name')).toHaveText('素三杯飯');
  await expect(pharmacy.locator('[data-staff="S059"]')).toBeVisible();
  await expect(lunch.locator('[data-unit="6B"] [data-staff="S049"] .item-name')).toHaveText('鹽烤鮭魚飯');

  // 驗收條件 5：名單人數＝份數合計
  await expect(lunch.locator('[data-staff]')).toHaveCount(5);
  await expect(meal(page, '晚餐').locator('[data-staff]')).toHaveCount(1);
});

test('E20 按列印按鈕會呼叫 window.print()', async ({ page, request }) => {
  await resetAt(request, '2026-12-08 10:00:00');
  await page.addInitScript(() => {
    window.__printed = 0;
    window.print = () => { window.__printed += 1; };
  });
  await openKitchen(page, '2026-12-08');

  await page.locator('#print-btn').click();

  expect(await page.evaluate(() => window.__printed)).toBe(1);
});

test('E21 列印時隱藏操作元件，只留備餐內容', async ({ page, request }) => {
  await resetAt(request, '2026-12-08 10:00:00');
  await openKitchen(page, '2026-12-08');

  await page.emulateMedia({ media: 'print' });

  await expect(page.locator('#print-btn')).toBeHidden();
  await expect(page.locator('#kitchen-date')).toBeHidden();
  await expect(meal(page, '午餐')).toBeVisible();
  await expect(meal(page, '午餐').locator('[data-staff="S024"]')).toBeVisible();
});

test('E22 取消後備餐單不再列入', async ({ page, request }) => {
  await resetAt(request, '2026-12-08 10:00:00');
  await page.goto('/');
  await page.locator('#staff').selectOption('S033');
  await page.locator('#my-orders [data-order="O034"] .cancel-btn').click();
  await expect(page.locator('#message')).toHaveAttribute('data-type', 'success');

  await openKitchen(page, '2026-12-09');

  await expect(itemCount(page, '午餐', 'M1209A')).toHaveText('0');
  await expect(meal(page, '午餐').locator('[data-staff="S033"]')).toHaveCount(0);
  await expect(meal(page, '午餐').locator('[data-staff]')).toHaveCount(0);
});

test('E23 沒有供餐的日期顯示「本餐無供餐」', async ({ page, request }) => {
  await resetAt(request, '2026-12-08 10:00:00');
  await openKitchen(page, '2026-12-06');

  await expect(meal(page, '午餐').locator('.no-meal')).toHaveText('本餐無供餐');
  await expect(meal(page, '晚餐').locator('.no-meal')).toHaveText('本餐無供餐');
});

test('E24 首頁有連結到備餐單', async ({ page, request }) => {
  await resetAt(request, '2026-12-08 10:00:00');
  await page.goto('/');

  await page.locator('#kitchen-link').click();

  await expect(page).toHaveURL(/\/kitchen\.html$/);
  await expect(page.locator('#kitchen-date')).toBeVisible();
});
