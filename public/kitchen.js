const $ = (sel) => document.querySelector(sel);
const dateInput = $('#kitchen-date');
const title = $('#kitchen-title');
const messageBox = $('#message');
const prepRoot = $('#prep');

const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'];
let prepRequest = 0;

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

function dayLabel(date) {
  const d = new Date(`${date}T00:00:00Z`);
  return `${d.getUTCFullYear()}/${d.getUTCMonth() + 1}/${d.getUTCDate()}（${WEEKDAYS[d.getUTCDay()]}）`;
}

function renderItems(meal) {
  const rows = meal.items.map((item) => {
    const name = el('td', { textContent: item.name }, item.veg ? el('span', { className: 'veg', textContent: '素' }) : null);
    const tr = el('tr', {}, [name, el('td', { className: 'item-count', textContent: String(item.count) })]);
    tr.dataset.item = item.id;
    return tr;
  });
  return el('table', { className: 'prep-items' }, [
    el('thead', {}, el('tr', {}, [el('th', { textContent: '品項' }), el('th', { textContent: '份數' })])),
    el('tbody', {}, rows),
    el('tfoot', {}, el('tr', {}, [el('th', { textContent: '合計' }), el('th', { className: 'meal-total', textContent: String(meal.total) })])),
  ]);
}

function renderUnits(meal) {
  if (meal.units.length === 0) return el('p', { className: 'hint', textContent: '沒有訂單。' });
  return el('div', { className: 'prep-units' }, meal.units.map((group) => {
    const rows = group.rows.map((r) => {
      const tr = el('tr', {}, [
        el('td', { className: 'staff-id', textContent: r.staff }),
        el('td', { className: 'staff-name', textContent: r.name }),
        el('td', { className: 'item-name', textContent: r.itemName }),
      ]);
      tr.dataset.staff = r.staff;
      return tr;
    });
    const section = el('section', { className: 'prep-unit' }, [
      el('h4', { textContent: `${group.unit}（${group.rows.length} 人）` }),
      el('table', {}, [
        el('thead', {}, el('tr', {}, ['工號', '姓名', '品項'].map((t) => el('th', { textContent: t })))),
        el('tbody', {}, rows),
      ]),
    ]);
    section.dataset.unit = group.unit;
    return section;
  }));
}

function renderMeal(meal) {
  const heading = el('h2', { textContent: meal.meal });
  const section = el('section', { className: 'prep-meal' }, heading);
  section.dataset.meal = meal.meal;
  if (meal.items.length === 0) {
    section.append(el('p', { className: 'no-meal', textContent: '本餐無供餐' }));
    return section;
  }
  heading.append(el('span', { className: 'meal-headcount', textContent: `名單 ${meal.headcount} 人` }));
  section.append(renderItems(meal), el('h3', { textContent: '依單位名單' }), renderUnits(meal));
  return section;
}

async function loadPrep() {
  const date = dateInput.value;
  const requestId = ++prepRequest;
  messageBox.hidden = true;
  if (!date) {
    title.textContent = '';
    prepRoot.replaceChildren(el('p', { className: 'hint', textContent: '請選擇供餐日期。' }));
    return;
  }
  const res = await fetch(`/api/kitchen?${new URLSearchParams({ date })}`);
  const body = await res.json().catch(() => ({}));
  if (requestId !== prepRequest) return; // 已有較新的請求
  if (!res.ok) {
    title.textContent = '';
    prepRoot.replaceChildren();
    showError(body.message ?? '無法載入備餐單');
    return;
  }
  title.textContent = dayLabel(body.date);
  prepRoot.replaceChildren(...body.meals.map(renderMeal));
}

dateInput.addEventListener('change', loadPrep);
$('#print-btn').addEventListener('click', () => window.print());

// 預設為（模擬）現在時間的日期
async function init() {
  const res = await fetch('/api/clock');
  if (res.ok && !dateInput.value) {
    const { now } = await res.json();
    dateInput.value = now.slice(0, 10);
  }
  await loadPrep();
}

init();
