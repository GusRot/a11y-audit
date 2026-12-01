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

const installed = existsSync(chromium.executablePath());
const fixture = (name: string) =>
  readFileSync(
    fileURLToPath(
      new URL(`../fixtures/behavioral/${name}.html`, import.meta.url),
    ),
    'utf8',
  );

describe.skipIf(!installed)('dynamic content regressions', () => {
  let server: Server;
  let origin: string;
  const directories: string[] = [];
  beforeAll(async () => {
    server = createServer((request, response) => {
      response.setHeader('content-type', 'text/html; charset=utf-8');
      response.end(
        fixture(
          request.url === '/broken'
            ? 'broken-live-region'
            : 'accessible-live-region',
        ),
      );
    });
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(async () => {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
    await Promise.all(
      directories.map((path) => rm(path, { recursive: true, force: true })),
    );
  });
  it('accepts a changed status region', async () => {
    const result = await execute('/accessible');
    expect(result.findings).toEqual([]);
    expect(result.evidence[0]).toMatchObject({ kind: 'dom_changes' });
  });
  it('reports changed content without semantic communication', async () => {
    const result = await execute('/broken');
    expect(result.findings[0]).toMatchObject({
      status: 'confirmed_behavioral',
      component: { name: 'dynamic_content_communication', selector: '#status' },
      evidenceIds: [result.evidence[0]!.id],
    });
  });
  async function execute(path: string) {
    const outputDirectory = await mkdtemp(join(tmpdir(), 'a11y-dynamic-'));
    directories.push(outputDirectory);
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
    protocolPath: 'inline-dynamic',
    outputDirectory,
    headless: true,
    browserTimeoutMs: 5_000,
    protocol: protocol(targetUrl),
  };
}
function protocol(targetUrl: string): ProtocolDefinition {
  return {
    schemaVersion: '0.1',
    metadata: {
      id: 'dynamic-content',
      version: '0.1',
      name: 'Dynamic content',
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
      id: 'fixture',
      inputs: { homepage: { source: 'static', value: targetUrl } },
      stages: ['homepage'],
      stopBefore: ['place_order', 'confirm_purchase', 'submit_payment'],
    },
    tests: [
      {
        id: 'dynamic-content',
        category: 'dynamic_content',
        researchPriority: 'medium',
        wcag: ['4.1.3'],
        objective: 'Verify changed content communication.',
        executor: {
          type: 'scripted_browser',
          actions: [
            { type: 'goto', target: 'homepage', risk: 'safe' },
            {
              type: 'run_dynamic_content_test',
              trigger: '#update',
              content: '#status',
              risk: 'safe',
            },
          ],
        },
        evidence: { collect: ['dom_changes'] },
        evaluator: {
          type: 'rule',
          assertion: { type: 'dynamic_content_communication' },
        },
      },
    ],
  };
}
