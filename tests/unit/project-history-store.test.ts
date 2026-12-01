import { mkdtemp, readFile, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  appendProjectHistoryEvent,
  createFindingFingerprint,
  createIssueObservedHistoryEvent,
  createProjectContract,
  createWorkflowTransitionHistoryEvent,
  persistProjectContract,
  readProjectHistory,
} from '../../src/project/index.js';
import type { FindingRecord } from '../../src/findings/index.js';

describe('project history store', () => {
  it('appends validated observation and transition events in order', async () => {
    const directory = await projectDirectory();
    const observation = createIssueObservedHistoryEvent({
      projectId: 'store',
      issueId: 'STORE-A11Y-0001',
      runId: 'run_one',
      findingId: 'finding_one',
      fingerprint: createFindingFingerprint(finding()),
      reason: 'Barrier observed by the DOM detector',
      occurredAt: '2026-08-25T10:00:00.000Z',
      eventId: '123e4567-e89b-42d3-a456-426614174000',
    });
    const transition = createWorkflowTransitionHistoryEvent({
      projectId: 'store',
      issueId: 'STORE-A11Y-0001',
      runId: 'run_two',
      from: 'open',
      to: 'not_observed',
      actor: { type: 'system', id: 'resolution-policy' },
      reason: 'First comparable absence',
      occurredAt: '2026-08-25T11:00:00.000Z',
      eventId: '123e4567-e89b-42d3-a456-426614174001',
    });

    await appendProjectHistoryEvent({
      projectDirectory: directory,
      event: observation,
    });
    await appendProjectHistoryEvent({
      projectDirectory: directory,
      event: transition,
    });

    expect(await readProjectHistory(directory)).toEqual([
      observation,
      transition,
    ]);
    const lines = (await readFile(join(directory, 'history.jsonl'), 'utf8'))
      .trimEnd()
      .split('\n');
    expect(lines).toHaveLength(2);
    expect(lines.map((line) => JSON.parse(line).type)).toEqual([
      'issue_observed',
      'workflow_transition',
    ]);
  });

  it('rejects duplicate events and events from another project', async () => {
    const directory = await projectDirectory();
    const event = transition();
    await appendProjectHistoryEvent({ projectDirectory: directory, event });

    await expect(
      appendProjectHistoryEvent({ projectDirectory: directory, event }),
    ).rejects.toMatchObject({ code: 'history_duplicate_event' });
    await expect(
      appendProjectHistoryEvent({
        projectDirectory: directory,
        event: { ...transition(), project_id: 'another-store' },
      }),
    ).rejects.toMatchObject({ code: 'history_project_mismatch' });
  });

  it('detects a malformed JSONL line instead of hiding history corruption', async () => {
    const directory = await projectDirectory();
    await appendProjectHistoryEvent({
      projectDirectory: directory,
      event: transition(),
    });
    const handle = await import('node:fs/promises');
    await handle.appendFile(join(directory, 'history.jsonl'), '{broken}\n');

    await expect(readProjectHistory(directory)).rejects.toMatchObject({
      code: 'history_invalid',
    });
  });

  it('refuses to append through a symbolic link', async () => {
    const directory = await projectDirectory();
    const outside = join(directory, 'outside.jsonl');
    await symlink(outside, join(directory, 'history.jsonl'));

    await expect(
      appendProjectHistoryEvent({
        projectDirectory: directory,
        event: transition(),
      }),
    ).rejects.toMatchObject({ code: 'history_persistence_failed' });
  });

  it('requires real transitions and an auditable reason', () => {
    expect(() =>
      createWorkflowTransitionHistoryEvent({
        projectId: 'store',
        issueId: 'STORE-A11Y-0001',
        runId: 'run_two',
        from: 'open',
        to: 'open',
        actor: { type: 'user', id: 'reviewer@example.test' },
        reason: 'reviewed',
      }),
    ).toThrow(/must change/);
    expect(() =>
      createWorkflowTransitionHistoryEvent({
        projectId: 'store',
        issueId: 'STORE-A11Y-0001',
        runId: 'run_two',
        from: 'open',
        to: 'resolved',
        actor: { type: 'user', id: 'reviewer@example.test' },
        reason: '   ',
      }),
    ).toThrow();
  });
});

async function projectDirectory(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'a11y-history-'));
  await persistProjectContract(
    directory,
    createProjectContract({
      id: 'store',
      name: 'Store',
      targetUrl: 'https://shop.example',
      protocol: {
        id: 'full-flow',
        definition_version: '0.1',
        path: 'protocols/ecommerce-full-flow.yaml',
      },
    }),
  );
  return directory;
}

function transition() {
  return createWorkflowTransitionHistoryEvent({
    projectId: 'store',
    issueId: 'STORE-A11Y-0001',
    runId: 'run_two',
    from: 'open',
    to: 'not_observed',
    actor: { type: 'system', id: 'resolution-policy' },
    reason: 'First comparable absence',
    occurredAt: '2026-08-25T11:00:00.000Z',
    eventId: '123e4567-e89b-42d3-a456-426614174001',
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
