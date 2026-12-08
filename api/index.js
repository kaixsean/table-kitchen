// Vercel Function 進入點：匯出 Express app（不呼叫 listen）。
// 注意：資料存在記憶體，冷啟動或不同實例間狀態不共享，僅供展示。
import { createApp } from '../src/app.js';
import { createStore } from '../src/store.js';
import { createClock } from '../src/clock.js';

const app = createApp({ store: createStore(), clock: createClock() });

export default app;
