import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  stat,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { createProgram } from '../../src/cli/program.js';
import {
  createCliProject,
  importLegacyProjectRun,
  listCliProjects,
  reserveCliProjectRun,
  showCliProject,
} from '../../src/cli/project-command.js';

describe('project CLI operations', () => {
  it('creates, lists and shows a project with a local protocol snapshot', async () => {
    const root = await mkdtemp(join(tmpdir(), 'a11y-project-cli-'));
    const sourceProtocol = join(root, 'source.yaml');
    await writeFile(sourceProtocol, protocolYaml('store-protocol'));

    const created = await createCliProject({
      projectsDirectory: join(root, 'projects'),
      id: 'store',
      name: 'Store audit',
      targetUrl: 'https://shop.example/catalog?campaign=one',
      protocolPath: sourceProtocol,
      protocolId: 'store-protocol',
      protocolVersion: '0.1',
      headless: true,
      browserTimeoutMs: 30_000,
      lighthouseEnabled: false,
    });
    await writeFile(sourceProtocol, 'changed: true\n');

    expect(
      await readFile(join(created.directory, 'protocol.yaml'), 'utf8'),
    ).toContain('store-protocol');
    expect(await listCliProjects(join(root, 'projects'))).toEqual([
      {
        id: 'store',
        name: 'Store audit',
        authorizedOrigin: 'https://shop.example',
        runCount: 0,
      },
    ]);
    expect(await showCliProject(join(root, 'projects'), 'store')).toMatchObject(
      {
        id: 'store',
        protocol: { path: 'protocol.yaml' },
        runCount: 0,
      },
    );
  });

  it('reserves a unique canonical directory before a project run', async () => {
    const fixture = await createFixture();
    const first = await reserveCliProjectRun(fixture.projects, 'store');
    const second = await reserveCliProjectRun(fixture.projects, 'store');

    expect(first.runId).toMatch(/^run_[0-9a-f-]{36}$/);
    expect(second.runId).not.toBe(first.runId);
    await expect(stat(first.directory)).resolves.toMatchObject({});
    expect((await showCliProject(fixture.projects, 'store')).runCount).toBe(2);
  });

  it('imports and seals a legacy run while preserving its source', async () => {
    const fixture = await createFixture();
    const source = join(fixture.root, 'legacy-run');
    await mkdir(join(source, 'evidence'), { recursive: true });
    await writeFile(
      join(source, 'run.json'),
      `${JSON.stringify({ run_id: 'run_legacy', status: 'completed' })}\n`,
    );
    await writeFile(join(source, 'report.json'), '{"legacy":true}\n');
    await writeFile(join(source, 'evidence', 'one.json'), '{"id":"one"}\n');
    const sourceManifest = await readFile(join(source, 'run.json'), 'utf8');

    const snapshot = await importLegacyProjectRun({
      projectsDirectory: fixture.projects,
      projectId: 'store',
      sourceDirectory: source,
      finalizedAt: '2026-08-25T12:00:00.000Z',
    });

    expect(snapshot).toMatchObject({
      project_id: 'store',
      run_id: 'run_legacy',
      status: 'completed',
    });
    expect(snapshot.files.map((file) => file.path)).toEqual([
      'evidence/one.json',
      'report.json',
      'run.json',
    ]);
    expect(await readFile(join(source, 'run.json'), 'utf8')).toBe(
      sourceManifest,
    );
    await expect(
      importLegacyProjectRun({
        projectsDirectory: fixture.projects,
        projectId: 'store',
        sourceDirectory: source,
      }),
    ).rejects.toMatchObject({ code: 'run_already_exists' });
  });

  it('rejects unsafe project IDs', async () => {
    await expect(showCliProject('/tmp/projects', '../escape')).rejects.toThrow(
      /safe lowercase slug/,
    );
  });

  it('executes project run inside its reserved and finalized directory', async () => {
    const root = await mkdtemp(join(tmpdir(), 'a11y-project-run-'));
    const projects = join(root, 'projects');
    const protocolPath = join(
      import.meta.dirname,
      '../../protocols/ecommerce-desktop.yaml',
    );
    await createCliProject({
      projectsDirectory: projects,
      id: 'store',
      name: 'Store audit',
      targetUrl: 'https://shop.example',
      protocolPath,
      protocolId: 'ecommerce-priority-a11y',
      protocolVersion: '0.1',
      headless: true,
      browserTimeoutMs: 30_000,
      lighthouseEnabled: false,
    });
    const output: string[] = [];
    const program = createProgram({
      writeOutput: (message) => output.push(message),
      executeRun: (configuration) =>
        Promise.resolve({
          id: configuration.runId!,
          status: 'completed',
          targetUrl: configuration.targetUrl,
          protocolId: configuration.protocol.metadata.id,
          startedAt: '2026-08-25T12:00:00.000Z',
          finishedAt: '2026-08-25T12:00:01.000Z',
          tests: [],
          evidence: [],
          findings: [],
        }),
      persistManifest: async (directory, manifest) => {
        const path = join(directory, 'run.json');
        await writeFile(path, `${JSON.stringify(manifest)}\n`);
        return path;
      },
      persistReports: async (directory) => {
        const json = join(directory, 'report.json');
        await writeFile(json, '{"report":true}\n');
        return {
          json,
          markdown: join(directory, 'report.md'),
          html: join(directory, 'report.html'),
          sarif: join(directory, 'report.sarif'),
          manualAtJson: join(directory, 'manual-at-verification.json'),
          manualAtMarkdown: join(directory, 'manual-at-verification.md'),
        };
      },
      collectInstruments: () =>
        Promise.resolve({
          runtime: { name: 'node', version: '22.0.0' },
          browser: {
            automation: { name: 'playwright', version: '1.0.0' },
            engine: { name: 'chromium', version: '140.0.0.0' },
          },
          axe: { status: 'available_not_used', version: '4.13.0' },
          lighthouse: { status: 'not_configured' },
          journeyAdapters: [],
          aiEvaluator: { status: 'not_configured' },
        }),
    });

    await program.parseAsync([
      'node',
      'a11y-audit',
      'project',
      'run',
      'store',
      '--projects',
      projects,
    ]);

    const runs = await readdir(join(projects, 'store', 'runs'));
    expect(runs).toHaveLength(1);
    const runId = runs[0]!;
    expect(runId).toMatch(/^run_/);
    const snapshot = JSON.parse(
      await readFile(
        join(projects, 'store', 'runs', runId, 'snapshot.json'),
        'utf8',
      ),
    );
    expect(snapshot).toMatchObject({ project_id: 'store', run_id: runId });
    expect(
      JSON.parse(
        await readFile(join(projects, 'store', 'backlog.json'), 'utf8'),
      ),
    ).toMatchObject({ project_id: 'store', issues: [] });
    expect(
      await readFile(join(projects, 'store', 'dashboard.html'), 'utf8'),
    ).toContain('Dashboard longitudinal');
    expect(
      await readFile(join(projects, 'store', 'backlog.html'), 'utf8'),
    ).toContain('Backlog de acessibilidade');
    expect(
      JSON.parse(
        await readFile(join(projects, 'store', 'backlog.sarif'), 'utf8'),
      ),
    ).toMatchObject({ version: '2.1.0' });
    expect(output.join('\n')).toContain(`Run: ${runId}`);
  });
});

async function createFixture() {
  const root = await mkdtemp(join(tmpdir(), 'a11y-project-cli-'));
  const projects = join(root, 'projects');
  const sourceProtocol = join(root, 'source.yaml');
  await writeFile(sourceProtocol, protocolYaml('store-protocol'));
  await createCliProject({
    projectsDirectory: projects,
    id: 'store',
    name: 'Store audit',
    targetUrl: 'https://shop.example',
    protocolPath: sourceProtocol,
    protocolId: 'store-protocol',
    protocolVersion: '0.1',
    headless: true,
    browserTimeoutMs: 30_000,
    lighthouseEnabled: false,
  });
  return { root, projects };
}

function protocolYaml(id: string): string {
  return `metadata:\n  id: ${id}\n  version: "0.1"\n`;
}
