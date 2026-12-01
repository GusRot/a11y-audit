import { randomUUID } from 'node:crypto';
import { mkdir, rename, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { SerializedJsonReport } from './json-report.js';

export const MANUAL_AT_PACKAGE_VERSION = '0.1' as const;

export interface ManualAtVerificationPackage {
  readonly schema_version: typeof MANUAL_AT_PACKAGE_VERSION;
  readonly run_id: string;
  readonly status: 'not_executed';
  readonly generated_at: string;
  readonly assistive_technology: {
    readonly recommended: 'NVDA';
    readonly alternatives: readonly ['JAWS', 'VoiceOver', 'TalkBack'];
  };
  readonly cases: readonly ManualAtVerificationCase[];
  readonly limitations: readonly string[];
}

export interface ManualAtVerificationCase {
  readonly id: string;
  readonly source: 'virtual_screen_reader' | 'human_review_finding';
  readonly page: {
    readonly url: string;
    readonly journey_stage: string;
    readonly state?: string;
  };
  readonly initial_state: string;
  readonly commands: readonly string[];
  readonly expected_result: string;
  readonly source_evidence_ids: readonly string[];
  readonly source_finding_ids: readonly string[];
  readonly manual_record: {
    readonly status: 'not_executed';
    readonly tester: null;
    readonly assistive_technology: null;
    readonly assistive_technology_version: null;
    readonly browser: null;
    readonly observed_announcements: null;
    readonly result: null;
    readonly evidence_paths: readonly [];
    readonly notes: null;
  };
}

export function createManualAtVerificationPackage(
  report: SerializedJsonReport,
  now: () => Date = () => new Date(),
): ManualAtVerificationPackage {
  const cases: ManualAtVerificationCase[] = [];
  const coveredFindingIds = new Set<string>();
  const screenReaderEvidence = report.evidence.filter(
    (evidence) =>
      evidence.kind === 'screen_reader_announcement' ||
      evidence.kind === 'accessibility_tree',
  );
  for (const [index, evidence] of screenReaderEvidence.entries()) {
    const relatedFindings = report.findings.filter((finding) =>
      finding.evidence_ids.includes(evidence.id),
    );
    relatedFindings.forEach((finding) => coveredFindingIds.add(finding.id));
    cases.push(
      verificationCase({
        id: `manual-at-virtual-${index + 1}`,
        source: 'virtual_screen_reader',
        page: evidence.page,
        initialState: `Restore journey stage ${evidence.page.journey_stage} at ${evidence.page.url}.`,
        expectedResult:
          relatedFindings[0]?.expected ??
          'Names, roles, states, reading order, focus changes, and relevant dynamic updates are announced coherently by the real assistive technology.',
        evidenceIds: [evidence.id],
        findingIds: relatedFindings.map((finding) => finding.id),
      }),
    );
  }
  const humanReviewFindings = report.findings.filter(
    (finding) =>
      finding.status === 'requires_human_review' &&
      !coveredFindingIds.has(finding.id),
  );
  for (const [index, finding] of humanReviewFindings.entries()) {
    cases.push(
      verificationCase({
        id: `manual-at-review-${index + 1}`,
        source: 'human_review_finding',
        page: finding.page,
        initialState: finding.reproduction.initial_state,
        expectedResult: finding.expected,
        evidenceIds: finding.evidence_ids,
        findingIds: [finding.id],
      }),
    );
  }
  return {
    schema_version: MANUAL_AT_PACKAGE_VERSION,
    run_id: report.run_manifest.run_id,
    status: 'not_executed',
    generated_at: now().toISOString(),
    assistive_technology: {
      recommended: 'NVDA',
      alternatives: ['JAWS', 'VoiceOver', 'TalkBack'],
    },
    cases,
    limitations: [
      'This package is a manual test plan; no case was executed automatically.',
      'Virtual screen reader evidence does not establish compatibility with a real assistive technology.',
      'A human must record the assistive technology, browser, exact announcements, result, and evidence paths.',
      'The package does not replace testing with disabled users or certify WCAG conformance.',
    ],
  };
}

export function createManualAtVerificationMarkdown(
  verificationPackage: ManualAtVerificationPackage,
): string {
  const lines = [
    '# Manual assistive technology verification package',
    '',
    `- Run: \`${verificationPackage.run_id}\``,
    `- Status: **NOT EXECUTED**`,
    `- Recommended AT: ${verificationPackage.assistive_technology.recommended}`,
    `- Cases: ${verificationPackage.cases.length}`,
    '',
    '> Generating this package does not mean that NVDA or another real assistive technology was executed.',
    '',
  ];
  for (const item of verificationPackage.cases) {
    lines.push(
      `## ${item.id}`,
      '',
      `- Source: \`${item.source}\``,
      `- Page: <${item.page.url}>`,
      `- Journey stage: \`${item.page.journey_stage}\``,
      `- Initial state: ${item.initial_state}`,
      `- Source evidence: ${item.source_evidence_ids.map((id) => `\`${id}\``).join(', ') || 'none'}`,
      `- Source findings: ${item.source_finding_ids.map((id) => `\`${id}\``).join(', ') || 'none'}`,
      '',
      '### Commands',
      '',
      ...item.commands.map((command, index) => `${index + 1}. ${command}`),
      '',
      '### Expected result',
      '',
      item.expected_result,
      '',
      '### Manual record',
      '',
      '- Status: NOT EXECUTED',
      '- Tester:',
      '- AT and version:',
      '- Browser and version:',
      '- Exact announcements:',
      '- Result: pass / fail / inconclusive',
      '- Evidence paths:',
      '- Notes:',
      '',
    );
  }
  lines.push(
    '## Limitations',
    '',
    ...verificationPackage.limitations.map((limitation) => `- ${limitation}`),
    '',
  );
  return lines.join('\n');
}

export async function persistManualAtVerificationPackage(
  outputDirectory: string,
  verificationPackage: ManualAtVerificationPackage,
): Promise<{ readonly json: string; readonly markdown: string }> {
  await mkdir(outputDirectory, { recursive: true });
  const jsonPath = join(outputDirectory, 'manual-at-verification.json');
  const markdownPath = join(outputDirectory, 'manual-at-verification.md');
  await Promise.all([
    atomicWrite(jsonPath, `${JSON.stringify(verificationPackage, null, 2)}\n`),
    atomicWrite(
      markdownPath,
      createManualAtVerificationMarkdown(verificationPackage),
    ),
  ]);
  return { json: jsonPath, markdown: markdownPath };
}

function verificationCase(input: {
  readonly id: string;
  readonly source: ManualAtVerificationCase['source'];
  readonly page: ManualAtVerificationCase['page'];
  readonly initialState: string;
  readonly expectedResult: string;
  readonly evidenceIds: readonly string[];
  readonly findingIds: readonly string[];
}): ManualAtVerificationCase {
  return {
    id: input.id,
    source: input.source,
    page: input.page,
    initial_state: input.initialState,
    commands: [
      'Start the selected assistive technology and record its exact version.',
      'Restore the declared page and journey state without reusing personal data.',
      'Use Tab and Shift+Tab to inspect interactive focus order; use the AT command for the current focused item.',
      'Use heading, landmark, form-control, and browse-mode navigation commands to inspect reading order and names.',
      'Activate the relevant control with Enter or Space and record focus changes, states, and exact dynamic announcements.',
      'Compare the observation with the expected result and save only sanitized evidence.',
    ],
    expected_result: input.expectedResult,
    source_evidence_ids: input.evidenceIds,
    source_finding_ids: input.findingIds,
    manual_record: {
      status: 'not_executed',
      tester: null,
      assistive_technology: null,
      assistive_technology_version: null,
      browser: null,
      observed_announcements: null,
      result: null,
      evidence_paths: [],
      notes: null,
    },
  };
}

async function atomicWrite(path: string, content: string): Promise<void> {
  const temporaryPath = `${path}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporaryPath, content, { encoding: 'utf8', mode: 0o600 });
    await rename(temporaryPath, path);
  } catch (error) {
    await unlink(temporaryPath).catch(() => undefined);
    throw error;
  }
}
