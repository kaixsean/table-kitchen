// US-4 取餐登記規則（純函式）
import { STATUS } from './rules.js';

// 開放時段（頭尾都含）；end 之後即為逾時
const WINDOWS = {
  午餐: { start: '11:00:00', end: '14:00:00' },
  晚餐: { start: '17:00:00', end: '20:00:00' },
};
const MEAL_ORDER = { 午餐: 0, 晚餐: 1 };

export const HOURS_TEXT = '午餐 11:00–14:00、晚餐 17:00–20:00';

// 現在時間所屬的取餐時段，不在時段內回傳 null
export function mealAt(now) {
  const time = now.slice(11);
  for (const [meal, w] of Object.entries(WINDOWS)) {
    if (time >= w.start && time <= w.end) return meal;
  }
  return null;
}

// 該品項的取餐時間是否已過（午餐 14:00:00、晚餐 20:00:00 之後）
export function isOverdue(item, now) {
  const w = WINDOWS[item.meal];
  return w !== undefined && now > `${item.date} ${w.end}`;
}

// 逾時仍為「已訂」的訂單改成「未取餐」，回傳改動筆數
export function markNoShows({ orders, menu, now }) {
  const menuById = new Map(menu.map((m) => [m.id, m]));
  let changed = 0;
  for (const o of orders) {
    if (o.status !== STATUS.ORDERED || o.anomaly) continue;
    const item = menuById.get(o.item);
    if (item && isOverdue(item, now)) {
      o.status = STATUS.NOT_PICKED_UP;
      changed += 1;
    }
  }
  return changed;
}

const shortDate = (date) => `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}`;
const byWhen = (a, b) => a.item.date.localeCompare(b.item.date) || MEAL_ORDER[a.item.meal] - MEAL_ORDER[b.item.meal];

const hoursOf = (meal) => {
  const w = WINDOWS[meal];
  return w ? `${w.start.slice(0, 5)}–${w.end.slice(0, 5)}` : '';
};

// 找出要登記的訂單；檢查順序：
//   登記成功 → 已取過 → 今天其他已訂（餐別不符／尚未到時間）→ 逾時 → 非時段 → 日期不符 → 查無今日
// 時段外仍拒絕，但今天有已訂的訂單時，提示該訂單的領取時段（12-08 決策）
// 呼叫前應先執行 markNoShows
export function findPickup({ staffId, orders, menu, now }) {
  const meal = mealAt(now);
  const today = now.slice(0, 10);
  const menuById = new Map(menu.map((m) => [m.id, m]));
  const mine = orders
    .filter((o) => o.staff === staffId && o.status !== STATUS.CANCELLED && !o.anomaly && menuById.has(o.item)) // 異常單不可取餐（US-6）
    .map((o) => ({ order: o, item: menuById.get(o.item) }));

  if (meal !== null) {
    const current = mine.filter(({ item }) => item.date === today && item.meal === meal);
    const ready = current.filter(({ order }) => order.status === STATUS.ORDERED)
      .sort((a, b) => a.order.ordered_at.localeCompare(b.order.ordered_at))[0];
    if (ready) return { ok: true, order: ready.order, item: ready.item, meal, date: today };

    const picked = current.find(({ order }) => order.status === STATUS.PICKED_UP);
    if (picked) {
      return { ok: false, code: 'ALREADY_PICKED_UP', message: `今天${meal}已取餐（${picked.item.name}），不可重複領取` };
    }
  }

  // 今天還有其他已訂的訂單：比對現在時間與訂單餐別，提示正確的領取時段
  const pending = mine.filter(({ order, item }) => order.status === STATUS.ORDERED && item.date === today).sort(byWhen)[0];
  if (pending) {
    const { meal: orderMeal } = pending.item;
    const hours = hoursOf(orderMeal);
    // 11:00 前來領今天午餐：餐別相同，只是還沒到時間
    const tooEarly = meal === null && orderMeal === '午餐' && now.slice(11) < WINDOWS.午餐.start;
    if (tooEarly) {
      return { ok: false, code: 'OUTSIDE_HOURS', message: `尚未到取餐時間（此為${orderMeal}訂單，請於 ${hours} 領取）` };
    }
    return {
      ok: false, code: 'WRONG_MEAL',
      message: hours ? `餐別不符（此為${orderMeal}訂單，請於 ${hours} 領取）` : `餐別不符（此為${orderMeal}訂單）`,
    };
  }

  const missed = mine.find(({ order, item }) => item.date === today && order.status === STATUS.NOT_PICKED_UP);
  if (missed) {
    const end = WINDOWS[missed.item.meal]?.end.slice(0, 5) ?? '';
    return { ok: false, code: 'OVERDUE', message: `今天${missed.item.meal}已逾時（${end} 截止），「${missed.item.name}」已標記為未取餐` };
  }

  if (meal === null) {
    return { ok: false, code: 'OUTSIDE_HOURS', message: `現在不是取餐時段（${HOURS_TEXT}）` };
  }

  // 日期不符：只看其他日期的訂單
  const other = mine.filter(({ order, item }) => order.status === STATUS.ORDERED && item.date !== today).sort(byWhen);
  if (other.length > 0) {
    const next = other.find(({ item }) => item.date > today) ?? other[other.length - 1];
    return {
      ok: false, code: 'DATE_MISMATCH',
      message: `日期不符：您的訂單是 ${shortDate(next.item.date)} ${next.item.meal}「${next.item.name}」，現在無法登記`,
    };
  }

  return { ok: false, code: 'NOT_ORDERED', message: `查無今日${meal}的訂餐紀錄` };
}

// 今日取餐狀況：今天所有非「已取消」的訂單，依餐別、員工編號排序
export function todayOrders({ orders, menu, staff, now }) {
  const today = now.slice(0, 10);
  const menuById = new Map(menu.map((m) => [m.id, m]));
  const staffById = new Map(staff.map((s) => [s.id, s]));
  return orders
    .filter((o) => o.status !== STATUS.CANCELLED && !o.anomaly && menuById.get(o.item)?.date === today)
    .map((o) => {
      const item = menuById.get(o.item);
      const person = staffById.get(o.staff);
      return {
        id: o.id, staff: o.staff, name: person?.name ?? null, unit: person?.unit ?? null,
        item: o.item, itemName: item.name, meal: item.meal, status: o.status,
      };
    })
    .sort((a, b) => (MEAL_ORDER[a.meal] ?? 9) - (MEAL_ORDER[b.meal] ?? 9) || a.staff.localeCompare(b.staff));
}
