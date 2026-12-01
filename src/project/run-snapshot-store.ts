import { createHash, randomUUID } from 'node:crypto';
import {
  link,
  mkdir,
  readFile,
  readdir,
  stat,
  unlink,
  writeFile,
} from 'node:fs/promises';
import { join, relative, resolve, sep } from 'node:path';

import { readProjectContract } from './project-contract.js';

export const PROJECT_RUN_SNAPSHOT_VERSION = '0.1' as const;

export interface ProjectRunSnapshot {
  readonly schema_version: typeof PROJECT_RUN_SNAPSHOT_VERSION;
  readonly project_id: string;
  readonly run_id: string;
  readonly status: 'completed' | 'completed_with_blocks' | 'failed';
  readonly finalized_at: string;
  readonly files: readonly {
    readonly path: string;
    readonly bytes: number;
    readonly sha256: string;
  }[];
}

export class ProjectRunStoreError extends Error {
  readonly code:
    | 'run_id_invalid'
    | 'run_already_exists'
    | 'run_snapshot_invalid'
    | 'run_snapshot_persistence_failed';

  constructor(
    code: ProjectRunStoreError['code'],
    message: string,
    options?: { readonly cause?: unknown },
  ) {
    super(message, { cause: options?.cause });
    this.name = 'ProjectRunStoreError';
    this.code = code;
  }
}

export async function reserveProjectRunDirectory(
  projectDirectory: string,
  runId: string,
): Promise<string> {
  validateRunId(runId);
  await readProjectContract(projectDirectory);
  const runsDirectory = join(projectDirectory, 'runs');
  const runDirectory = join(runsDirectory, runId);
  try {
    await mkdir(runsDirectory, { recursive: true, mode: 0o700 });
    await mkdir(runDirectory, { recursive: false, mode: 0o700 });
    return runDirectory;
  } catch (cause) {
    if (isAlreadyExists(cause)) {
      throw new ProjectRunStoreError(
        'run_already_exists',
        `Run ${runId} is already reserved and cannot be reused`,
        { cause },
      );
    }
    throw new ProjectRunStoreError(
      'run_snapshot_persistence_failed',
      'Unable to reserve project run directory',
      { cause },
    );
  }
}

export async function finalizeProjectRunSnapshot(input: {
  readonly projectDirectory: string;
  readonly runId: string;
  readonly finalizedAt?: string;
}): Promise<ProjectRunSnapshot> {
  validateRunId(input.runId);
  const project = await readProjectContract(input.projectDirectory);
  const runDirectory = containedRunDirectory(
    input.projectDirectory,
    input.runId,
  );
  const manifest = parseRunManifest(
    JSON.parse(await readFile(join(runDirectory, 'run.json'), 'utf8')),
    input.runId,
  );
  await stat(join(runDirectory, 'report.json')).catch((cause) => {
    throw new ProjectRunStoreError(
      'run_snapshot_invalid',
      'A finalized run requires report.json',
      { cause },
    );
  });
  const files = await inventory(runDirectory);
  const snapshot: ProjectRunSnapshot = {
    schema_version: PROJECT_RUN_SNAPSHOT_VERSION,
    project_id: project.id,
    run_id: input.runId,
    status: manifest.status,
    finalized_at: input.finalizedAt ?? new Date().toISOString(),
    files,
  };
  assertSnapshotShape(snapshot);
  await persistSnapshot(runDirectory, snapshot);
  return snapshot;
}

export async function verifyProjectRunSnapshot(input: {
  readonly projectDirectory: string;
  readonly runId: string;
}): Promise<ProjectRunSnapshot> {
  validateRunId(input.runId);
  const project = await readProjectContract(input.projectDirectory);
  const runDirectory = containedRunDirectory(
    input.projectDirectory,
    input.runId,
  );
  let snapshot: unknown;
  try {
    snapshot = JSON.parse(
      await readFile(join(runDirectory, 'snapshot.json'), 'utf8'),
    );
  } catch (cause) {
    throw new ProjectRunStoreError(
      'run_snapshot_invalid',
      'Run snapshot descriptor is missing or invalid',
      { cause },
    );
  }
  assertSnapshotShape(snapshot);
  if (snapshot.project_id !== project.id || snapshot.run_id !== input.runId) {
    throw new ProjectRunStoreError(
      'run_snapshot_invalid',
      'Run snapshot identity does not match its project directory',
    );
  }
  const current = await inventory(runDirectory);
  if (JSON.stringify(current) !== JSON.stringify(snapshot.files)) {
    throw new ProjectRunStoreError(
      'run_snapshot_invalid',
      'Run snapshot files changed after finalization',
    );
  }
  return snapshot;
}

async function inventory(
  runDirectory: string,
): Promise<ProjectRunSnapshot['files']> {
  const paths = await regularFiles(runDirectory, runDirectory);
  const records = await Promise.all(
    paths
      .filter((path) => path !== 'snapshot.json')
      .sort()
      .map(async (path) => {
        const bytes = await readFile(join(runDirectory, path));
        return {
          path,
          bytes: bytes.byteLength,
          sha256: createHash('sha256').update(bytes).digest('hex'),
        };
      }),
  );
  return records;
}

async function regularFiles(
  root: string,
  directory: string,
): Promise<string[]> {
  const paths: string[] = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const absolute = join(directory, entry.name);
    if (entry.isSymbolicLink()) {
      throw new ProjectRunStoreError(
        'run_snapshot_invalid',
        'Run snapshots cannot contain symbolic links',
      );
    }
    if (entry.isDirectory()) {
      paths.push(...(await regularFiles(root, absolute)));
    } else if (entry.isFile()) {
      paths.push(relative(root, absolute).split(sep).join('/'));
    }
  }
  return paths;
}

async function persistSnapshot(
  runDirectory: string,
  snapshot: ProjectRunSnapshot,
): Promise<void> {
  const target = join(runDirectory, 'snapshot.json');
  const temporary = join(runDirectory, `.snapshot.${randomUUID()}.tmp`);
  try {
    await writeFile(temporary, `${JSON.stringify(snapshot, null, 2)}\n`, {
      encoding: 'utf8',
      flag: 'wx',
      mode: 0o600,
    });
    await link(temporary, target);
    await unlink(temporary);
  } catch (cause) {
    await unlink(temporary).catch(() => undefined);
    throw new ProjectRunStoreError(
      isAlreadyExists(cause)
        ? 'run_already_exists'
        : 'run_snapshot_persistence_failed',
      isAlreadyExists(cause)
        ? 'Run snapshot is already finalized and cannot be replaced'
        : 'Unable to finalize run snapshot',
      { cause },
    );
  }
}

function parseRunManifest(
  value: unknown,
  runId: string,
): { readonly status: ProjectRunSnapshot['status'] } {
  if (
    typeof value !== 'object' ||
    value === null ||
    !('run_id' in value) ||
    value.run_id !== runId ||
    !('status' in value) ||
    !['completed', 'completed_with_blocks', 'failed'].includes(
      String(value.status),
    )
  ) {
    throw new ProjectRunStoreError(
      'run_snapshot_invalid',
      'run.json does not match the reserved run identity',
    );
  }
  return { status: value.status as ProjectRunSnapshot['status'] };
}

function assertSnapshotShape(
  value: unknown,
): asserts value is ProjectRunSnapshot {
  if (
    typeof value !== 'object' ||
    value === null ||
    !('schema_version' in value) ||
    value.schema_version !== PROJECT_RUN_SNAPSHOT_VERSION ||
    !('project_id' in value) ||
    typeof value.project_id !== 'string' ||
    !('run_id' in value) ||
    typeof value.run_id !== 'string' ||
    !('status' in value) ||
    !['completed', 'completed_with_blocks', 'failed'].includes(
      String(value.status),
    ) ||
    !('finalized_at' in value) ||
    typeof value.finalized_at !== 'string' ||
    Number.isNaN(Date.parse(value.finalized_at)) ||
    !('files' in value) ||
    !Array.isArray(value.files) ||
    !value.files.every(validFileRecord)
  ) {
    throw new ProjectRunStoreError(
      'run_snapshot_invalid',
      'Run snapshot descriptor is invalid',
    );
  }
}

function validFileRecord(value: unknown): boolean {
  return (
    typeof value === 'object' &&
    value !== null &&
    'path' in value &&
    typeof value.path === 'string' &&
    !value.path.startsWith('/') &&
    !value.path.includes('..') &&
    'bytes' in value &&
    Number.isSafeInteger(value.bytes) &&
    Number(value.bytes) >= 0 &&
    'sha256' in value &&
    typeof value.sha256 === 'string' &&
    /^[a-f0-9]{64}$/.test(value.sha256)
  );
}

function containedRunDirectory(
  projectDirectory: string,
  runId: string,
): string {
  const runs = resolve(projectDirectory, 'runs');
  const target = resolve(runs, runId);
  if (!target.startsWith(`${runs}${sep}`)) {
    throw new ProjectRunStoreError(
      'run_id_invalid',
      'Run path escapes project',
    );
  }
  return target;
}

function validateRunId(runId: string): void {
  if (!/^run_[A-Za-z0-9][A-Za-z0-9_-]{0,119}$/.test(runId)) {
    throw new ProjectRunStoreError(
      'run_id_invalid',
      'Run ID must use the canonical run_ prefix and safe characters',
    );
  }
}

function isAlreadyExists(value: unknown): boolean {
  return (
    typeof value === 'object' &&
    value !== null &&
    'code' in value &&
    value.code === 'EEXIST'
  );
}
