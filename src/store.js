import { readFileSync } from 'node:fs';
import { checkSeed } from './seedcheck.js';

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
// 建立與重置時做種子檢查（US-6）：異常單標記 anomaly: true，問題清單存在 issues
export function createStore(data) {
  const initial = structuredClone(data ?? loadSeed());
  const store = {
    reset() {
      const fresh = structuredClone(initial);
      store.menu = fresh.menu;
      store.staff = fresh.staff;
      store.orders = fresh.orders;
      store.subsidy = fresh.subsidy ?? {};
      const { issues, excluded } = checkSeed(fresh);
      const ids = new Set(excluded);
      for (const o of store.orders) {
        if (ids.has(o.id)) o.anomaly = true;
      }
      store.issues = issues;
      store.excluded = excluded;
    },
  };
  store.reset();
  return store;
}
