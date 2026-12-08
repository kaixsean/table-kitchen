// US-4 取餐登記：規則（P1–P3）與 API（A27–A41），情境見 docs/US-4-測試情境.md
//
// 介面約定：
//   mealAt(now) → '午餐' | '晚餐' | null
//   isOverdue(item, now) → boolean
//   markNoShows({ orders, menu, now }) → 被改成「未取餐」的訂單數
//   POST /api/pickup  body { staff }
//     200 { order, staff: { id, name, unit }, item: { id, name, veg }, meal, date }
//     400 BAD_REQUEST；404 STAFF_NOT_FOUND；409 OUTSIDE_HOURS／ALREADY_PICKED_UP／OVERDUE／WRONG_MEAL／DATE_MISMATCH／NOT_ORDERED
//   GET /api/pickup → { now, date, meal, orders: [{ id, staff, name, unit, item, itemName, meal, status }] }
import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { mealAt, isOverdue, markNoShows } from '../src/pickup.js';
import { createApp } from '../src/app.js';
import { createStore, loadSeed } from '../src/store.js';
import { createClock } from '../src/clock.js';

function setup(now, data) {
  const store = createStore(data);
  const clock = createClock(now);
  const app = createApp({ store, clock });
  return { app, store, clock };
}

const pickup = (app, staff) => request(app).post('/api/pickup').send(staff === undefined ? {} : { staff });
const statusOf = (store, id) => store.orders.find((o) => o.id === id)?.status;

const LUNCH_0812 = ['O030', 'O031', 'O032', 'O033', 'O036'];

describe('P1 mealAt 依時間判定餐別', () => {
  it.each([
    ['2026-12-08 10:59:59', null],
    ['2026-12-08 11:00:00', '午餐'],
    ['2026-12-08 14:00:00', '午餐'],
    ['2026-12-08 14:00:01', null],
    ['2026-12-08 16:59:59', null],
    ['2026-12-08 17:00:00', '晚餐'],
    ['2026-12-08 20:00:00', '晚餐'],
    ['2026-12-08 20:00:01', null],
  ])('%s → %s', (now, meal) => {
    expect(mealAt(now)).toBe(meal);
  });
});

describe('P2 isOverdue 取餐時間已過', () => {
  const lunch = { id: 'M1208C', date: '2026-12-08', meal: '午餐', name: '素三杯飯', veg: true, price: 70, quota: 3 };
  const dinner = { id: 'M1208E', date: '2026-12-08', meal: '晚餐', name: '素咖哩飯', veg: true, price: 70, quota: 10 };

  it('午餐 14:00:00 未逾時，14:00:01 逾時', () => {
    expect(isOverdue(lunch, '2026-12-08 14:00:00')).toBe(false);
    expect(isOverdue(lunch, '2026-12-08 14:00:01')).toBe(true);
  });

  it('晚餐 20:00:00 未逾時，20:00:01 逾時', () => {
    expect(isOverdue(dinner, '2026-12-08 20:00:00')).toBe(false);
    expect(isOverdue(dinner, '2026-12-08 20:00:01')).toBe(true);
  });

  it('前一天的餐一定逾時，隔天的餐不逾時', () => {
    expect(isOverdue(dinner, '2026-12-09 08:00:00')).toBe(true);
    expect(isOverdue(lunch, '2026-12-07 23:00:00')).toBe(false);
  });
});

describe('P3 markNoShows 標記未取餐', () => {
  it('12-08 14:00:01：午餐已訂改為未取餐，晚餐與其他狀態不變', () => {
    const { menu, orders } = loadSeed();
    const before = new Map(orders.map((o) => [o.id, o.status]));

    const changed = markNoShows({ orders, menu, now: '2026-12-08 14:00:01' });

    expect(changed).toBe(5);
    for (const id of LUNCH_0812) expect(orders.find((o) => o.id === id).status).toBe('未取餐');
    expect(orders.find((o) => o.id === 'O037').status).toBe('已訂');
    expect(orders.find((o) => o.id === 'O034').status).toBe('已訂');
    for (const o of orders) {
      if (!LUNCH_0812.includes(o.id)) expect(o.status).toBe(before.get(o.id));
    }
  });

  it('14:00:00 還不標記；重複執行不再改動', () => {
    const { menu, orders } = loadSeed();
    expect(markNoShows({ orders, menu, now: '2026-12-08 14:00:00' })).toBe(0);
    expect(markNoShows({ orders, menu, now: '2026-12-08 20:00:01' })).toBe(6);
    expect(markNoShows({ orders, menu, now: '2026-12-08 20:00:01' })).toBe(0);
  });
});

describe('A27–A28 登記成功與已取過', () => {
  it('A27 12-08 12:00 S011 登記午餐', async () => {
    const { app, store } = setup('2026-12-08 12:00:00');

    const res = await pickup(app, 'S011');

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      order: { id: 'O031', staff: 'S011', item: 'M1208C', status: '已取餐' },
      staff: { id: 'S011', name: '同仁11（虛構）', unit: '資訊室' },
      item: { id: 'M1208C', name: '素三杯飯', veg: true },
      meal: '午餐',
      date: '2026-12-08',
    });
    expect(statusOf(store, 'O031')).toBe('已取餐');
  });

  it('A28 已取過再登記被拒', async () => {
    const { app } = setup('2026-12-08 12:00:00');
    expect((await pickup(app, 'S011')).status).toBe(200);

    const res = await pickup(app, 'S011');

    expect(res.status).toBe(409);
    expect(res.body.code).toBe('ALREADY_PICKED_UP');
    expect(res.body.message).toMatch(/已取/);
  });
});

describe('A29–A32 拒絕', () => {
  it('A29 沒有任何訂單：查無今日紀錄', async () => {
    const { app } = setup('2026-12-08 12:00:00');
    const res = await pickup(app, 'S001');
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('NOT_ORDERED');
    expect(res.body.message).toMatch(/查無今日/);
  });

  it('A30 只有其他日期的訂單：日期不符', async () => {
    const { app, store } = setup('2026-12-08 12:00:00');
    const res = await pickup(app, 'S033');
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('DATE_MISMATCH');
    expect(res.body.message).toMatch(/日期不符/);
    expect(res.body.message).toMatch(/12\/9/);
    expect(statusOf(store, 'O034')).toBe('已訂');
  });

  it.each([
    ['2026-12-08 15:00:00', 'S001'],
    ['2026-12-08 15:00:00', 'S033'],
  ])('A31 %s 不在開放時段、今天沒有訂單（%s）：列出兩個時段', async (now, staff) => {
    const { app, store } = setup(now);
    const res = await pickup(app, staff);
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('OUTSIDE_HOURS');
    expect(res.body.message).toMatch(/11:00/);
    expect(res.body.message).toMatch(/17:00/);
    expect(statusOf(store, 'O034')).toBe('已訂');
  });

  it('A31 10:59:59 S011 今天午餐還沒到時間：提示午餐的領取時段', async () => {
    const { app, store } = setup('2026-12-08 10:59:59');
    const res = await pickup(app, 'S011');
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('OUTSIDE_HOURS');
    expect(res.body.message).toBe('尚未到取餐時間（此為午餐訂單，請於 11:00–14:00 領取）');
    expect(statusOf(store, 'O031')).toBe('已訂');
  });

  it('A32 晚餐時段來登記沒取的午餐：逾時', async () => {
    const { app, store } = setup('2026-12-08 18:00:00');
    const res = await pickup(app, 'S011');
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('OVERDUE');
    expect(res.body.message).toMatch(/逾時/);
    expect(statusOf(store, 'O031')).toBe('未取餐');
  });
});

const WRONG_DINNER = '餐別不符（此為晚餐訂單，請於 17:00–20:00 領取）';

describe('A39–A41 餐別不符與時段外的提示', () => {
  it('A39 12-08 12:00 S044 只訂了今天晚餐：提示餐別錯誤與正確時段', async () => {
    const { app, store } = setup('2026-12-08 12:00:00');
    const res = await pickup(app, 'S044');
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('WRONG_MEAL');
    expect(res.body.message).toBe(WRONG_DINNER);
    expect(statusOf(store, 'O037')).toBe('已訂');
  });

  it.each(['2026-12-08 10:00:00', '2026-12-08 15:00:00', '2026-12-08 16:59:59'])('A40 %s 時段外領今天晚餐單：餐別不符', async (now) => {
    const { app, store } = setup(now);
    const res = await pickup(app, 'S044');
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('WRONG_MEAL');
    expect(res.body.message).toBe(WRONG_DINNER);
    expect(statusOf(store, 'O037')).toBe('已訂');
  });

  it.each([
    ['2026-12-08 15:00:00', 'S011', 'O031'],
    ['2026-12-08 20:00:01', 'S044', 'O037'],
  ])('A41 %s 時段外、今天的單已逾時（%s）', async (now, staff, orderId) => {
    const { app, store } = setup(now);
    const res = await pickup(app, staff);
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('OVERDUE');
    expect(statusOf(store, orderId)).toBe('未取餐');
  });
});

describe('A33–A35 餐別判定與邊界', () => {
  it.each(['2026-12-08 18:00:00', '2026-12-08 20:00:00'])('A33 %s S044 登記晚餐', async (now) => {
    const { app, store } = setup(now);
    const res = await pickup(app, 'S044');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ meal: '晚餐', item: { id: 'M1208E', name: '素咖哩飯' } });
    expect(statusOf(store, 'O037')).toBe('已取餐');
  });

  it.each([
    ['2026-12-08 14:00:00', 'S024', 'O032'],
    ['2026-12-08 11:00:00', 'S045', 'O033'],
  ])('A34 %s %s 登記午餐（邊界含）', async (now, staff, orderId) => {
    const { app, store } = setup(now);
    const res = await pickup(app, staff);
    expect(res.status).toBe(200);
    expect(res.body.meal).toBe('午餐');
    expect(statusOf(store, orderId)).toBe('已取餐');
  });

  it('A35 今天這一餐只有已取消的訂單：查無今日紀錄', async () => {
    const data = {
      menu: [{ id: 'X1', date: '2026-12-20', meal: '午餐', name: '限量素食', veg: true, price: 70, quota: 5 }],
      staff: [{ id: 'S001', name: '甲', unit: '急診', kind: '正職' }],
      orders: [{ id: 'O001', staff: 'S001', item: 'X1', ordered_at: '2026-12-18 09:00:00', status: '已取消' }],
    };
    const { app, store } = setup('2026-12-20 12:00:00', data);
    const res = await pickup(app, 'S001');
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('NOT_ORDERED');
    expect(statusOf(store, 'O001')).toBe('已取消');
  });
});

describe('A36 查詢時即時標記未取餐', () => {
  it('14:00:01 查詢後午餐為未取餐，20:00:01 後晚餐也是', async () => {
    const { app, clock } = setup('2026-12-08 14:00:01');

    const list = (await request(app).get('/api/pickup')).body.orders;
    for (const id of LUNCH_0812) expect(list.find((o) => o.id === id).status).toBe('未取餐');
    expect(list.find((o) => o.id === 'O037').status).toBe('已訂');

    const mine = (await request(app).get('/api/orders').query({ staff: 'S011' })).body;
    expect(mine.find((o) => o.id === 'O031').status).toBe('未取餐');

    clock.set('2026-12-08 20:00:01');
    const later = (await request(app).get('/api/pickup')).body.orders;
    expect(later.find((o) => o.id === 'O037').status).toBe('未取餐');
  });

  it('其他查詢（我的訂單）也會觸發標記', async () => {
    const { app, store } = setup('2026-12-08 14:00:01');
    await request(app).get('/api/orders').query({ staff: 'S024' });
    expect(statusOf(store, 'O032')).toBe('未取餐');
  });
});

describe('A37 輸入檢查', () => {
  it.each([undefined, '', '   '])('staff=%j 回 400', async (staff) => {
    const { app } = setup('2026-12-08 12:00:00');
    const res = await pickup(app, staff);
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('BAD_REQUEST');
  });

  it('員工不存在回 404', async () => {
    const { app } = setup('2026-12-08 12:00:00');
    const res = await pickup(app, 'S999');
    expect(res.status).toBe(404);
    expect(res.body.code).toBe('STAFF_NOT_FOUND');
  });

  it('前後空白會去掉', async () => {
    const { app } = setup('2026-12-08 12:00:00');
    const res = await pickup(app, ' S011 ');
    expect(res.status).toBe(200);
    expect(res.body.order.id).toBe('O031');
  });
});

describe('A38 GET /api/pickup 今日取餐狀況', () => {
  it('12-08 12:00', async () => {
    const { app } = setup('2026-12-08 12:00:00');
    const res = await request(app).get('/api/pickup');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ now: '2026-12-08 12:00:00', date: '2026-12-08', meal: '午餐' });
    expect(res.body.orders).toHaveLength(6);
    expect(res.body.orders.map((o) => o.meal)).toEqual(['午餐', '午餐', '午餐', '午餐', '午餐', '晚餐']);
    expect(res.body.orders.find((o) => o.id === 'O031')).toEqual({
      id: 'O031', staff: 'S011', name: '同仁11（虛構）', unit: '資訊室',
      item: 'M1208C', itemName: '素三杯飯', meal: '午餐', status: '已訂',
    });
  });

  it('非取餐時段 meal 為 null', async () => {
    const { app } = setup('2026-12-08 15:00:00');
    const res = await request(app).get('/api/pickup');
    expect(res.body.meal).toBeNull();
  });
});
