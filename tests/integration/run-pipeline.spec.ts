import { existsSync, readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { chromium } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { AuditRunFailedError } from '../../src/cli/error-handling.js';
import { createProgram } from '../../src/cli/program.js';
import type { PreparedRunConfiguration } from '../../src/cli/run-command.js';
import {
  parseProtocolYaml,
  type ProtocolDefinition,
} from '../../src/protocol/index.js';

const chromiumInstalled = existsSync(chromium.executablePath());
const protocolPath = fileURLToPath(
  new URL('../../protocols/ecommerce-desktop.yaml', import.meta.url),
);
const temporaryDirectories: string[] = [];
let origin: string;

describe.skipIf(!chromiumInstalled)('run pipeline', () => {
  let server: Server;
  const receivedCookies: string[] = [];

  beforeAll(async () => {
    server = createServer((request, response) => {
      receivedCookies.push(request.headers.cookie ?? '');
      response.setHeader('set-cookie', 'session=isolated; Path=/');
      response.setHeader('content-type', 'text/html; charset=utf-8');
      response.end(
        '<!doctype html><button aria-controls="missing-panel">Open</button><main tabindex="-1">Fixture</main>',
      );
    });
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    const address = server.address() as AddressInfo;
    origin = `http://127.0.0.1:${address.port}`;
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

  it('navigates in isolated runs and persists each completed manifest', async () => {
    receivedCookies.length = 0;
    const protocol = successfulProtocol();
    const firstOutput = await temporaryDirectory();
    const secondOutput = await temporaryDirectory();

    await runProgram(configuration(protocol, firstOutput));
    await runProgram(configuration(protocol, secondOutput));

    expect(receivedCookies).toEqual(['', '']);
    for (const output of [firstOutput, secondOutput]) {
      const manifest = JSON.parse(
        await readFile(join(output, 'run.json'), 'utf8'),
      ) as {
        status: string;
        tests: {
          status: string;
          evidence_ids: string[];
          finding_ids: string[];
        }[];
        instruments: { axe: { status: string } };
        counts: { evidence: number; findings: number };
      };
      expect(manifest).toMatchObject({
        status: 'completed',
        tests: [{ status: 'completed' }],
        instruments: { axe: { status: 'used' } },
        counts: { evidence: 2 },
      });
      expect(manifest.counts.findings).toBeGreaterThan(0);
      expect(manifest.tests[0]!.finding_ids).toHaveLength(
        manifest.counts.findings,
      );
      expect(manifest.tests[0]!.evidence_ids).toHaveLength(2);
      const report = JSON.parse(
        await readFile(join(output, 'report.json'), 'utf8'),
      ) as {
        schema_version: string;
        findings: unknown[];
        coverage: { executed_test_ids: string[] };
      };
      expect(report).toMatchObject({
        schema_version: '0.1',
        coverage: { executed_test_ids: [protocol.tests[0]!.id] },
      });
      expect(report.findings).toHaveLength(manifest.counts.findings);
      expect(await readFile(join(output, 'report.md'), 'utf8')).toContain(
        '# Accessibility audit report',
      );
      expect(await readFile(join(output, 'report.html'), 'utf8')).toContain(
        '<main id="main-content"',
      );
      const sarif = JSON.parse(
        await readFile(join(output, 'report.sarif'), 'utf8'),
      ) as {
        version: string;
        runs: { results: unknown[] }[];
      };
      expect(sarif.version).toBe('2.1.0');
      expect(sarif.runs[0]!.results).toHaveLength(manifest.counts.findings);
      const evidenceRecords = await Promise.all(
        manifest.tests[0]!.evidence_ids.map(
          async (id) =>
            JSON.parse(
              await readFile(join(output, 'evidence', `${id}.json`), 'utf8'),
            ) as {
              id: string;
              kind: string;
              source: { type: string };
              artifacts: { path: string }[];
              inline_data: {
                axe_selection?: {
                  required_tags: string[];
                  effective_rules: string[];
                };
              };
            },
        ),
      );
      const evidence = evidenceRecords.find(
        (item) => item.kind === 'axe_results',
      )!;
      expect(evidence.kind).toBe('axe_results');
      expect(evidence.inline_data.axe_selection?.required_tags).toEqual([
        'wcag21a',
        'wcag21aa',
        'wcag2a',
        'wcag2aa',
      ]);
      expect(evidence.inline_data.axe_selection?.effective_rules).toContain(
        'image-alt',
      );
      const raw = JSON.parse(
        await readFile(join(output, evidence.artifacts[0]!.path), 'utf8'),
      ) as { testEngine: { name: string }; violations: unknown[] };
      expect(raw.testEngine.name).toBe('axe-core');
      expect(raw.violations.length).toBeGreaterThan(0);
      const domEvidence = evidenceRecords.find(
        (item) => item.source.type === 'deterministic_rule',
      )!;
      const domRaw = JSON.parse(
        await readFile(join(output, domEvidence.artifacts[0]!.path), 'utf8'),
      ) as { violations: { id: string }[] };
      expect(domRaw.violations).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ id: 'aria-controls-reference-exists' }),
        ]),
      );
    }
  });

  it('persists a failed run before returning the CLI execution error', async () => {
    const output = await temporaryDirectory();

    await expect(
      runProgram(configuration(failingProtocol(), output)),
    ).rejects.toBeInstanceOf(AuditRunFailedError);

    const manifest = JSON.parse(
      await readFile(join(output, 'run.json'), 'utf8'),
    ) as { status: string; tests: { status: string }[] };
    expect(manifest).toMatchObject({
      status: 'failed',
      tests: [{ status: 'failed' }],
    });
    expect(
      JSON.parse(await readFile(join(output, 'report.json'), 'utf8')),
    ).toMatchObject({
      run_manifest: { status: 'failed' },
      coverage: {
        not_executed_tests: [expect.objectContaining({ status: 'failed' })],
      },
    });
  });

  it('runs and records local Lighthouse only when explicitly enabled', async () => {
    const output = await temporaryDirectory();
    await runProgram({
      ...configuration(successfulProtocol(), output),
      lighthouseEnabled: true,
    });

    const manifest = JSON.parse(
      await readFile(join(output, 'run.json'), 'utf8'),
    ) as {
      instruments: { lighthouse: { status: string; version?: string } };
      tests: { evidence_ids: string[] }[];
      counts: { evidence: number };
    };
    expect(manifest.instruments.lighthouse).toMatchObject({
      status: 'used',
      version: expect.stringMatching(/^13\./),
    });
    expect(manifest.tests[0]?.evidence_ids).toContain(
      'evidence_lighthouse_homepage',
    );
    expect(manifest.counts.evidence).toBe(3);

    const evidence = JSON.parse(
      await readFile(
        join(output, 'evidence/evidence_lighthouse_homepage.json'),
        'utf8',
      ),
    ) as {
      source: { type: string; tool: string; version: string };
      inline_data: { accessibility_score: number };
      artifacts: { path: string }[];
    };
    expect(evidence.source).toMatchObject({
      type: 'lighthouse',
      tool: 'lighthouse-local',
    });
    expect(evidence.inline_data.accessibility_score).toEqual(
      expect.any(Number),
    );
    expect(
      await readFile(join(output, evidence.artifacts[0]!.path), 'utf8'),
    ).toContain('"lighthouseVersion"');
  }, 60_000);
});

async function runProgram(
  configuration: PreparedRunConfiguration,
): Promise<void> {
  await createProgram({
    prepareRun: () => Promise.resolve(configuration),
    writeOutput: () => undefined,
  }).parseAsync([
    'node',
    'a11y-audit',
    'run',
    '--url',
    origin,
    '--protocol',
    protocolPath,
  ]);
}

function successfulProtocol(): ProtocolDefinition {
  const loaded = loadProtocol();
  const source = loaded.tests[1]!;
  return {
    ...loaded,
    tests: [
      {
        ...source,
        executor: {
          type: 'scripted_browser',
          actions: [
            {
              type: 'goto',
              target: 'homepage',
              waitUntil: 'load',
              risk: 'safe',
            },
            { type: 'run_axe', tags: ['wcag2a', 'wcag2aa'], risk: 'safe' },
            { type: 'run_dom_rules', risk: 'safe' },
          ],
        },
      },
    ],
  };
}

function failingProtocol(): ProtocolDefinition {
  const loaded = loadProtocol();
  const source = loaded.tests[1]!;
  if (source.executor.type !== 'scripted_browser') {
    throw new Error('Expected the keyboard test to use the browser executor');
  }
  return {
    ...loaded,
    tests: [
      {
        ...source,
        executor: {
          ...source.executor,
          actions: source.executor.actions.map((action) =>
            action.type === 'press_repeatedly'
              ? { ...action, stopWhen: 'unsupported_condition' }
              : action,
          ),
        },
      },
    ],
  };
}

function loadProtocol(): ProtocolDefinition {
  return parseProtocolYaml(readFileSync(protocolPath, 'utf8'), {
    environment: { AUDIT_BASE_URL: origin },
  });
}

function configuration(
  protocol: ProtocolDefinition,
  outputDirectory: string,
): PreparedRunConfiguration {
  return {
    targetUrl: `${origin}/`,
    protocolPath,
    outputDirectory,
    headless: true,
    browserTimeoutMs: 5_000,
    protocol,
  };
}

async function temporaryDirectory(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'a11y-run-pipeline-'));
  temporaryDirectories.push(directory);
  return directory;
}
