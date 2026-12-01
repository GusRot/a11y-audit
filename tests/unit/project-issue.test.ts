import { describe, expect, it } from 'vitest';

import type { FindingRecord } from '../../src/findings/index.js';
import {
  createProjectIssue,
  createProjectIssueId,
  observeProjectIssue,
  parseProjectIssue,
} from '../../src/project/index.js';

describe('project issue model', () => {
  it('separates workflow from every scientific observation', () => {
    const issue = createProjectIssue({
      projectId: 'demo-store',
      issueId: createProjectIssueId('demo-store', 1),
      runId: 'run_first',
      finding: finding({ id: 'finding_first' }),
      observedAt: '2026-08-25T10:00:00.000Z',
    });
    const updated = observeProjectIssue({
      issue,
      runId: 'run_second',
      finding: finding({
        id: 'finding_second',
        status: 'requires_human_review',
        finalPriority: 'high',
      }),
      observedAt: '2026-08-26T10:00:00.000Z',
    });

    expect(updated).toMatchObject({
      issue_id: 'DEMO-STORE-A11Y-0001',
      workflow_status: 'open',
      observation_count: 2,
      first_seen_run_id: 'run_first',
      last_seen_run_id: 'run_second',
      highest_observed_priority: 'high',
      latest_scientific_status: 'requires_human_review',
      comparable_absence_run_ids: [],
    });
    expect(updated.observations.map((item) => item.scientific_status)).toEqual([
      'confirmed_automated',
      'requires_human_review',
    ]);
    expect(updated.observations.map((item) => item.finding_id)).toEqual([
      'finding_first',
      'finding_second',
    ]);
  });

  it('rejects duplicate observations and unrelated fingerprints', () => {
    const originalFinding = finding({ id: 'finding_first' });
    const issue = createProjectIssue({
      projectId: 'demo-store',
      issueId: createProjectIssueId('demo-store', 2),
      runId: 'run_first',
      finding: originalFinding,
      observedAt: '2026-08-25T10:00:00.000Z',
    });

    expect(() =>
      observeProjectIssue({
        issue,
        runId: 'run_first',
        finding: originalFinding,
        observedAt: '2026-08-25T10:00:01.000Z',
      }),
    ).toThrowError(/already recorded/i);
    expect(() =>
      observeProjectIssue({
        issue,
        runId: 'run_second',
        finding: finding({
          id: 'finding_other',
          componentName: 'image-alt',
        }),
        observedAt: '2026-08-26T10:00:00.000Z',
      }),
    ).toThrowError(/fingerprint/i);
  });

  it('validates stable IDs and observation-derived summaries', () => {
    expect(createProjectIssueId('store', 12)).toBe('STORE-A11Y-0012');
    expect(() => createProjectIssueId('../store', 1)).toThrow();
    const issue = createProjectIssue({
      projectId: 'store',
      issueId: 'STORE-A11Y-0001',
      runId: 'run_first',
      finding: finding({}),
      observedAt: '2026-08-25T10:00:00.000Z',
    });
    expect(() =>
      parseProjectIssue({ ...issue, observation_count: 99 }),
    ).toThrowError(/summary/i);
  });
});

function finding(overrides: {
  readonly id?: string;
  readonly status?: FindingRecord['status'];
  readonly finalPriority?: FindingRecord['finalPriority'];
  readonly componentName?: string;
}): FindingRecord {
  return {
    schemaVersion: '0.1',
    id: overrides.id ?? 'finding_base',
    title: 'Missing name',
    scientificProvenance: {
      guide: { id: 'guide', version: '0.1' },
      category: 'semantic_labeling',
      empiricalPriority: 'high',
      wcagCriteria: ['4.1.2'],
    },
    finalPriority: overrides.finalPriority ?? 'medium',
    technicalImpact: 'moderate',
    journeyImpact: 'none',
    status: overrides.status ?? 'confirmed_automated',
    confidence: 1,
    page: {
      id: 'page_product',
      url: 'https://shop.example/products/shoe',
      journeyStage: 'product_detail',
    },
    component: {
      name: overrides.componentName ?? 'button-name',
      role: 'button',
      selector: '#buy',
    },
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
