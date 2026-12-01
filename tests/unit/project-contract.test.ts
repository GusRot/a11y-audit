import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import {
  createProjectContract,
  parseProjectContract,
  persistProjectContract,
  ProjectContractError,
  readProjectContract,
} from '../../src/project/index.js';

const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(
    temporaryDirectories
      .splice(0)
      .map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

describe('project contract', () => {
  it('creates a canonical contract with conservative reconciliation defaults', () => {
    const project = projectContract();

    expect(project).toMatchObject({
      schema_version: '0.1',
      id: 'demo-store',
      target: { authorized_origin: 'https://app.demo-store.test' },
      configuration: {
        headless: true,
        browser_timeout_ms: 30000,
        lighthouse_enabled: false,
        authentication_mode: 'none',
        ai: { version: '0.1', provider: 'none' },
      },
      reconciliation_policy: {
        version: '0.1',
        fingerprint_version: '0.1',
        approximate_match_threshold: 0.85,
        ambiguous_match_threshold: 0.65,
        comparable_absences_required: 2,
        human_resolution_allowed: true,
      },
      priority_policy: {
        version: '0.1',
        score_algorithm_version: '0.1',
        ranking_algorithm_version: '0.1',
        quick_win: {
          minimum_base_score: 60,
          maximum_engineering_effort: 3,
        },
      },
    });
    expect(project.configuration.configured_journey_input_names).toEqual([
      'category',
      'product',
    ]);
    expect(project.priority_policy.weights.user_impact).toBe(30);
    expect(project.priority_policy.scales.user_impact.critical).toBe(1);
    expect(parseProjectContract(project)).toEqual(project);
  });

  it('rejects unsafe identity, protocol paths, and incoherent thresholds', () => {
    expect(() => projectContract({ id: '../demo-store' })).toThrowError(
      ProjectContractError,
    );
    expect(() =>
      projectContract({
        protocol: {
          id: 'full-flow',
          definition_version: '0.1',
          path: '../secret.yaml',
        },
      }),
    ).toThrowError(ProjectContractError);
    expect(() =>
      projectContract({
        reconciliationPolicy: {
          ambiguous_match_threshold: 0.9,
          approximate_match_threshold: 0.8,
        },
      }),
    ).toThrowError(/lower than approximate/i);
    expect(() =>
      projectContract({
        priorityPolicy: { weights: { user_impact: 0 } },
      }),
    ).toThrowError(ProjectContractError);
  });

  it('deep-merges explicit project priority policy overrides', () => {
    const project = projectContract({
      priorityPolicy: {
        weights: { user_impact: 45 },
        scales: { user_impact: { critical: 0.9 } },
        quick_win: { minimum_base_score: 70 },
      },
    });

    expect(project.priority_policy.weights).toMatchObject({
      user_impact: 45,
      journey_criticality: 20,
    });
    expect(project.priority_policy.scales.user_impact).toEqual({
      low: 0.25,
      medium: 0.5,
      high: 0.75,
      critical: 0.9,
    });
    expect(project.priority_policy.quick_win).toEqual({
      minimum_base_score: 70,
      maximum_engineering_effort: 3,
    });
  });

  it('persists project.json once and refuses to overwrite it', async () => {
    const root = await mkdtemp(join(tmpdir(), 'a11y-project-contract-'));
    temporaryDirectories.push(root);
    const directory = join(root, 'demo-store');
    const project = projectContract();

    const path = await persistProjectContract(directory, project);

    expect(path).toBe(join(directory, 'project.json'));
    expect(JSON.parse(await readFile(path, 'utf8'))).toEqual(project);
    expect(await readProjectContract(directory)).toEqual(project);
    await expect(
      persistProjectContract(directory, project),
    ).rejects.toMatchObject({ code: 'project_already_exists' });
  });
});

function projectContract(
  overrides: Partial<Parameters<typeof createProjectContract>[0]> = {},
) {
  return createProjectContract({
    id: 'demo-store',
    name: 'Demo Store',
    targetUrl: 'https://app.demo-store.test/catalog?preview=true',
    createdAt: '2026-08-25T00:00:00.000Z',
    protocol: {
      id: 'full-flow',
      definition_version: '0.1',
      path: 'protocols/ecommerce-full-flow.yaml',
    },
    configuration: {
      configured_journey_input_names: ['product', 'category', 'product'],
    },
    ...overrides,
  });
}
