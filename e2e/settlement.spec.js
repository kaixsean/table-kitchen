// US-5 月結扣款與匯出 E2E（E33–E36），情境見 docs/US-5-測試情境.md
//
// 頁面元素約定（/settlement.html）：
//   #role                身分下拉選單；「管理員」的值為 admin
//   #from / #to          期間（type="date"）
//   #calc-btn            查詢；#download-btn 下載 CSV
//   #admin-only          非管理員時顯示「僅限管理員操作」，上述按鈕與日期停用
//   #settlement-table [data-staff="<員工編號>"] .count / .amount
//   #settlement-total    合計
//   首頁 #settlement-link 連到 /settlement.html
import { readFile } from 'node:fs/promises';
import { test, expect } from '@playwright/test';

async function resetAt(request, now) {
  expect((await request.post('/api/admin/reset')).ok()).toBeTruthy();
  expect((await request.put('/api/clock', { data: { now } })).ok()).toBeTruthy();
}

async function openAsAdmin(page) {
  await page.goto('/settlement.html');
  await page.locator('#role').selectOption('admin');
  await page.locator('#from').fill('2026-12-01');
  await page.locator('#to').fill('2026-12-02');
  await page.locator('#calc-btn').click();
}

const row = (page, staff) => page.locator(`#settlement-table [data-staff="${staff}"]`);

test('E33 管理員查詢 12/01–12/02 的扣款', async ({ page, request }) => {
  await resetAt(request, '2026-12-08 10:00:00');
  await openAsAdmin(page);

  await expect(page.locator('#settlement-table [data-staff]')).toHaveCount(9);
  await expect(row(page, 'S012').locator('.count')).toHaveText('2');
  await expect(row(page, 'S012').locator('.amount')).toContainText('105');
  await expect(row(page, 'S047').locator('.count')).toHaveText('3');
  await expect(page.locator('#settlement-total')).toContainText('12');
  await expect(page.locator('#settlement-total')).toContainText('620');
});

test('E34 下載 CSV', async ({ page, request }) => {
  await resetAt(request, '2026-12-08 10:00:00');
  await openAsAdmin(page);
  await expect(page.locator('#settlement-table [data-staff]')).toHaveCount(9);

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('#download-btn').click(),
  ]);

  expect(download.suggestedFilename()).toBe('扣款_2026-12-01_2026-12-02.csv');
  const text = await readFile(await download.path(), 'utf8');
  const lines = text.replace(/^﻿/, '').split('\r\n');
  expect(lines[0]).toBe('員工編號,姓名,單位,份數,扣款合計');
  expect(lines).toContain('S012,同仁12（虛構）,5A,2,105');
});

test('E35 非管理員不能操作', async ({ page, request }) => {
  await resetAt(request, '2026-12-08 10:00:00');
  await page.goto('/settlement.html');

  for (const role of ['', 'S001']) {
    await page.locator('#role').selectOption(role);
    await expect(page.locator('#admin-only')).toBeVisible();
    await expect(page.locator('#admin-only')).toContainText('僅限管理員');
    for (const id of ['#calc-btn', '#download-btn', '#from', '#to']) {
      await expect(page.locator(id)).toBeDisabled();
    }
  }

  await page.locator('#role').selectOption('admin');
  await expect(page.locator('#admin-only')).toBeHidden();
  await expect(page.locator('#calc-btn')).toBeEnabled();
});

test('E36 首頁有連結到月結頁', async ({ page, request }) => {
  await resetAt(request, '2026-12-08 10:00:00');
  await page.goto('/');

  await page.locator('#settlement-link').click();

  await expect(page).toHaveURL(/\/settlement\.html$/);
  await expect(page.locator('#role')).toBeVisible();
});
