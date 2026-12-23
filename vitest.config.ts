import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    include: [
      'tests/unit/**/*.test.{ts,tsx}',
      'tests/component/**/*.test.{ts,tsx}',
      'scripts/**/*.test.ts',
    ],
    exclude: ['node_modules', 'out', 'dist', 'tests/e2e/**'],
    clearMocks: true,
    restoreMocks: true,
  },
});
