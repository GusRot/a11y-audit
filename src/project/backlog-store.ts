import { randomUUID } from 'node:crypto';
import { readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { Ajv2020 } from 'ajv/dist/2020.js';

import { parseProjectIssue, type ProjectIssue } from './issue.js';
import { readProjectContract } from './project-contract.js';
import backlogSchema from './backlog.schema.json' with { type: 'json' };
import issueSchema from './issue.schema.json' with { type: 'json' };

export const PROJECT_BACKLOG_SCHEMA_VERSION = '0.1' as const;

export interface ProjectBacklog {
  readonly schema_version: typeof PROJECT_BACKLOG_SCHEMA_VERSION;
  readonly project_id: string;
  readonly updated_at: string;
  readonly issues: readonly ProjectIssue[];
}

export class ProjectBacklogError extends Error {
  readonly code:
    | 'backlog_invalid'
    | 'backlog_project_mismatch'
    | 'backlog_persistence_failed';

  constructor(
    code: ProjectBacklogError['code'],
    message: string,
    options?: { readonly cause?: unknown },
  ) {
    super(message, { cause: options?.cause });
    this.name = 'ProjectBacklogError';
    this.code = code;
  }
}

const ajv = new Ajv2020({ allErrors: true, strict: true });
ajv.addFormat('date-time', {
  type: 'string',
  validate: (value: string) =>
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/.test(value) &&
    !Number.isNaN(Date.parse(value)),
});
ajv.addSchema(issueSchema);
const validateBacklog = ajv.compile<ProjectBacklog>(backlogSchema);

export function createProjectBacklog(
  projectId: string,
  updatedAt = new Date().toISOString(),
): ProjectBacklog {
  return parseProjectBacklog({
    schema_version: PROJECT_BACKLOG_SCHEMA_VERSION,
    project_id: projectId,
    updated_at: updatedAt,
    issues: [],
  });
}

export function parseProjectBacklog(value: unknown): ProjectBacklog {
  if (!validateBacklog(value)) {
    throw new ProjectBacklogError(
      'backlog_invalid',
      `Project backlog does not match schema 0.1: ${ajv.errorsText(validateBacklog.errors)}`,
    );
  }
  const issueIds = new Set<string>();
  const issues = value.issues.map(parseProjectIssue);
  for (const issue of issues) {
    if (issue.project_id !== value.project_id || issueIds.has(issue.issue_id)) {
      throw new ProjectBacklogError(
        'backlog_invalid',
        'Backlog contains a foreign or duplicate issue',
      );
    }
    issueIds.add(issue.issue_id);
  }
  return structuredClone({ ...value, issues });
}

export async function readProjectBacklog(
  projectDirectory: string,
): Promise<ProjectBacklog> {
  const project = await readProjectContract(projectDirectory);
  let value: unknown;
  try {
    value = JSON.parse(
      await readFile(join(projectDirectory, 'backlog.json'), 'utf8'),
    );
  } catch (cause) {
    throw new ProjectBacklogError(
      'backlog_invalid',
      'Unable to read a valid project backlog',
      { cause },
    );
  }
  const backlog = parseProjectBacklog(value);
  if (backlog.project_id !== project.id) {
    throw new ProjectBacklogError(
      'backlog_project_mismatch',
      'Backlog does not belong to this project',
    );
  }
  return backlog;
}

export async function persistProjectBacklog(
  projectDirectory: string,
  backlog: ProjectBacklog,
): Promise<string> {
  const project = await readProjectContract(projectDirectory);
  const parsed = parseProjectBacklog(backlog);
  if (parsed.project_id !== project.id) {
    throw new ProjectBacklogError(
      'backlog_project_mismatch',
      'Backlog does not belong to this project',
    );
  }
  const target = join(projectDirectory, 'backlog.json');
  const temporary = join(projectDirectory, `.backlog.${randomUUID()}.tmp`);
  try {
    await writeFile(temporary, `${JSON.stringify(parsed, null, 2)}\n`, {
      encoding: 'utf8',
      flag: 'wx',
      mode: 0o600,
    });
    await rename(temporary, target);
    return target;
  } catch (cause) {
    await unlink(temporary).catch(() => undefined);
    throw new ProjectBacklogError(
      'backlog_persistence_failed',
      'Unable to persist project backlog',
      { cause },
    );
  }
}
