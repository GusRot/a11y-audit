import { describe, expect, it } from 'vitest';

import {
  rankOperationalBacklog,
  type BacklogRankingInput,
  type BasePriorityDecision,
} from '../../src/priority/index.js';

describe('hybrid backlog ranking', () => {
  it('never lets effort move a lower severity above a blocker', () => {
    const ranked = rankOperationalBacklog([
      item('HIGH-A11Y-0001', 'high', 100),
      item('CRITICAL-A11Y-0001', 'critical', 20, 21),
      item('LOW-A11Y-0001', 'low', 100, 1),
    ]);

    expect(ranked.map((entry) => entry.issueId)).toEqual([
      'CRITICAL-A11Y-0001',
      'HIGH-A11Y-0001',
      'LOW-A11Y-0001',
    ]);
    expect(ranked[0]).toMatchObject({
      severity: 'critical',
      engineeringEffort: 21,
      deliveryScore: 0.95,
      policyVersion: '0.1',
    });
  });

  it('places unestimated issues first only within their severity band', () => {
    const ranked = rankOperationalBacklog([
      item('STORE-A11Y-0001', 'high', 90, 3),
      item('STORE-A11Y-0002', 'high', 40),
      item('STORE-A11Y-0003', 'medium', 100),
    ]);

    expect(ranked.map((entry) => entry.issueId)).toEqual([
      'STORE-A11Y-0002',
      'STORE-A11Y-0001',
      'STORE-A11Y-0003',
    ]);
    expect(ranked[0]?.effortStatus).toBe('not_estimated');
    expect(ranked[0]?.deliveryScore).toBeNull();
  });

  it('orders estimated work by base priority divided by story points', () => {
    const ranked = rankOperationalBacklog([
      item('STORE-A11Y-0001', 'medium', 90, 13),
      item('STORE-A11Y-0002', 'medium', 60, 3),
      item('STORE-A11Y-0003', 'medium', 40, 1),
    ]);

    expect(ranked.map((entry) => entry.issueId)).toEqual([
      'STORE-A11Y-0003',
      'STORE-A11Y-0002',
      'STORE-A11Y-0001',
    ]);
    expect(ranked.map((entry) => entry.deliveryScore)).toEqual([40, 20, 6.92]);
  });

  it('offers impact-first without allowing effort to change impact order', () => {
    const ranked = rankOperationalBacklog(
      [
        item('STORE-A11Y-0001', 'high', 90, 21),
        item('STORE-A11Y-0002', 'high', 60, 1),
        item('STORE-A11Y-0003', 'medium', 100, 1),
      ],
      { view: 'impact-first' },
    );

    expect(ranked.map((entry) => entry.issueId)).toEqual([
      'STORE-A11Y-0001',
      'STORE-A11Y-0002',
      'STORE-A11Y-0003',
    ]);
    expect(ranked[0]).toMatchObject({
      view: 'impact-first',
      deliveryScore: 4.29,
    });
    expect(ranked[0]?.rankingReasons).toContain(
      'impact-first view orders this severity band by base priority without using effort',
    );
  });

  it('orders unestimated work by base score and uses deterministic ties', () => {
    const ranked = rankOperationalBacklog([
      item('STORE-A11Y-0003', 'high', 70, undefined, 0.9),
      item('STORE-A11Y-0002', 'high', 80),
      item('STORE-A11Y-0001', 'high', 70, undefined, 1),
    ]);

    expect(ranked.map((entry) => entry.issueId)).toEqual([
      'STORE-A11Y-0002',
      'STORE-A11Y-0001',
      'STORE-A11Y-0003',
    ]);
    expect(ranked.map((entry) => entry.rank)).toEqual([1, 2, 3]);
  });

  it('rejects duplicate issue identities', () => {
    expect(() =>
      rankOperationalBacklog([
        item('STORE-A11Y-0001', 'high', 80),
        item('STORE-A11Y-0001', 'medium', 60),
      ]),
    ).toThrow(/Duplicate issue/);
  });

  it('rejects invalid scores, coverage, and effort at runtime', () => {
    expect(() =>
      rankOperationalBacklog([item('STORE-A11Y-0001', 'high', 101)]),
    ).toThrow(/Invalid backlog/);
    expect(() =>
      rankOperationalBacklog([
        item('STORE-A11Y-0001', 'high', 80, 4 as 3, 1.1),
      ]),
    ).toThrow(/Invalid backlog/);
    expect(() =>
      rankOperationalBacklog([item('STORE-A11Y-0001', 'high', 80)], {
        policyVersion: '0.2' as '0.1',
      }),
    ).toThrow(/Unsupported backlog ranking policy/);
  });
});

function item(
  issueId: string,
  severity: BacklogRankingInput['severity'],
  score: number,
  engineeringEffort?: BacklogRankingInput['engineeringEffort'],
  dataCoverage = 1,
): BacklogRankingInput {
  return {
    issueId,
    severity,
    basePriority: decision(score, dataCoverage),
    ...(engineeringEffort === undefined ? {} : { engineeringEffort }),
  };
}

function decision(score: number, dataCoverage: number): BasePriorityDecision {
  return {
    policyVersion: '0.1',
    score,
    availableWeight: dataCoverage * 100,
    totalWeight: 100,
    dataCoverage,
    contributions: [],
    reasons: [],
  };
}
