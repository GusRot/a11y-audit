import type { SerializedEvidenceRecord } from '../evidence/serialized-types.js';
import type { SerializedRunManifest } from '../run/run-manifest.js';

export interface AccessibilityScore {
  readonly version: '0.1';
  readonly method: 'axe_rule_state_pass_rate';
  readonly value: number | null;
  readonly passed: number;
  readonly failed: number;
  readonly incomplete: number;
  readonly inapplicable: number;
  readonly page_states: number;
  readonly missing_result_evidence: number;
  readonly completed_tests: number;
  readonly total_tests: number;
  readonly coverage_percentage: number | null;
}

type RuleScore = Pick<
  AccessibilityScore,
  | 'value'
  | 'passed'
  | 'failed'
  | 'incomplete'
  | 'inapplicable'
  | 'page_states'
  | 'missing_result_evidence'
>;

export interface PageAccessibilityScore {
  readonly page: Pick<
    SerializedEvidenceRecord['page'],
    'url' | 'journey_stage' | 'state'
  >;
  readonly score: RuleScore;
}

const OUTCOMES = ['inapplicable', 'passed', 'incomplete', 'failed'] as const;
type Outcome = (typeof OUTCOMES)[number];

/** Counts rule/state outcomes, never DOM node counts or absent findings. */
export function calculateAccessibilityScore(
  evidence: readonly SerializedEvidenceRecord[],
  manifest: Pick<SerializedRunManifest, 'counts'>,
): AccessibilityScore {
  return {
    version: '0.1',
    method: 'axe_rule_state_pass_rate',
    ...calculateRuleScore(evidence),
    completed_tests: manifest.counts.completed,
    total_tests: manifest.counts.tests,
    coverage_percentage:
      manifest.counts.tests === 0
        ? null
        : Math.round(
            (1000 * manifest.counts.completed) / manifest.counts.tests,
          ) / 10,
  };
}

/** Includes observed states without axe results, never treating them as passes. */
export function calculatePageAccessibilityScores(
  evidence: readonly SerializedEvidenceRecord[],
): readonly PageAccessibilityScore[] {
  const groups = new Map<string, SerializedEvidenceRecord[]>();
  for (const item of evidence) {
    const key = JSON.stringify([
      item.page.url,
      item.page.journey_stage,
      item.page.state ?? '',
    ]);
    const group = groups.get(key);
    if (group === undefined) groups.set(key, [item]);
    else group.push(item);
  }
  return [...groups.values()].map((group) => {
    const { url, journey_stage, state } = group[0]!.page;
    return {
      page: {
        url,
        journey_stage,
        ...(state === undefined ? {} : { state }),
      },
      score: calculateRuleScore(group),
    };
  });
}

function calculateRuleScore(
  evidence: readonly SerializedEvidenceRecord[],
): RuleScore {
  const checks = new Map<string, Outcome>();
  const states = new Set<string>();
  let missing = 0;
  for (const item of evidence) {
    if (item.kind !== 'axe_results' || item.source.type !== 'axe') continue;
    const data = item.inline_data;
    const results = isRecord(data) ? data['rule_results'] : undefined;
    if (
      !isRecord(results) ||
      !OUTCOMES.every(
        (outcome) =>
          Array.isArray(results[outcome]) &&
          results[outcome].every((rule: unknown) => typeof rule === 'string'),
      )
    ) {
      missing += 1;
      continue;
    }
    const state = JSON.stringify([
      item.page.url,
      item.page.journey_stage,
      item.page.state ?? '',
      item.source.version ?? '',
    ]);
    states.add(state);
    for (const outcome of OUTCOMES) {
      const rules = results[outcome];
      if (!Array.isArray(rules)) continue;
      for (const rule of rules) {
        if (typeof rule !== 'string') continue;
        const key = JSON.stringify([state, rule]);
        const previous = checks.get(key);
        // A repeated passing scan cannot erase a failure or uncertainty.
        if (
          previous === undefined ||
          OUTCOMES.indexOf(outcome) > OUTCOMES.indexOf(previous)
        )
          checks.set(key, outcome);
      }
    }
  }
  const counts = { passed: 0, failed: 0, incomplete: 0, inapplicable: 0 };
  for (const outcome of checks.values()) counts[outcome] += 1;
  const conclusive = counts.passed + counts.failed;
  return {
    value:
      conclusive === 0
        ? null
        : Math.round((1000 * counts.passed) / conclusive) / 10,
    ...counts,
    page_states: states.size,
    missing_result_evidence: missing,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
