import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import path from 'node:path';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, '.'),
      '@social/types': path.resolve(import.meta.dirname, '../../packages/types/src/index.ts'),
      '@social/validation': path.resolve(import.meta.dirname, '../../packages/validation/src/index.ts'),
      '@social/shared': path.resolve(import.meta.dirname, '../../packages/shared/src/index.ts'),
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./vitest.setup.ts'],
    include: ['tests-vitest/**/*.test.{ts,tsx}'],
    testTimeout: 15000,
  },
});
