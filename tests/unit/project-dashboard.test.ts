import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  createProjectBacklog,
  createProjectContract,
  createProjectDashboardData,
  createProjectDashboardHtml,
  parseProjectBacklog,
  persistProjectBacklog,
  persistProjectContract,
  persistProjectDashboard,
  readProjectBacklog,
  type ProjectDashboardData,
} from '../../src/project/index.js';

describe('longitudinal project dashboard', () => {
  it('renders current backlog, trends, history and the run comparator safely', () => {
    const html = createProjectDashboardHtml(data());

    expect(html).toContain('Dashboard longitudinal');
    expect(html).toContain('Comparar runs');
    expect(html).toContain('Impacto primeiro');
    expect(html).toContain('<option value="delivery">Entrega</option>');
    expect(html).toContain('data-impact-rank="1"');
    expect(html).toContain('Quick win');
    expect(html).toContain('id="refresh-ranking"');
    expect(html).toContain('aria-atomic="true"');
    expect(html).toContain('Histórico e regressões');
    expect(html).toContain('STORE-A11Y-0001');
    expect(html).toContain('dashboard.js');
    expect(html).not.toContain('<img src=x onerror=alert(1)>');
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
  });

  it('persists dashboard assets and reads finalized run trends', async () => {
    const directory = await projectDirectory();
    const runDirectory = join(directory, 'runs', 'run_one');
    await import('node:fs/promises').then(({ mkdir }) =>
      mkdir(runDirectory, { recursive: true }),
    );
    await writeFile(
      join(runDirectory, 'report.json'),
      JSON.stringify({
        run_manifest: {
          status: 'completed',
          finished_at: '2026-08-25T12:00:00.000Z',
        },
        findings: [{ id: 'finding_one' }],
      }),
    );

    const dashboardData = await createProjectDashboardData(directory);
    const paths = await persistProjectDashboard(directory, dashboardData);

    expect(dashboardData.runs).toEqual([
      {
        id: 'run_one',
        status: 'completed',
        finishedAt: '2026-08-25T12:00:00.000Z',
        findings: 1,
        issueIds: [],
      },
    ]);
    expect(await readFile(paths.html, 'utf8')).toContain('run_one');
    const script = await readFile(paths.script, 'utf8');
    expect(script).toContain('Novas no run B');
    expect(script).toContain('preservando pisos de severidade');
    expect(script).toContain('A ordem atual foi mantida');
    expect(script).toContain('refreshRanking.disabled = false');
    expect(script).toContain('sessionStorage.setItem');
    expect(script).toContain('restoredButton.focus()');
  });

  it('validates project ownership and persists backlog atomically', async () => {
    const directory = await projectDirectory();
    const backlog = createProjectBacklog('store', '2026-08-25T10:00:00.000Z');
    await persistProjectBacklog(directory, backlog);

    expect(await readProjectBacklog(directory)).toEqual(backlog);
    expect(() =>
      parseProjectBacklog({ ...backlog, project_id: '../escape' }),
    ).toThrow();
    await expect(
      persistProjectBacklog(directory, { ...backlog, project_id: 'other' }),
    ).rejects.toMatchObject({ code: 'backlog_project_mismatch' });
  });
});

async function projectDirectory(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'a11y-dashboard-'));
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
  await persistProjectBacklog(
    directory,
    createProjectBacklog('store', '2026-08-25T10:00:00.000Z'),
  );
  return directory;
}

function data(): ProjectDashboardData {
  return {
    project: {
      id: 'store',
      name: 'Store <img src=x onerror=alert(1)>',
      origin: 'https://shop.example',
      updatedAt: '2026-08-25T12:00:00.000Z',
      priorityPolicyVersion: '0.1',
    },
    issues: [
      {
        id: 'STORE-A11Y-0001',
        status: 'regressed',
        priority: 'high',
        component: 'button-name',
        route: '/product/:id',
        firstSeen: '2026-08-24T10:00:00.000Z',
        lastSeen: '2026-08-25T12:00:00.000Z',
        observations: 2,
        runIds: ['run_one', 'run_two'],
        engineeringEffort: 3,
        severity: 'high',
        baseScore: 80,
        dataCoverage: 0.85,
        impactRank: 1,
        deliveryRank: 1,
        deliveryScore: 26.67,
        quickWin: true,
        priorityPolicyVersion: '0.1',
      },
    ],
    runs: [
      {
        id: 'run_one',
        status: 'completed',
        finishedAt: '2026-08-24T10:00:00.000Z',
        findings: 1,
        issueIds: ['STORE-A11Y-0001'],
      },
      {
        id: 'run_two',
        status: 'completed',
        finishedAt: '2026-08-25T12:00:00.000Z',
        findings: 1,
        issueIds: ['STORE-A11Y-0001'],
      },
    ],
    history: [
      {
        type: 'workflow_transition',
        issueId: 'STORE-A11Y-0001',
        runId: 'run_two',
        occurredAt: '2026-08-25T12:00:00.000Z',
        actor: 'system:finding-reconciler',
        reason: 'Finding reconciled as regression',
        transition: 'resolved → regressed',
      },
    ],
  };
}
