import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import {
  createProjectContract,
  finalizeProjectRunSnapshot,
  persistProjectContract,
  reserveProjectRunDirectory,
  verifyProjectRunSnapshot,
} from '../../src/project/index.js';

const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(
    temporaryDirectories
      .splice(0)
      .map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

describe('project run snapshots', () => {
  it('reserves, finalizes, and verifies an immutable run inventory', async () => {
    const projectDirectory = await project();
    const runDirectory = await reserveProjectRunDirectory(
      projectDirectory,
      'run_first',
    );
    await writeRunFiles(runDirectory, 'run_first');

    const snapshot = await finalizeProjectRunSnapshot({
      projectDirectory,
      runId: 'run_first',
      finalizedAt: '2026-08-25T12:00:00.000Z',
    });

    expect(snapshot).toMatchObject({
      schema_version: '0.1',
      project_id: 'demo-store',
      run_id: 'run_first',
      status: 'completed',
    });
    expect(snapshot.files.map((file) => file.path)).toEqual([
      'evidence/evidence_one.json',
      'report.json',
      'run.json',
    ]);
    expect(snapshot.files.every((file) => file.sha256.length === 64)).toBe(
      true,
    );
    await expect(
      verifyProjectRunSnapshot({ projectDirectory, runId: 'run_first' }),
    ).resolves.toEqual(snapshot);
  });

  it('never reuses a run ID or replaces a finalized descriptor', async () => {
    const projectDirectory = await project();
    const runDirectory = await reserveProjectRunDirectory(
      projectDirectory,
      'run_once',
    );
    await expect(
      reserveProjectRunDirectory(projectDirectory, 'run_once'),
    ).rejects.toMatchObject({ code: 'run_already_exists' });
    await writeRunFiles(runDirectory, 'run_once');
    await finalizeProjectRunSnapshot({ projectDirectory, runId: 'run_once' });
    await expect(
      finalizeProjectRunSnapshot({ projectDirectory, runId: 'run_once' }),
    ).rejects.toMatchObject({ code: 'run_already_exists' });
  });

  it('detects modification or addition after finalization', async () => {
    const projectDirectory = await project();
    const runDirectory = await reserveProjectRunDirectory(
      projectDirectory,
      'run_tampered',
    );
    await writeRunFiles(runDirectory, 'run_tampered');
    await finalizeProjectRunSnapshot({
      projectDirectory,
      runId: 'run_tampered',
    });

    await writeFile(join(runDirectory, 'report.json'), '{"changed":true}\n');
    await expect(
      verifyProjectRunSnapshot({
        projectDirectory,
        runId: 'run_tampered',
      }),
    ).rejects.toMatchObject({ code: 'run_snapshot_invalid' });
  });

  it('rejects traversal and finalization without required reports', async () => {
    const projectDirectory = await project();
    await expect(
      reserveProjectRunDirectory(projectDirectory, '../escape'),
    ).rejects.toMatchObject({ code: 'run_id_invalid' });
    await reserveProjectRunDirectory(projectDirectory, 'run_incomplete');
    await expect(
      finalizeProjectRunSnapshot({
        projectDirectory,
        runId: 'run_incomplete',
      }),
    ).rejects.toBeDefined();
  });
});

async function project(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'a11y-project-runs-'));
  temporaryDirectories.push(root);
  const directory = join(root, 'demo-store');
  await persistProjectContract(
    directory,
    createProjectContract({
      id: 'demo-store',
      name: 'Demo Store',
      targetUrl: 'https://app.demo-store.test',
      protocol: {
        id: 'full-flow',
        definition_version: '0.1',
        path: 'protocols/ecommerce-full-flow.yaml',
      },
    }),
  );
  return directory;
}

async function writeRunFiles(
  runDirectory: string,
  runId: string,
): Promise<void> {
  await mkdir(join(runDirectory, 'evidence'));
  await writeFile(
    join(runDirectory, 'run.json'),
    `${JSON.stringify({ run_id: runId, status: 'completed' })}\n`,
  );
  await writeFile(join(runDirectory, 'report.json'), '{"report":true}\n');
  await writeFile(
    join(runDirectory, 'evidence/evidence_one.json'),
    '{"evidence":true}\n',
  );
}
