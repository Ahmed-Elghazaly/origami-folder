import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    testTimeout: 30_000,
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      // DOM-, canvas- and WebGL-heavy modules are covered by the Playwright suite in e2e/.
      exclude: ['src/main.ts', 'src/app/**', 'src/render/**', 'src/worker.ts'],
    },
  },
});
