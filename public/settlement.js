const $ = (sel) => document.querySelector(sel);
const roleSelect = $('#role');
const fromInput = $('#from');
const toInput = $('#to');
const calcBtn = $('#calc-btn');
const downloadBtn = $('#download-btn');
const adminOnly = $('#admin-only');
const messageBox = $('#message');
const table = $('#settlement-table');
const tbody = table.querySelector('tbody');
const totalRow = $('#settlement-total');

let request = 0;

function el(tag, props = {}, children = []) {
  const node = document.createElement(tag);
  Object.assign(node, props);
  for (const child of [].concat(children)) {
    if (child !== null && child !== undefined) node.append(child);
  }
  return node;
}

function showError(text) {
  messageBox.dataset.type = 'error';
  messageBox.textContent = text;
  messageBox.hidden = false;
}

const money = (n) => `$${n.toLocaleString('en-US')}`;
const isAdmin = () => roleSelect.value === 'admin';
const params = () => new URLSearchParams({ from: fromInput.value, to: toInput.value, role: roleSelect.value });

// 非管理員：停用操作並清掉已顯示的資料
function applyRole() {
  const admin = isAdmin();
  adminOnly.hidden = admin;
  for (const node of [fromInput, toInput, calcBtn, downloadBtn]) node.disabled = !admin;
  if (!admin) {
    request += 1;
    table.hidden = true;
    tbody.replaceChildren();
    messageBox.hidden = true;
  }
}

function render({ rows, total }) {
  tbody.replaceChildren(...(rows.length === 0
    ? [el('tr', {}, el('td', { colSpan: 5, className: 'hint', textContent: '此期間沒有應扣款的訂單。' }))]
    : rows.map((r) => {
      const tr = el('tr', {}, [
        el('td', { textContent: r.staff }),
        el('td', { textContent: r.name }),
        el('td', { textContent: r.unit }),
        el('td', { className: 'count', textContent: String(r.count) }),
        el('td', { className: 'amount', textContent: money(r.amount) }),
      ]);
      tr.dataset.staff = r.staff;
      return tr;
    })));
  totalRow.querySelector('.count').textContent = String(total.count);
  totalRow.querySelector('.amount').textContent = money(total.amount);
  table.hidden = false;
}

async function calculate() {
  if (!isAdmin()) return;
  const id = ++request;
  messageBox.hidden = true;
  try {
    const res = await fetch(`/api/settlement?${params()}`);
    const body = await res.json().catch(() => ({}));
    if (id !== request) return; // 已有較新的請求
    if (!res.ok) {
      table.hidden = true;
      showError(body.message ?? '無法計算扣款');
      return;
    }
    render(body);
  } catch {
    if (id !== request) return;
    table.hidden = true;
    showError('無法連線，請稍後再試');
  }
}

// 以連結觸發下載；伺服器回 attachment，檔名由伺服器決定
function download() {
  if (!isAdmin()) return;
  if (!fromInput.reportValidity() || !toInput.reportValidity()) return;
  const link = el('a', { href: `/api/settlement.csv?${params()}` });
  document.body.append(link);
  link.click();
  link.remove();
}

$('#settlement-form').addEventListener('submit', (event) => {
  event.preventDefault();
  calculate();
});
downloadBtn.addEventListener('click', download);
roleSelect.addEventListener('change', applyRole);

async function init() {
  applyRole();
  try {
    const res = await fetch('/api/staff');
    if (res.ok) {
      const staff = await res.json();
      roleSelect.append(...staff.map((s) => el('option', { value: s.id, textContent: `${s.id} ${s.name}（${s.unit}）` })));
    }
  } catch {
    // 員工清單載入失敗不影響管理員操作
  }
}

init();
