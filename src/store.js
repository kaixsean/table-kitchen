import { readFileSync } from 'node:fs';

const DATA_DIR = new URL('../data/', import.meta.url);

const readJson = (name) => JSON.parse(readFileSync(new URL(name, DATA_DIR), 'utf8'));

export function loadSeed() {
  return {
    menu: readJson('menu.json'),
    staff: readJson('staff.json'),
    orders: readJson('orders_seed.json'),
    subsidy: readJson('subsidy.json'),
  };
}

// 記憶體資料；不給 data 時載入 data/*.json。reset() 還原成建立時的資料
export function createStore(data) {
  const initial = structuredClone(data ?? loadSeed());
  const store = {
    reset() {
      const fresh = structuredClone(initial);
      store.menu = fresh.menu;
      store.staff = fresh.staff;
      store.orders = fresh.orders;
      store.subsidy = fresh.subsidy ?? {};
    },
  };
  store.reset();
  return store;
}
