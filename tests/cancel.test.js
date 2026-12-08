// US-2 取消訂單：規則（R10–R15）與 API（A12–A20），情境見 docs/US-2-測試情境.md
//
// 介面約定：
//   validateCancel({ staffId, order, item, now }) → { ok: true } 或 { ok: false, code, message }
//   POST /api/orders/:id/cancel  body { staff }
//     200 { order, item }；400 BAD_REQUEST；404 ORDER_NOT_FOUND；403 NOT_OWNER；
//     409 ALREADY_CANCELLED；409 DEADLINE_PASSED；409 NOT_CANCELLABLE（狀態非已訂）
//   GET /api/orders?staff=  該員工的訂單，含 itemName、date、meal、price、status、deadline、cancellable
//   GET /api/menu 的品項多 orderId（本人訂的那項為訂單編號，否則 null）
import { describe, it, expect } from 'vitest';
import request from 'supertest';
import * as rules from '../src/rules.js';
import { createApp } from '../src/app.js';
import { createStore } from '../src/store.js';
import { createClock } from '../src/clock.js';

function setup(now, data) {
  const store = createStore(data);
  const clock = createClock(now);
  const app = createApp({ store, clock });
  return { app, store, clock };
}

async function menuItem(app, id, staff = 'S001') {
  const res = await request(app).get('/api/menu').query({ staff });
  expect(res.status).toBe(200);
  return res.body.find((x) => x.id === id);
}

const order = (app, staff, item) => request(app).post('/api/orders').send({ staff, item });
const cancel = (app, id, staff) => request(app).post(`/api/orders/${id}/cancel`).send(staff === undefined ? {} : { staff });
const statusOf = (store, id) => store.orders.find((o) => o.id === id)?.status;

describe('取消規則 validateCancel', () => {
  const item = { id: 'M1209B', date: '2026-12-09', meal: '午餐', name: '咖哩雞飯', veg: false, price: 85, quota: 30 };
  const mine = { id: 'O100', staff: 'S001', item: 'M1209B', ordered_at: '2026-12-08 09:00:00', status: '已訂' };

  it('R10 本人、截止前 15:59:59 可取消', () => {
    expect(rules.validateCancel({ staffId: 'S001', order: mine, item, now: '2026-12-08 15:59:59' })).toMatchObject({ ok: true });
  });

  it.each(['2026-12-08 16:00:00', '2026-12-08 16:00:01'])('R11 %s 起逾期不可取消', (now) => {
    const r = rules.validateCancel({ staffId: 'S001', order: mine, item, now });
    expect(r).toMatchObject({ ok: false, code: 'DEADLINE_PASSED' });
    expect(r.message).toMatch(/截止/);
  });

  it('R12 下拉選單員工與訂單員工不同，截止前也不可取消', () => {
    const r = rules.validateCancel({ staffId: 'S002', order: mine, item, now: '2026-12-08 10:00:00' });
    expect(r).toMatchObject({ ok: false, code: 'NOT_OWNER' });
    expect(r.message).toMatch(/自己/);
  });

  it('R13 已取消的訂單不可再取消', () => {
    const r = rules.validateCancel({ staffId: 'S001', order: { ...mine, status: '已取消' }, item, now: '2026-12-08 10:00:00' });
    expect(r).toMatchObject({ ok: false, code: 'ALREADY_CANCELLED' });
  });

  it('R14 已取餐的過去訂單不可取消', () => {
    const past = { id: 'M1201C', date: '2026-12-01', meal: '午餐', name: '香菇素燥飯', veg: true, price: 70, quota: 20 };
    const picked = { id: 'O009', staff: 'S047', item: 'M1201C', ordered_at: '2026-11-30 09:47', status: '已取餐' };
    const r = rules.validateCancel({ staffId: 'S047', order: picked, item: past, now: '2026-12-08 10:00:00' });
    expect(r).toMatchObject({ ok: false, code: 'DEADLINE_PASSED' });
  });

  it.each(['已取餐', '未取餐'])('R15 狀態為%s，截止前也不可取消', (status) => {
    const r = rules.validateCancel({ staffId: 'S001', order: { ...mine, status }, item, now: '2026-12-08 10:00:00' });
    expect(r).toMatchObject({ ok: false, code: 'NOT_CANCELLABLE' });
    expect(r.message).toMatch(/已訂/);
  });
});

describe('A12–A13 取消成功', () => {
  it('A12 取消後狀態為已取消、訂單保留、名額釋出', async () => {
    const { app, store } = setup('2026-12-08 10:00:00');
    const { body } = await order(app, 'S001', 'M1209B');
    const id = body.order.id;
    const count = store.orders.length;
    expect((await menuItem(app, 'M1209B')).remaining).toBe(29);

    const res = await cancel(app, id, 'S001');

    expect(res.status).toBe(200);
    expect(res.body.order).toMatchObject({ id, staff: 'S001', item: 'M1209B', status: '已取消' });
    expect(res.body.item).toMatchObject({ id: 'M1209B', remaining: 30, ordered: false });
    expect(store.orders).toHaveLength(count);
    expect(statusOf(store, id)).toBe('已取消');
    expect(await menuItem(app, 'M1209B')).toMatchObject({ remaining: 30, ordered: false, alreadyOrdered: false, orderId: null });
  });

  it('A13 取消後可重新訂同一品項', async () => {
    const { app } = setup('2026-12-08 10:00:00');
    const { body } = await order(app, 'S001', 'M1209B');
    await cancel(app, body.order.id, 'S001');
    expect((await order(app, 'S001', 'M1209B')).status).toBe(201);
  });

  it('A13 取消後可改訂同日同餐的其他品項', async () => {
    const { app } = setup('2026-12-08 10:00:00');
    const { body } = await order(app, 'S001', 'M1209B');
    await cancel(app, body.order.id, 'S001');
    expect((await order(app, 'S001', 'M1209A')).status).toBe(201);
  });
});

describe('A14–A15 拒絕取消', () => {
  it.each(['2026-12-08 16:00:00', '2026-12-08 16:00:01'])('A14 %s 取消被拒，狀態與剩餘不變', async (now) => {
    const { app, store, clock } = setup('2026-12-08 10:00:00');
    const { body } = await order(app, 'S001', 'M1209B');
    clock.set(now);

    const res = await cancel(app, body.order.id, 'S001');

    expect(res.status).toBe(409);
    expect(res.body.code).toBe('DEADLINE_PASSED');
    expect(res.body.message).toMatch(/截止/);
    expect(statusOf(store, body.order.id)).toBe('已訂');
    expect((await menuItem(app, 'M1209B')).remaining).toBe(29);
  });

  it('A15 S002 取消 S001 的單被拒，狀態與剩餘不變', async () => {
    const { app, store } = setup('2026-12-08 10:00:00');
    const { body } = await order(app, 'S001', 'M1209B');

    const res = await cancel(app, body.order.id, 'S002');

    expect(res.status).toBe(403);
    expect(res.body.code).toBe('NOT_OWNER');
    expect(res.body.message).toMatch(/自己/);
    expect(statusOf(store, body.order.id)).toBe('已訂');
    expect((await menuItem(app, 'M1209B')).remaining).toBe(29);
  });
});

describe('A16 種子訂單', () => {
  it('S033 取消種子 O034（M1209A），剩餘 39 → 40', async () => {
    const { app, store } = setup('2026-12-08 10:00:00');
    expect((await menuItem(app, 'M1209A', 'S033')).remaining).toBe(39);

    const res = await cancel(app, 'O034', 'S033');

    expect(res.status).toBe(200);
    expect(statusOf(store, 'O034')).toBe('已取消');
    expect(await menuItem(app, 'M1209A', 'S033')).toMatchObject({ remaining: 40, ordered: false });
  });
});

describe('A17 輸入檢查', () => {
  it('訂單不存在回 404', async () => {
    const { app } = setup('2026-12-08 10:00:00');
    const res = await cancel(app, 'O999', 'S001');
    expect(res.status).toBe(404);
    expect(res.body.code).toBe('ORDER_NOT_FOUND');
  });

  it('缺少 staff 回 400，訂單不變', async () => {
    const { app, store } = setup('2026-12-08 10:00:00');
    const res = await cancel(app, 'O034');
    expect(res.status).toBe(400);
    expect(statusOf(store, 'O034')).toBe('已訂');
  });

  it('重複取消回 409 ALREADY_CANCELLED', async () => {
    const { app } = setup('2026-12-08 10:00:00');
    expect((await cancel(app, 'O034', 'S033')).status).toBe(200);
    const res = await cancel(app, 'O034', 'S033');
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('ALREADY_CANCELLED');
  });
});

describe('A18 額滿後取消釋出名額', () => {
  const tiny = () => ({
    menu: [{ id: 'X1', date: '2026-12-20', meal: '午餐', name: '限量素食', veg: true, price: 70, quota: 1 }],
    staff: [
      { id: 'S001', name: '甲', unit: '急診', kind: '正職' },
      { id: 'S002', name: '乙', unit: '5A', kind: '約聘' },
    ],
    orders: [],
  });

  it('訂滿後取消，剩餘 0 → 1，其他人可訂', async () => {
    const { app } = setup('2026-12-18 10:00:00', tiny());
    const { body } = await order(app, 'S001', 'X1');
    expect(await menuItem(app, 'X1', 'S002')).toMatchObject({ remaining: 0, full: true });

    expect((await cancel(app, body.order.id, 'S001')).status).toBe(200);

    expect(await menuItem(app, 'X1', 'S002')).toMatchObject({ remaining: 1, full: false });
    expect((await order(app, 'S002', 'X1')).status).toBe(201);
  });
});

describe('A19 我的訂單與 orderId', () => {
  it('GET /api/orders 只回傳該員工的訂單並附品項資訊', async () => {
    const { app } = setup('2026-12-08 10:00:00');
    await order(app, 'S001', 'M1209B');

    const res = await request(app).get('/api/orders').query({ staff: 'S033' });

    expect(res.status).toBe(200);
    expect(res.body.length).toBeGreaterThan(0);
    expect(res.body.every((o) => o.staff === 'S033')).toBe(true);
    expect(res.body.find((o) => o.id === 'O034')).toMatchObject({
      id: 'O034', staff: 'S033', item: 'M1209A', itemName: '滷雞腿飯', date: '2026-12-09', meal: '午餐',
      price: 80, status: '已訂', deadline: '2026-12-08 16:00:00', cancellable: true,
    });
  });

  it('依供餐日排序', async () => {
    const { app } = setup('2026-12-08 10:00:00');
    await order(app, 'S001', 'M1210A');
    await order(app, 'S001', 'M1209B');
    const res = await request(app).get('/api/orders').query({ staff: 'S001' });
    const dates = res.body.map((o) => o.date);
    expect(dates).toEqual([...dates].sort());
  });

  it('cancellable：截止後或已取消為 false', async () => {
    const { app, clock } = setup('2026-12-08 10:00:00');
    const { body } = await order(app, 'S001', 'M1210A');
    await cancel(app, body.order.id, 'S001');
    let list = (await request(app).get('/api/orders').query({ staff: 'S001' })).body;
    expect(list.find((o) => o.id === body.order.id)).toMatchObject({ status: '已取消', cancellable: false });

    clock.set('2026-12-08 16:00:00');
    list = (await request(app).get('/api/orders').query({ staff: 'S033' })).body;
    expect(list.find((o) => o.id === 'O034').cancellable).toBe(false);
  });

  it('不帶 staff 回傳空陣列', async () => {
    const { app } = setup('2026-12-08 10:00:00');
    const res = await request(app).get('/api/orders');
    expect(res.status).toBe(200);
    expect(res.body).toEqual([]);
  });

  it('菜單的 orderId 指向本人訂的那筆，其他為 null', async () => {
    const { app } = setup('2026-12-08 10:00:00');
    expect((await menuItem(app, 'M1209A', 'S033')).orderId).toBe('O034');
    expect((await menuItem(app, 'M1209B', 'S033')).orderId).toBeNull();
    expect((await menuItem(app, 'M1209A', 'S001')).orderId).toBeNull();
  });
});

describe('A20 只有已訂可取消', () => {
  it.each([
    ['O002', 'S037', '已取餐'],
    ['O008', 'S044', '未取餐'],
  ])('截止前取消種子 %s（%s，%s）被拒，狀態不變', async (id, staff, status) => {
    const { app, store } = setup('2026-12-01 10:00:00');

    const res = await cancel(app, id, staff);

    expect(res.status).toBe(409);
    expect(res.body.code).toBe('NOT_CANCELLABLE');
    expect(statusOf(store, id)).toBe(status);
    const list = (await request(app).get('/api/orders').query({ staff })).body;
    expect(list.find((o) => o.id === id)).toMatchObject({ status, cancellable: false });
  });
});
