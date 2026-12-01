import { readFileSync } from 'node:fs';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, describe, expect, it } from 'vitest';

import type { PreparedRunConfiguration } from '../../src/cli/run-command.js';
import { parseProtocolYaml } from '../../src/protocol/index.js';
import {
  createRunManifest,
  persistRunManifest,
  RunManifestError,
  type RunInstrumentVersions,
  type AuditRunResult,
} from '../../src/run/index.js';

const protocolPath = fileURLToPath(
  new URL('../../protocols/ecommerce-desktop.yaml', import.meta.url),
);
const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(
    temporaryDirectories
      .splice(0)
      .map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

describe('run manifest', () => {
  it('creates a validated manifest without sensitive configuration values', () => {
    const configuration = createConfiguration();
    const manifest = createRunManifest(
      configuration,
      createResult(),
      createInstruments(),
    );
    const serialized = JSON.stringify(manifest);

    expect(manifest).toMatchObject({
      schema_version: '0.1',
      run_id: 'run_manifest',
      status: 'failed',
      configuration: {
        target_origin: 'https://store.example',
        configured_journey_inputs: ['category_url', 'homepage'],
        trusted_certificate_spki_count: 0,
        stop_before: ['place_order', 'confirm_purchase', 'submit_payment'],
      },
      versions: {
        protocol: { id: 'ecommerce-priority-a11y' },
        research_guide: {
          id: 'priority_accessibility_verification_guide',
          version: '0.1',
        },
      },
      instruments: {
        runtime: { name: 'node', version: '22.0.0' },
        browser: {
          automation: { name: 'playwright', version: '1.2.3' },
          engine: { name: 'chromium', version: '140.0.0.0' },
        },
        axe: { status: 'available_not_used', version: '4.10.0' },
        lighthouse: { status: 'not_configured' },
        journey_adapters: [],
        ai_evaluator: { status: 'not_configured' },
      },
      counts: {
        tests: 2,
        completed: 0,
        failed: 1,
        skipped: 1,
        evidence: 0,
        findings: 0,
      },
    });
    expect(serialized).not.toContain('secret-token');
    expect(serialized).not.toContain('private-category');
    expect(serialized).not.toContain(configuration.protocolPath);
    expect(serialized).not.toContain(configuration.outputDirectory);
  });

  it('persists run.json atomically with owner-only permissions', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'a11y-run-manifest-'));
    temporaryDirectories.push(directory);
    const manifest = createRunManifest(
      createConfiguration(),
      createResult(),
      createInstruments(),
    );

    const path = await persistRunManifest(join(directory, 'run'), manifest);

    expect(path).toBe(join(directory, 'run', 'run.json'));
    expect(JSON.parse(await readFile(path, 'utf8'))).toEqual(manifest);
    expect((await stat(path)).mode & 0o777).toBe(0o600);
  });

  it('records the effective versioned AI configuration without credentials', () => {
    const manifest = createRunManifest(
      {
        ...createConfiguration(),
        ai: {
          version: '0.1',
          provider: 'openai',
          model: 'gpt-test',
          timeoutMs: 45_000,
          maxAttempts: 3,
          maxOutputTokens: 2_048,
        },
      },
      createResult(),
      createInstruments(),
    );

    expect(manifest.configuration.ai).toEqual({
      version: '0.1',
      provider: 'openai',
      model: 'gpt-test',
      timeout_ms: 45_000,
      max_attempts: 3,
      max_output_tokens: 2_048,
    });
    expect(JSON.stringify(manifest.configuration.ai)).not.toMatch(
      /api[_-]?key|credential|secret/i,
    );
  });

  it('rejects a result from another prepared configuration', () => {
    expect(() =>
      createRunManifest(
        createConfiguration(),
        {
          ...createResult(),
          protocolId: 'another_protocol',
        },
        createInstruments(),
      ),
    ).toThrowError(RunManifestError);
  });

  it('serializes environmental blocks separately from failures and findings', () => {
    const result: AuditRunResult = {
      ...createResult(),
      status: 'completed_with_blocks',
      tests: [
        {
          testId: 'semantic-labeling',
          sequence: 1,
          status: 'environment_blocked',
          startedAt: '2026-08-22T12:00:00.000Z',
          finishedAt: '2026-08-22T12:00:01.000Z',
          reason: 'authentication_required',
        },
      ],
    };

    const manifest = createRunManifest(
      createConfiguration(),
      result,
      createInstruments(),
    );

    expect(manifest).toMatchObject({
      status: 'completed_with_blocks',
      configuration: { ai: { version: '0.1', provider: 'none' } },
      tests: [
        {
          status: 'environment_blocked',
          reason: 'authentication_required',
        },
      ],
      counts: { failed: 0, environment_blocked: 1, findings: 0 },
    });
  });
});

function createConfiguration(): PreparedRunConfiguration {
  return {
    targetUrl: 'https://store.example/catalog?token=secret-token#private',
    protocolPath: '/private/protocol.yaml',
    outputDirectory: '/private/runs',
    headless: true,
    browserTimeoutMs: 30_000,
    protocol: parseProtocolYaml(readFileSync(protocolPath, 'utf8'), {
      environment: {
        AUDIT_BASE_URL:
          'https://store.example/catalog?token=secret-token#private',
        AUDIT_CATEGORY_URL: '/private-category',
      },
    }),
  };
}

function createInstruments(): RunInstrumentVersions {
  return {
    runtime: { name: 'node', version: '22.0.0' },
    browser: {
      automation: { name: 'playwright', version: '1.2.3' },
      engine: { name: 'chromium', version: '140.0.0.0' },
    },
    axe: { status: 'available_not_used', version: '4.10.0' },
    lighthouse: { status: 'not_configured' },
    journeyAdapters: [],
    aiEvaluator: { status: 'not_configured' },
  };
}

function createResult(): AuditRunResult {
  return {
    id: 'run_manifest',
    status: 'failed',
    targetUrl: 'https://store.example/catalog?token=secret-token#private',
    protocolId: 'ecommerce-priority-a11y',
    startedAt: '2026-08-22T12:00:00.000Z',
    finishedAt: '2026-08-22T12:00:01.000Z',
    tests: [
      {
        testId: 'semantic-labeling',
        sequence: 1,
        status: 'failed',
        startedAt: '2026-08-22T12:00:00.000Z',
        finishedAt: '2026-08-22T12:00:01.000Z',
        error: {
          code: 'execution_error',
          message: 'Test executor failed unexpectedly',
        },
      },
      {
        testId: 'keyboard-main-navigation',
        sequence: 2,
        status: 'skipped',
        reason: 'previous_test_failed',
      },
    ],
    evidence: [],
    findings: [],
  };
}
