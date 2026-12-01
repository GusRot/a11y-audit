import { describe, expect, it } from 'vitest';
import {
  calculateAccessibilityScore,
  calculatePageAccessibilityScores,
} from '../../src/report/accessibility-score.js';
import type { SerializedEvidenceRecord } from '../../src/evidence/serialized-types.js';

const manifest = {
  counts: {
    tests: 3,
    completed: 2,
    failed: 0,
    environment_blocked: 1,
    skipped: 0,
    evidence: 1,
    findings: 0,
  },
};

function evidence(results?: {
  passed: string[];
  failed: string[];
  incomplete: string[];
  inapplicable: string[];
}): SerializedEvidenceRecord {
  return {
    schema_version: '0.1',
    id: 'evidence_score',
    kind: 'axe_results',
    source: { type: 'axe', tool: 'axe-core', version: '4.13.0' },
    captured_at: '2026-10-22T00:00:00.000Z',
    run_id: 'run_score',
    test_id: 'test_score',
    page: {
      id: 'page_home',
      url: 'https://example.test/',
      journey_stage: 'homepage',
    },
    action: { sequence: 1, type: 'run_axe' },
    artifacts: [],
    ...(results === undefined
      ? {}
      : { inline_data: { rule_results: results } }),
    redaction: { status: 'not_required' },
  };
}

describe('automated accessibility score', () => {
  it('scores only conclusive rule/state checks and reports completion separately', () => {
    const result = calculateAccessibilityScore(
      [
        evidence({
          passed: ['a', 'b', 'c'],
          failed: ['d'],
          incomplete: ['e'],
          inapplicable: ['f', 'g'],
        }),
      ],
      manifest,
    );
    expect(result).toMatchObject({
      value: 75,
      passed: 3,
      failed: 1,
      incomplete: 1,
      inapplicable: 2,
      page_states: 1,
      coverage_percentage: 66.7,
      completed_tests: 2,
      total_tests: 3,
    });
  });

  it('does not infer a perfect score from no evidence, incomplete checks, or legacy evidence', () => {
    expect(calculateAccessibilityScore([], manifest).value).toBeNull();
    expect(calculateAccessibilityScore([evidence()], manifest)).toMatchObject({
      value: null,
      missing_result_evidence: 1,
    });
    expect(
      calculateAccessibilityScore(
        [
          evidence({
            passed: [],
            failed: [],
            incomplete: ['a'],
            inapplicable: ['b'],
          }),
        ],
        manifest,
      ),
    ).toMatchObject({ value: null, incomplete: 1 });
  });

  it('deduplicates repeated scans and never erases a failure with a pass', () => {
    const failure = evidence({
      passed: ['a'],
      failed: ['b'],
      incomplete: ['c'],
      inapplicable: [],
    });
    const pass = evidence({
      passed: ['a', 'b', 'c'],
      failed: [],
      incomplete: [],
      inapplicable: [],
    });
    for (const records of [
      [failure, pass, pass],
      [pass, failure],
    ]) {
      expect(calculateAccessibilityScore(records, manifest)).toMatchObject({
        value: 50,
        passed: 1,
        failed: 1,
        incomplete: 1,
      });
    }
  });

  it('counts different observed states independently', () => {
    const first = evidence({
      passed: ['a'],
      failed: [],
      incomplete: [],
      inapplicable: [],
    });
    const second = { ...first, page: { ...first.page, state: 'menu_open' } };
    expect(
      calculateAccessibilityScore([first, second], manifest),
    ).toMatchObject({ passed: 2, page_states: 2, value: 100 });
  });

  it('returns unavailable coverage for an empty protocol', () => {
    expect(
      calculateAccessibilityScore([], {
        counts: { ...manifest.counts, tests: 0, completed: 0 },
      }).coverage_percentage,
    ).toBeNull();
  });
});

describe('page accessibility scores', () => {
  const first = evidence({
    passed: ['a', 'b', 'c'],
    failed: ['d'],
    incomplete: ['e'],
    inapplicable: ['f'],
  });

  it('groups by URL and observed state, not page or evidence IDs, preserving worst outcomes', () => {
    const repeat = {
      ...evidence({
        passed: ['a', 'b', 'c', 'd', 'e'],
        failed: [],
        incomplete: [],
        inapplicable: ['f'],
      }),
      id: 'evidence_repeat',
      page: { ...first.page, id: 'page_repeat' },
    };
    for (const records of [
      [first, repeat, repeat],
      [repeat, first],
    ]) {
      expect(calculatePageAccessibilityScores(records)).toEqual([
        {
          page: {
            url: first.page.url,
            journey_stage: 'homepage',
          },
          score: {
            value: 75,
            passed: 3,
            failed: 1,
            incomplete: 1,
            inapplicable: 1,
            page_states: 1,
            missing_result_evidence: 0,
          },
        },
      ]);
    }
  });

  it('keeps URLs, journey stages and explicit states distinct, including engine versions in checks', () => {
    const version = { ...first, source: { ...first.source, version: '5.0.0' } };
    const stage = {
      ...first,
      page: { ...first.page, journey_stage: 'product_listing' as const },
    };
    const state = { ...first, page: { ...first.page, state: 'menu_open' } };
    const url = {
      ...first,
      page: { ...first.page, url: 'https://example.test/other' },
    };
    const result = calculatePageAccessibilityScores([
      first,
      version,
      stage,
      state,
      url,
    ]);
    expect(result).toHaveLength(4);
    expect(result.map((item) => item.score.passed)).toEqual([6, 3, 3, 3]);
    expect(result[0]?.score).toMatchObject({ value: 75, page_states: 2 });
    expect(result[2]?.page.state).toBe('menu_open');
  });

  it('reconciles page check counts with the unchanged weighted overall score, not a page average', () => {
    const other = {
      ...evidence({
        passed: ['a'],
        failed: [],
        incomplete: [],
        inapplicable: [],
      }),
      page: {
        ...first.page,
        url: 'https://example.test/cart',
        journey_stage: 'cart' as const,
      },
    };
    const records = [first, other];
    const pages = calculatePageAccessibilityScores(records);
    const overall = calculateAccessibilityScore(records, manifest);
    expect(pages.map((item) => item.score.value)).toEqual([75, 100]);
    expect(overall.value).toBe(80);
    for (const key of [
      'passed',
      'failed',
      'incomplete',
      'inapplicable',
      'page_states',
      'missing_result_evidence',
    ] as const) {
      expect(pages.reduce((sum, item) => sum + item.score[key], 0)).toBe(
        overall[key],
      );
    }
  });

  it('includes non-axe observed states without assigning a score or counting their rule-shaped data', () => {
    const nonAxe = {
      ...first,
      kind: 'computed_styles' as const,
      source: { type: 'browser' as const, tool: 'playwright' },
    };
    expect(calculatePageAccessibilityScores([nonAxe])[0]?.score).toEqual({
      value: null,
      passed: 0,
      failed: 0,
      incomplete: 0,
      inapplicable: 0,
      page_states: 0,
      missing_result_evidence: 0,
    });
  });

  it('reports missing or malformed metadata without inventing a passing score', () => {
    const malformed = {
      ...first,
      inline_data: { rule_results: { passed: ['a'] } },
    };
    expect(
      calculatePageAccessibilityScores([evidence(), malformed])[0]?.score,
    ).toMatchObject({
      value: null,
      passed: 0,
      failed: 0,
      page_states: 0,
      missing_result_evidence: 2,
    });
  });

  it('leaves incomplete-only states and runs without evidence unscored', () => {
    expect(calculatePageAccessibilityScores([])).toEqual([]);
    const incomplete = evidence({
      passed: [],
      failed: [],
      incomplete: ['a'],
      inapplicable: ['b'],
    });
    expect(
      calculatePageAccessibilityScores([incomplete])[0]?.score,
    ).toMatchObject({
      value: null,
      incomplete: 1,
      inapplicable: 1,
      page_states: 1,
    });
  });
});
