import { defineConfig } from 'vitest/config';
import TestDiagnosticsReporter from './tests/support/observability/reporter.js';

export default defineConfig({
  test: {
    include: ['tests/**/*.{test,spec}.ts'],
    testTimeout: 15_000,
    hookTimeout: 10_000,
    maxWorkers: 1,
    retry: 0,
    includeTaskLocation: true,
    reporters: ['default', new TestDiagnosticsReporter()],
  },
});
