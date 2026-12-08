// US-1 訂餐規則（純函式）
export const STATUS = { ORDERED: '已訂', PICKED_UP: '已取餐', NOT_PICKED_UP: '未取餐', CANCELLED: '已取消' };

// 有效訂單：非已取消，且不是種子異常單（US-6）
const isActive = (order) => order.status !== STATUS.CANCELLED && !order.anomaly;

// 截止點：供餐日前一「日曆天」16:00:00
export function deadlineOf(item) {
  const d = new Date(`${item.date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return `${d.toISOString().slice(0, 10)} 16:00:00`;
}

// 16:00:00（含）起逾期；時間字串同格式可直接比較
export function isExpired(item, now) {
  return now >= deadlineOf(item);
}

// 剩餘 = quota − 非已取消訂單數，最低 0
export function remainingOf(item, orders) {
  const used = orders.filter((o) => o.item === item.id && isActive(o)).length;
  return Math.max(0, item.quota - used);
}

// 該員工是否訂了這個品項（已取消不算）
export function hasOrdered(staffId, item, orders) {
  return orders.some((o) => o.staff === staffId && o.item === item.id && isActive(o));
}

// 該員工訂這個品項的有效訂單（已取消不算），找不到回傳 null
export function findOrderOf(staffId, item, orders) {
  return orders.find((o) => o.staff === staffId && o.item === item.id && isActive(o)) ?? null;
}

// 該員工同日同餐的有效訂單（已取消不算），找不到回傳 null
export function findDuplicate(staffId, item, orders, menu) {
  const menuById = new Map(menu.map((m) => [m.id, m]));
  return orders.find((o) => {
    if (o.staff !== staffId || !isActive(o)) return false;
    const m = menuById.get(o.item);
    return m !== undefined && m.date === item.date && m.meal === item.meal;
  }) ?? null;
}

const shortDate = (date) => `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}`;
const shortTime = (time) => `${shortDate(time.slice(0, 10))} ${time.slice(11, 16)}`;

// 檢查順序：逾期 → 額滿 → 重複；同時違反時只回報第一項
export function validateOrder({ staffId, item, orders, menu, now }) {
  if (isExpired(item, now)) {
    return {
      ok: false, code: 'DEADLINE_PASSED',
      message: `已過訂餐截止時間（${shortTime(deadlineOf(item))}），無法訂購「${item.name}」`,
    };
  }
  if (remainingOf(item, orders) === 0) {
    return { ok: false, code: 'SOLD_OUT', message: `「${item.name}」已額滿` };
  }
  if (findDuplicate(staffId, item, orders, menu)) {
    return {
      ok: false, code: 'DUPLICATE',
      message: `您已訂購 ${shortDate(item.date)} ${item.meal}，同日同餐不可重複訂購`,
    };
  }
  return { ok: true };
}

// US-2 取消規則；檢查順序：身分不符 → 已取消 → 逾期 → 狀態非已訂，同時違反時只回報第一項
export function validateCancel({ staffId, order, item, now }) {
  if (order.staff !== staffId) {
    return { ok: false, code: 'NOT_OWNER', message: '只能取消自己的訂單' };
  }
  if (order.status === STATUS.CANCELLED) {
    return { ok: false, code: 'ALREADY_CANCELLED', message: '此訂單已經取消' };
  }
  if (isExpired(item, now)) {
    return {
      ok: false, code: 'DEADLINE_PASSED',
      message: `已過取消截止時間（${shortTime(deadlineOf(item))}），無法取消「${item.name}」`,
    };
  }
  // 12-08 決策：僅限「已訂」可取消（已取餐、未取餐不可）
  if (order.status !== STATUS.ORDERED) {
    return { ok: false, code: 'NOT_CANCELLABLE', message: `此訂單狀態為「${order.status}」，只有「已訂」的訂單可以取消` };
  }
  return { ok: true };
}
