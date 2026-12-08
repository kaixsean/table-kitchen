// US-6 種子資料檢查：規則（C1–C6）與 API（A48–A54），情境見 docs/US-6-測試情境.md
//
// 介面約定：
//   checkSeed({ menu, staff, orders }) → { issues, excluded }
//     issues: [{ type, label, order, staff, item, excluded, message, ... }]
//       STAFF_NOT_FOUND／ITEM_NOT_FOUND／DUPLICATE（first）／OVER_QUOTA（quota、count、over）
//   store：建立與 reset() 時標記異常單 anomaly: true，保存 store.issues
//   GET /api/admin/issues?role=admin → { issues, excluded }；非管理員 403 FORBIDDEN
import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { checkSeed } from '../src/seedcheck.js';
import { remainingOf, findDuplicate } from '../src/rules.js';
import { markNoShows } from '../src/pickup.js';
import { createApp } from '../src/app.js';
import { createStore, loadSeed } from '../src/store.js';
import { createClock } from '../src/clock.js';

function setup(now, data) {
  const store = createStore(data);
  const clock = createClock(now);
  const app = createApp({ store, clock });
  return { app, store, clock };
}

const byType = (issues, type) => issues.filter((i) => i.type === type);

const menuItem = (id, date = '2026-12-20', meal = '午餐', quota = 10) => ({ id, date, meal, name: `品項${id}`, veg: false, price: 70, quota });
const person = (id) => ({ id, name: `同仁${id}`, unit: '急診', kind: '正職' });
const order = (id, staff, item, orderedAt, status = '已訂') => ({ id, staff, item, ordered_at: orderedAt, status });

describe('種子檢查 checkSeed', () => {
  it('C1 種子資料：4 個問題，排除 3 筆', () => {
    const { issues, excluded } = checkSeed(loadSeed());
    expect(excluded).toEqual(['O038', 'O039', 'O040']);
    expect(issues.map((i) => i.type)).toEqual(['STAFF_NOT_FOUND', 'ITEM_NOT_FOUND', 'DUPLICATE', 'OVER_QUOTA']);
    expect(issues.map((i) => i.label)).toEqual(['員工不存在', '品項不存在', '重複訂購', '超過限量']);
  });

  it('C2 員工、品項不存在', () => {
    const { issues } = checkSeed(loadSeed());
    const [staffIssue] = byType(issues, 'STAFF_NOT_FOUND');
    expect(staffIssue).toMatchObject({ order: 'O040', staff: 'S061', excluded: true });
    expect(staffIssue.message).toMatch(/O040/);
    expect(staffIssue.message).toMatch(/S061/);
    const [itemIssue] = byType(issues, 'ITEM_NOT_FOUND');
    expect(itemIssue).toMatchObject({ order: 'O039', item: 'M1205A', excluded: true });
    expect(itemIssue.message).toMatch(/O039/);
    expect(itemIssue.message).toMatch(/M1205A/);
  });

  it('C3 重複訂購以 ordered_at 最早者為首筆', () => {
    const { issues } = checkSeed(loadSeed());
    const dups = byType(issues, 'DUPLICATE');
    expect(dups).toHaveLength(1);
    expect(dups[0]).toMatchObject({ order: 'O038', first: 'O002', staff: 'S037', item: 'M1204C', excluded: true });
    expect(dups[0].message).toMatch(/O002/);
  });

  it('C4 首筆看 ordered_at 不看編號；已取消不參與', () => {
    const data = {
      menu: [menuItem('X1'), menuItem('X2')],
      staff: [person('S001')],
      orders: [
        order('O001', 'S001', 'X1', '2026-12-18 09:30:00'),
        order('O002', 'S001', 'X2', '2026-12-18 09:20:00'),
        order('O003', 'S001', 'X1', '2026-12-18 09:10:00'),
        order('O004', 'S001', 'X1', '2026-12-18 09:00:00', '已取消'),
      ],
    };
    const { issues, excluded } = checkSeed(data);
    expect(excluded).toEqual(['O001', 'O002']);
    expect(byType(issues, 'DUPLICATE').map((i) => [i.order, i.first])).toEqual([['O001', 'O003'], ['O002', 'O003']]);
  });

  it('C5 超過限量只列警示；排除異常單後才比較', () => {
    const { issues } = checkSeed(loadSeed());
    const over = byType(issues, 'OVER_QUOTA');
    expect(over).toHaveLength(1);
    expect(over[0]).toMatchObject({ order: null, item: 'M1208C', quota: 3, count: 4, over: 1, excluded: false });
    expect(over[0].message).toMatch(/超過 1 份/);

    const data = {
      menu: [menuItem('X1', '2026-12-20', '午餐', 1)],
      staff: [person('S001')],
      orders: [order('O001', 'S001', 'X1', '2026-12-18 09:00:00'), order('O002', 'S001', 'X1', '2026-12-18 09:10:00')],
    };
    const result = checkSeed(data);
    expect(result.excluded).toEqual(['O002']);
    expect(byType(result.issues, 'OVER_QUOTA')).toEqual([]);
  });

  it('C7 員工與品項皆不存在：列 2 個問題，只排除 1 筆', () => {
    const data = { menu: [], staff: [], orders: [order('O001', 'SX', 'MX', '2026-12-18 09:00:00')] };
    const { issues, excluded } = checkSeed(data);
    expect(issues.map((i) => i.type)).toEqual(['STAFF_NOT_FOUND', 'ITEM_NOT_FOUND']);
    expect(excluded).toEqual(['O001']);
  });

  it('C8 ordered_at 相同時以編號小者為首筆；已取餐、未取餐也算重複', () => {
    const data = {
      menu: [menuItem('X1'), menuItem('X2', '2026-12-21')],
      staff: [person('S001')],
      orders: [
        order('O002', 'S001', 'X1', '2026-12-18 09:00:00'),
        order('O001', 'S001', 'X1', '2026-12-18 09:00:00'),
        order('O003', 'S001', 'X2', '2026-12-18 08:00:00', '已取餐'),
        order('O004', 'S001', 'X2', '2026-12-18 09:00:00', '未取餐'),
      ],
    };
    const { issues, excluded } = checkSeed(data);
    expect(excluded).toEqual(['O002', 'O004']);
    expect(byType(issues, 'DUPLICATE').map((i) => [i.order, i.first])).toEqual([['O002', 'O001'], ['O004', 'O003']]);
  });

  it('C9 異常單逾時不標記未取餐', () => {
    const menu = [menuItem('X1', '2026-12-20', '午餐')];
    const orders = [
      order('O001', 'S001', 'X1', '2026-12-18 09:00:00'),
      { ...order('O002', 'S002', 'X1', '2026-12-18 09:10:00'), anomaly: true },
    ];
    expect(markNoShows({ orders, menu, now: '2026-12-20 14:00:01' })).toBe(1);
    expect(orders.map((o) => o.status)).toEqual(['未取餐', '已訂']);
  });

  it('C6 anomaly 的訂單不算名額、不算重複', () => {
    const item = menuItem('X1', '2026-12-20', '午餐', 2);
    const orders = [
      order('O001', 'S001', 'X1', '2026-12-18 09:00:00'),
      { ...order('O002', 'S002', 'X1', '2026-12-18 09:10:00'), anomaly: true },
    ];
    expect(remainingOf(item, orders)).toBe(1);
    expect(findDuplicate('S002', item, orders, [item])).toBeNull();
  });
});

describe('A48–A49 問題清單 API', () => {
  it('A48 管理員取得問題清單', async () => {
    const { app } = setup('2026-12-08 10:00:00');
    const res = await request(app).get('/api/admin/issues').query({ role: 'admin' });
    expect(res.status).toBe(200);
    expect(res.body.excluded).toEqual(['O038', 'O039', 'O040']);
    expect(res.body.issues.map((i) => i.type)).toEqual(['STAFF_NOT_FOUND', 'ITEM_NOT_FOUND', 'DUPLICATE', 'OVER_QUOTA']);
  });

  it.each([undefined, 'S001'])('A49 role=%j 回 403', async (role) => {
    const { app } = setup('2026-12-08 10:00:00');
    const res = await request(app).get('/api/admin/issues').query(role === undefined ? {} : { role });
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('FORBIDDEN');
  });
});

async function remainingFromMenu(app, id) {
  const res = await request(app).get('/api/menu');
  return res.body.find((m) => m.id === id).remaining;
}

describe('A50–A51 名額排除異常單，超量不排除', () => {
  it('A50 剩餘份數', async () => {
    const { app } = setup('2026-12-01 08:00:00');
    expect(await remainingFromMenu(app, 'M1203B')).toBe(30);
    expect(await remainingFromMenu(app, 'M1204C')).toBe(18);
    expect(await remainingFromMenu(app, 'M1208C')).toBe(0);
  });

  it('A51 重置後重新檢查，結果相同', async () => {
    const { app } = setup('2026-12-01 08:00:00');
    expect((await request(app).post('/api/admin/reset')).status).toBe(200);
    const res = await request(app).get('/api/admin/issues').query({ role: 'admin' });
    expect(res.body.excluded).toEqual(['O038', 'O039', 'O040']);
    expect(res.body.issues).toHaveLength(4);
    expect(await remainingFromMenu(app, 'M1204C')).toBe(18);
  });
});

describe('A52–A54 備餐、扣款、取餐排除異常單', () => {
  it('A52 備餐單', async () => {
    const { app } = setup('2026-12-08 10:00:00');
    const d3 = (await request(app).get('/api/kitchen').query({ date: '2026-12-03' })).body;
    const lunch3 = d3.meals.find((m) => m.meal === '午餐');
    expect(lunch3).toMatchObject({ total: 4, headcount: 4 });
    expect(lunch3.items.find((i) => i.id === 'M1203B').count).toBe(0);
    expect(lunch3.units.flatMap((u) => u.rows).map((r) => r.staff)).not.toContain('S061');

    const d4 = (await request(app).get('/api/kitchen').query({ date: '2026-12-04' })).body;
    const lunch4 = d4.meals.find((m) => m.meal === '午餐');
    expect(lunch4.items.find((i) => i.id === 'M1204C').count).toBe(2);
    expect(lunch4.units.flatMap((u) => u.rows).filter((r) => r.staff === 'S037')).toHaveLength(1);
  });

  it('A53 月結扣款', async () => {
    const { app } = setup('2026-12-08 10:00:00');
    const s = (await request(app).get('/api/settlement').query({ from: '2026-12-03', to: '2026-12-05', role: 'admin' })).body;
    expect(s.rows.find((r) => r.staff === 'S037')).toMatchObject({ count: 1, amount: 40 });
    expect(s.rows.find((r) => r.staff === 'S061')).toBeUndefined();
    expect(s.total).toEqual({ count: 12, amount: 560 });
  });

  it('A54 重複單非首筆不可取餐', async () => {
    const data = {
      menu: [menuItem('X1', '2026-12-20', '午餐')],
      staff: [person('S001')],
      orders: [
        order('O001', 'S001', 'X1', '2026-12-18 09:00:00'),
        order('O002', 'S001', 'X1', '2026-12-18 08:00:00'),
      ],
    };
    const { app, store } = setup('2026-12-20 12:00:00', data);

    const first = await request(app).post('/api/pickup').send({ staff: 'S001' });
    expect(first.status).toBe(200);
    expect(first.body.order.id).toBe('O002');

    const second = await request(app).post('/api/pickup').send({ staff: 'S001' });
    expect(second.status).toBe(409);
    expect(second.body.code).toBe('ALREADY_PICKED_UP');
    expect(store.orders.find((o) => o.id === 'O001').status).toBe('已訂');

    const today = (await request(app).get('/api/pickup')).body.orders;
    expect(today.map((o) => o.id)).toEqual(['O002']);
  });
});
