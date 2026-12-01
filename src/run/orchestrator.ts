import { randomUUID } from 'node:crypto';

import { categoryForCriterion, deduplicateFindings } from '../audit/index.js';
import type { EvidenceRecord } from '../evidence/types.js';
import type { FindingRecord } from '../findings/types.js';
import type {
  AuditTestDefinition,
  JourneyDefinition,
  ProtocolDefinition,
} from '../protocol/types.js';
import { redactSensitiveText } from '../privacy/redactor.js';
import type { EnvironmentBlockReason } from './environment-block.js';

export const AUDIT_RUN_STATUSES = [
  'completed',
  'completed_with_blocks',
  'failed',
] as const;
export type AuditRunStatus = (typeof AUDIT_RUN_STATUSES)[number];

export const AUDIT_TEST_STATUSES = [
  'completed',
  'environment_blocked',
  'failed',
  'skipped',
] as const;
export type AuditTestStatus = (typeof AUDIT_TEST_STATUSES)[number];

export interface AuditRunRequest {
  readonly targetUrl: string;
  readonly protocol: ProtocolDefinition;
}

export interface AuditTestExecutionContext {
  readonly runId: string;
  readonly sequence: number;
  readonly targetUrl: string;
  readonly protocol: ProtocolDefinition;
  readonly journey: JourneyDefinition;
  readonly test: AuditTestDefinition;
}

export interface AuditTestExecutionOutput {
  readonly evidence: readonly EvidenceRecord[];
  readonly findings: readonly FindingRecord[];
}

export interface AuditTestExecutor {
  execute(
    context: AuditTestExecutionContext,
  ): Promise<AuditTestExecutionOutput>;
}

export interface AuditOrchestratorDependencies {
  readonly executor: AuditTestExecutor;
  readonly createRunId?: () => string;
  readonly now?: () => Date;
}

export interface AuditRunResult {
  readonly id: string;
  readonly status: AuditRunStatus;
  readonly targetUrl: string;
  readonly protocolId: string;
  readonly startedAt: string;
  readonly finishedAt: string;
  readonly tests: readonly AuditTestRunResult[];
  readonly evidence: readonly EvidenceRecord[];
  readonly findings: readonly FindingRecord[];
}

export type AuditTestRunResult =
  | CompletedAuditTestRun
  | EnvironmentBlockedAuditTestRun
  | FailedAuditTestRun
  | SkippedAuditTestRun;

interface BaseAuditTestRun {
  readonly testId: string;
  readonly sequence: number;
}

export interface CompletedAuditTestRun extends BaseAuditTestRun {
  readonly status: 'completed';
  readonly startedAt: string;
  readonly finishedAt: string;
  readonly evidenceIds: readonly string[];
  readonly findingIds: readonly string[];
}

export interface FailedAuditTestRun extends BaseAuditTestRun {
  readonly status: 'failed';
  readonly startedAt: string;
  readonly finishedAt: string;
  readonly error: {
    readonly code:
      'execution_error' | 'invalid_executor_output' | 'policy_blocked';
    readonly message: string;
    /** Sanitized summary of the underlying error chain, for diagnosis. */
    readonly detail?: string;
  };
}

export interface EnvironmentBlockedAuditTestRun extends BaseAuditTestRun {
  readonly status: 'environment_blocked';
  readonly startedAt: string;
  readonly finishedAt: string;
  readonly reason: EnvironmentBlockReason;
}

export interface SkippedAuditTestRun extends BaseAuditTestRun {
  readonly status: 'skipped';
  readonly reason: 'previous_test_failed';
}

export async function orchestrateAudit(
  request: AuditRunRequest,
  dependencies: AuditOrchestratorDependencies,
): Promise<AuditRunResult> {
  const createRunId = dependencies.createRunId ?? (() => `run_${randomUUID()}`);
  const now = dependencies.now ?? (() => new Date());
  const runId = createRunId();
  const startedAt = now().toISOString();
  const testResults: AuditTestRunResult[] = [];
  const evidence: EvidenceRecord[] = [];
  const findings: FindingRecord[] = [];
  let failed = false;
  let environmentBlocked = false;

  for (const [testIndex, test] of request.protocol.tests.entries()) {
    const sequence = testIndex + 1;

    if (failed) {
      testResults.push({
        testId: test.id,
        sequence,
        status: 'skipped',
        reason: 'previous_test_failed',
      });
      continue;
    }

    const testStartedAt = now().toISOString();

    try {
      const output = await dependencies.executor.execute({
        runId,
        sequence,
        targetUrl: request.targetUrl,
        protocol: request.protocol,
        journey: request.protocol.journey,
        test,
      });
      validateExecutorOutput(
        runId,
        request.protocol,
        test,
        output,
        evidence,
        findings,
      );
      evidence.push(...output.evidence);
      findings.push(...output.findings);
      testResults.push({
        testId: test.id,
        sequence,
        status: 'completed',
        startedAt: testStartedAt,
        finishedAt: now().toISOString(),
        evidenceIds: output.evidence.map((item) => item.id),
        findingIds: output.findings.map((item) => item.id),
      });
    } catch (error) {
      const invalidOutput = error instanceof InvalidExecutorOutputError;
      const policyBlocked =
        error instanceof AuditTestExecutionError &&
        error.code === 'policy_blocked';
      const environmentReason =
        error instanceof AuditTestExecutionError &&
        error.code === 'environment_blocked'
          ? error.environmentReason
          : undefined;
      if (environmentReason !== undefined) {
        environmentBlocked = true;
        testResults.push({
          testId: test.id,
          sequence,
          status: 'environment_blocked',
          startedAt: testStartedAt,
          finishedAt: now().toISOString(),
          reason: environmentReason,
        });
        continue;
      }

      failed = true;
      const detail = invalidOutput ? undefined : describeErrorChain(error);
      testResults.push({
        testId: test.id,
        sequence,
        status: 'failed',
        startedAt: testStartedAt,
        finishedAt: now().toISOString(),
        error: {
          ...(detail === undefined ? {} : { detail }),
          code: invalidOutput
            ? 'invalid_executor_output'
            : policyBlocked
              ? 'policy_blocked'
              : 'execution_error',
          message: invalidOutput
            ? error.message
            : policyBlocked
              ? 'Test execution was blocked by the safety policy'
              : 'Test executor failed unexpectedly',
        },
      });
    }
  }

  const deduplicatedFindings = deduplicateFindings(findings);
  const canonicalFindingIds = new Map<string, string>();
  for (const finding of deduplicatedFindings) {
    canonicalFindingIds.set(finding.id, finding.id);
    finding.sourceFindingIds?.forEach((sourceId) =>
      canonicalFindingIds.set(sourceId, finding.id),
    );
  }
  const normalizedTestResults = testResults.map((testResult) =>
    testResult.status !== 'completed'
      ? testResult
      : {
          ...testResult,
          findingIds: [
            ...new Set(
              testResult.findingIds.map(
                (id) => canonicalFindingIds.get(id) ?? id,
              ),
            ),
          ],
        },
  );

  return {
    id: runId,
    status: failed
      ? 'failed'
      : environmentBlocked
        ? 'completed_with_blocks'
        : 'completed',
    targetUrl: request.targetUrl,
    protocolId: request.protocol.metadata.id,
    startedAt,
    finishedAt: now().toISOString(),
    tests: normalizedTestResults,
    evidence,
    findings: deduplicatedFindings,
  };
}

export class AuditTestExecutionError extends Error {
  readonly code: 'policy_blocked' | 'environment_blocked';
  readonly environmentReason?: EnvironmentBlockReason;

  constructor(
    code: 'policy_blocked' | 'environment_blocked',
    options?: {
      readonly cause?: unknown;
      readonly environmentReason?: EnvironmentBlockReason;
    },
  ) {
    super(
      code === 'policy_blocked'
        ? 'Test execution was blocked by the safety policy'
        : 'Test execution was blocked by the environment',
      {
        cause: options?.cause,
      },
    );
    this.name = 'AuditTestExecutionError';
    this.code = code;
    if (options?.environmentReason !== undefined) {
      this.environmentReason = options.environmentReason;
    }
  }
}

class InvalidExecutorOutputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidExecutorOutputError';
  }
}

function validateExecutorOutput(
  runId: string,
  protocol: ProtocolDefinition,
  test: AuditTestDefinition,
  output: AuditTestExecutionOutput,
  existingEvidence: readonly EvidenceRecord[],
  existingFindings: readonly FindingRecord[],
): void {
  const knownEvidenceIds = new Set(existingEvidence.map((item) => item.id));

  for (const item of output.evidence) {
    if (item.runId !== runId || item.testId !== test.id) {
      throw new InvalidExecutorOutputError(
        `Evidence ${item.id} does not belong to run ${runId} and test ${test.id}`,
      );
    }
    if (knownEvidenceIds.has(item.id)) {
      throw new InvalidExecutorOutputError(`Duplicate evidence ID ${item.id}`);
    }
    knownEvidenceIds.add(item.id);
  }

  const findingIds = new Set(existingFindings.map((finding) => finding.id));
  for (const finding of output.findings) {
    if (findingIds.has(finding.id)) {
      throw new InvalidExecutorOutputError(
        `Duplicate finding ID ${finding.id}`,
      );
    }
    findingIds.add(finding.id);

    const ruleSpecificProvenance =
      finding.scientificProvenance.wcagCriteria.length > 0 &&
      finding.scientificProvenance.wcagCriteria.every(
        (criterion) =>
          categoryForCriterion(criterion) ===
          finding.scientificProvenance.category,
      );
    if (
      finding.scientificProvenance.guide.id !==
        protocol.researchBasis.artifact ||
      finding.scientificProvenance.guide.version !==
        protocol.researchBasis.version ||
      finding.scientificProvenance.empiricalPriority !==
        test.researchPriority ||
      (!ruleSpecificProvenance &&
        (finding.scientificProvenance.category !== test.category ||
          !sameValues(finding.scientificProvenance.wcagCriteria, test.wcag)))
    ) {
      throw new InvalidExecutorOutputError(
        `Finding ${finding.id} has invalid scientific provenance`,
      );
    }

    const missingEvidence = finding.evidenceIds.find(
      (evidenceId) => !knownEvidenceIds.has(evidenceId),
    );
    if (missingEvidence !== undefined) {
      throw new InvalidExecutorOutputError(
        `Finding ${finding.id} references unknown evidence ${missingEvidence}`,
      );
    }
    const occurrenceEvidenceIds = finding.occurrences?.flatMap(
      (occurrence) => occurrence.evidenceIds ?? [],
    );
    const missingOccurrenceEvidence = occurrenceEvidenceIds?.find(
      (evidenceId) => !knownEvidenceIds.has(evidenceId),
    );
    if (missingOccurrenceEvidence !== undefined) {
      throw new InvalidExecutorOutputError(
        `Finding ${finding.id} occurrence references unknown evidence ${missingOccurrenceEvidence}`,
      );
    }
  }
}

function sameValues(
  left: readonly string[],
  right: readonly string[],
): boolean {
  if (left.length !== right.length) return false;
  const rightValues = new Set(right);
  return left.every((value) => rightValues.has(value));
}

const MAX_ERROR_DETAIL_LENGTH = 600;
const MAX_ERROR_CHAIN_DEPTH = 4;

/**
 * Summarizes a coded tool error and its causes as a single redacted line.
 * Only the first line of each message is kept, so stacks and DOM dumps never
 * reach the manifest.
 */
export function describeErrorChain(error: unknown): string | undefined {
  // Only the tool's own coded errors are described. Arbitrary errors may
  // carry page content or secrets and stay undisclosed.
  if (
    !(error instanceof Error) ||
    typeof (error as { readonly code?: unknown }).code !== 'string'
  ) {
    return undefined;
  }
  const parts: string[] = [
    `[${(error as unknown as { readonly code: string }).code}]`,
  ];
  let current: unknown = error;
  for (
    let depth = 0;
    depth < MAX_ERROR_CHAIN_DEPTH && current !== undefined;
    depth++
  ) {
    const message =
      current instanceof Error
        ? current.message
        : typeof current === 'string'
          ? current
          : undefined;
    const firstLine = message?.split(/\r?\n/, 1)[0]?.trim();
    if (firstLine !== undefined && firstLine !== '') {
      parts.push(depth === 0 ? `${parts.pop()} ${firstLine}` : firstLine);
    }
    current = current instanceof Error ? current.cause : undefined;
  }
  const joined = redactSensitiveText(parts.join(' <- ')).value;
  return joined.length > MAX_ERROR_DETAIL_LENGTH
    ? `${joined.slice(0, MAX_ERROR_DETAIL_LENGTH - 1)}…`
    : joined;
}
