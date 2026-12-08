// US-1 API 測試（A1–A11），情境見 docs/US-1-測試情境.md
//
// 介面約定：
//   createStore(data?)  不給 data 時從 data/*.json 載入種子；回傳 { menu, staff, orders, reset() }
//   createClock(now?)   { now(): 'YYYY-MM-DD HH:mm:ss', set(value | null) }；有設定時回傳設定值，否則為台北現在時間
//   createApp({ store, clock }) 回傳 Express app
//   錯誤回應：{ code, message }，message 為給使用者看的中文
import { describe, it, expect } from 'vitest';
import request from 'supertest';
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

describe('A1 菜單狀態', () => {
  it('每個品項都帶有剩餘份數、截止時間與可否訂購的狀態', async () => {
    const { app } = setup('2026-12-08 10:00:00');
    const res = await request(app).get('/api/menu').query({ staff: 'S001' });
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(70);
    const m = res.body.find((x) => x.id === 'M1209B');
    expect(m).toMatchObject({
      id: 'M1209B', date: '2026-12-09', meal: '午餐', name: '咖哩雞飯', price: 85,
      quota: 30, remaining: 30, deadline: '2026-12-08 16:00:00',
      expired: false, full: false, alreadyOrdered: false, ordered: false,
    });
  });

  it('GET /api/staff 回傳員工清單供下拉選單使用', async () => {
    const { app } = setup('2026-12-08 10:00:00');
    const res = await request(app).get('/api/staff');
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(60);
    expect(res.body[0]).toMatchObject({ id: 'S001', name: '同仁01（虛構）', unit: '急診' });
  });
});

describe('A2 成功訂購', () => {
  it('截止前 15:59:59 訂購成功，剩餘份數減 1', async () => {
    const { app, store } = setup('2026-12-08 15:59:59');
    const before = store.orders.length;

    const res = await order(app, 'S001', 'M1209B');

    expect(res.status).toBe(201);
    expect(res.body.order).toMatchObject({
      staff: 'S001', item: 'M1209B', status: '已訂', ordered_at: '2026-12-08 15:59:59',
    });
    expect(res.body.order.id).toBeTruthy();
    expect(store.orders).toHaveLength(before + 1);
    expect((await menuItem(app, 'M1209B')).remaining).toBe(29);
  });

  it('新訂單編號不與既有訂單重複', async () => {
    const { app, store } = setup('2026-12-08 10:00:00');
    await order(app, 'S001', 'M1209B');
    await order(app, 'S002', 'M1209B');
    const ids = store.orders.map((o) => o.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('訂購後該員工同日同餐的品項標示為已訂', async () => {
    const { app } = setup('2026-12-08 10:00:00');
    await order(app, 'S001', 'M1209B');
    expect((await menuItem(app, 'M1209A', 'S001')).alreadyOrdered).toBe(true);
    expect((await menuItem(app, 'M1209A', 'S002')).alreadyOrdered).toBe(false);
  });

  it('ordered 只標示該員工實際訂的品項，同餐其他品項為 false', async () => {
    const { app } = setup('2026-12-08 10:00:00');
    await order(app, 'S001', 'M1209B');
    expect(await menuItem(app, 'M1209B', 'S001')).toMatchObject({ ordered: true, alreadyOrdered: true });
    expect(await menuItem(app, 'M1209A', 'S001')).toMatchObject({ ordered: false, alreadyOrdered: true });
    expect((await menuItem(app, 'M1209B', 'S002')).ordered).toBe(false);
  });

  it('已取消的訂單不算 ordered', async () => {
    const { app, store } = setup('2026-12-08 10:00:00');
    const res = await order(app, 'S001', 'M1209B');
    store.orders.find((o) => o.id === res.body.order.id).status = '已取消';
    expect(await menuItem(app, 'M1209B', 'S001')).toMatchObject({ ordered: false, alreadyOrdered: false });
  });

  it('未選員工時 ordered 為 false', async () => {
    const { app } = setup('2026-12-08 10:00:00');
    const res = await request(app).get('/api/menu');
    expect(res.body.find((x) => x.id === 'M1209A').ordered).toBe(false);
  });
});

describe('A3 逾期', () => {
  it.each(['2026-12-08 16:00:00', '2026-12-08 16:00:01'])('%s 訂 12/9 品項被拒絕', async (now) => {
    const { app, store } = setup(now);
    const before = store.orders.length;

    const res = await order(app, 'S001', 'M1209B');

    expect(res.status).toBe(409);
    expect(res.body.code).toBe('DEADLINE_PASSED');
    expect(res.body.message).toMatch(/截止/);
    expect(store.orders).toHaveLength(before);
    expect(await menuItem(app, 'M1209B')).toMatchObject({ remaining: 30, expired: true });
  });

  it('週日 12/13 15:59:59 仍可訂週一 12/14 的餐（日曆天）', async () => {
    const { app } = setup('2026-12-13 15:59:59');
    expect((await order(app, 'S001', 'M1214A')).status).toBe(201);
  });

  it('週日 12/13 16:00:00 不可再訂週一 12/14 的餐', async () => {
    const { app } = setup('2026-12-13 16:00:00');
    expect((await order(app, 'S001', 'M1214A')).body.code).toBe('DEADLINE_PASSED');
  });
});

describe('A4 額滿', () => {
  const tiny = () => ({
    menu: [{ id: 'X1', date: '2026-12-20', meal: '午餐', name: '限量素食', veg: true, price: 70, quota: 1 }],
    staff: [
      { id: 'S001', name: '甲', unit: '急診', kind: '正職' },
      { id: 'S002', name: '乙', unit: '5A', kind: '約聘' },
    ],
    orders: [],
  });

  it('最後一份被訂走後剩餘為 0 並標示額滿，下一位被拒絕', async () => {
    const { app, store } = setup('2026-12-18 10:00:00', tiny());

    expect((await order(app, 'S001', 'X1')).status).toBe(201);
    expect(await menuItem(app, 'X1', 'S002')).toMatchObject({ remaining: 0, full: true });

    const res = await order(app, 'S002', 'X1');
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('SOLD_OUT');
    expect(res.body.message).toMatch(/額滿/);
    expect(store.orders).toHaveLength(1);
  });

  it('A5 種子資料 M1208C（限量 3、已有 4 筆）顯示 0 份且無法訂購', async () => {
    const { app } = setup('2026-12-07 10:00:00');
    expect(await menuItem(app, 'M1208C')).toMatchObject({ remaining: 0, full: true });
    const res = await order(app, 'S001', 'M1208C');
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('SOLD_OUT');
  });
});

describe('A6–A8 重複訂購', () => {
  it('A6 種子 S033 已訂 12/9 午餐 M1209A，再訂 M1209B 被拒絕', async () => {
    const { app, store } = setup('2026-12-08 10:00:00');
    const before = store.orders.length;

    const res = await order(app, 'S033', 'M1209B');

    expect(res.status).toBe(409);
    expect(res.body.code).toBe('DUPLICATE');
    expect(res.body.message).toMatch(/重複/);
    expect(store.orders).toHaveLength(before);
    expect((await menuItem(app, 'M1209B', 'S033')).alreadyOrdered).toBe(true);
  });

  it('A6 同一人連續訂同一品項兩次，第二次被拒絕', async () => {
    const { app } = setup('2026-12-08 10:00:00');
    expect((await order(app, 'S001', 'M1209B')).status).toBe(201);
    expect((await order(app, 'S001', 'M1209B')).body.code).toBe('DUPLICATE');
    expect((await menuItem(app, 'M1209B')).remaining).toBe(29);
  });

  it('A7 原訂單已取消後，可重新訂同日同餐', async () => {
    const { app, store } = setup('2026-12-08 10:00:00');
    const first = await order(app, 'S001', 'M1209A');
    // US-2 尚未實作，直接改資料模擬「已取消」
    store.orders.find((o) => o.id === first.body.order.id).status = '已取消';

    const res = await order(app, 'S001', 'M1209B');
    expect(res.status).toBe(201);
  });

  it('A8 同一天午餐、晚餐各訂一份都可以', async () => {
    const { app } = setup('2026-12-08 10:00:00');
    expect((await order(app, 'S001', 'M1209B')).status).toBe(201);
    expect((await order(app, 'S001', 'M1209D')).status).toBe(201);
  });
});

describe('A9 輸入檢查', () => {
  it('員工不存在回 400', async () => {
    const { app } = setup('2026-12-08 10:00:00');
    const res = await order(app, 'S999', 'M1209B');
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('STAFF_NOT_FOUND');
  });

  it('品項不存在回 404', async () => {
    const { app } = setup('2026-12-08 10:00:00');
    const res = await order(app, 'S001', 'M9999Z');
    expect(res.status).toBe(404);
    expect(res.body.code).toBe('ITEM_NOT_FOUND');
  });

  it('缺少欄位回 400', async () => {
    const { app } = setup('2026-12-08 10:00:00');
    const res = await request(app).post('/api/orders').send({});
    expect(res.status).toBe(400);
  });
});

describe('A10–A11 展示用模擬時間與重設', () => {
  it('A10 PUT /api/clock 設定模擬時間後，菜單依新時間判斷逾期', async () => {
    const { app } = setup('2026-12-08 10:00:00');
    expect((await menuItem(app, 'M1209B')).expired).toBe(false);

    const res = await request(app).put('/api/clock').send({ now: '2026-12-08 16:00:00' });
    expect(res.status).toBe(200);
    expect((await request(app).get('/api/clock')).body.now).toBe('2026-12-08 16:00:00');
    expect((await menuItem(app, 'M1209B')).expired).toBe(true);
  });

  it('A10 時間格式錯誤回 400', async () => {
    const { app } = setup('2026-12-08 10:00:00');
    const res = await request(app).put('/api/clock').send({ now: '明天' });
    expect(res.status).toBe(400);
  });

  it('A11 POST /api/admin/reset 把訂單還原成種子資料', async () => {
    const { app, store } = setup('2026-12-08 10:00:00');
    const seedCount = store.orders.length;
    await order(app, 'S001', 'M1209B');

    const res = await request(app).post('/api/admin/reset');
    expect(res.status).toBe(200);
    expect(store.orders).toHaveLength(seedCount);
    expect((await menuItem(app, 'M1209B')).remaining).toBe(30);
  });
});
