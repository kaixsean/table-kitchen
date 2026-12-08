import { defineConfig } from 'vitest/config';

// e2e/ 由 Playwright 執行，不給 Vitest 收
export default defineConfig({
  test: { include: ['tests/**/*.test.js'] },
});
