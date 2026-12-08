// US-3 廚房備餐單（純函式）
import { STATUS } from './rules.js';

export const MEALS = ['午餐', '晚餐'];

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isValidDate(value) {
  if (typeof value !== 'string') return false;
  const m = DATE_PATTERN.exec(value);
  if (!m) return false;
  const [, y, mo, d] = m.map(Number);
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

// 員工不存在的單已在 US-6 排除；未經種子檢查的資料仍歸到這個單位，避免備餐單出錯
const UNKNOWN = '（查無員工）';

// 某日的備餐單：午餐、晚餐分開，各品項份數（含 0）與依單位分組的名單；排除已取消
export function buildPrepList({ date, menu, staff, orders }) {
  const staffById = new Map(staff.map((s) => [s.id, s]));
  const active = orders.filter((o) => o.status !== STATUS.CANCELLED && !o.anomaly); // 異常單不列入備餐（US-6）

  const meals = MEALS.map((meal) => {
    const items = menu.filter((m) => m.date === date && m.meal === meal);
    const itemById = new Map(items.map((m) => [m.id, m]));
    const mealOrders = active.filter((o) => itemById.has(o.item));

    const counts = new Map(items.map((m) => [m.id, 0]));
    const groups = new Map();
    for (const o of mealOrders) {
      counts.set(o.item, counts.get(o.item) + 1);
      const person = staffById.get(o.staff);
      const unit = person?.unit ?? UNKNOWN;
      if (!groups.has(unit)) groups.set(unit, []);
      groups.get(unit).push({ staff: o.staff, name: person?.name ?? UNKNOWN, item: o.item, itemName: itemById.get(o.item).name });
    }

    const units = [...groups.entries()]
      .sort(([a], [b]) => a.localeCompare(b, 'zh-Hant'))
      .map(([unit, rows]) => ({ unit, rows: rows.sort((a, b) => a.staff.localeCompare(b.staff)) }));
    const total = [...counts.values()].reduce((n, c) => n + c, 0);

    return {
      meal,
      items: items.map((m) => ({ id: m.id, name: m.name, veg: m.veg, count: counts.get(m.id) })),
      total,
      headcount: mealOrders.length,
      units,
    };
  });

  return { date, meals };
}
