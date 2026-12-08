const $ = (sel) => document.querySelector(sel);
const roleSelect = $('#role');
const adminOnly = $('#admin-only');
const messageBox = $('#message');
const section = $('#issues-section');
const list = $('#issue-list');
const summary = $('#issue-summary');

const EFFECT = '不計入名額、備餐、扣款，不可取餐';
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

function hideIssues() {
  section.hidden = true;
  list.replaceChildren();
}

function render({ issues, excluded }) {
  summary.textContent = `共 ${issues.length} 個問題，排除 ${excluded.length} 筆異常單`;
  list.replaceChildren(...issues.map((i) => {
    const li = el('li', { className: `issue ${i.excluded ? 'excluded' : 'warning'}` }, [
      el('span', { className: 'issue-badge', textContent: i.excluded ? '異常・已排除' : '警示・未排除' }),
      el('span', { className: 'issue-label', textContent: i.label }),
      el('span', { className: 'issue-message', textContent: i.message }),
      i.excluded ? el('span', { className: 'issue-effect', textContent: EFFECT }) : null,
    ]);
    li.dataset.issueType = i.type;
    return li;
  }));
  section.hidden = false;
}

async function load() {
  const id = ++request;
  messageBox.hidden = true;
  const admin = roleSelect.value === 'admin';
  adminOnly.hidden = admin;
  hideIssues();
  if (!admin) return;
  try {
    const res = await fetch(`/api/admin/issues?${new URLSearchParams({ role: roleSelect.value })}`);
    const body = await res.json().catch(() => ({}));
    if (id !== request) return; // 已有較新的請求
    if (!res.ok) {
      showError(body.message ?? '無法載入問題清單');
      return;
    }
    render(body);
  } catch {
    if (id !== request) return;
    showError('無法連線，請稍後再試');
  }
}

roleSelect.addEventListener('change', load);

async function init() {
  load();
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
