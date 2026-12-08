// US-3 廚房備餐單：規則（K1–K6）與 API（A21–A26），情境見 docs/US-3-測試情境.md
//
// 介面約定：
//   buildPrepList({ date, menu, staff, orders }) → { date, meals: [午餐, 晚餐] }
//     每餐 { meal, items: [{ id, name, veg, count }], total, headcount,
//            units: [{ unit, rows: [{ staff, name, item, itemName }] }] }
//   GET /api/kitchen?date=YYYY-MM-DD  200 同上；缺少或格式錯誤 400 INVALID_DATE
import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { buildPrepList } from '../src/kitchen.js';
import { createApp } from '../src/app.js';
import { createStore, loadSeed } from '../src/store.js';
import { createClock } from '../src/clock.js';

function setup(now) {
  const store = createStore();
  const clock = createClock(now);
  const app = createApp({ store, clock });
  return { app, store, clock };
}

const prep = (date) => buildPrepList({ date, ...loadSeed() });
const mealOf = (list, meal) => list.meals.find((m) => m.meal === meal);
const countOf = (meal, itemId) => meal.items.find((i) => i.id === itemId)?.count;
const rowsOf = (meal) => meal.units.flatMap((u) => u.rows);
const staffIn = (meal) => rowsOf(meal).map((r) => r.staff).sort();
const unitOf = (meal, unit) => meal.units.find((u) => u.unit === unit);

// 驗收條件 5：名單人數＝份數加總，且每個品項份數＝名單中該品項的列數
function expectConsistent(meal) {
  const rows = rowsOf(meal);
  expect(meal.headcount).toBe(rows.length);
  expect(meal.total).toBe(meal.items.reduce((n, i) => n + i.count, 0));
  expect(meal.headcount).toBe(meal.total);
  for (const item of meal.items) {
    expect(rows.filter((r) => r.item === item.id)).toHaveLength(item.count);
  }
}

const order = (app, staff, item) => request(app).post('/api/orders').send({ staff, item });
const cancel = (app, id, staff) => request(app).post(`/api/orders/${id}/cancel`).send({ staff });
const kitchen = (app, date) => request(app).get('/api/kitchen').query(date === undefined ? {} : { date });

describe('備餐單規則 buildPrepList', () => {
  it('K1 午餐與晚餐分開，依序為午餐、晚餐', () => {
    const list = prep('2026-12-08');
    expect(list.date).toBe('2026-12-08');
    expect(list.meals.map((m) => m.meal)).toEqual(['午餐', '晚餐']);
  });

  it('K2 各品項總份數（依菜單順序，含 0 份）', () => {
    const list = prep('2026-12-08');
    const lunch = mealOf(list, '午餐');
    const dinner = mealOf(list, '晚餐');
    expect(lunch.items.map((i) => i.id)).toEqual(['M1208A', 'M1208B', 'M1208C']);
    expect(lunch.items.map((i) => i.count)).toEqual([0, 1, 4]);
    expect(lunch.items.find((i) => i.id === 'M1208C')).toMatchObject({ name: '素三杯飯', veg: true });
    expect(dinner.items.map((i) => i.id)).toEqual(['M1208D', 'M1208E']);
    expect(dinner.items.map((i) => i.count)).toEqual([0, 1]);
  });

  it('K3 名單依單位分組，每列含工號、姓名、品項名稱', () => {
    const lunch = mealOf(prep('2026-12-08'), '午餐');
    expect(lunch.units.map((u) => u.unit).sort()).toEqual(['6B', '藥劑部', '檢驗科', '資訊室'].sort());
    expect(unitOf(lunch, '藥劑部').rows.map((r) => r.staff)).toEqual(['S024', 'S059']);
    expect(unitOf(lunch, '資訊室').rows).toEqual([
      { staff: 'S011', name: '同仁11（虛構）', item: 'M1208C', itemName: '素三杯飯' },
    ]);
    expect(unitOf(lunch, '6B').rows).toEqual([
      { staff: 'S049', name: '同仁49（虛構）', item: 'M1208B', itemName: '鹽烤鮭魚飯' },
    ]);
    expect(unitOf(mealOf(prep('2026-12-08'), '晚餐'), '資訊室').rows.map((r) => r.staff)).toEqual(['S044']);
  });

  it('K4 排除已取消的訂單', () => {
    const list = prep('2026-12-02');
    const lunch = mealOf(list, '午餐');
    const dinner = mealOf(list, '晚餐');
    expect(countOf(lunch, 'M1202C')).toBe(2);
    expect(countOf(lunch, 'M1202B')).toBe(1);
    expect(staffIn(lunch)).toEqual(['S047', 'S048', 'S056']);
    expect(staffIn(lunch)).not.toContain('S017'); // O016 已取消
    expect(staffIn(lunch)).not.toContain('S011'); // O024 已取消
    expect(countOf(dinner, 'M1202E')).toBe(1);
    expect(staffIn(dinner)).toEqual(['S012']); // O001（S047）已取消
  });

  it.each(['2026-12-01', '2026-12-02', '2026-12-08', '2026-12-09'])('K5 %s 名單人數與份數相等', (date) => {
    for (const meal of prep(date).meals) expectConsistent(meal);
  });

  it('K6 沒有供餐的日期', () => {
    const list = prep('2026-12-06');
    expect(list.meals.map((m) => m.meal)).toEqual(['午餐', '晚餐']);
    for (const meal of list.meals) {
      expect(meal).toMatchObject({ items: [], total: 0, headcount: 0, units: [] });
    }
  });
});

describe('A21–A24 GET /api/kitchen', () => {
  it('A21 12/08 備餐單', async () => {
    const { app } = setup('2026-12-08 10:00:00');
    const res = await kitchen(app, '2026-12-08');
    expect(res.status).toBe(200);
    expect(res.body.meals.map((m) => m.meal)).toEqual(['午餐', '晚餐']);
    const lunch = mealOf(res.body, '午餐');
    const dinner = mealOf(res.body, '晚餐');
    expect(lunch).toMatchObject({ total: 5, headcount: 5 });
    expect(dinner).toMatchObject({ total: 1, headcount: 1 });
    expect(countOf(lunch, 'M1208C')).toBe(4);
    for (const meal of res.body.meals) expectConsistent(meal);
  });

  it('A22 新訂單列入備餐單', async () => {
    const { app } = setup('2026-12-08 10:00:00');
    expect((await order(app, 'S001', 'M1209B')).status).toBe(201);
    expect((await order(app, 'S002', 'M1209B')).status).toBe(201);

    const lunch = mealOf((await kitchen(app, '2026-12-09')).body, '午餐');

    expect(countOf(lunch, 'M1209B')).toBe(2);
    expect(unitOf(lunch, '急診').rows.map((r) => r.staff)).toEqual(['S001', 'S002']);
    expect(lunch).toMatchObject({ total: 3, headcount: 3 });
    expectConsistent(lunch);
  });

  it('A23 取消後從備餐單移除', async () => {
    const { app } = setup('2026-12-08 10:00:00');
    const { body } = await order(app, 'S001', 'M1209B');
    await order(app, 'S002', 'M1209B');
    expect((await cancel(app, body.order.id, 'S001')).status).toBe(200);

    const lunch = mealOf((await kitchen(app, '2026-12-09')).body, '午餐');

    expect(countOf(lunch, 'M1209B')).toBe(1);
    expect(staffIn(lunch)).not.toContain('S001');
    expect(lunch).toMatchObject({ total: 2, headcount: 2 });
    expectConsistent(lunch);
  });

  it('A24 取消後改訂其他品項，備餐單跟著改', async () => {
    const { app } = setup('2026-12-08 10:00:00');
    const { body } = await order(app, 'S001', 'M1209B');
    await cancel(app, body.order.id, 'S001');
    expect((await order(app, 'S001', 'M1209C')).status).toBe(201);

    const lunch = mealOf((await kitchen(app, '2026-12-09')).body, '午餐');

    expect(countOf(lunch, 'M1209B')).toBe(0);
    expect(countOf(lunch, 'M1209C')).toBe(1);
    expect(unitOf(lunch, '急診').rows).toEqual([
      { staff: 'S001', name: '同仁01（虛構）', item: 'M1209C', itemName: '香菇素燥飯' },
    ]);
    expectConsistent(lunch);
  });
});

describe('A25–A26 輸入檢查與異常資料', () => {
  it.each([undefined, '2026-13-40', '20261208', ''])('A25 date=%s 回 400 INVALID_DATE', async (date) => {
    const { app } = setup('2026-12-08 10:00:00');
    const res = await kitchen(app, date);
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('INVALID_DATE');
  });

  it.each(['2026-12-03', '2026-12-04', '2026-12-05'])('A26 有異常種子單的 %s 不出錯', async (date) => {
    const { app } = setup('2026-12-08 10:00:00');
    const res = await kitchen(app, date);
    expect(res.status).toBe(200);
    expect(res.body.meals.map((m) => m.meal)).toEqual(['午餐', '晚餐']);
  });
});
