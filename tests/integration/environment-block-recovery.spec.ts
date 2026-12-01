import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { chromium } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { BrowserRunner } from '../../src/browser/index.js';
import type { PreparedRunConfiguration } from '../../src/cli/run-command.js';
import type { ProtocolDefinition } from '../../src/protocol/index.js';
import {
  executePreparedBrowserAudit,
  type EnvironmentBlockReason,
} from '../../src/run/index.js';

const chromiumInstalled = existsSync(chromium.executablePath());

describe.skipIf(!chromiumInstalled)('controlled environment recovery', () => {
  let server: Server;
  let origin: string;
  const directories: string[] = [];

  beforeAll(async () => {
    server = createServer((request, response) => {
      response.setHeader('content-type', 'text/html; charset=utf-8');
      response.end(PAGES[request.url ?? '/'] ?? '<main>Available</main>');
    });
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((error) =>
        error === undefined ? resolve() : reject(error),
      );
    });
    await Promise.all(
      directories.map((directory) =>
        rm(directory, { recursive: true, force: true }),
      ),
    );
  });

  it.each([
    ['/captcha', 'captcha'],
    ['/inventory', 'inventory_unavailable'],
    ['/login', 'authentication_required'],
    ['/service', 'external_service_unavailable'],
  ] as const)(
    'classifies %s without creating an audit failure',
    async (path, reason) => {
      const runner = await BrowserRunner.launch({
        headless: true,
        timeoutMs: 5_000,
        viewport: { kind: 'desktop', width: 1280, height: 720 },
        authorizedUrl: origin,
        journeyInputs: {},
      });
      try {
        await expect(
          runner.execute({
            type: 'goto',
            target: `${origin}${path}`,
            risk: 'safe',
          }),
        ).rejects.toMatchObject({
          code: 'browser_environment_blocked',
          environmentReason: reason,
        });
      } finally {
        await runner.close();
      }
    },
  );

  it.each([
    ['/captcha', 'captcha'],
    ['/inventory', 'inventory_unavailable'],
    ['/service', 'external_service_unavailable'],
    ['/available', 'timeout'],
  ] as const)(
    'records %s as an environmental block without accessibility findings',
    async (path, reason) => {
      const outputDirectory = await mkdtemp(
        join(tmpdir(), 'a11y-environment-block-'),
      );
      directories.push(outputDirectory);
      const targetUrl = `${origin}${path}`;
      const result = await executePreparedBrowserAudit(
        configuration(targetUrl, outputDirectory, reason),
      );

      expect(result.status).toBe('completed_with_blocks');
      expect(result.findings).toEqual([]);
      expect(result.tests).toEqual([
        expect.objectContaining({
          testId: `environment-${reason}`,
          status: 'environment_blocked',
          reason,
        }),
      ]);
    },
  );
});

const PAGES: Readonly<Record<string, string>> = {
  '/captcha': '<iframe title="Security CAPTCHA" srcdoc="Challenge"></iframe>',
  '/inventory':
    '<p role="status">Out of stock</p><button disabled>Add to cart</button>',
  '/login':
    '<form><label>Password <input type="password"></label><button>Sign in</button></form>',
  '/service': '<div role="alert">Service temporarily unavailable</div>',
};

function configuration(
  targetUrl: string,
  outputDirectory: string,
  reason: EnvironmentBlockReason,
): PreparedRunConfiguration {
  return {
    targetUrl,
    protocolPath: 'inline-environment-block',
    outputDirectory,
    headless: true,
    browserTimeoutMs: 1_000,
    protocol: protocol(targetUrl, reason),
  };
}

function protocol(
  targetUrl: string,
  reason: EnvironmentBlockReason,
): ProtocolDefinition {
  return {
    schemaVersion: '0.1',
    metadata: {
      id: 'environment-block',
      version: '0.1',
      name: 'Environment block',
    },
    scope: {
      platform: 'web',
      viewport: { kind: 'desktop', width: 1280, height: 720 },
      domain: 'ecommerce',
    },
    standard: { name: 'WCAG', version: '2.1', targetLevel: 'AA' },
    researchBasis: {
      artifact: 'priority_accessibility_verification_guide',
      version: '0.1',
    },
    journey: {
      id: 'environment-fixture',
      inputs: { homepage: { source: 'static', value: targetUrl } },
      stages: ['homepage'],
      stopBefore: ['place_order', 'confirm_purchase', 'submit_payment'],
    },
    tests: [
      {
        id: `environment-${reason}`,
        category: 'dynamic_content',
        researchPriority: 'medium',
        wcag: ['4.1.3'],
        objective: 'Classify environmental interruption separately.',
        executor: {
          type: 'scripted_browser',
          actions: [
            { type: 'goto', target: 'homepage', risk: 'safe' },
            ...(reason === 'timeout'
              ? [
                  {
                    type: 'wait_for_selector' as const,
                    target: '#never-appears',
                    state: 'visible' as const,
                    timeoutMs: 20,
                    risk: 'safe' as const,
                  },
                ]
              : []),
          ],
        },
        evidence: { collect: ['dom_changes'] },
        evaluator: {
          type: 'rule',
          assertion: { type: 'environment_available' },
        },
      },
    ],
  };
}
