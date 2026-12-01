import { existsSync, readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { chromium } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { PreparedRunConfiguration } from '../../src/cli/run-command.js';
import type { ProtocolDefinition } from '../../src/protocol/index.js';
import { executePreparedBrowserAudit } from '../../src/run/index.js';

const chromiumInstalled = existsSync(chromium.executablePath());
const accessibleFixture = readFileSync(
  fileURLToPath(
    new URL('../fixtures/behavioral/accessible-modal.html', import.meta.url),
  ),
  'utf8',
);
const brokenFixture = readFileSync(
  fileURLToPath(
    new URL('../fixtures/behavioral/broken-modal.html', import.meta.url),
  ),
  'utf8',
);

describe.skipIf(!chromiumInstalled)('modal focus regressions', () => {
  let server: Server;
  let origin: string;
  const temporaryDirectories: string[] = [];

  beforeAll(async () => {
    server = createServer((request, response) => {
      response.setHeader('content-type', 'text/html; charset=utf-8');
      response.end(
        request.url === '/broken' ? brokenFixture : accessibleFixture,
      );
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
      temporaryDirectories.map((directory) =>
        rm(directory, { recursive: true, force: true }),
      ),
    );
  });

  it('does not report a modal with initial focus, containment and restoration', async () => {
    const result = await execute('/accessible');

    expect(result.status).toBe('completed');
    expect(result.evidence).toHaveLength(1);
    expect(result.evidence[0]).toMatchObject({
      kind: 'modal_focus',
      source: { type: 'browser', tool: 'playwright' },
      runId: result.id,
      testId: 'modal-focus-management',
      action: { sequence: 2, type: 'run_modal_focus_test' },
      inlineData: {
        trigger: '#open-modal',
        modal: '#cart-modal',
        close: '#close-modal',
        maximum_tab_steps: 3,
        repetitions: 3,
      },
    });
    expect(result.findings).toEqual([]);
  });

  it('reports each failed phase for a broken modal', async () => {
    const result = await execute('/broken');

    expect(result.status).toBe('completed');
    expect(result.findings).toHaveLength(1);
    expect(result.findings[0]).toMatchObject({
      status: 'confirmed_behavioral',
      finalPriority: 'high',
      confidence: 1,
      component: {
        name: 'modal_focus_management',
        selector: '#cart-modal',
        role: 'dialog',
      },
      evidenceIds: [result.evidence[0]!.id],
      detectors: [
        {
          type: 'deterministic_rule',
          name: 'modal-focus-management',
          version: '0.1.0',
        },
      ],
    });
    expect(result.evidence[0]).toMatchObject({
      kind: 'modal_focus',
      source: { type: 'browser', tool: 'playwright' },
      runId: result.id,
      testId: 'modal-focus-management',
      action: { sequence: 2, type: 'run_modal_focus_test' },
      artifacts: [
        expect.objectContaining({
          kind: 'json',
          mediaType: 'application/json',
        }),
      ],
    });
    expect(result.findings[0]!.reproduction.steps).toHaveLength(3);
    expect(result.findings[0]!.observed).toContain('initial_focus');
    expect(result.findings[0]!.observed).toContain('focus_containment');
    expect(result.findings[0]!.observed).toContain('focus_restoration');
    expect(result.findings[0]!.observed).toContain('100% of 3 attempt(s)');
  });

  async function execute(path: string) {
    const outputDirectory = await mkdtemp(join(tmpdir(), 'a11y-modal-focus-'));
    temporaryDirectories.push(outputDirectory);
    const targetUrl = `${origin}${path}`;
    return executePreparedBrowserAudit(
      configuration(targetUrl, outputDirectory),
    );
  }
});

function configuration(
  targetUrl: string,
  outputDirectory: string,
): PreparedRunConfiguration {
  return {
    targetUrl,
    protocolPath: 'inline-modal-focus-protocol',
    outputDirectory,
    headless: true,
    browserTimeoutMs: 5_000,
    protocol: protocol(targetUrl),
  };
}

function protocol(targetUrl: string): ProtocolDefinition {
  return {
    schemaVersion: '0.1',
    metadata: { id: 'modal-focus', version: '0.1', name: 'Modal focus' },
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
      id: 'fixture',
      inputs: { homepage: { source: 'static', value: targetUrl } },
      stages: ['homepage'],
      stopBefore: ['place_order', 'confirm_purchase', 'submit_payment'],
    },
    tests: [
      {
        id: 'modal-focus-management',
        category: 'keyboard_navigation',
        researchPriority: 'high',
        wcag: ['2.4.3'],
        objective: 'Verify modal keyboard focus management.',
        executor: {
          type: 'scripted_browser',
          actions: [
            { type: 'goto', target: 'homepage', risk: 'safe' },
            {
              type: 'run_modal_focus_test',
              trigger: '#open-modal',
              modal: '#cart-modal',
              close: '#close-modal',
              maxTabSteps: 3,
              repetitions: 3,
              risk: 'safe',
            },
          ],
        },
        evidence: { collect: ['modal_focus'] },
        evaluator: {
          type: 'rule',
          assertion: { type: 'modal_focus_management' },
        },
      },
    ],
  };
}
