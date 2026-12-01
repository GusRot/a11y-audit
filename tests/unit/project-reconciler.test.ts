import { describe, expect, it } from 'vitest';

import type { FindingRecord } from '../../src/findings/index.js';
import {
  createProjectContract,
  createProjectIssue,
  parseProjectIssue,
  reconcileProjectFindings,
} from '../../src/project/index.js';

describe('deterministic project reconciler', () => {
  it('creates a new issue and then preserves it by exact fingerprint', () => {
    const first = reconcileProjectFindings({
      project: project(),
      issues: [],
      runId: 'run_first',
      observedAt: '2026-08-25T10:00:00.000Z',
      findings: [finding({ id: 'finding_first' })],
    });
    const second = reconcileProjectFindings({
      project: project(),
      issues: first.issues,
      runId: 'run_second',
      observedAt: '2026-08-26T10:00:00.000Z',
      findings: [finding({ id: 'finding_second', title: 'Changed wording' })],
    });

    expect(first.decisions).toEqual([
      expect.objectContaining({
        classification: 'new',
        issueId: 'DEMO-STORE-A11Y-0001',
      }),
    ]);
    expect(second.decisions).toEqual([
      expect.objectContaining({
        classification: 'persistent',
        issueId: 'DEMO-STORE-A11Y-0001',
        matchKind: 'exact',
        score: 1,
      }),
    ]);
    expect(second.issues).toHaveLength(1);
    expect(second.issues[0]?.observation_count).toBe(2);
  });

  it('accepts a strong approximate match and records its fingerprint alias', () => {
    const issue = existingIssue();
    const result = reconcileProjectFindings({
      project: project(),
      issues: [issue],
      runId: 'run_second',
      observedAt: '2026-08-26T10:00:00.000Z',
      findings: [
        finding({ id: 'finding_second', selector: '#purchase-control' }),
      ],
    });

    expect(result.decisions[0]).toMatchObject({
      classification: 'persistent',
      matchKind: 'approximate',
      score: 0.85,
      issueId: issue.issue_id,
    });
    expect(result.issues[0]?.fingerprints).toHaveLength(2);
    expect(result.issues[0]?.observation_count).toBe(2);
  });

  it('returns an ambiguous decision without mutating issues', () => {
    const issue = existingIssue();
    const result = reconcileProjectFindings({
      project: project(),
      issues: [issue],
      runId: 'run_second',
      observedAt: '2026-08-26T10:00:00.000Z',
      findings: [
        finding({
          id: 'finding_second',
          url: 'https://shop.example/category/shoes',
        }),
      ],
    });

    expect(result.decisions[0]).toMatchObject({
      classification: 'ambiguous',
      matchKind: 'approximate',
      score: 0.75,
      candidateIssueIds: [issue.issue_id],
    });
    expect(result.issues).toEqual([issue]);
  });

  it('classifies exact reappearance after resolution as regression', () => {
    const resolved = parseProjectIssue({
      ...existingIssue(),
      workflow_status: 'resolved',
    });
    const result = reconcileProjectFindings({
      project: project(),
      issues: [resolved],
      runId: 'run_regression',
      observedAt: '2026-08-27T10:00:00.000Z',
      findings: [finding({ id: 'finding_again' })],
    });

    expect(result.decisions[0]).toMatchObject({
      classification: 'regression',
      matchKind: 'exact',
    });
    expect(result.issues[0]?.workflow_status).toBe('regressed');
    expect(result.issues[0]?.observation_count).toBe(2);
  });

  it('creates another issue when the technical cause differs', () => {
    const issue = existingIssue();
    const result = reconcileProjectFindings({
      project: project(),
      issues: [issue],
      runId: 'run_second',
      observedAt: '2026-08-26T10:00:00.000Z',
      findings: [finding({ id: 'finding_image', componentName: 'image-alt' })],
    });

    expect(result.decisions[0]).toMatchObject({
      classification: 'new',
      issueId: 'DEMO-STORE-A11Y-0002',
    });
    expect(result.issues).toHaveLength(2);
  });

  it('does not create backlog issues for coverage or review states', () => {
    const result = reconcileProjectFindings({
      project: project(),
      issues: [],
      runId: 'run_blocked',
      observedAt: '2026-08-27T10:00:00.000Z',
      findings: [
        finding({ id: 'finding_blocked', status: 'environment_blocked' }),
        finding({ id: 'finding_review', status: 'requires_human_review' }),
      ],
    });

    expect(result.issues).toEqual([]);
    expect(result.decisions).toEqual([]);
  });
});

function project() {
  return createProjectContract({
    id: 'demo-store',
    name: 'Demo Store',
    targetUrl: 'https://shop.example',
    protocol: {
      id: 'full-flow',
      definition_version: '0.1',
      path: 'protocols/ecommerce-full-flow.yaml',
    },
  });
}

function existingIssue() {
  return createProjectIssue({
    projectId: 'demo-store',
    issueId: 'DEMO-STORE-A11Y-0001',
    runId: 'run_first',
    observedAt: '2026-08-25T10:00:00.000Z',
    finding: finding({ id: 'finding_first' }),
  });
}

function finding(overrides: {
  readonly id?: string;
  readonly title?: string;
  readonly selector?: string;
  readonly url?: string;
  readonly componentName?: string;
  readonly status?: FindingRecord['status'];
}): FindingRecord {
  return {
    schemaVersion: '0.1',
    id: overrides.id ?? 'finding_base',
    title: overrides.title ?? 'Missing name',
    scientificProvenance: {
      guide: { id: 'guide', version: '0.1' },
      category: 'semantic_labeling',
      empiricalPriority: 'high',
      wcagCriteria: ['4.1.2'],
    },
    finalPriority: 'medium',
    technicalImpact: 'moderate',
    journeyImpact: 'none',
    status: overrides.status ?? 'confirmed_automated',
    confidence: 1,
    page: {
      id: 'page_product',
      url: overrides.url ?? 'https://shop.example/products/shoe',
      journeyStage: 'product_detail',
    },
    component: {
      name: overrides.componentName ?? 'button-name',
      role: 'button',
      selector: overrides.selector ?? '#buy-control',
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
