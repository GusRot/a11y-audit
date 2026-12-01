import { describe, expect, it } from 'vitest';

import {
  calibratePriorityPolicy,
  DEFAULT_BASE_PRIORITY_POLICY,
  type OperationalPriorityDimensions,
  type PriorityCalibrationSuite,
} from '../../src/priority/index.js';

describe('priority policy calibration', () => {
  it('passes labeled conflicts, unknown coverage, sensitivity, and deterministic ordering', () => {
    const report = calibratePriorityPolicy(
      calibrationSuite(),
      DEFAULT_BASE_PRIORITY_POLICY,
    );

    expect(report).toMatchObject({
      suiteId: 'operational-priority-0.1',
      policyVersion: '0.1',
      passed: true,
      deterministic: true,
      sensitivity: {
        weightVariationFraction: 0.2,
        maximumAllowedRankDisplacement: 1,
        stable: true,
      },
    });
    expect(
      report.cases.find((item) => item.id === 'HIGH-UNKNOWN'),
    ).toMatchObject({
      expectationPassed: true,
      decision: { dataCoverage: 0.35 },
    });
    expect(report.orderExpectations).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          label: 'severity floor protects a confirmed blocker',
          passed: true,
        }),
        expect.objectContaining({
          label: 'observed regression outranks sparse unknown context',
          passed: true,
        }),
      ]),
    );
    expect(report.rankings.delivery[0]?.issueId).toBe('BLOCKER-LOW-REACH');
  });

  it('reports a labeled expectation failure instead of hiding it', () => {
    const suite = calibrationSuite();
    const report = calibratePriorityPolicy(
      {
        ...suite,
        orderExpectations: [
          {
            label: 'deliberately inverted expectation',
            higherPriorityCaseId: 'WIDESPREAD-MEDIUM',
            lowerPriorityCaseId: 'BLOCKER-LOW-REACH',
            view: 'impact-first',
          },
        ],
      },
      DEFAULT_BASE_PRIORITY_POLICY,
    );

    expect(report.passed).toBe(false);
    expect(report.orderExpectations[0]).toMatchObject({
      passed: false,
      actualRanks: [4, 1],
    });
  });

  it('rejects ambiguous suites and invalid sensitivity limits', () => {
    const suite = calibrationSuite();
    expect(() =>
      calibratePriorityPolicy(
        { ...suite, cases: [...suite.cases, suite.cases[0]!] },
        DEFAULT_BASE_PRIORITY_POLICY,
      ),
    ).toThrow(/unique/);
    expect(() =>
      calibratePriorityPolicy(
        { ...suite, sensitivity: { weightVariationFraction: 1 } },
        DEFAULT_BASE_PRIORITY_POLICY,
      ),
    ).toThrow(/sensitivity/);
  });
});

function calibrationSuite(): PriorityCalibrationSuite {
  return {
    id: 'operational-priority-0.1',
    cases: [
      {
        id: 'BLOCKER-LOW-REACH',
        label: 'confirmed blocker with otherwise low signals',
        dimensions: dimensions({
          severity: 'critical',
          journeyCriticality: 'supporting',
          affectedScope: 'isolated',
          exposure: 'low',
          persistence: 'first_observation',
          regression: 'no',
          researchRecurrence: 'medium',
        }),
        engineeringEffort: 21,
        expected: {
          minimumScore: 49,
          maximumScore: 50,
          minimumDataCoverage: 1,
        },
      },
      {
        id: 'REGRESSED-HIGH',
        label: 'persistent high-impact regression',
        dimensions: dimensions({
          severity: 'high',
          journeyCriticality: 'essential',
          affectedScope: 'global',
          exposure: 'high',
          persistence: 'persistent',
          regression: 'yes',
          researchRecurrence: 'high',
        }),
        engineeringEffort: 8,
        expected: { minimumScore: 88, minimumDataCoverage: 1 },
      },
      {
        id: 'HIGH-UNKNOWN',
        label: 'high impact with unavailable operational context',
        dimensions: dimensions({
          severity: 'high',
          journeyCriticality: 'unknown',
          affectedScope: 'unknown',
          exposure: 'unknown',
          persistence: 'unknown',
          regression: 'unknown',
          researchRecurrence: 'medium',
        }),
        engineeringEffort: 3,
        expected: {
          minimumScore: 71,
          maximumScore: 72,
          minimumDataCoverage: 0.35,
          maximumDataCoverage: 0.35,
        },
      },
      {
        id: 'WIDESPREAD-MEDIUM',
        label: 'widespread recurring non-blocking barrier',
        dimensions: dimensions({
          severity: 'medium',
          journeyCriticality: 'important',
          affectedScope: 'global',
          exposure: 'ubiquitous',
          persistence: 'persistent',
          regression: 'yes',
          researchRecurrence: 'high',
        }),
        engineeringEffort: 1,
        expected: {
          minimumScore: 78,
          maximumScore: 79,
          minimumDataCoverage: 1,
        },
      },
    ],
    orderExpectations: [
      {
        label: 'severity floor protects a confirmed blocker',
        higherPriorityCaseId: 'BLOCKER-LOW-REACH',
        lowerPriorityCaseId: 'WIDESPREAD-MEDIUM',
        view: 'delivery',
      },
      {
        label: 'observed regression outranks sparse unknown context',
        higherPriorityCaseId: 'REGRESSED-HIGH',
        lowerPriorityCaseId: 'HIGH-UNKNOWN',
        view: 'impact-first',
      },
    ],
    sensitivity: {
      weightVariationFraction: 0.2,
      maximumRankDisplacement: 1,
    },
  };
}

function dimensions(values: {
  readonly severity: 'critical' | 'high' | 'medium' | 'low';
  readonly journeyCriticality:
    'essential' | 'important' | 'supporting' | 'unknown';
  readonly affectedScope:
    'isolated' | 'repeated' | 'multi_page' | 'global' | 'unknown';
  readonly exposure: 'low' | 'medium' | 'high' | 'ubiquitous' | 'unknown';
  readonly persistence:
    'first_observation' | 'intermittent' | 'persistent' | 'unknown';
  readonly regression: 'yes' | 'no' | 'unknown';
  readonly researchRecurrence: 'high' | 'medium';
}): OperationalPriorityDimensions {
  return {
    severity: dimension(values.severity),
    journeyCriticality: dimension(values.journeyCriticality),
    affectedScope: dimension(values.affectedScope),
    exposure: dimension(values.exposure),
    persistence: dimension(values.persistence),
    regression: dimension(values.regression),
    researchRecurrence: {
      value: values.researchRecurrence,
      basis: 'scientific_provenance',
      reason: 'Labeled calibration fixture',
    },
  };
}

function dimension<T extends string>(value: T) {
  return {
    value,
    basis: value === 'unknown' ? ('unknown' as const) : ('observed' as const),
    reason: 'Labeled calibration fixture',
  };
}
