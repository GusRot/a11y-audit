import { randomUUID } from 'node:crypto';
import { mkdir, rename, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import {
  assertValidJsonReport,
  JsonReportError,
  type SerializedJsonReport,
} from './json-report.js';
import type { SerializedFindingRecord } from '../findings/serialized-types.js';
import { isBacklogFinding } from './finding-classification.js';

export const SARIF_SCHEMA_VERSION = '2.1.0' as const;

type SarifLevel = 'error' | 'warning' | 'note';
type SarifResultKind = 'fail' | 'review' | 'notApplicable';

export interface SarifReport {
  readonly $schema: 'https://json.schemastore.org/sarif-2.1.0.json';
  readonly version: typeof SARIF_SCHEMA_VERSION;
  readonly runs: readonly SarifRun[];
}

interface SarifRun {
  readonly tool: {
    readonly driver: {
      readonly name: 'a11y-audit';
      readonly semanticVersion: '0.8.0';
      readonly informationUri: 'https://github.com/GusRot/a11y-audit';
      readonly rules: readonly SarifRule[];
    };
  };
  readonly automationDetails: { readonly id: string };
  readonly results: readonly SarifResult[];
}

interface SarifRule {
  readonly id: string;
  readonly shortDescription: { readonly text: string };
  readonly fullDescription: { readonly text: string };
  readonly help: { readonly text: string };
  readonly properties: {
    readonly tags: readonly string[];
  };
}

interface SarifResult {
  readonly ruleId: string;
  readonly ruleIndex: number;
  readonly level: SarifLevel;
  readonly kind: SarifResultKind;
  readonly message: { readonly text: string };
  readonly locations: readonly SarifLocation[];
  readonly partialFingerprints: {
    readonly 'a11yAuditFindingId/v1': string;
  };
  readonly properties: Readonly<Record<string, unknown>>;
}

interface SarifLocation {
  readonly physicalLocation: {
    readonly artifactLocation: { readonly uri: string };
  };
  readonly logicalLocations: readonly {
    readonly name: string;
    readonly kind: string;
  }[];
}

export function createSarifReport(report: SerializedJsonReport): SarifReport {
  assertValidJsonReport(report);
  const backlogFindings = report.findings.filter(isBacklogFinding);
  const rules = backlogFindings.map(createRule);
  return {
    $schema: 'https://json.schemastore.org/sarif-2.1.0.json',
    version: SARIF_SCHEMA_VERSION,
    runs: [
      {
        tool: {
          driver: {
            name: 'a11y-audit',
            semanticVersion: '0.8.0',
            informationUri: 'https://github.com/GusRot/a11y-audit',
            rules,
          },
        },
        automationDetails: { id: report.run_manifest.run_id },
        results: backlogFindings.map((finding, index) =>
          createResult(finding, index),
        ),
      },
    ],
  };
}

function createRule(finding: SerializedFindingRecord): SarifRule {
  return {
    id: finding.id,
    shortDescription: { text: finding.title },
    fullDescription: { text: finding.description },
    help: { text: finding.recommendation },
    properties: {
      tags: [
        'accessibility',
        finding.scientific_provenance.category,
        ...finding.scientific_provenance.wcag_criteria.map(
          (criterion) => `wcag-${criterion}`,
        ),
      ],
    },
  };
}

function createResult(
  finding: SerializedFindingRecord,
  ruleIndex: number,
): SarifResult {
  return {
    ruleId: finding.id,
    ruleIndex,
    level: sarifLevel(finding.final_priority),
    kind: sarifKind(finding.status),
    message: {
      text: [
        finding.description,
        `Expected: ${finding.expected}`,
        `Observed: ${finding.observed}`,
        `Recommendation: ${finding.recommendation}`,
      ].join('\n\n'),
    },
    locations: createLocations(finding),
    partialFingerprints: { 'a11yAuditFindingId/v1': finding.id },
    properties: {
      findingId: finding.id,
      status: finding.status,
      finalPriority: finding.final_priority,
      technicalImpact: finding.technical_impact,
      journeyImpact: finding.journey_impact,
      confidence: finding.confidence,
      category: finding.scientific_provenance.category,
      wcagCriteria: finding.scientific_provenance.wcag_criteria,
      evidenceIds: finding.evidence_ids,
      ownership: finding.ownership.type,
      detectors: finding.detectors.map((detector) => detector.name),
    },
  };
}

function createLocations(
  finding: SerializedFindingRecord,
): readonly SarifLocation[] {
  if (finding.occurrences !== undefined) {
    return finding.occurrences.map((occurrence) => ({
      physicalLocation: {
        artifactLocation: { uri: (occurrence.page ?? finding.page).url },
      },
      logicalLocations: [
        {
          name: occurrence.selector,
          kind: finding.component.role ?? 'element',
        },
      ],
    }));
  }
  return [
    {
      physicalLocation: { artifactLocation: { uri: finding.page.url } },
      logicalLocations: [
        {
          name: finding.component.selector ?? finding.component.name,
          kind: finding.component.role ?? 'element',
        },
      ],
    },
  ];
}

function sarifLevel(
  priority: SerializedFindingRecord['final_priority'],
): SarifLevel {
  if (priority === 'critical' || priority === 'high') return 'error';
  return priority === 'medium' ? 'warning' : 'note';
}

function sarifKind(status: SerializedFindingRecord['status']): SarifResultKind {
  if (status === 'out_of_scope' || status === 'not_reproduced') {
    return 'notApplicable';
  }
  if (status === 'requires_human_review' || status === 'environment_blocked') {
    return 'review';
  }
  return 'fail';
}

export async function persistSarifReport(
  outputDirectory: string,
  report: SarifReport,
): Promise<string> {
  const reportPath = join(outputDirectory, 'report.sarif');
  const temporaryPath = join(
    outputDirectory,
    `.report.sarif.${randomUUID()}.tmp`,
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
      'Unable to persist SARIF report',
      { cause },
    );
  }
}
