import express from 'express';
import { STATUS, deadlineOf, isExpired, remainingOf, findDuplicate, findOrderOf, validateOrder, validateCancel } from './rules.js';
import { isValidTime } from './clock.js';
import { buildPrepList, isValidDate } from './kitchen.js';
import { markNoShows, mealAt, findPickup, todayOrders } from './pickup.js';
import { buildSettlement, toCsv } from './settlement.js';

const PUBLIC_DIR = new URL('../public/', import.meta.url).pathname;

const fail = (res, status, code, message) => res.status(status).json({ code, message });

function nextOrderId(orders) {
  const max = orders.reduce((n, o) => {
    const m = /^O(\d+)$/.exec(o.id);
    return m ? Math.max(n, Number(m[1])) : n;
  }, 0);
  return `O${String(max + 1).padStart(3, '0')}`;
}

export function createApp({ store, clock }) {
  const app = express();
  app.use(express.json());
  app.use(express.static(PUBLIC_DIR));

  // US-4：查詢或登記前，先把逾時未取的「已訂」標記為「未取餐」
  app.use('/api', (req, res, next) => {
    markNoShows({ orders: store.orders, menu: store.menu, now: clock.now() });
    next();
  });

  function menuView(item, staffId, now) {
    const remaining = remainingOf(item, store.orders);
    const orderId = staffId ? (findOrderOf(staffId, item, store.orders)?.id ?? null) : null;
    return {
      ...item,
      remaining,
      deadline: deadlineOf(item),
      expired: isExpired(item, now),
      full: remaining === 0,
      alreadyOrdered: staffId ? findDuplicate(staffId, item, store.orders, store.menu) !== null : false,
      ordered: orderId !== null,
      orderId,
    };
  }

  app.get('/api/staff', (req, res) => {
    res.json(store.staff);
  });

  app.get('/api/menu', (req, res) => {
    const staffId = typeof req.query.staff === 'string' ? req.query.staff : '';
    const now = clock.now();
    res.json(store.menu.map((item) => menuView(item, staffId, now)));
  });

  app.post('/api/orders', (req, res) => {
    const { staff: staffId, item: itemId } = req.body ?? {};
    if (typeof staffId !== 'string' || !staffId || typeof itemId !== 'string' || !itemId) {
      return fail(res, 400, 'BAD_REQUEST', '請選擇員工與品項');
    }
    if (!store.staff.some((s) => s.id === staffId)) {
      return fail(res, 400, 'STAFF_NOT_FOUND', `找不到員工 ${staffId}`);
    }
    const item = store.menu.find((m) => m.id === itemId);
    if (!item) {
      return fail(res, 404, 'ITEM_NOT_FOUND', `找不到品項 ${itemId}`);
    }

    // 檢查與寫入之間沒有 await，單執行緒下不會被其他請求插隊
    const now = clock.now();
    const result = validateOrder({ staffId, item, orders: store.orders, menu: store.menu, now });
    if (!result.ok) {
      return fail(res, 409, result.code, result.message);
    }
    const order = { id: nextOrderId(store.orders), staff: staffId, item: itemId, ordered_at: now, status: STATUS.ORDERED };
    store.orders.push(order);
    res.status(201).json({ order, item: menuView(item, staffId, now) });
  });

  const MEAL_ORDER = { 午餐: 0, 晚餐: 1 };

  function orderView(order, now) {
    const item = store.menu.find((m) => m.id === order.item);
    if (!item) {
      // 品項不存在的異常單（US-6 再處理），只顯示、不可取消
      return { ...order, itemName: '（品項不存在）', date: '', meal: '', price: null, deadline: null, cancellable: false };
    }
    return {
      ...order,
      itemName: item.name,
      date: item.date,
      meal: item.meal,
      price: item.price,
      deadline: deadlineOf(item),
      cancellable: validateCancel({ staffId: order.staff, order, item, now }).ok,
    };
  }

  // 該員工的訂單（我的訂單），依供餐日、餐別、訂購時間排序
  app.get('/api/orders', (req, res) => {
    const staffId = typeof req.query.staff === 'string' ? req.query.staff : '';
    if (!staffId) return res.json([]);
    const now = clock.now();
    const list = store.orders
      .filter((o) => o.staff === staffId)
      .map((o) => orderView(o, now))
      .sort((a, b) => a.date.localeCompare(b.date)
        || (MEAL_ORDER[a.meal] ?? 9) - (MEAL_ORDER[b.meal] ?? 9)
        || a.ordered_at.localeCompare(b.ordered_at));
    res.json(list);
  });

  // US-2 取消訂單：body { staff } 為下拉選單目前選定的員工
  app.post('/api/orders/:id/cancel', (req, res) => {
    const staffId = req.body?.staff;
    if (typeof staffId !== 'string' || !staffId) {
      return fail(res, 400, 'BAD_REQUEST', '請先選擇員工');
    }
    const order = store.orders.find((o) => o.id === req.params.id);
    if (!order) {
      return fail(res, 404, 'ORDER_NOT_FOUND', `找不到訂單 ${req.params.id}`);
    }
    const item = store.menu.find((m) => m.id === order.item);
    if (!item) {
      return fail(res, 409, 'ITEM_NOT_FOUND', '此訂單的品項不存在，無法取消');
    }

    const now = clock.now();
    const result = validateCancel({ staffId, order, item, now });
    if (!result.ok) {
      return fail(res, result.code === 'NOT_OWNER' ? 403 : 409, result.code, result.message);
    }
    order.status = STATUS.CANCELLED;
    res.json({ order, item: menuView(item, staffId, now) });
  });

  // US-3 廚房備餐單：?date=YYYY-MM-DD
  app.get('/api/kitchen', (req, res) => {
    const date = req.query.date;
    if (!isValidDate(date)) {
      return fail(res, 400, 'INVALID_DATE', '日期格式應為 YYYY-MM-DD');
    }
    res.json(buildPrepList({ date, menu: store.menu, staff: store.staff, orders: store.orders }));
  });

  // US-4 取餐登記：body { staff } 為輸入的員工編號
  app.post('/api/pickup', (req, res) => {
    const raw = req.body?.staff;
    const staffId = typeof raw === 'string' ? raw.trim() : '';
    if (!staffId) return fail(res, 400, 'BAD_REQUEST', '請輸入員工編號');
    const person = store.staff.find((s) => s.id === staffId);
    if (!person) return fail(res, 404, 'STAFF_NOT_FOUND', `找不到員工 ${staffId}`);

    const result = findPickup({ staffId, orders: store.orders, menu: store.menu, now: clock.now() });
    if (!result.ok) return fail(res, 409, result.code, result.message);

    result.order.status = STATUS.PICKED_UP;
    const { item } = result;
    res.json({
      order: result.order,
      staff: { id: person.id, name: person.name, unit: person.unit },
      item: { id: item.id, name: item.name, veg: item.veg },
      meal: result.meal,
      date: result.date,
    });
  });

  // 今日取餐狀況
  app.get('/api/pickup', (req, res) => {
    const now = clock.now();
    res.json({
      now,
      date: now.slice(0, 10),
      meal: mealAt(now),
      orders: todayOrders({ orders: store.orders, menu: store.menu, staff: store.staff, now }),
    });
  });

  // US-5 月結扣款：僅限管理員（下拉選單選「管理員」，不做帳密登入）
  function settlementOf(req, res) {
    if (req.query.role !== 'admin') {
      fail(res, 403, 'FORBIDDEN', '僅限管理員操作');
      return null;
    }
    const { from, to } = req.query;
    if (!isValidDate(from) || !isValidDate(to)) {
      fail(res, 400, 'INVALID_DATE', '日期格式應為 YYYY-MM-DD');
      return null;
    }
    if (from > to) {
      fail(res, 400, 'INVALID_RANGE', '起日不可晚於迄日');
      return null;
    }
    return buildSettlement({ from, to, menu: store.menu, staff: store.staff, orders: store.orders, subsidy: store.subsidy });
  }

  app.get('/api/settlement', (req, res) => {
    const result = settlementOf(req, res);
    if (result) res.json(result);
  });

  app.get('/api/settlement.csv', (req, res) => {
    const result = settlementOf(req, res);
    if (!result) return;
    const name = `扣款_${result.from}_${result.to}.csv`;
    res.set('Content-Type', 'text/csv; charset=utf-8');
    res.set('Content-Disposition',
      `attachment; filename="settlement_${result.from}_${result.to}.csv"; filename*=UTF-8''${encodeURIComponent(name)}`);
    res.send(toCsv(result));
  });

  app.get('/api/clock', (req, res) => {
    res.json({ now: clock.now(), simulated: clock.isSimulated() });
  });

  // { now: 'YYYY-MM-DD HH:mm:ss' } 設定模擬時間；{ now: null } 改回真實時間
  app.put('/api/clock', (req, res) => {
    const value = req.body?.now ?? null;
    if (value !== null && !isValidTime(value)) {
      return fail(res, 400, 'INVALID_TIME', '時間格式應為 YYYY-MM-DD HH:mm:ss');
    }
    clock.set(value);
    res.json({ now: clock.now(), simulated: clock.isSimulated() });
  });

  // US-6 種子資料問題清單：僅限管理員
  app.get('/api/admin/issues', (req, res) => {
    if (req.query.role !== 'admin') return fail(res, 403, 'FORBIDDEN', '僅限管理員操作');
    res.json({ issues: store.issues, excluded: store.excluded });
  });

  // 訂單還原成種子資料（展示用）
  app.post('/api/admin/reset', (req, res) => {
    store.reset();
    res.json({ orders: store.orders.length });
  });

  // JSON 格式錯誤等
  app.use((err, req, res, next) => {
    if (err.type === 'entity.parse.failed') return fail(res, 400, 'BAD_REQUEST', '請求格式錯誤');
    next(err);
  });

  return app;
}
