// US-6 種子資料檢查（純函式）
// 異常單（排除）：員工不存在、品項不存在、重複單非首筆（ordered_at 最早者為首筆）
// 超過限量：排除異常單後比較，只列警示不排除
import { STATUS } from './rules.js';

const TYPE_ORDER = ['STAFF_NOT_FOUND', 'ITEM_NOT_FOUND', 'DUPLICATE', 'OVER_QUOTA'];
const LABELS = { STAFF_NOT_FOUND: '員工不存在', ITEM_NOT_FOUND: '品項不存在', DUPLICATE: '重複訂購', OVER_QUOTA: '超過限量' };

const shortDate = (date) => `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}`;
const issue = (type, fields) => ({ type, label: LABELS[type], ...fields });

export function checkSeed({ menu, staff, orders }) {
  const staffIds = new Set(staff.map((s) => s.id));
  const menuById = new Map(menu.map((m) => [m.id, m]));
  const issues = [];
  const excluded = new Set();

  // 1. 員工、品項不存在
  for (const o of orders) {
    if (!staffIds.has(o.staff)) {
      issues.push(issue('STAFF_NOT_FOUND', {
        order: o.id, staff: o.staff, item: o.item, excluded: true,
        message: `訂單 ${o.id} 的員工 ${o.staff} 不存在`,
      }));
      excluded.add(o.id);
    }
    if (!menuById.has(o.item)) {
      issues.push(issue('ITEM_NOT_FOUND', {
        order: o.id, staff: o.staff, item: o.item, excluded: true,
        message: `訂單 ${o.id} 的品項 ${o.item} 不存在`,
      }));
      excluded.add(o.id);
    }
  }

  // 2. 重複訂購：同人同日同餐、非已取消；ordered_at 最早（同時間再看編號）為首筆
  const groups = new Map();
  for (const o of orders) {
    if (excluded.has(o.id) || o.status === STATUS.CANCELLED) continue;
    const item = menuById.get(o.item);
    const key = `${o.staff}|${item.date}|${item.meal}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(o);
  }
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    group.sort((a, b) => a.ordered_at.localeCompare(b.ordered_at) || a.id.localeCompare(b.id));
    const [first, ...rest] = group;
    const item = menuById.get(first.item);
    for (const o of rest) {
      issues.push(issue('DUPLICATE', {
        order: o.id, first: first.id, staff: o.staff, item: o.item, excluded: true,
        message: `訂單 ${o.id} 與 ${first.id} 重複（${o.staff} ${shortDate(item.date)} ${item.meal}），以 ordered_at 最早的 ${first.id} 為首筆`,
      }));
      excluded.add(o.id);
    }
  }

  // 3. 超過限量：排除異常單後的非已取消訂單數
  const counts = new Map();
  for (const o of orders) {
    if (excluded.has(o.id) || o.status === STATUS.CANCELLED) continue;
    counts.set(o.item, (counts.get(o.item) ?? 0) + 1);
  }
  for (const item of menu) {
    const count = counts.get(item.id) ?? 0;
    if (count > item.quota) {
      const over = count - item.quota;
      issues.push(issue('OVER_QUOTA', {
        order: null, staff: null, item: item.id, quota: item.quota, count, over, excluded: false,
        message: `${item.id} ${item.name}（${shortDate(item.date)} ${item.meal}）限量 ${item.quota} 份，有效訂單 ${count} 筆，超過 ${over} 份`,
      }));
    }
  }

  issues.sort((a, b) => TYPE_ORDER.indexOf(a.type) - TYPE_ORDER.indexOf(b.type)
    || (a.order ?? a.item).localeCompare(b.order ?? b.item));
  return { issues, excluded: [...excluded].sort() };
}
