import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  reconcileCliProjectRun,
  resolveCliProjectAbsence,
} from '../../src/cli/project-command.js';
import type { FindingRecord } from '../../src/findings/index.js';
import {
  createProjectBacklog,
  createProjectContract,
  persistProjectBacklog,
  persistProjectContract,
  readProjectBacklog,
  readProjectHistory,
  type RunCoverageProfile,
} from '../../src/project/index.js';

const requirement = {
  testId: 'product-test',
  journeyStage: 'product_detail' as const,
  state: 'configured',
  instruments: ['browser', 'axe'] as const,
};

describe('persisted reconciliation lifecycle', () => {
  it('covers superficial DOM changes, blocking, resolution and regression', async () => {
    const directory = await projectDirectory();
    await reconcileCliProjectRun({
      projectDirectory: directory,
      runId: 'run_observed',
      observedAt: '2026-08-20T10:00:00.000Z',
      findings: [finding('finding_first', '#buy-12345', '/products/12345')],
    });
    await reconcileCliProjectRun({
      projectDirectory: directory,
      runId: 'run_dom_changed',
      observedAt: '2026-08-21T10:00:00.000Z',
      findings: [finding('finding_second', '#buy-67890', '/products/67890')],
    });

    let backlog = await readProjectBacklog(directory);
    expect(backlog.issues).toHaveLength(1);
    expect(backlog.issues[0]).toMatchObject({
      issue_id: 'STORE-A11Y-0001',
      workflow_status: 'open',
      observation_count: 2,
    });

    const blocked = await resolveCliProjectAbsence({
      projectDirectory: directory,
      issueId: 'STORE-A11Y-0001',
      runId: 'run_blocked',
      occurredAt: '2026-08-22T10:00:00.000Z',
      referenceCoverage: coverage('run_dom_changed'),
      candidateCoverage: coverage('run_blocked', 'environment_blocked', []),
      requirement,
    });
    expect(blocked.outcome).toBe('verification_blocked');
    expect((await readProjectBacklog(directory)).issues[0]).toMatchObject({
      workflow_status: 'open',
      comparable_absence_run_ids: [],
    });

    const firstAbsence = await resolveCliProjectAbsence({
      projectDirectory: directory,
      issueId: 'STORE-A11Y-0001',
      runId: 'run_absence_one',
      occurredAt: '2026-08-23T10:00:00.000Z',
      referenceCoverage: coverage('run_dom_changed'),
      candidateCoverage: coverage('run_absence_one'),
      requirement,
    });
    const secondAbsence = await resolveCliProjectAbsence({
      projectDirectory: directory,
      issueId: 'STORE-A11Y-0001',
      runId: 'run_absence_two',
      occurredAt: '2026-08-24T10:00:00.000Z',
      referenceCoverage: coverage('run_dom_changed'),
      candidateCoverage: coverage('run_absence_two'),
      requirement,
    });
    expect(firstAbsence.outcome).toBe('not_observed');
    expect(secondAbsence.outcome).toBe('resolved');
    expect((await readProjectBacklog(directory)).issues[0]).toMatchObject({
      workflow_status: 'resolved',
      comparable_absence_run_ids: ['run_absence_one', 'run_absence_two'],
    });

    await reconcileCliProjectRun({
      projectDirectory: directory,
      runId: 'run_regression',
      observedAt: '2026-08-25T10:00:00.000Z',
      findings: [finding('finding_again', '#buy-99999', '/products/99999')],
    });
    backlog = await readProjectBacklog(directory);
    expect(backlog.issues[0]).toMatchObject({
      workflow_status: 'regressed',
      observation_count: 3,
      comparable_absence_run_ids: [],
    });

    const history = await readProjectHistory(directory);
    expect(
      history.filter((event) => event.type === 'issue_observed'),
    ).toHaveLength(3);
    expect(
      history
        .filter((event) => event.type === 'workflow_transition')
        .map((event) =>
          event.type === 'workflow_transition'
            ? `${event.from}->${event.to}`
            : '',
        ),
    ).toEqual([
      'open->not_observed',
      'not_observed->resolved',
      'resolved->regressed',
    ]);
    expect(history.some((event) => event.run_id === 'run_blocked')).toBe(false);
  });
});

async function projectDirectory(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'a11y-lifecycle-'));
  const project = createProjectContract({
    id: 'store',
    name: 'Store',
    targetUrl: 'https://shop.example',
    protocol: {
      id: 'full-flow',
      definition_version: '0.1',
      path: 'protocol.yaml',
    },
    createdAt: '2026-08-20T09:00:00.000Z',
  });
  await persistProjectContract(directory, project);
  await writeFile(join(directory, 'protocol.yaml'), 'metadata: {}\n');
  await persistProjectBacklog(
    directory,
    createProjectBacklog('store', project.created_at),
  );
  return directory;
}

function coverage(
  runId: string,
  status: RunCoverageProfile['tests'][string]['status'] = 'completed',
  coveredStates: readonly string[] = ['product_detail::configured'],
): RunCoverageProfile {
  return {
    runId,
    targetOrigin: 'https://shop.example',
    protocolSignature: 'protocol-0.1',
    viewportSignature: 'desktop-1440x900-headless',
    browserSignature: 'playwright-chromium',
    instrumentSignatures: {
      browser: 'playwright-chromium',
      axe: 'axe-4.13.0',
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

function finding(id: string, selector: string, route: string): FindingRecord {
  return {
    schemaVersion: '0.1',
    id,
    title:
      id === 'finding_second'
        ? 'Accessible name missing (copy changed)'
        : 'Missing name',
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
      id: `page_${id}`,
      url: `https://shop.example${route}`,
      journeyStage: 'product_detail',
      state: 'configured',
    },
    component: { name: 'button-name', role: 'button', selector },
    description:
      id === 'finding_second' ? 'Reworded description' : 'description',
    reproduction: {
      initialState: 'product',
      steps: [{ sequence: 1, instruction: 'inspect' }],
    },
    expected: 'named',
    observed: 'unnamed',
    evidenceIds: [`evidence_${id}`],
    recommendation: 'name it',
    detectors: [{ type: 'axe', name: 'axe-core', version: '4.13.0' }],
    ownership: { type: 'first_party' },
  };
}
