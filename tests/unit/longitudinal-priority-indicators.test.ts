import { describe, expect, it } from 'vitest';

import type { FindingRecord } from '../../src/findings/index.js';
import {
  createIssueObservedHistoryEvent,
  createProjectIssue,
  createWorkflowTransitionHistoryEvent,
  observeProjectIssue,
  parseProjectIssue,
} from '../../src/project/index.js';
import {
  deriveLongitudinalOperationalPriority,
  deriveLongitudinalPriorityIndicators,
} from '../../src/priority/index.js';

describe('longitudinal priority indicators', () => {
  it('derives a first observation without changing the finding', () => {
    const sourceFinding = finding('finding_first');
    const before = structuredClone(sourceFinding);
    const indicators = deriveLongitudinalPriorityIndicators({
      issue: issue(sourceFinding),
      history: [observationEvent('run_first', 'finding_first')],
    });

    expect(indicators).toMatchObject({
      issueId: 'STORE-A11Y-0001',
      workflowStatus: 'open',
      observationCount: 1,
      observedRunCount: 1,
      observedRunIds: ['run_first'],
      comparableAbsenceCount: 0,
      persistence: { value: 'first_observation', basis: 'observed' },
      regression: { value: 'no', basis: 'observed' },
    });
    expect(sourceFinding).toEqual(before);
  });

  it('classifies repeated observations without a gap as persistent', () => {
    const first = issue(finding('finding_first'));
    const repeated = observeProjectIssue({
      issue: first,
      runId: 'run_second',
      finding: finding('finding_second'),
      observedAt: '2026-08-21T10:00:00.000Z',
    });

    expect(
      deriveLongitudinalPriorityIndicators({ issue: repeated, history: [] }),
    ).toMatchObject({
      observationCount: 2,
      observedRunCount: 2,
      persistence: { value: 'persistent', basis: 'observed' },
      regression: { value: 'no' },
    });
  });

  it('uses comparable gaps for intermittent persistence', () => {
    const candidate = parseProjectIssue({
      ...issue(finding('finding_first')),
      workflow_status: 'not_observed',
      comparable_absence_run_ids: ['run_absence'],
    });

    expect(
      deriveLongitudinalPriorityIndicators({ issue: candidate, history: [] }),
    ).toMatchObject({
      workflowStatus: 'not_observed',
      comparableAbsenceCount: 1,
      persistence: { value: 'intermittent', basis: 'observed' },
    });
  });

  it('preserves regression after the current workflow changes again', () => {
    const current = parseProjectIssue({
      ...issue(finding('finding_first')),
      workflow_status: 'open',
    });
    const history = [
      transitionEvent('resolved', 'regressed'),
      transitionEvent('regressed', 'open', 'run_review'),
    ];

    expect(
      deriveLongitudinalPriorityIndicators({ issue: current, history }),
    ).toMatchObject({
      workflowStatus: 'open',
      regression: { value: 'yes', basis: 'observed' },
    });
  });

  it('keeps regression unknown when history was not provided', () => {
    expect(
      deriveLongitudinalPriorityIndicators({
        issue: issue(finding('finding_first')),
      }).regression,
    ).toMatchObject({ value: 'unknown', basis: 'unknown' });
  });

  it('feeds persistence and regression into operational dimensions', () => {
    const sourceFinding = finding('finding_first');
    const sourceIssue = parseProjectIssue({
      ...issue(sourceFinding),
      workflow_status: 'regressed',
    });
    const result = deriveLongitudinalOperationalPriority({
      finding: sourceFinding,
      issue: sourceIssue,
      history: [transitionEvent('resolved', 'regressed')],
      context: { journeyCriticality: 'essential' },
    });

    expect(result.dimensions).toMatchObject({
      journeyCriticality: { value: 'essential', basis: 'configured' },
      persistence: { value: 'first_observation', basis: 'observed' },
      regression: { value: 'yes', basis: 'observed' },
    });
    expect(result.longitudinal.issueId).toBe('STORE-A11Y-0001');
  });
});

function issue(sourceFinding: FindingRecord) {
  return createProjectIssue({
    projectId: 'store',
    issueId: 'STORE-A11Y-0001',
    runId: 'run_first',
    finding: sourceFinding,
    observedAt: '2026-08-20T10:00:00.000Z',
  });
}

function observationEvent(runId: string, findingId: string) {
  const sourceFinding = finding(findingId);
  return createIssueObservedHistoryEvent({
    projectId: 'store',
    issueId: 'STORE-A11Y-0001',
    runId,
    findingId,
    fingerprint: issue(sourceFinding).fingerprints[0]!,
    reason: 'Observed',
    occurredAt: '2026-08-20T10:00:00.000Z',
  });
}

function transitionEvent(
  from: 'resolved' | 'regressed',
  to: 'regressed' | 'open',
  runId = 'run_regression',
) {
  return createWorkflowTransitionHistoryEvent({
    projectId: 'store',
    issueId: 'STORE-A11Y-0001',
    runId,
    from,
    to,
    actor: { type: 'system', id: 'test' },
    reason: 'Lifecycle transition',
    occurredAt: '2026-08-22T10:00:00.000Z',
  });
}

function finding(id: string): FindingRecord {
  return {
    schemaVersion: '0.1',
    id,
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
      url: 'https://shop.example/product/one',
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
