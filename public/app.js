const $ = (sel) => document.querySelector(sel);
const staffSelect = $('#staff');
const simTime = $('#sim-time');
const timeMode = $('#time-mode');
const messageBox = $('#message');
const menuRoot = $('#menu');
const myOrdersSection = $('#my-orders-section');
const myOrdersList = $('#my-orders');

const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'];
let menuRequest = 0;
let ordersRequest = 0;

async function api(path, options = {}) {
  const res = await fetch(path, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...options.headers },
  });
  const body = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, body };
}

function el(tag, props = {}, children = []) {
  const node = document.createElement(tag);
  Object.assign(node, props);
  for (const child of [].concat(children)) {
    if (child !== null && child !== undefined) node.append(child);
  }
  return node;
}

function showMessage(type, text) {
  messageBox.dataset.type = type;
  messageBox.textContent = text;
  messageBox.hidden = false;
}

function dayLabel(date) {
  const d = new Date(`${date}T00:00:00Z`);
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()}（${WEEKDAYS[d.getUTCDay()]}）`;
}

const shortTime = (t) => `${Number(t.slice(5, 7))}/${Number(t.slice(8, 10))} ${t.slice(11, 16)}`;

// 不可訂的原因；優先序：已訂購（自己訂的這項）→ 已截止 → 額滿 → 本餐已訂（同餐訂了別的）
function unavailableReason(item) {
  if (item.ordered) return '已訂購';
  if (item.expired) return '已截止';
  if (item.full) return '額滿';
  if (item.alreadyOrdered) return '本餐已訂';
  return '';
}

function renderCard(item, hasStaff) {
  const reason = unavailableReason(item);
  let button;
  if (item.ordered) {
    // 自己訂的那項改為「取消」，過截止停用
    button = el('button', { type: 'button', className: 'cancel-btn', textContent: '取消' });
    button.disabled = item.expired;
    button.addEventListener('click', () => cancelOrder(item.orderId, item));
  } else {
    button = el('button', { type: 'button', className: 'order-btn', textContent: '訂購' });
    button.disabled = !hasStaff || reason !== '';
    button.addEventListener('click', () => placeOrder(item));
  }

  // 自己訂的那項用「已訂購」外觀，其餘不可訂的用灰底
  const look = item.ordered ? ' ordered' : reason ? ' unavailable' : '';
  return el('article', { className: `card${look}` }, [
    el('div', { className: 'name', textContent: item.name }, item.veg ? el('span', { className: 'veg', textContent: '素' }) : null),
    el('div', { className: 'info' }, [
      `$${item.price}・剩餘 `,
      el('span', { className: 'remaining', textContent: String(item.remaining) }),
      ` / ${item.quota} 份`,
    ]),
    el('div', { className: 'actions' }, [
      el('span', { className: 'status', textContent: reason }),
      button,
    ]),
  ]);
}

function renderMenu(items) {
  const hasStaff = staffSelect.value !== '';
  const days = new Map();
  for (const item of items) {
    if (!days.has(item.date)) days.set(item.date, new Map());
    const meals = days.get(item.date);
    if (!meals.has(item.meal)) meals.set(item.meal, []);
    meals.get(item.meal).push(item);
  }

  const sections = [];
  if (!hasStaff) sections.push(el('p', { className: 'hint', textContent: '請先在上方選擇員工再訂餐。' }));
  for (const [date, meals] of [...days].sort(([a], [b]) => a.localeCompare(b))) {
    const mealBlocks = [...meals].map(([meal, list]) => el('section', { className: 'meal' }, [
      el('h3', {}, [meal, el('span', { className: 'meal-deadline', textContent: `截止 ${shortTime(list[0].deadline)}` })]),
      el('div', { className: 'cards' }, list.map((item) => {
        const card = renderCard(item, hasStaff);
        card.dataset.item = item.id;
        return card;
      })),
    ]));
    sections.push(el('section', { className: 'day' }, [el('h2', { textContent: dayLabel(date) }), ...mealBlocks]));
  }
  menuRoot.replaceChildren(...sections);
}

async function loadMenu() {
  const requestId = ++menuRequest;
  const query = new URLSearchParams({ staff: staffSelect.value });
  const { ok, body } = await api(`/api/menu?${query}`);
  if (requestId !== menuRequest) return; // 已有較新的請求
  if (!ok) {
    showMessage('error', body.message ?? '無法載入菜單');
    return;
  }
  renderMenu(body);
}

function renderOrders(orders) {
  if (orders.length === 0) {
    myOrdersList.replaceChildren(el('li', { className: 'hint', textContent: '目前沒有訂單。' }));
    return;
  }
  myOrdersList.replaceChildren(...orders.map((o) => {
    const status = el('span', { className: `order-status status-${o.status}`, textContent: o.status });
    const children = [
      el('span', { className: 'order-when', textContent: o.date ? `${dayLabel(o.date)} ${o.meal}` : '—' }),
      el('span', { className: 'order-name', textContent: o.itemName }),
      el('span', { className: 'order-price', textContent: o.price === null ? '' : `$${o.price}` }),
      status,
    ];
    if (o.status === '已訂') {
      const button = el('button', { type: 'button', className: 'cancel-btn', textContent: '取消' });
      button.disabled = !o.cancellable;
      if (!o.cancellable) button.title = '已過取消截止時間';
      button.addEventListener('click', () => cancelOrder(o.id, { date: o.date, meal: o.meal, name: o.itemName }));
      children.push(button);
    }
    const li = el('li', { className: 'order-row' }, children);
    li.dataset.order = o.id;
    return li;
  }));
}

async function loadOrders() {
  const requestId = ++ordersRequest;
  const staff = staffSelect.value;
  if (!staff) {
    myOrdersSection.hidden = true;
    myOrdersList.replaceChildren();
    return;
  }
  const { ok, body } = await api(`/api/orders?${new URLSearchParams({ staff })}`);
  if (requestId !== ordersRequest) return; // 已有較新的請求
  if (!ok) {
    showMessage('error', body.message ?? '無法載入我的訂單');
    return;
  }
  myOrdersSection.hidden = false;
  renderOrders(body);
}

// 以後端最新狀態重畫菜單、我的訂單與時間
const refresh = () => Promise.all([loadMenu(), loadOrders(), loadClock()]);

function disableActions() {
  for (const btn of document.querySelectorAll('.order-btn, .cancel-btn')) btn.disabled = true;
}

async function cancelOrder(orderId, item) {
  disableActions();
  const { ok, body } = await api(`/api/orders/${encodeURIComponent(orderId)}/cancel`, {
    method: 'POST',
    body: JSON.stringify({ staff: staffSelect.value }),
  });
  if (ok) {
    showMessage('success', `已取消：${dayLabel(item.date)} ${item.meal}「${item.name}」`);
  } else {
    showMessage('error', body.message ?? '取消失敗，請稍後再試');
  }
  await refresh();
}

async function loadClock() {
  const { ok, body } = await api('/api/clock');
  if (!ok) return;
  simTime.value = body.now;
  timeMode.textContent = body.simulated ? '模擬時間中' : '真實時間';
  timeMode.classList.toggle('simulated', body.simulated);
}

async function placeOrder(item) {
  disableActions();
  const { ok, body } = await api('/api/orders', {
    method: 'POST',
    body: JSON.stringify({ staff: staffSelect.value, item: item.id }),
  });
  if (ok) {
    showMessage('success', `訂購成功：${dayLabel(item.date)} ${item.meal}「${item.name}」`);
  } else {
    showMessage('error', body.message ?? '訂購失敗，請稍後再試');
  }
  // 不論成功或被拒，都以後端最新狀態重畫
  await refresh();
}

async function setClock(now) {
  const { ok, body } = await api('/api/clock', { method: 'PUT', body: JSON.stringify({ now }) });
  if (!ok) {
    showMessage('error', body.message ?? '無法設定時間');
    return;
  }
  await refresh();
}

$('#time-form').addEventListener('submit', (event) => {
  event.preventDefault();
  setClock(simTime.value.trim());
});
$('#clear-time').addEventListener('click', () => setClock(null));
staffSelect.addEventListener('change', () => {
  messageBox.hidden = true;
  loadMenu();
  loadOrders();
});

async function init() {
  const { ok, body } = await api('/api/staff');
  if (ok) {
    staffSelect.append(...body.map((s) => el('option', { value: s.id, textContent: `${s.id} ${s.name}・${s.unit}` })));
  } else {
    showMessage('error', '無法載入員工清單');
  }
  await refresh();
}

init();
