import { randomUUID } from 'node:crypto';
import { mkdir, rename, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import {
  assertValidJsonReport,
  JsonReportError,
  type SerializedJsonReport,
} from './json-report.js';
import type { SerializedFindingRecord } from '../findings/serialized-types.js';
import type { FinalPriority } from '../findings/types.js';
import { calculateAccessibilityScore } from './accessibility-score.js';
import {
  isBacklogFinding,
  isCoverageFinding,
} from './finding-classification.js';

const PRIORITIES: readonly FinalPriority[] = [
  'critical',
  'high',
  'medium',
  'low',
];

export function createMarkdownReport(report: SerializedJsonReport): string {
  assertValidJsonReport(report);
  const score =
    report.summary.accessibility_score ??
    calculateAccessibilityScore(report.evidence, report.run_manifest);
  const lines = [
    '# Accessibility audit report',
    '',
    `- Run: ${inline(report.run_manifest.run_id)}`,
    `- Status: ${inline(report.run_manifest.status)}`,
    `- Target: [${inline(report.run_manifest.configuration.target_origin)}](<${destination(report.run_manifest.configuration.target_origin)}>)`,
    `- Protocol: ${inline(report.run_manifest.versions.protocol.id)}@${inline(report.run_manifest.versions.protocol.definition_version)}`,
    `- Tests: ${report.run_manifest.counts.tests}`,
    `- Evidence: ${report.evidence.length}`,
    `- Findings: ${report.findings.length}`,
    `- Automated accessibility score: ${score.value === null ? 'not available' : `${score.value}/100`} (axe rule/state pass rate, policy ${score.version}).`,
    `- Score basis: ${score.passed} passed, ${score.failed} failed; ${score.incomplete} incomplete and ${score.inapplicable} inapplicable checks excluded. DOM-only, behavioral and manual checks are outside the score.`,
    `- Protocol completion: ${score.completed_tests}/${score.total_tests} tests. This score is not a WCAG conformance percentage or Lighthouse score.`,
    '',
  ];
  lines.push(
    '## Execution summary',
    '',
    '### Pages',
    '',
    ...(report.summary.pages.length === 0
      ? ['- No page evidence was captured.']
      : report.summary.pages.map(
          (page) =>
            `- [${inline(page.id)}](<${destination(page.url)}>) — ${inline(page.journey_stage)}${page.state === undefined ? '' : ` / ${inline(page.state)}`}`,
        )),
    '',
    '### Tests',
    '',
    ...countLines(report.summary.tests),
    '',
    '### Environment blocks',
    '',
    `- Total: ${report.summary.environment_blocks.total}`,
    ...countLines(report.summary.environment_blocks.by_reason),
    '',
    '### Lighthouse by state',
    '',
    'Lighthouse is complementary metadata, not WCAG approval or certification.',
    '',
    ...(report.summary.lighthouse.states.length === 0
      ? ['- Not configured or no supported state was collected.']
      : report.summary.lighthouse.states.flatMap((state) => [
          `#### ${inline(state.journey_stage)}`,
          '',
          `- URL: [Open state](<${destination(state.url)}>)`,
          `- Lighthouse: ${inline(state.version)}`,
          `- Accessibility score: ${state.accessibility_score === null ? 'not available' : `${Math.round(state.accessibility_score * 100)}/100`}`,
          `- LHR: [Open complete Lighthouse result](<${destination(state.lhr_path)}>)`,
          `- Evidence: [${inline(state.evidence_id)}](<evidence/${inline(state.evidence_id)}.json>)`,
          '',
          ...state.audits.map(
            (audit) =>
              `- ${inline(audit.title)} (${inline(audit.id)}): ${audit.score === null ? inline(audit.score_display_mode) : audit.score}`,
          ),
          '',
        ])),
    '',
    '### Backlog findings by priority',
    '',
    ...countLines(report.summary.findings.by_priority),
    '',
    '### Findings by status',
    '',
    ...countLines(report.summary.findings.by_status),
    '',
    '### Findings by category',
    '',
    ...countLines(report.summary.findings.by_category),
    '',
    '## Coverage and limitations',
    '',
    `- Executed tests: ${listOrNone(report.coverage.executed_test_ids)}`,
    `- Not executed tests: ${listOrNone(report.coverage.not_executed_tests.map((test) => `${test.test_id} (${test.status}: ${test.reason})`))}`,
    `- Inconclusive findings: ${listOrNone(report.coverage.inconclusive_finding_ids)}`,
    `- Excluded rules: ${listOrNone(report.coverage.excluded_rules)}`,
    `- Excluded targets: ${listOrNone(report.coverage.excluded_targets)}`,
    `- Out-of-scope areas: ${listOrNone(report.coverage.out_of_scope_areas)}`,
    `- Out-of-scope findings: ${listOrNone(report.coverage.out_of_scope_finding_ids)}`,
    `- Stopped before: ${listOrNone(report.coverage.stopped_before)}`,
    '',
    '### Limitations',
    '',
    ...report.coverage.limitations.map((item) => `- ${inline(item)}`),
    '',
  );
  if (report.findings.length === 0) {
    lines.push(
      '## Findings',
      '',
      'No findings were produced by the executed protocol. This does not certify accessibility.',
      '',
    );
    return `${lines.join('\n')}\n`;
  }

  const evidenceById = new Map(
    report.evidence.map((evidence) => [evidence.id, evidence]),
  );
  for (const priority of PRIORITIES) {
    const findings = report.findings.filter(
      (finding) =>
        isBacklogFinding(finding) && finding.final_priority === priority,
    );
    if (findings.length === 0) continue;
    lines.push(`## ${priorityLabel(priority)} (${findings.length})`, '');
    for (const finding of findings) {
      lines.push(...renderFinding(finding, evidenceById));
    }
  }
  const coverageFindings = report.findings.filter(isCoverageFinding);
  if (coverageFindings.length > 0) {
    lines.push(
      `## Coverage blockers and review (${coverageFindings.length})`,
      '',
      'These records describe incomplete coverage or review state. They are not confirmed defects in the audited site backlog.',
      '',
    );
    for (const finding of coverageFindings) {
      lines.push(...renderFinding(finding, evidenceById));
    }
  }
  return `${lines.join('\n')}\n`;
}

export async function persistMarkdownReport(
  outputDirectory: string,
  markdown: string,
): Promise<string> {
  const reportPath = join(outputDirectory, 'report.md');
  const temporaryPath = join(outputDirectory, `.report.md.${randomUUID()}.tmp`);
  try {
    await mkdir(outputDirectory, { recursive: true });
    await writeFile(temporaryPath, markdown, {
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
      'Unable to persist Markdown report',
      { cause },
    );
  }
}

function renderFinding(
  finding: SerializedFindingRecord,
  evidenceById: ReadonlyMap<string, SerializedJsonReport['evidence'][number]>,
): readonly string[] {
  const lines = [
    `### ${inline(finding.title)}`,
    '',
    `- ID: ${inline(finding.id)}`,
    `- Status: ${inline(finding.status)}`,
    `- Category: ${inline(finding.scientific_provenance.category)}`,
    `- WCAG: ${finding.scientific_provenance.wcag_criteria.map(inline).join(', ')}`,
    `- Page: [Open audited page](<${destination(finding.page.url)}>)`,
    `- Component: ${inline(finding.component.name)}`,
    `- Confidence: ${(finding.confidence * 100).toFixed(0)}%`,
    '',
    inline(finding.description),
    '',
    ...(finding.occurrences === undefined || finding.occurrences.length === 0
      ? []
      : [
          `#### Affected elements (${finding.occurrences.length})`,
          '',
          ...finding.occurrences.flatMap((occurrence) => {
            const page = occurrence.page ?? finding.page;
            return [
              `- [${inline(page.url)}](<${destination(page.url)}>) — ${inline(page.journey_stage)} — ${inline(occurrence.selector)}`,
              ...(occurrence.failure_summary === undefined
                ? []
                : [`  ${inline(occurrence.failure_summary)}`]),
            ];
          }),
          '',
        ]),
    '#### Reproduction',
    '',
    `Initial state: ${inline(finding.reproduction.initial_state)}`,
    '',
    ...finding.reproduction.steps.flatMap((step) => [
      `${step.sequence}. ${inline(step.instruction)}`,
      '',
    ]),
    `Expected: ${inline(finding.expected)}`,
    '',
    `Observed: ${inline(finding.observed)}`,
    '',
    `Recommendation: ${inline(finding.recommendation)}`,
    '',
    '#### Evidence',
    '',
  ];
  for (const evidenceId of finding.evidence_ids) {
    lines.push(`- [${inline(evidenceId)}](<evidence/${evidenceId}.json>)`);
    const evidence = evidenceById.get(evidenceId);
    for (const artifact of evidence?.artifacts ?? []) {
      lines.push(
        `  - [${inline(artifact.id)}](<${destination(artifact.path)}>)`,
      );
    }
  }
  lines.push('');
  return lines;
}

function priorityLabel(priority: FinalPriority): string {
  return `${priority[0]!.toUpperCase()}${priority.slice(1)}`;
}

function inline(value: string): string {
  return value
    .replaceAll('\\', '\\\\')
    .replaceAll('[', '\\[')
    .replaceAll(']', '\\]')
    .replaceAll('*', '\\*')
    .replaceAll('_', '\\_')
    .replaceAll('`', '\\`')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replace(/\s+/g, ' ')
    .trim();
}

function destination(value: string): string {
  return value
    .replaceAll('%', '%25')
    .replaceAll('<', '%3C')
    .replaceAll('>', '%3E')
    .replaceAll('\n', '%0A')
    .replaceAll('\r', '%0D');
}

function countLines(
  counts: Readonly<Record<string, number>>,
): readonly string[] {
  return Object.entries(counts).map(
    ([name, count]) => `- ${inline(name)}: ${count}`,
  );
}

function listOrNone(values: readonly string[]): string {
  return values.length === 0 ? 'none' : values.map(inline).join(', ');
}
