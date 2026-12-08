// US-5 月結扣款與匯出：規則（S1–S7）與 API（A42–A47），情境見 docs/US-5-測試情境.md
//
// 介面約定：
//   loadSeed() / store 多 subsidy（data/subsidy.json）
//   buildSettlement({ from, to, menu, staff, orders, subsidy })
//     → { from, to, rows: [{ staff, name, unit, count, amount }], total: { count, amount } }
//   toCsv(settlement) → BOM + 「員工編號,姓名,單位,份數,扣款合計」，換行 \r\n
//   GET /api/settlement?from&to&role=admin       200 JSON
//   GET /api/settlement.csv?from&to&role=admin   200 text/csv，attachment，檔名 扣款_<from>_<to>.csv
//   錯誤：403 FORBIDDEN（非管理員）；400 INVALID_DATE；400 INVALID_RANGE
import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { buildSettlement, toCsv } from '../src/settlement.js';
import { createApp } from '../src/app.js';
import { createStore, loadSeed } from '../src/store.js';
import { createClock } from '../src/clock.js';

function setup(now, data) {
  const store = createStore(data);
  const clock = createClock(now);
  const app = createApp({ store, clock });
  return { app, store, clock };
}

const settle = (from, to, data = loadSeed()) => buildSettlement({ from, to, ...data });
const rowOf = (s, staff) => s.rows.find((r) => r.staff === staff);
const BOM = '﻿';

const EXPECTED_1201_1202 = [
  { staff: 'S007', name: '同仁07（虛構）', unit: '5A', count: 1, amount: 40 },
  { staff: 'S012', name: '同仁12（虛構）', unit: '5A', count: 2, amount: 105 },
  { staff: 'S018', name: '同仁18（虛構）', unit: '6B', count: 1, amount: 40 },
  { staff: 'S036', name: '同仁36（虛構）', unit: '藥劑部', count: 1, amount: 45 },
  { staff: 'S040', name: '同仁40（虛構）', unit: '檢驗科', count: 1, amount: 65 },
  { staff: 'S047', name: '同仁47（虛構）', unit: '6B', count: 3, amount: 145 },
  { staff: 'S048', name: '同仁48（虛構）', unit: '資訊室', count: 1, amount: 55 },
  { staff: 'S049', name: '同仁49（虛構）', unit: '6B', count: 1, amount: 55 },
  { staff: 'S056', name: '同仁56（虛構）', unit: '5A', count: 1, amount: 70 },
];

const tiny = (staffName = '甲') => ({
  menu: [{ id: 'X1', date: '2026-12-20', meal: '午餐', name: '小份湯麵', veg: false, price: 25, quota: 10 }],
  staff: [{ id: 'S001', name: staffName, unit: '急診', kind: '正職' }],
  orders: [{ id: 'O001', staff: 'S001', item: 'X1', ordered_at: '2026-12-18 09:00:00', status: '已取餐' }],
  subsidy: { 正職: 30, 約聘: 20, 實習: 0 },
});

describe('月結規則 buildSettlement', () => {
  it('S1 12/01–12/02 每人份數與扣款合計', () => {
    const s = settle('2026-12-01', '2026-12-02');
    expect(s.from).toBe('2026-12-01');
    expect(s.to).toBe('2026-12-02');
    expect(s.rows).toEqual(EXPECTED_1201_1202);
    expect(s.total).toEqual({ count: 12, amount: 620 });
  });

  it('S2 未取照扣、已取消不扣', () => {
    const s = settle('2026-12-01', '2026-12-02');
    expect(rowOf(s, 'S007')).toMatchObject({ count: 1, amount: 40 }); // O007 未取餐
    expect(rowOf(s, 'S036')).toMatchObject({ count: 1, amount: 45 }); // O019 未取餐
    expect(rowOf(s, 'S047')).toMatchObject({ count: 3, amount: 145 }); // O001 已取消不算
    expect(rowOf(s, 'S017')).toBeUndefined(); // 只有已取消的 O016
  });

  it('S3 補助依身分：正職 30、約聘 20、實習 0', () => {
    const s = settle('2026-12-01', '2026-12-02');
    expect(rowOf(s, 'S048').amount).toBe(85 - 30);
    expect(rowOf(s, 'S049').amount).toBe(75 - 20);
    expect(rowOf(s, 'S056').amount).toBe(70);
  });

  it('S4 期間含頭尾', () => {
    const d1 = settle('2026-12-01', '2026-12-01');
    const d2 = settle('2026-12-02', '2026-12-02');
    expect(d1.total.count + d2.total.count).toBe(12);
    expect(d1.total.amount + d2.total.amount).toBe(620);
    expect(rowOf(d2, 'S012')).toMatchObject({ count: 1, amount: 45 });
    expect(rowOf(d1, 'S012')).toMatchObject({ count: 1, amount: 60 });
  });

  it('S5 單價低於補助時扣款為 0，份數仍算', () => {
    const s = settle('2026-12-20', '2026-12-20', tiny());
    expect(s.rows).toEqual([{ staff: 'S001', name: '甲', unit: '急診', count: 1, amount: 0 }]);
    expect(s.total).toEqual({ count: 1, amount: 0 });
  });

  it('S6 toCsv', () => {
    const csv = toCsv(settle('2026-12-01', '2026-12-02'));
    expect(csv.startsWith(BOM)).toBe(true);
    const lines = csv.slice(1).split('\r\n');
    expect(lines[0]).toBe('員工編號,姓名,單位,份數,扣款合計');
    expect(lines).toContain('S012,同仁12（虛構）,5A,2,105');
    expect(lines.filter((l) => /^S\d+,/.test(l))).toHaveLength(9);
    expect(csv.slice(1).replace(/\r\n/g, '')).not.toMatch(/\n/);

    const quoted = toCsv(settle('2026-12-20', '2026-12-20', tiny('王,"小明"')));
    expect(quoted).toContain('S001,"王,""小明""",急診,1,0');
  });

  it('S7 期間內沒有訂單', () => {
    const s = settle('2026-12-05', '2026-12-06');
    expect(s.rows).toEqual([]);
    expect(s.total).toEqual({ count: 0, amount: 0 });
  });
});

const query = { from: '2026-12-01', to: '2026-12-02', role: 'admin' };

describe('A42–A43 管理員取得月結與 CSV', () => {
  it('A42 GET /api/settlement', async () => {
    const { app } = setup('2026-12-08 10:00:00');
    const res = await request(app).get('/api/settlement').query(query);
    expect(res.status).toBe(200);
    expect(res.body.rows).toEqual(EXPECTED_1201_1202);
    expect(res.body.total).toEqual({ count: 12, amount: 620 });
  });

  it('A43 GET /api/settlement.csv 下載檔', async () => {
    const { app } = setup('2026-12-08 10:00:00');
    const res = await request(app).get('/api/settlement.csv').query(query).buffer(true).parse((r, cb) => {
      const chunks = [];
      r.on('data', (c) => chunks.push(c));
      r.on('end', () => cb(null, Buffer.concat(chunks).toString('utf8')));
    });
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/csv/);
    const disposition = res.headers['content-disposition'];
    expect(disposition).toMatch(/attachment/);
    expect(decodeURIComponent(disposition)).toContain('扣款_2026-12-01_2026-12-02.csv');
    expect(res.body.startsWith(BOM)).toBe(true);
    expect(res.body).toContain('員工編號,姓名,單位,份數,扣款合計\r\n');
    expect(res.body).toContain('S012,同仁12（虛構）,5A,2,105');
  });
});

describe('A44–A45 權限與輸入檢查', () => {
  it.each([undefined, 'S001', ''])('A44 role=%j 回 403', async (role) => {
    const { app } = setup('2026-12-08 10:00:00');
    const q = { from: '2026-12-01', to: '2026-12-02', ...(role === undefined ? {} : { role }) };
    for (const path of ['/api/settlement', '/api/settlement.csv']) {
      const res = await request(app).get(path).query(q);
      expect(res.status).toBe(403);
      expect(res.body.code).toBe('FORBIDDEN');
    }
  });

  it.each([
    [{ to: '2026-12-02' }, 'INVALID_DATE'],
    [{ from: '2026-13-01', to: '2026-12-02' }, 'INVALID_DATE'],
    [{ from: '2026-12-03', to: '2026-12-02' }, 'INVALID_RANGE'],
  ])('A45 %j 回 400 %s', async (q, code) => {
    const { app } = setup('2026-12-08 10:00:00');
    for (const path of ['/api/settlement', '/api/settlement.csv']) {
      const res = await request(app).get(path).query({ ...q, role: 'admin' });
      expect(res.status).toBe(400);
      expect(res.body.code).toBe(code);
    }
  });
});

describe('A46–A47 與訂餐、取消連動', () => {
  it('A46 新訂單列入扣款，取消後移除', async () => {
    const { app } = setup('2026-12-08 10:00:00');
    const q = { from: '2026-12-08', to: '2026-12-09', role: 'admin' };
    const before = (await request(app).get('/api/settlement').query(q)).body;
    expect(before.rows.find((r) => r.staff === 'S001')).toBeUndefined();

    const { body } = await request(app).post('/api/orders').send({ staff: 'S001', item: 'M1209B' });
    let s = (await request(app).get('/api/settlement').query(q)).body;
    expect(s.rows.find((r) => r.staff === 'S001')).toMatchObject({ count: 1, amount: 55 });
    expect(s.total.count).toBe(before.total.count + 1);

    await request(app).post(`/api/orders/${body.order.id}/cancel`).send({ staff: 'S001' });
    s = (await request(app).get('/api/settlement').query(q)).body;
    expect(s.rows.find((r) => r.staff === 'S001')).toBeUndefined();
    expect(s.total).toEqual(before.total);
  });

  it('A47 有異常種子單的期間不出錯', async () => {
    const { app } = setup('2026-12-08 10:00:00');
    const res = await request(app).get('/api/settlement').query({ from: '2026-12-03', to: '2026-12-05', role: 'admin' });
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.rows)).toBe(true);
  });
});
