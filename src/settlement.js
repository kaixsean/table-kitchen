// US-5 月結扣款（純函式）
import { STATUS } from './rules.js';

// 期間（依供餐日，含頭尾）內每位員工的應扣款；只有「已取消」不扣
// 每筆扣款＝單價 − 補助（依身分查 subsidy），最低 0
export function buildSettlement({ from, to, menu, staff, orders, subsidy = {} }) {
  const menuById = new Map(menu.map((m) => [m.id, m]));
  const staffById = new Map(staff.map((s) => [s.id, s]));
  const byStaff = new Map();

  for (const o of orders) {
    if (o.status === STATUS.CANCELLED || o.anomaly) continue; // 異常單不扣款（US-6）
    const item = menuById.get(o.item);
    if (!item || item.date < from || item.date > to) continue;
    const person = staffById.get(o.staff);
    const allowance = Number(subsidy[person?.kind]) || 0;
    const charge = Math.max(0, item.price - allowance);
    if (!byStaff.has(o.staff)) {
      byStaff.set(o.staff, { staff: o.staff, name: person?.name ?? '', unit: person?.unit ?? '', count: 0, amount: 0 });
    }
    const row = byStaff.get(o.staff);
    row.count += 1;
    row.amount += charge;
  }

  const rows = [...byStaff.values()].sort((a, b) => a.staff.localeCompare(b.staff));
  const total = rows.reduce((t, r) => ({ count: t.count + r.count, amount: t.amount + r.amount }), { count: 0, amount: 0 });
  return { from, to, rows, total };
}

const HEADER = ['員工編號', '姓名', '單位', '份數', '扣款合計'];

// 含逗號、雙引號或換行的欄位加雙引號，雙引號重複一次
function field(value) {
  const text = String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

// CSV：UTF-8 BOM（Excel 開啟中文不亂碼）＋ \r\n 換行
export function toCsv({ rows }) {
  const lines = [HEADER, ...rows.map((r) => [r.staff, r.name, r.unit, r.count, r.amount])];
  return `﻿${lines.map((cols) => cols.map(field).join(',')).join('\r\n')}\r\n`;
}
