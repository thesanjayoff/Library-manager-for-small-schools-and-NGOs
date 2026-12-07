import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

// Separate from vitest.config.ts: the evaluation harness in src/eval seeds
// 10,000 records and starts a real HTTP server, so it's deliberately kept
// out of the everyday `npx vitest run` suite. Run it with:
//   npx vitest run --config vitest.eval.config.ts
export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    globals: false,
    include: ['src/eval/**/*.eval.ts'],
    testTimeout: 120_000,
  },
});
