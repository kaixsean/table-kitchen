// US-6 種子資料檢查 E2E（E37–E41），情境見 docs/US-6-測試情境.md
//
// 頁面元素約定（/admin.html）：
//   #role                身分下拉選單；「管理員」的值為 admin
//   #admin-only          非管理員時顯示「僅限管理員操作」
//   #issue-list [data-issue-type="<type>"]   每筆問題，內含 .issue-label、.issue-badge、.issue-message
//     異常單：class excluded，.issue-badge「異常・已排除」，.issue-effect「不計入名額、備餐、扣款，不可取餐」
//     超量：class warning，.issue-badge「警示・未排除」
//   #issue-summary       問題總數與排除筆數
//   首頁 #admin-link     連到 /admin.html
import { test, expect } from '@playwright/test';

async function resetAt(request, now) {
  expect((await request.post('/api/admin/reset')).ok()).toBeTruthy();
  expect((await request.put('/api/clock', { data: { now } })).ok()).toBeTruthy();
}

async function openAsAdmin(page) {
  await page.goto('/admin.html');
  await page.locator('#role').selectOption('admin');
}

const issues = (page) => page.locator('#issue-list [data-issue-type]');

test('E37 管理員看到問題清單，異常與警示分開標示', async ({ page, request }) => {
  await resetAt(request, '2026-12-08 10:00:00');
  await openAsAdmin(page);

  await expect(issues(page)).toHaveCount(4);
  const excluded = page.locator('#issue-list .excluded');
  await expect(excluded).toHaveCount(3);
  for (const type of ['STAFF_NOT_FOUND', 'ITEM_NOT_FOUND', 'DUPLICATE']) {
    const row = page.locator(`#issue-list [data-issue-type="${type}"]`);
    await expect(row).toHaveClass(/excluded/);
    await expect(row.locator('.issue-badge')).toHaveText('異常・已排除');
    await expect(row.locator('.issue-effect')).toHaveText('不計入名額、備餐、扣款，不可取餐');
  }
  await expect(page.locator('#issue-list [data-issue-type="DUPLICATE"] .issue-message')).toContainText('O038');
  await expect(page.locator('#issue-list [data-issue-type="DUPLICATE"] .issue-message')).toContainText('O002');

  const warning = page.locator('#issue-list [data-issue-type="OVER_QUOTA"]');
  await expect(warning).toHaveClass(/warning/);
  await expect(warning.locator('.issue-badge')).toHaveText('警示・未排除');
  await expect(warning.locator('.issue-message')).toContainText('M1208C');

  await expect(page.locator('#issue-summary')).toContainText('4');
  await expect(page.locator('#issue-summary')).toContainText('3');
});

test('E38 非管理員看不到清單', async ({ page, request }) => {
  await resetAt(request, '2026-12-08 10:00:00');
  await page.goto('/admin.html');

  for (const role of ['', 'S001']) {
    await page.locator('#role').selectOption(role);
    await expect(page.locator('#admin-only')).toBeVisible();
    await expect(page.locator('#admin-only')).toContainText('僅限管理員');
    await expect(issues(page)).toHaveCount(0);
  }
});

test('E39 首頁有連結到管理頁', async ({ page, request }) => {
  await resetAt(request, '2026-12-08 10:00:00');
  await page.goto('/');

  await page.locator('#admin-link').click();

  await expect(page).toHaveURL(/\/admin\.html$/);
  await expect(page.locator('#role')).toBeVisible();
});

test('E40 備餐單不含重複單非首筆', async ({ page, request }) => {
  await resetAt(request, '2026-12-08 10:00:00');
  await page.goto('/kitchen.html');
  await page.locator('#kitchen-date').fill('2026-12-04');
  await page.locator('#kitchen-date').dispatchEvent('change');

  const lunch = page.locator('[data-meal="午餐"]');
  await expect(lunch.locator('[data-item="M1204C"] .item-count')).toHaveText('2');
  await expect(lunch.locator('[data-staff="S037"]')).toHaveCount(1);
});

test('E41 異常與警示的外觀明顯不同', async ({ page, request }) => {
  await resetAt(request, '2026-12-08 10:00:00');
  await openAsAdmin(page);
  await expect(issues(page)).toHaveCount(4);

  const bg = (selector) => page.locator(selector).first().evaluate((el) => getComputedStyle(el).backgroundColor);
  const anomaly = await bg('#issue-list .excluded');
  const warning = await bg('#issue-list .warning');
  const body = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);

  expect(anomaly).not.toBe(warning);
  expect(anomaly).not.toBe(body);
  expect(warning).not.toBe(body);
  expect(anomaly).not.toBe('rgba(0, 0, 0, 0)');
  expect(warning).not.toBe('rgba(0, 0, 0, 0)');
});
