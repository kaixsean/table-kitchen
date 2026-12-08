import { createApp } from './app.js';
import { createStore } from './store.js';
import { createClock } from './clock.js';

const port = Number(process.env.PORT) || 3000;
const app = createApp({ store: createStore(), clock: createClock() });

app.listen(port, () => {
  console.log(`員工餐廳訂餐網站：http://localhost:${port}`);
});
