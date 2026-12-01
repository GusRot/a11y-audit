import { randomUUID } from 'node:crypto';
import { mkdir, rename, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { Ajv2020 } from 'ajv/dist/2020.js';

import reportSchema from './report.schema.json' with { type: 'json' };
import evidenceSchema from '../evidence/evidence.schema.json' with { type: 'json' };
import findingSchema from '../findings/finding.schema.json' with { type: 'json' };
import runManifestSchema from '../run/run-manifest.schema.json' with { type: 'json' };
import { serializeEvidence } from '../evidence/index.js';
import type { SerializedEvidenceRecord } from '../evidence/serialized-types.js';
import { serializeFinding } from '../findings/index.js';
import type { SerializedFindingRecord } from '../findings/serialized-types.js';
import {
  FINAL_PRIORITIES,
  FINDING_STATUSES,
  type FinalPriority,
  type FindingStatus,
} from '../findings/types.js';
import {
  ACCESSIBILITY_CATEGORIES,
  type AccessibilityCategory,
  type JourneyStage,
} from '../protocol/index.js';
import {
  ENVIRONMENT_BLOCK_REASONS,
  type EnvironmentBlockReason,
} from '../run/environment-block.js';
import type { AuditRunResult, SerializedRunManifest } from '../run/index.js';
import { isBacklogFinding } from './finding-classification.js';
import {
  calculateAccessibilityScore,
  type AccessibilityScore,
} from './accessibility-score.js';

export const JSON_REPORT_SCHEMA_VERSION = '0.1' as const;

export const SCIENTIFIC_REPORT_LIMITATIONS = [
  'The report covers only the pages, states, tests, and rules recorded in this run.',
  'No finding does not mean that a page or site is accessible.',
  'The audit does not replace testing with disabled users or accessibility specialists.',
  'The report is not an accessibility certification or a complete WCAG conformance assessment.',
  'Results must not be generalized beyond the recorded target, viewport, configuration, and observation time.',
  'Findings are categorized by the rule or failure that produced them, while one evidence record may support multiple declared categories. A category count of 0 does not mean that the category was not exercised or that no barrier exists.',
] as const;

export interface SerializedJsonReport {
  readonly schema_version: typeof JSON_REPORT_SCHEMA_VERSION;
  readonly run_manifest: SerializedRunManifest;
  readonly summary: SerializedReportSummary;
  readonly coverage: SerializedReportCoverage;
  readonly evidence: readonly SerializedEvidenceRecord[];
  readonly findings: readonly SerializedFindingRecord[];
}

export interface ReportCoverageInput {
  readonly excludedRules?: readonly string[];
  readonly excludedTargets?: readonly string[];
  readonly outOfScopeAreas?: readonly string[];
}

export interface SerializedReportCoverage {
  readonly executed_test_ids: readonly string[];
  readonly not_executed_tests: readonly {
    readonly test_id: string;
    readonly status: 'environment_blocked' | 'failed' | 'skipped';
    readonly reason: string;
  }[];
  readonly inconclusive_finding_ids: readonly string[];
  readonly excluded_rules: readonly string[];
  readonly excluded_targets: readonly string[];
  readonly out_of_scope_areas: readonly string[];
  readonly out_of_scope_finding_ids: readonly string[];
  readonly stopped_before: readonly string[];
  readonly limitations: readonly string[];
}

export interface SerializedReportSummary {
  readonly accessibility_score?: AccessibilityScore;
  readonly pages: readonly {
    readonly id: string;
    readonly url: string;
    readonly journey_stage: JourneyStage;
    readonly state?: string;
  }[];
  readonly tests: {
    readonly total: number;
    readonly completed: number;
    readonly failed: number;
    readonly environment_blocked: number;
    readonly skipped: number;
  };
  readonly environment_blocks: {
    readonly total: number;
    readonly by_reason: Readonly<Record<EnvironmentBlockReason, number>>;
  };
  readonly lighthouse: {
    readonly complementary_only: true;
    readonly states: readonly {
      readonly evidence_id: string;
      readonly journey_stage: JourneyStage;
      readonly url: string;
      readonly version: string;
      readonly accessibility_score: number | null;
      readonly lhr_path: string;
      readonly audits: readonly {
        readonly id: string;
        readonly title: string;
        readonly score: number | null;
        readonly score_display_mode: string;
      }[];
    }[];
  };
  readonly findings: {
    readonly total: number;
    readonly by_priority: Readonly<Record<FinalPriority, number>>;
    readonly by_status: Readonly<Record<FindingStatus, number>>;
    readonly by_category: Readonly<Record<AccessibilityCategory, number>>;
  };
}

export class JsonReportError extends Error {
  readonly code: 'report_invalid' | 'report_persistence_failed';

  constructor(
    code: JsonReportError['code'],
    message: string,
    options?: { readonly cause?: unknown },
  ) {
    super(message, options);
    this.name = 'JsonReportError';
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
ajv.addFormat('date-time-utc', {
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
ajv.addSchema(runManifestSchema);
ajv.addSchema(evidenceSchema);
ajv.addSchema(findingSchema);
const validateReport = ajv.compile<SerializedJsonReport>(reportSchema);

export function createJsonReport(
  manifest: SerializedRunManifest,
  result: Pick<AuditRunResult, 'id' | 'evidence' | 'findings'>,
  coverageInput: ReportCoverageInput = {},
): SerializedJsonReport {
  if (manifest.run_id !== result.id) {
    throw new JsonReportError(
      'report_invalid',
      'Run manifest and report content belong to different runs',
    );
  }
  const evidence = result.evidence.map(serializeEvidence);
  const findings = result.findings.map(serializeFinding);
  assertCrossReferences(manifest, evidence, findings);
  const report: SerializedJsonReport = {
    schema_version: JSON_REPORT_SCHEMA_VERSION,
    run_manifest: manifest,
    summary: createSummary(manifest, evidence, findings),
    coverage: createCoverage(manifest, findings, coverageInput),
    evidence,
    findings,
  };
  assertValidJsonReport(report);
  return report;
}

function createCoverage(
  manifest: SerializedRunManifest,
  findings: readonly SerializedFindingRecord[],
  input: ReportCoverageInput,
): SerializedReportCoverage {
  return {
    executed_test_ids: manifest.tests
      .filter((test) => test.status === 'completed')
      .map((test) => test.test_id),
    not_executed_tests: manifest.tests
      .filter((test) => test.status !== 'completed')
      .map((test) => ({
        test_id: test.test_id,
        status: test.status,
        reason:
          test.status === 'environment_blocked'
            ? test.reason
            : test.status === 'failed'
              ? test.error.code
              : test.reason,
      })),
    inconclusive_finding_ids: findings
      .filter((finding) => finding.status === 'requires_human_review')
      .map((finding) => finding.id),
    excluded_rules: uniqueSorted(input.excludedRules ?? []),
    excluded_targets: uniqueSorted(input.excludedTargets ?? []),
    out_of_scope_areas: uniqueSorted(input.outOfScopeAreas ?? []),
    out_of_scope_finding_ids: findings
      .filter((finding) => finding.status === 'out_of_scope')
      .map((finding) => finding.id),
    stopped_before: [...manifest.configuration.stop_before],
    limitations: SCIENTIFIC_REPORT_LIMITATIONS,
  };
}

function uniqueSorted(values: readonly string[]): readonly string[] {
  return [...new Set(values)].sort();
}

function createSummary(
  manifest: SerializedRunManifest,
  evidence: readonly SerializedEvidenceRecord[],
  findings: readonly SerializedFindingRecord[],
): SerializedReportSummary {
  const pages = new Map<string, SerializedReportSummary['pages'][number]>();
  for (const page of [
    ...evidence.map((item) => item.page),
    ...findings.map((item) => item.page),
  ]) {
    pages.set(JSON.stringify(page), page);
  }
  const blockedTests = manifest.tests.filter(
    (test) => test.status === 'environment_blocked',
  );
  const backlogFindings = findings.filter(isBacklogFinding);
  return {
    accessibility_score: calculateAccessibilityScore(evidence, manifest),
    pages: [...pages.values()],
    tests: {
      total: manifest.counts.tests,
      completed: manifest.counts.completed,
      failed: manifest.counts.failed,
      environment_blocked: manifest.counts.environment_blocked,
      skipped: manifest.counts.skipped,
    },
    environment_blocks: {
      total: blockedTests.length,
      by_reason: countValues(
        ENVIRONMENT_BLOCK_REASONS,
        blockedTests.map((test) => test.reason),
      ),
    },
    lighthouse: createLighthouseSummary(evidence),
    findings: {
      total: findings.length,
      by_priority: countValues(
        FINAL_PRIORITIES,
        backlogFindings.map((item) => item.final_priority),
      ),
      by_status: countValues(
        FINDING_STATUSES,
        findings.map((item) => item.status),
      ),
      by_category: countValues(
        ACCESSIBILITY_CATEGORIES,
        findings.map((item) => item.scientific_provenance.category),
      ),
    },
  };
}

function createLighthouseSummary(
  evidence: readonly SerializedEvidenceRecord[],
): SerializedReportSummary['lighthouse'] {
  return {
    complementary_only: true,
    states: evidence.flatMap((item) => {
      if (
        item.source.type !== 'lighthouse' ||
        item.source.version === undefined ||
        !isJsonObject(item.inline_data)
      ) {
        return [];
      }
      const audits = item.inline_data['audits'];
      const score = item.inline_data['accessibility_score'];
      const artifact = item.artifacts.find((candidate) =>
        candidate.path.endsWith('.lighthouse.json'),
      );
      if (!Array.isArray(audits) || artifact === undefined) return [];
      return [
        {
          evidence_id: item.id,
          journey_stage: item.page.journey_stage,
          url: item.page.url,
          version: item.source.version,
          accessibility_score:
            typeof score === 'number' || score === null ? score : null,
          lhr_path: artifact.path,
          audits: audits.flatMap((audit) => {
            if (!isJsonObject(audit)) return [];
            const id = audit['id'];
            const title = audit['title'];
            const auditScore = audit['score'];
            const mode = audit['score_display_mode'];
            return typeof id === 'string' &&
              typeof title === 'string' &&
              (typeof auditScore === 'number' || auditScore === null) &&
              typeof mode === 'string'
              ? [
                  {
                    id,
                    title,
                    score: auditScore,
                    score_display_mode: mode,
                  },
                ]
              : [];
          }),
        },
      ];
    }),
  };
}

function isJsonObject(
  value: unknown,
): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function countValues<Value extends string>(
  vocabulary: readonly Value[],
  values: readonly Value[],
): Readonly<Record<Value, number>> {
  const counts = Object.fromEntries(
    vocabulary.map((value) => [value, 0]),
  ) as Record<Value, number>;
  for (const value of values) counts[value] += 1;
  return counts;
}

export async function persistJsonReport(
  outputDirectory: string,
  report: SerializedJsonReport,
): Promise<string> {
  assertValidJsonReport(report);
  const reportPath = join(outputDirectory, 'report.json');
  const temporaryPath = join(
    outputDirectory,
    `.report.json.${randomUUID()}.tmp`,
  );
  try {
    await mkdir(outputDirectory, { recursive: true });
    await writeFile(temporaryPath, `${JSON.stringify(report, null, 2)}\n`, {
      encoding: 'utf8',
      flag: 'wx',
      mode: 0o600,
    });
    await rename(temporaryPath, reportPath);
    return reportPath;
  } catch (cause) {
    await unlink(temporaryPath).catch(() => undefined);
    throw new JsonReportError(
      'report_persistence_failed',
      'Unable to persist JSON report',
      { cause },
    );
  }
}

function assertCrossReferences(
  manifest: SerializedRunManifest,
  evidence: readonly SerializedEvidenceRecord[],
  findings: readonly SerializedFindingRecord[],
): void {
  const actualTestCounts = {
    tests: manifest.tests.length,
    completed: manifest.tests.filter((test) => test.status === 'completed')
      .length,
    failed: manifest.tests.filter((test) => test.status === 'failed').length,
    environment_blocked: manifest.tests.filter(
      (test) => test.status === 'environment_blocked',
    ).length,
    skipped: manifest.tests.filter((test) => test.status === 'skipped').length,
  };
  if (
    manifest.counts.tests !== actualTestCounts.tests ||
    manifest.counts.completed !== actualTestCounts.completed ||
    manifest.counts.failed !== actualTestCounts.failed ||
    manifest.counts.environment_blocked !==
      actualTestCounts.environment_blocked ||
    manifest.counts.skipped !== actualTestCounts.skipped ||
    manifest.counts.evidence !== evidence.length ||
    manifest.counts.findings !== findings.length
  ) {
    throw new JsonReportError(
      'report_invalid',
      'Run manifest counts do not match report content',
    );
  }
  if (
    new Set(evidence.map((item) => item.id)).size !== evidence.length ||
    new Set(findings.map((item) => item.id)).size !== findings.length
  ) {
    throw new JsonReportError(
      'report_invalid',
      'Report evidence and finding IDs must be unique',
    );
  }
  if (evidence.some((item) => item.run_id !== manifest.run_id)) {
    throw new JsonReportError(
      'report_invalid',
      'Report contains evidence from another run',
    );
  }
  const evidenceIds = new Set(evidence.map((item) => item.id));
  if (
    findings.some((finding) => {
      const referencedIds = [
        ...finding.evidence_ids,
        ...(finding.occurrences?.flatMap(
          (occurrence) => occurrence.evidence_ids ?? [],
        ) ?? []),
      ];
      return referencedIds.some((id) => !evidenceIds.has(id));
    })
  ) {
    throw new JsonReportError(
      'report_invalid',
      'Report finding references evidence outside the report',
    );
  }
}

export function assertValidJsonReport(
  value: unknown,
): asserts value is SerializedJsonReport {
  if (!validateReport(value)) {
    throw new JsonReportError(
      'report_invalid',
      'JSON report does not match schema version 0.1',
    );
  }
}
