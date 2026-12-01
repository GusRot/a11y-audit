import { describe, expect, it } from 'vitest';

import type { FindingRecord } from '../../src/findings/index.js';
import {
  applyComparableAbsence,
  createProjectContract,
  createProjectIssue,
  parseProjectIssue,
  type RunCoverageProfile,
} from '../../src/project/index.js';

const requirement = {
  testId: 'product-test',
  journeyStage: 'product_detail' as const,
  state: 'configured',
  instruments: ['browser', 'axe'] as const,
};

describe('project issue resolution policy', () => {
  it('uses not_observed before resolving on the second comparable absence', () => {
    const first = applyComparableAbsence({
      project: project(),
      issue: issue(),
      referenceCoverage: coverage('run_observed'),
      candidateCoverage: coverage('run_absence_one'),
      requirement,
    });
    const second = applyComparableAbsence({
      project: project(),
      issue: first.issue,
      referenceCoverage: coverage('run_observed'),
      candidateCoverage: coverage('run_absence_two'),
      requirement,
    });

    expect(first).toMatchObject({
      outcome: 'not_observed',
      absenceCounted: true,
      comparableAbsenceCount: 1,
      requiredComparableAbsences: 2,
      issue: { workflow_status: 'not_observed' },
    });
    expect(second).toMatchObject({
      outcome: 'resolved',
      absenceCounted: true,
      comparableAbsenceCount: 2,
      issue: {
        workflow_status: 'resolved',
        comparable_absence_run_ids: ['run_absence_one', 'run_absence_two'],
      },
    });
  });

  it('does not count a blocked or state-incomplete run', () => {
    const blocked = applyComparableAbsence({
      project: project(),
      issue: issue(),
      referenceCoverage: coverage('run_observed'),
      candidateCoverage: coverage('run_blocked', 'environment_blocked', []),
      requirement,
    });

    expect(blocked).toMatchObject({
      outcome: 'verification_blocked',
      absenceCounted: false,
      comparableAbsenceCount: 0,
      issue: { workflow_status: 'open' },
      comparability: { comparable: false },
    });
    expect(blocked.comparability.reasons.map((reason) => reason.code)).toEqual(
      expect.arrayContaining(['test_not_completed', 'state_not_covered']),
    );
  });

  it('counts each comparable run only once', () => {
    const first = applyComparableAbsence({
      project: project(),
      issue: issue(),
      referenceCoverage: coverage('run_observed'),
      candidateCoverage: coverage('run_absence_one'),
      requirement,
    });
    const repeated = applyComparableAbsence({
      project: project(),
      issue: first.issue,
      referenceCoverage: coverage('run_observed'),
      candidateCoverage: coverage('run_absence_one'),
      requirement,
    });

    expect(repeated).toMatchObject({
      outcome: 'not_observed',
      absenceCounted: false,
      comparableAbsenceCount: 1,
    });
  });

  it.each(['accepted_risk', 'false_positive', 'needs_review'] as const)(
    'does not overwrite the manual workflow %s',
    (workflow_status) => {
      const manual = parseProjectIssue({ ...issue(), workflow_status });
      const result = applyComparableAbsence({
        project: project(),
        issue: manual,
        referenceCoverage: coverage('run_observed'),
        candidateCoverage: coverage('run_absence_one'),
        requirement,
      });

      expect(result).toMatchObject({
        outcome: 'unchanged',
        absenceCounted: false,
        issue: { workflow_status },
      });
    },
  );
});

function project() {
  return createProjectContract({
    id: 'store',
    name: 'Store',
    targetUrl: 'https://shop.example',
    protocol: {
      id: 'full-flow',
      definition_version: '0.1',
      path: 'protocols/ecommerce-full-flow.yaml',
    },
  });
}

function issue() {
  return createProjectIssue({
    projectId: 'store',
    issueId: 'STORE-A11Y-0001',
    runId: 'run_observed',
    finding: finding(),
    observedAt: '2026-08-25T10:00:00.000Z',
  });
}

function coverage(
  runId: string,
  status: RunCoverageProfile['tests'][string]['status'] = 'completed',
  coveredStates: readonly string[] = ['product_detail::configured'],
): RunCoverageProfile {
  return {
    runId,
    targetOrigin: 'https://shop.example',
    protocolSignature: 'protocol',
    viewportSignature: 'viewport',
    browserSignature: 'browser',
    instrumentSignatures: {
      browser: 'browser',
      axe: 'axe',
      lighthouse: 'disabled',
      journey_adapters: 'none',
      ai_evaluator: 'disabled',
    },
    sessionConditions: {
      authenticationMode: 'none',
      locale: 'en-US',
      timezoneId: 'UTC',
      cacheEnabled: false,
      configuredJourneyInputNames: ['homepage'],
      stopBefore: ['place_order'],
      trustedCertificateSpkiCount: 0,
    },
    tests: { 'product-test': { status, coveredStates } },
  };
}

function finding(): FindingRecord {
  return {
    schemaVersion: '0.1',
    id: 'finding_name',
    title: 'Missing name',
    scientificProvenance: {
      guide: { id: 'guide', version: '0.1' },
      category: 'semantic_labeling',
      empiricalPriority: 'high',
      wcagCriteria: ['4.1.2'],
    },
    finalPriority: 'medium',
    technicalImpact: 'moderate',
    journeyImpact: 'none',
    status: 'confirmed_automated',
    confidence: 1,
    page: {
      id: 'page_product',
      url: 'https://shop.example/products/shoe',
      journeyStage: 'product_detail',
      state: 'configured',
    },
    component: { name: 'button-name', role: 'button', selector: '#buy' },
    description: 'description',
    reproduction: {
      initialState: 'product',
      steps: [{ sequence: 1, instruction: 'inspect' }],
    },
    expected: 'named',
    observed: 'unnamed',
    evidenceIds: ['evidence_one'],
    recommendation: 'name it',
    detectors: [{ type: 'axe', name: 'axe-core', version: '4.13.0' }],
    ownership: { type: 'first_party' },
  };
}
