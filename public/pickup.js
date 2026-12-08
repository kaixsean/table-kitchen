const $ = (sel) => document.querySelector(sel);
const form = $('#pickup-form');
const staffInput = $('#pickup-staff');
const submitBtn = $('#pickup-btn');
const dialog = $('#pickup-dialog');
const dialogBody = dialog.querySelector('.pickup-body');
const list = $('#pickup-list');

let listRequest = 0;

function el(tag, props = {}, children = []) {
  const node = document.createElement(tag);
  Object.assign(node, props);
  for (const child of [].concat(children)) {
    if (child !== null && child !== undefined) node.append(child);
  }
  return node;
}

function showResult(type, children) {
  dialog.dataset.type = type;
  dialogBody.replaceChildren(...children);
  if (!dialog.open) dialog.showModal();
}

function renderList(orders) {
  if (orders.length === 0) {
    list.replaceChildren(el('li', { className: 'hint', textContent: '今天沒有訂單。' }));
    return;
  }
  list.replaceChildren(...orders.map((o) => {
    const li = el('li', { className: 'order-row pickup-row' }, [
      el('span', { className: 'order-when', textContent: o.meal }),
      el('span', { textContent: `${o.staff} ${o.name ?? '（查無員工）'}` }),
      el('span', { className: 'order-name', textContent: o.itemName }),
      el('span', { className: `order-status status-${o.status}`, textContent: o.status }),
    ]);
    li.dataset.order = o.id;
    return li;
  }));
}

async function loadList() {
  const requestId = ++listRequest;
  try {
    const res = await fetch('/api/pickup');
    if (!res.ok) throw new Error(String(res.status));
    const body = await res.json();
    if (requestId !== listRequest) return; // 已有較新的請求
    $('#pickup-now').textContent = body.now;
    $('#current-meal').textContent = body.meal ?? '非取餐時段';
    $('#pickup-date').textContent = body.date;
    renderList(body.orders);
  } catch {
    if (requestId !== listRequest) return;
    list.replaceChildren(el('li', { className: 'hint', textContent: '無法載入今日取餐狀況' }));
  }
}

async function register(staff) {
  submitBtn.disabled = true;
  try {
    const res = await fetch('/api/pickup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ staff }),
    });
    const body = await res.json().catch(() => ({}));
    if (res.ok) {
      showResult('success', [
        el('p', { className: 'pickup-title', textContent: '登記成功，請取餐' }),
        el('p', { className: 'pickup-name', textContent: body.staff.name }),
        el('p', { className: 'pickup-meal', textContent: body.meal }),
        el('p', { className: 'pickup-item', textContent: body.item.name }),
      ]);
    } else {
      showResult('error', [
        el('p', { className: 'pickup-title', textContent: '無法登記' }),
        el('p', { className: 'pickup-message', textContent: body.message ?? '登記失敗，請稍後再試' }),
      ]);
    }
  } catch {
    showResult('error', [el('p', { className: 'pickup-message', textContent: '無法連線，請稍後再試' })]);
  } finally {
    submitBtn.disabled = false;
  }
  await loadList();
}

form.addEventListener('submit', (event) => {
  event.preventDefault();
  const staff = staffInput.value;
  staffInput.value = ''; // 送出後清空，方便下一位
  register(staff);
});

// 關閉視窗後回到輸入框
dialog.addEventListener('close', () => staffInput.focus());

loadList();
