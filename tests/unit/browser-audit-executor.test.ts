import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it, vi } from 'vitest';

import {
  BrowserRunnerError,
  BrowserWaitError,
  type BrowserActionResult,
} from '../../src/browser/index.js';
import type { PreparedRunConfiguration } from '../../src/cli/run-command.js';
import { OpenAIEnvironmentBlockedError } from '../../src/evaluation/openai-failures.js';
import { parseProtocolYaml } from '../../src/protocol/index.js';
import {
  executePreparedBrowserAudit,
  EnvironmentBlockedError,
  type ControlledBrowserRunner,
} from '../../src/run/index.js';

const protocolPath = fileURLToPath(
  new URL('../../protocols/ecommerce-desktop.yaml', import.meta.url),
);

describe('browser audit execution', () => {
  it('observes a configured cart without claiming a missing prerequisite or keyboard traversal', async () => {
    const base = createConfiguration();
    const browser: ControlledBrowserRunner = {
      execute: vi.fn(async (action): Promise<BrowserActionResult> =>
        action.type === 'goto'
          ? { type: 'goto', url: 'https://store.example/cart' }
          : {
              type: 'run_cart_test',
              url: 'https://store.example/cart',
              results: {
                productName: 'Poster',
                itemPresent: true,
                quantity: { present: true, value: '1' },
                price: { present: true, value: '$60' },
                actions: [],
                checkout: { present: true },
                complete: true,
                interactionMode: 'keyboard',
              },
            },
      ),
      close: vi.fn(async () => {}),
    };
    const configuration = {
      ...base,
      protocol: {
        ...base.protocol,
        tests: [
          {
            ...base.protocol.tests[0]!,
            executor: {
              type: 'scripted_browser' as const,
              actions: [
                {
                  type: 'goto' as const,
                  target: 'cart',
                  risk: 'safe' as const,
                },
                {
                  type: 'run_cart_test' as const,
                  interactionMode: 'keyboard' as const,
                  risk: 'safe' as const,
                },
              ],
            },
          },
        ],
      },
    };
    const result = await executePreparedBrowserAudit(configuration, {
      launchBrowser: async () => browser,
      createEvidenceStore: () => ({
        persist: async (write) => ({
          evidence: write.evidence,
          manifestPath: 'evidence/cart.json',
        }),
      }),
    });
    expect(result.status).toBe('completed');
    expect(result.findings).toEqual([]);
    expect(result.evidence[0]?.page.journeyStage).toBe('cart');
    expect(browser.execute).toHaveBeenCalledTimes(2);
  });

  it('connects protocol actions to one browser and always closes it', async () => {
    const configuration = createConfiguration();
    const browser: ControlledBrowserRunner = {
      execute: vi.fn(() =>
        Promise.resolve({ type: 'capture' as const, requestedEvidence: [] }),
      ),
      close: vi.fn(() => Promise.resolve()),
    };

    const result = await executePreparedBrowserAudit(configuration, {
      launchBrowser: () => Promise.resolve(browser),
      createRunId: () => 'run_browser',
      now: () => new Date('2026-08-22T12:00:00.000Z'),
    });

    expect(result.status).toBe('completed');
    expect(browser.execute).toHaveBeenCalledTimes(
      configuration.protocol.tests.reduce(
        (total, test) => total + test.executor.actions.length,
        0,
      ),
    );
    expect(browser.close).toHaveBeenCalledOnce();
  });

  it('closes the browser after an action failure', async () => {
    const browser: ControlledBrowserRunner = {
      execute: vi.fn(() => Promise.reject(new Error('browser failed'))),
      close: vi.fn(() => Promise.resolve()),
    };

    const result = await executePreparedBrowserAudit(createConfiguration(), {
      launchBrowser: () => Promise.resolve(browser),
    });

    expect(result.status).toBe('failed');
    expect(browser.close).toHaveBeenCalledOnce();
  });

  it('preserves a browser policy block in the run result', async () => {
    const browser: ControlledBrowserRunner = {
      execute: vi.fn(() =>
        Promise.reject(
          new BrowserRunnerError('browser_destination_blocked', 'blocked'),
        ),
      ),
      close: vi.fn(() => Promise.resolve()),
    };

    const result = await executePreparedBrowserAudit(createConfiguration(), {
      launchBrowser: () => Promise.resolve(browser),
    });

    expect(result.tests[0]).toMatchObject({
      status: 'failed',
      error: { code: 'policy_blocked' },
    });
  });

  it.each([
    {
      error: new EnvironmentBlockedError('inventory_unavailable'),
      reason: 'inventory_unavailable',
    },
    {
      error: new OpenAIEnvironmentBlockedError('authentication_required'),
      reason: 'authentication_required',
    },
    {
      error: new OpenAIEnvironmentBlockedError('external_service_unavailable', {
        cause: new BrowserWaitError('wait_timeout', 'nested timeout'),
      }),
      reason: 'external_service_unavailable',
    },
    {
      error: new EnvironmentBlockedError('captcha', {
        cause: new BrowserWaitError('wait_timeout', 'nested timeout'),
      }),
      reason: 'captcha',
    },
    {
      error: new BrowserRunnerError('browser_action_failed', 'timed out', {
        cause: new BrowserWaitError('wait_timeout', 'timed out'),
      }),
      reason: 'timeout',
    },
  ] as const)(
    'classifies $reason as an environmental block',
    async ({ error, reason }) => {
      let firstAction = true;
      const browser: ControlledBrowserRunner = {
        execute: vi.fn(() => {
          if (firstAction) {
            firstAction = false;
            return Promise.reject(error);
          }
          return Promise.resolve({
            type: 'capture' as const,
            requestedEvidence: [],
          });
        }),
        close: vi.fn(() => Promise.resolve()),
      };

      const result = await executePreparedBrowserAudit(createConfiguration(), {
        launchBrowser: () => Promise.resolve(browser),
      });

      expect(result.status).toBe('completed_with_blocks');
      expect(result.tests[0]).toMatchObject({
        status: 'environment_blocked',
        reason,
      });
      expect(result.findings).toEqual([]);
    },
  );
});

function createConfiguration(): PreparedRunConfiguration {
  const protocol = parseProtocolYaml(readFileSync(protocolPath, 'utf8'), {
    environment: { AUDIT_BASE_URL: 'https://store.example/' },
  });
  return {
    targetUrl: 'https://store.example/',
    protocolPath,
    outputDirectory: '/tmp/a11y-audit-test-output',
    headless: true,
    browserTimeoutMs: 5_000,
    protocol,
  };
}
