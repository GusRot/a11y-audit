import { existsSync } from 'node:fs';

import { chromium } from 'playwright';
import { describe, expect, it } from 'vitest';

import { collectRunInstrumentVersions } from '../../src/run/index.js';

const chromiumInstalled = existsSync(chromium.executablePath());

describe.skipIf(!chromiumInstalled)('run instrument versions', () => {
  it('reads the exact installed runtime and browser tool versions', async () => {
    const instruments = await collectRunInstrumentVersions();

    expect(instruments).toMatchObject({
      runtime: { name: 'node', version: process.versions.node },
      browser: {
        automation: { name: 'playwright' },
        engine: { name: 'chromium' },
      },
      axe: { status: 'available_not_used' },
      lighthouse: { status: 'not_configured' },
      journeyAdapters: [],
      aiEvaluator: { status: 'not_configured' },
    });
    expect(instruments.browser.automation.version).toMatch(/^\d+\.\d+\.\d+/);
    expect(instruments.browser.engine.version).toMatch(/^\d+(?:\.\d+)+$/);
    expect(instruments.axe.version).toMatch(/^\d+\.\d+\.\d+/);
  });
});
