import { existsSync, readFileSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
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
const fixtureDirectory = fileURLToPath(
  new URL('../fixtures/screen-reader/', import.meta.url),
);

describe.skipIf(!chromiumInstalled)('screen reader regressions', () => {
  let server: Server;
  let origin: string;
  const directories: string[] = [];

  beforeAll(async () => {
    server = createServer((request, response) => {
      const fixture =
        request.url === '/broken' ? 'broken.html' : 'accessible.html';
      response.setHeader('content-type', 'text/html; charset=utf-8');
      response.end(readFileSync(join(fixtureDirectory, fixture), 'utf8'));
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

  it('preserves an accessible heading, control name, and announced update', async () => {
    const { result, outputDirectory } = await execute('/accessible');

    expect(result.status).toBe('completed');
    expect(result.findings).toEqual([]);
    const announcement = await announcementArtifact(result, outputDirectory);
    expect(announcement.itemText).toMatch(/Add featured product to cart/i);
    expect(announcement.focusOrderComparison.consistent).toBe(true);
  });

  it('reports broken heading, missing control name, and silent update', async () => {
    const { result, outputDirectory } = await execute('/broken');
    const rules = result.findings.map((finding) => finding.component.name);

    expect(result.status).toBe('completed');
    expect(rules).toEqual(
      expect.arrayContaining([
        'heading-order',
        'role-control-name',
        'dynamic_content_communication',
      ]),
    );
    const announcement = await announcementArtifact(result, outputDirectory);
    expect(announcement.itemText).not.toMatch(/Add to cart/i);
  });

  async function execute(path: '/accessible' | '/broken') {
    const outputDirectory = await mkdtemp(
      join(tmpdir(), 'a11y-screen-reader-regression-'),
    );
    directories.push(outputDirectory);
    return {
      result: await executePreparedBrowserAudit(
        configuration(`${origin}${path}`, outputDirectory),
      ),
      outputDirectory,
    };
  }

  async function announcementArtifact(
    result: Awaited<ReturnType<typeof executePreparedBrowserAudit>>,
    outputDirectory: string,
  ) {
    const evidence = result.evidence.find(
      (candidate) => candidate.kind === 'screen_reader_announcement',
    )!;
    return JSON.parse(
      await readFile(
        join(outputDirectory, evidence.artifacts[0]!.path),
        'utf8',
      ),
    ) as {
      itemText: string;
      focusOrderComparison: { consistent: boolean };
    };
  }
});

function configuration(
  targetUrl: string,
  outputDirectory: string,
): PreparedRunConfiguration {
  return {
    targetUrl,
    protocolPath: 'inline-screen-reader-regression',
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
      id: 'screen-reader-regression',
      version: '0.1',
      name: 'Screen reader regression fixtures',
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
        id: 'screen-reader-regression',
        category: 'semantic_labeling',
        researchPriority: 'high',
        wcag: ['1.1.1', '1.3.1', '4.1.2', '4.1.3'],
        objective: 'Verify bounded screen reader semantics and announcements.',
        executor: {
          type: 'scripted_browser',
          actions: [
            { type: 'goto', target: 'homepage', risk: 'safe' },
            { type: 'focus', target: '#action', risk: 'safe' },
            { type: 'capture_screen_reader_announcement', risk: 'safe' },
            { type: 'run_dom_rules', risk: 'safe' },
            {
              type: 'run_dynamic_content_test',
              trigger: '#action',
              content: '#feedback',
              risk: 'safe',
            },
          ],
        },
        evidence: {
          collect: ['screen_reader_announcement', 'dom_changes'],
        },
        evaluator: {
          type: 'rule',
          assertion: { type: 'screen_reader_regression_checked' },
        },
      },
    ],
  };
}
