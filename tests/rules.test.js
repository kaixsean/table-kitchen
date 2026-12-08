// US-1 規則單元測試（R1–R9），情境見 docs/US-1-測試情境.md
import { describe, it, expect } from 'vitest';
import { deadlineOf, isExpired, remainingOf, findDuplicate } from '../src/rules.js';

const item = (id, date, meal, quota = 10) => ({ id, date, meal, name: id, veg: false, price: 80, quota });
const order = (id, staff, itemId, status = '已訂') => ({ id, staff, item: itemId, ordered_at: '2026-12-01 09:00', status });

const M1209A = item('M1209A', '2026-12-09', '午餐', 40);
const M1209B = item('M1209B', '2026-12-09', '午餐', 30);
const M1209D = item('M1209D', '2026-12-09', '晚餐', 15);
const M1210A = item('M1210A', '2026-12-10', '午餐', 40);
const M1214A = item('M1214A', '2026-12-14', '午餐', 40);
const menu = [M1209A, M1209B, M1209D, M1210A, M1214A];

describe('截止時間', () => {
  it('R1 截止點為供餐前一天 16:00:00', () => {
    expect(deadlineOf(M1209A)).toBe('2026-12-08 16:00:00');
  });

  it('R2 以日曆天計算：週一 12/14 的截止是週日 12/13 16:00:00', () => {
    expect(deadlineOf(M1214A)).toBe('2026-12-13 16:00:00');
  });

  it('R2 跨月：12/1 的截止是 11/30 16:00:00', () => {
    expect(deadlineOf(item('M1201A', '2026-12-01', '午餐'))).toBe('2026-11-30 16:00:00');
  });

  it('R3 15:59:59 尚未逾期', () => {
    expect(isExpired(M1209A, '2026-12-08 15:59:59')).toBe(false);
  });

  it('R4 16:00:00（含）起逾期', () => {
    expect(isExpired(M1209A, '2026-12-08 16:00:00')).toBe(true);
    expect(isExpired(M1209A, '2026-12-08 16:00:01')).toBe(true);
    expect(isExpired(M1209A, '2026-12-09 08:00:00')).toBe(true);
  });
});

describe('剩餘份數', () => {
  it('R5 剩餘 = quota − 非已取消訂單數', () => {
    const orders = [
      order('O1', 'S001', 'M1209A', '已訂'),
      order('O2', 'S002', 'M1209A', '已取餐'),
      order('O3', 'S003', 'M1209A', '未取餐'),
      order('O4', 'S004', 'M1209A', '已取消'),
      order('O5', 'S005', 'M1209B', '已訂'),
    ];
    expect(remainingOf(M1209A, orders)).toBe(37);
    expect(remainingOf(M1209B, orders)).toBe(29);
    expect(remainingOf(M1209D, orders)).toBe(15);
  });

  it('R6 訂單數超過 quota 時剩餘為 0，不為負數', () => {
    const veg = item('M1208C', '2026-12-08', '午餐', 3);
    const orders = ['S059', 'S011', 'S024', 'S045'].map((s, i) => order(`O${i}`, s, 'M1208C'));
    expect(remainingOf(veg, orders)).toBe(0);
  });
});

describe('同日同餐重複', () => {
  it.each(['已訂', '已取餐', '未取餐'])('R7 同日同餐已有「%s」訂單即為重複', (status) => {
    const orders = [order('O1', 'S001', 'M1209A', status)];
    expect(findDuplicate('S001', M1209B, orders, menu)).toBeTruthy();
  });

  it('R7 同一品項再訂一次也是重複', () => {
    const orders = [order('O1', 'S001', 'M1209A')];
    expect(findDuplicate('S001', M1209A, orders, menu)).toBeTruthy();
  });

  it('R8 同日同餐只有「已取消」訂單不算重複', () => {
    const orders = [order('O1', 'S001', 'M1209A', '已取消')];
    expect(findDuplicate('S001', M1209B, orders, menu)).toBeFalsy();
  });

  it('R9 同日不同餐不算重複', () => {
    const orders = [order('O1', 'S001', 'M1209A')];
    expect(findDuplicate('S001', M1209D, orders, menu)).toBeFalsy();
  });

  it('R9 不同日同餐不算重複', () => {
    const orders = [order('O1', 'S001', 'M1209A')];
    expect(findDuplicate('S001', M1210A, orders, menu)).toBeFalsy();
  });

  it('R9 別人訂的不算自己重複', () => {
    const orders = [order('O1', 'S002', 'M1209A')];
    expect(findDuplicate('S001', M1209B, orders, menu)).toBeFalsy();
  });
});
