import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { updateCliProjectEngineeringEffort } from '../../src/cli/project-command.js';
import type { FindingRecord } from '../../src/findings/index.js';
import {
  createProjectBacklog,
  createProjectContract,
  createProjectDashboardData,
  createProjectDashboardHtml,
  createProjectIssue,
  parseProjectIssue,
  persistProjectBacklog,
  persistProjectContract,
  readProjectBacklog,
  readProjectHistory,
} from '../../src/project/index.js';

describe('manual engineering effort', () => {
  it('persists allowed story points with actor and append-only history', async () => {
    const directory = await projectDirectory();
    const first = await updateCliProjectEngineeringEffort({
      projectDirectory: directory,
      issueId: 'STORE-A11Y-0001',
      effort: 8,
      actorId: 'Checkout team',
      reason: 'Estimated during refinement',
      occurredAt: '2026-08-26T10:00:00.000Z',
    });
    const second = await updateCliProjectEngineeringEffort({
      projectDirectory: directory,
      issueId: 'STORE-A11Y-0001',
      effort: 13,
      actorId: 'Checkout team',
      occurredAt: '2026-08-26T11:00:00.000Z',
    });
    const unchanged = await updateCliProjectEngineeringEffort({
      projectDirectory: directory,
      issueId: 'STORE-A11Y-0001',
      effort: 13,
      actorId: 'Checkout team',
      occurredAt: '2026-08-26T12:00:00.000Z',
    });

    expect(first.changed).toBe(true);
    expect(second.changed).toBe(true);
    expect(unchanged.changed).toBe(false);
    expect((await readProjectBacklog(directory)).issues[0]).toMatchObject({
      engineering_effort: 13,
    });
    const history = await readProjectHistory(directory);
    expect(history).toHaveLength(2);
    expect(history).toEqual([
      expect.objectContaining({
        type: 'engineering_effort_changed',
        from: null,
        to: 8,
        actor: { type: 'user', id: 'Checkout team' },
        reason: 'Estimated during refinement',
      }),
      expect.objectContaining({
        type: 'engineering_effort_changed',
        from: 8,
        to: 13,
      }),
    ]);
  });

  it('rejects invented effort values and missing actors', async () => {
    const directory = await projectDirectory();

    await expect(
      updateCliProjectEngineeringEffort({
        projectDirectory: directory,
        issueId: 'STORE-A11Y-0001',
        effort: 4 as 3,
        actorId: 'Team',
      }),
    ).rejects.toThrow(/must be one of/);
    await expect(
      updateCliProjectEngineeringEffort({
        projectDirectory: directory,
        issueId: 'STORE-A11Y-0001',
        effort: 5,
        actorId: '   ',
      }),
    ).rejects.toThrow(/requires an actor/);
    expect(() =>
      parseProjectIssue({
        ...createProjectIssueRecord(),
        engineering_effort: 4,
      }),
    ).toThrow();
  });

  it('renders the saved value as the only editable backlog field', async () => {
    const directory = await projectDirectory();
    await updateCliProjectEngineeringEffort({
      projectDirectory: directory,
      issueId: 'STORE-A11Y-0001',
      effort: 5,
      actorId: 'Team',
      occurredAt: '2026-08-26T10:00:00.000Z',
    });
    const data = await createProjectDashboardData(directory);
    const html = createProjectDashboardHtml(data);

    expect(data.issues[0]?.engineeringEffort).toBe(5);
    expect(html).toContain('data-effort="STORE-A11Y-0001"');
    expect(html).toContain('<option value="5" selected>5</option>');
    expect(html).toContain('Autor da estimativa');
    expect(html).not.toContain('name="severity"');
  });
});

async function projectDirectory(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'a11y-effort-'));
  const project = createProjectContract({
    id: 'store',
    name: 'Store',
    targetUrl: 'https://shop.example',
    protocol: {
      id: 'full-flow',
      definition_version: '0.1',
      path: 'protocol.yaml',
    },
    createdAt: '2026-08-25T10:00:00.000Z',
  });
  await persistProjectContract(directory, project);
  await persistProjectBacklog(directory, {
    ...createProjectBacklog('store', project.created_at),
    issues: [createProjectIssueRecord()],
  });
  return directory;
}

function createProjectIssueRecord() {
  return createProjectIssue({
    projectId: 'store',
    issueId: 'STORE-A11Y-0001',
    runId: 'run_first',
    finding: finding(),
    observedAt: '2026-08-25T10:00:00.000Z',
  });
}

function finding(): FindingRecord {
  return {
    schemaVersion: '0.1',
    id: 'finding_one',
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
