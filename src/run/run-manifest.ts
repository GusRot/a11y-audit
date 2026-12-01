import { randomUUID } from 'node:crypto';
import { mkdir, rename, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { Ajv2020 } from 'ajv/dist/2020.js';

import schema from './run-manifest.schema.json' with { type: 'json' };
import type { PreparedRunConfiguration } from '../cli/run-command.js';
import {
  createRunContractVersions,
  serializeRunContractVersions,
  type SerializedRunContractVersions,
} from '../contracts/index.js';
import type { DestructiveStopPoint } from '../protocol/types.js';
import type { AuditRunResult, AuditTestRunResult } from './orchestrator.js';
import type { RunInstrumentVersions } from './instrument-versions.js';

export const RUN_MANIFEST_SCHEMA_VERSION = '0.1' as const;

export interface SerializedRunManifest {
  readonly schema_version: typeof RUN_MANIFEST_SCHEMA_VERSION;
  readonly run_id: string;
  readonly status: AuditRunResult['status'];
  readonly started_at: string;
  readonly finished_at: string;
  readonly configuration: {
    readonly target_origin: string;
    readonly headless: boolean;
    readonly timeout_ms: number;
    readonly viewport: {
      readonly kind: 'desktop';
      readonly width: number;
      readonly height: number;
    };
    readonly configured_journey_inputs: readonly string[];
    readonly stop_before: readonly DestructiveStopPoint[];
    readonly trusted_certificate_spki_count?: number;
    readonly ai:
      | { readonly version: '0.1'; readonly provider: 'none' }
      | {
          readonly version: '0.1';
          readonly provider: 'openai';
          readonly model: string;
          readonly timeout_ms: number;
          readonly max_attempts: number;
          readonly max_output_tokens: number;
        };
  };
  readonly versions: SerializedRunContractVersions;
  readonly instruments: SerializedRunInstruments;
  readonly tests: readonly SerializedAuditTestRunResult[];
  readonly counts: {
    readonly tests: number;
    readonly completed: number;
    readonly failed: number;
    readonly environment_blocked: number;
    readonly skipped: number;
    readonly evidence: number;
    readonly findings: number;
  };
}

export interface SerializedRunInstruments {
  readonly runtime: RunInstrumentVersions['runtime'];
  readonly browser: RunInstrumentVersions['browser'];
  readonly axe: RunInstrumentVersions['axe'];
  readonly lighthouse: RunInstrumentVersions['lighthouse'];
  readonly journey_adapters: RunInstrumentVersions['journeyAdapters'];
  readonly ai_evaluator:
    | { readonly status: 'not_configured' }
    | {
        readonly status: 'used';
        readonly provider: string;
        readonly model: string;
        readonly prompt_version: string;
      };
}

type SerializedAuditTestRunResult =
  | {
      readonly test_id: string;
      readonly sequence: number;
      readonly status: 'completed';
      readonly started_at: string;
      readonly finished_at: string;
      readonly evidence_ids: readonly string[];
      readonly finding_ids: readonly string[];
    }
  | {
      readonly test_id: string;
      readonly sequence: number;
      readonly status: 'failed';
      readonly started_at: string;
      readonly finished_at: string;
      readonly error: Extract<
        AuditTestRunResult,
        { status: 'failed' }
      >['error'];
    }
  | {
      readonly test_id: string;
      readonly sequence: number;
      readonly status: 'environment_blocked';
      readonly started_at: string;
      readonly finished_at: string;
      readonly reason: Extract<
        AuditTestRunResult,
        { status: 'environment_blocked' }
      >['reason'];
    }
  | {
      readonly test_id: string;
      readonly sequence: number;
      readonly status: 'skipped';
      readonly reason: 'previous_test_failed';
    };

export class RunManifestError extends Error {
  readonly code: 'manifest_invalid' | 'manifest_persistence_failed';

  constructor(
    code: 'manifest_invalid' | 'manifest_persistence_failed',
    message: string,
    options?: { readonly cause?: unknown },
  ) {
    super(message, { cause: options?.cause });
    this.name = 'RunManifestError';
    this.code = code;
  }
}

const ajv = new Ajv2020({ allErrors: true, strict: true });
ajv.addFormat('date-time', {
  type: 'string',
  validate: (value: string) =>
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/.test(value) &&
    !Number.isNaN(Date.parse(value)),
});
ajv.addFormat('uri', {
  type: 'string',
  validate: (value: string) => {
    try {
      return new URL(value).href === value || new URL(value).origin === value;
    } catch {
      return false;
    }
  },
});
const validateManifest = ajv.compile<SerializedRunManifest>(schema);

export function createRunManifest(
  configuration: PreparedRunConfiguration,
  result: AuditRunResult,
  instruments: RunInstrumentVersions,
): SerializedRunManifest {
  if (
    result.targetUrl !== configuration.targetUrl ||
    result.protocolId !== configuration.protocol.metadata.id
  ) {
    throw new RunManifestError(
      'manifest_invalid',
      'Run result does not match the prepared configuration',
    );
  }

  const tests = result.tests.map(serializeTestResult);
  const aiConfiguration = configuration.ai ?? {
    version: '0.1' as const,
    provider: 'none' as const,
  };
  const manifest: SerializedRunManifest = {
    schema_version: RUN_MANIFEST_SCHEMA_VERSION,
    run_id: result.id,
    status: result.status,
    started_at: result.startedAt,
    finished_at: result.finishedAt,
    configuration: {
      target_origin: new URL(configuration.targetUrl).origin,
      headless: configuration.headless,
      timeout_ms: configuration.browserTimeoutMs,
      viewport: configuration.protocol.scope.viewport,
      configured_journey_inputs: Object.entries(
        configuration.protocol.journey.inputs,
      )
        .filter(([, input]) => input.source === 'static')
        .map(([name]) => name)
        .sort(),
      stop_before: configuration.protocol.journey.stopBefore,
      trusted_certificate_spki_count:
        configuration.trustedCertificateSpki === undefined ? 0 : 1,
      ai:
        aiConfiguration.provider === 'none'
          ? aiConfiguration
          : {
              version: aiConfiguration.version,
              provider: aiConfiguration.provider,
              model: aiConfiguration.model,
              timeout_ms: aiConfiguration.timeoutMs,
              max_attempts: aiConfiguration.maxAttempts,
              max_output_tokens: aiConfiguration.maxOutputTokens,
            },
    },
    versions: serializeRunContractVersions(
      createRunContractVersions(configuration.protocol),
    ),
    instruments: {
      runtime: instruments.runtime,
      browser: instruments.browser,
      axe: instruments.axe,
      lighthouse: instruments.lighthouse,
      journey_adapters: instruments.journeyAdapters,
      ai_evaluator:
        instruments.aiEvaluator.status === 'not_configured'
          ? instruments.aiEvaluator
          : {
              status: instruments.aiEvaluator.status,
              provider: instruments.aiEvaluator.provider,
              model: instruments.aiEvaluator.model,
              prompt_version: instruments.aiEvaluator.promptVersion,
            },
    },
    tests,
    counts: {
      tests: tests.length,
      completed: tests.filter((test) => test.status === 'completed').length,
      failed: tests.filter((test) => test.status === 'failed').length,
      environment_blocked: tests.filter(
        (test) => test.status === 'environment_blocked',
      ).length,
      skipped: tests.filter((test) => test.status === 'skipped').length,
      evidence: result.evidence.length,
      findings: result.findings.length,
    },
  };

  assertValidManifest(manifest);
  return manifest;
}

export async function persistRunManifest(
  outputDirectory: string,
  manifest: SerializedRunManifest,
): Promise<string> {
  assertValidManifest(manifest);
  const manifestPath = join(outputDirectory, 'run.json');
  const temporaryPath = join(outputDirectory, `.run.json.${randomUUID()}.tmp`);

  try {
    await mkdir(outputDirectory, { recursive: true });
    await writeFile(temporaryPath, `${JSON.stringify(manifest, null, 2)}\n`, {
      encoding: 'utf8',
      flag: 'wx',
      mode: 0o600,
    });
    await rename(temporaryPath, manifestPath);
    return manifestPath;
  } catch (cause) {
    await unlink(temporaryPath).catch(() => undefined);
    throw new RunManifestError(
      'manifest_persistence_failed',
      'Unable to persist run manifest',
      { cause },
    );
  }
}

function assertValidManifest(
  value: unknown,
): asserts value is SerializedRunManifest {
  if (!validateManifest(value)) {
    throw new RunManifestError(
      'manifest_invalid',
      'Run manifest does not match schema version 0.1',
    );
  }
}

function serializeTestResult(
  result: AuditTestRunResult,
): SerializedAuditTestRunResult {
  switch (result.status) {
    case 'completed':
      return {
        test_id: result.testId,
        sequence: result.sequence,
        status: result.status,
        started_at: result.startedAt,
        finished_at: result.finishedAt,
        evidence_ids: result.evidenceIds,
        finding_ids: result.findingIds,
      };
    case 'failed':
      return {
        test_id: result.testId,
        sequence: result.sequence,
        status: result.status,
        started_at: result.startedAt,
        finished_at: result.finishedAt,
        error: result.error,
      };
    case 'environment_blocked':
      return {
        test_id: result.testId,
        sequence: result.sequence,
        status: result.status,
        started_at: result.startedAt,
        finished_at: result.finishedAt,
        reason: result.reason,
      };
    case 'skipped':
      return {
        test_id: result.testId,
        sequence: result.sequence,
        status: result.status,
        reason: result.reason,
      };
  }
}
