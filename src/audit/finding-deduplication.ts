import {
  formatCount,
  serializeFinding,
  type FindingOccurrence,
  type FindingRecord,
  type JourneyImpact,
  type TechnicalImpact,
} from '../findings/index.js';
import { calculateFinalPriority } from '../priority/index.js';

export function groupFindingsByCause(
  findings: readonly FindingRecord[],
): readonly FindingRecord[] {
  const output: FindingRecord[] = [];
  const causeGroups = new Map<string, number>();

  for (const finding of findings) {
    const signature = automaticCauseSignature(finding);
    if (signature === undefined) {
      output.push(finding);
      continue;
    }

    const existingIndex = causeGroups.get(signature);
    if (existingIndex === undefined) {
      causeGroups.set(signature, output.length);
      output.push(finding);
      continue;
    }

    output[existingIndex] = mergeCausalFindings(
      output[existingIndex]!,
      finding,
    );
  }

  output.forEach(serializeFinding);
  return output;
}

export function deduplicateFindings(
  findings: readonly FindingRecord[],
): readonly FindingRecord[] {
  return groupFindingsByCause(findings);
}

function automaticCauseSignature(finding: FindingRecord): string | undefined {
  const automaticDetector = finding.detectors.find(
    (detector) =>
      detector.type === 'axe' || detector.type === 'deterministic_rule',
  );
  if (
    finding.status !== 'confirmed_automated' ||
    automaticDetector === undefined ||
    finding.occurrences === undefined
  ) {
    return undefined;
  }

  const provenance = finding.scientificProvenance;
  return JSON.stringify({
    rule: finding.component.name,
    detector: [
      automaticDetector.type,
      automaticDetector.name,
      automaticDetector.version ?? '',
    ],
    guide: [provenance.guide.id, provenance.guide.version],
    category: provenance.category,
    empiricalPriority: provenance.empiricalPriority,
    wcag: [...provenance.wcagCriteria].sort(),
    ownership: finding.ownership,
  });
}

function mergeCausalFindings(
  primary: FindingRecord,
  duplicate: FindingRecord,
): FindingRecord {
  const occurrences = mergeOccurrences([
    ...(primary.occurrences ?? []),
    ...(duplicate.occurrences ?? []),
  ]);
  const evidenceIds = unique([
    ...primary.evidenceIds,
    ...duplicate.evidenceIds,
  ]);
  const sourceFindingIds = unique([
    ...(primary.sourceFindingIds ?? [primary.id]),
    ...(duplicate.sourceFindingIds ?? [duplicate.id]),
  ]);
  const pages = new Set(
    occurrences.map((occurrence) =>
      occurrence.page === undefined
        ? primary.page.url
        : `${occurrence.page.url}|${occurrence.page.state ?? ''}`,
    ),
  );
  const technicalImpact = strongestTechnicalImpact(
    primary.technicalImpact,
    duplicate.technicalImpact,
  );
  const journeyImpact = strongestJourneyImpact(
    primary.journeyImpact,
    duplicate.journeyImpact,
  );
  const merged: FindingRecord = {
    ...primary,
    technicalImpact,
    journeyImpact,
    finalPriority: calculateFinalPriority({
      technicalImpact,
      journeyImpact,
      researchPriority: primary.scientificProvenance.empiricalPriority,
    }),
    occurrences,
    sourceFindingIds,
    evidenceIds,
    description: `${primary.title} (${formatCount(occurrences.length, 'occurrence', 'occurrences')} across ${formatCount(pages.size, 'page state', 'page states')}).`,
    observed: mergeObservedText(
      primary.observed,
      occurrences.length,
      pages.size,
    ),
  };
  serializeFinding(merged);
  return merged;
}

function mergeObservedText(
  observed: string,
  occurrenceCount: number,
  pageCount: number,
): string {
  const base = observed.replace(
    /(?: Observed across \d+ page states?\.)+$/u,
    '',
  );
  const withCount = base.replace(
    /^\d+ (?:element|elements)\b/,
    formatCount(occurrenceCount, 'element', 'elements'),
  );
  return pageCount <= 1
    ? withCount
    : `${withCount} Observed across ${formatCount(pageCount, 'page state', 'page states')}.`;
}

function strongestJourneyImpact(
  left: JourneyImpact,
  right: JourneyImpact,
): JourneyImpact {
  const order: readonly JourneyImpact[] = [
    'none',
    'minor',
    'moderate',
    'major',
    'blocking',
  ];
  return order.indexOf(left) >= order.indexOf(right) ? left : right;
}

function mergeOccurrences(
  occurrences: readonly FindingOccurrence[],
): readonly FindingOccurrence[] {
  const merged = new Map<string, FindingOccurrence>();
  for (const occurrence of occurrences) {
    const key = JSON.stringify({
      selector: occurrence.selector,
      html: occurrence.html,
      page: occurrence.page,
      impact: occurrence.impact,
      failureSummary: occurrence.failureSummary,
    });
    const existing = merged.get(key);
    merged.set(
      key,
      existing === undefined
        ? occurrence
        : {
            ...existing,
            evidenceIds: unique([
              ...(existing.evidenceIds ?? []),
              ...(occurrence.evidenceIds ?? []),
            ]),
          },
    );
  }
  return [...merged.values()];
}

function strongestTechnicalImpact(
  left: TechnicalImpact,
  right: TechnicalImpact,
): TechnicalImpact {
  const order: readonly TechnicalImpact[] = [
    'minor',
    'moderate',
    'serious',
    'critical',
  ];
  return order.indexOf(left) >= order.indexOf(right) ? left : right;
}

function unique(values: readonly string[]): readonly string[] {
  return [...new Set(values)];
}
