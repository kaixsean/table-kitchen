import { defineConfig } from '@playwright/test';

const PORT = 3100;

export default defineConfig({
  testDir: './e2e',
  // 伺服器狀態（訂單、模擬時間）共用，測試必須依序執行
  fullyParallel: false,
  workers: 1,
  use: {
    baseURL: `http://localhost:${PORT}`,
  },
  webServer: {
    command: 'npm start',
    url: `http://localhost:${PORT}/api/staff`,
    env: { PORT: String(PORT) },
    reuseExistingServer: false,
  },
});
