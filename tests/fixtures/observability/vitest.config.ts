import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

import TestDiagnosticsReporter from '../../support/observability/reporter.js';

export default defineConfig({
  root: fileURLToPath(new URL('../../../', import.meta.url)),
  test: {
    include: ['tests/fixtures/observability/scenarios.case.ts'],
    maxWorkers: 1,
    retry: 0,
    testTimeout: 100,
    hookTimeout: 100,
    includeTaskLocation: true,
    reporters: [
      new TestDiagnosticsReporter({
        ...(process.env.A11Y_TEST_DIAGNOSTICS_PROBE_DIR === undefined
          ? {}
          : { outputRoot: process.env.A11Y_TEST_DIAGNOSTICS_PROBE_DIR }),
      }),
    ],
  },
});
