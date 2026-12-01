import { randomUUID } from 'node:crypto';
import { lstat, open, readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { Ajv2020 } from 'ajv/dist/2020.js';

import type { FindingFingerprint } from './fingerprint.js';
import type { IssueWorkflowStatus } from './issue.js';
import { readProjectContract } from './project-contract.js';
import schema from './history.schema.json' with { type: 'json' };

export const PROJECT_HISTORY_SCHEMA_VERSION = '0.1' as const;

export interface ProjectHistoryActor {
  readonly type: 'system' | 'user';
  readonly id: string;
}

interface ProjectHistoryEventBase {
  readonly schema_version: typeof PROJECT_HISTORY_SCHEMA_VERSION;
  readonly event_id: string;
  readonly project_id: string;
  readonly issue_id: string;
  readonly run_id: string;
  readonly occurred_at: string;
  readonly actor: ProjectHistoryActor;
  readonly reason: string;
}

export interface IssueObservedHistoryEvent extends ProjectHistoryEventBase {
  readonly type: 'issue_observed';
  readonly finding_id: string;
  readonly fingerprint_version: string;
  readonly fingerprint_value: string;
}

export interface WorkflowTransitionHistoryEvent extends ProjectHistoryEventBase {
  readonly type: 'workflow_transition';
  readonly from: IssueWorkflowStatus;
  readonly to: IssueWorkflowStatus;
}

export interface EngineeringEffortChangedHistoryEvent extends ProjectHistoryEventBase {
  readonly type: 'engineering_effort_changed';
  readonly from: 1 | 2 | 3 | 5 | 8 | 13 | 21 | null;
  readonly to: 1 | 2 | 3 | 5 | 8 | 13 | 21;
}

export type ProjectHistoryEvent =
  | IssueObservedHistoryEvent
  | WorkflowTransitionHistoryEvent
  | EngineeringEffortChangedHistoryEvent;

export class ProjectHistoryError extends Error {
  readonly code:
    | 'history_invalid'
    | 'history_project_mismatch'
    | 'history_duplicate_event'
    | 'history_persistence_failed';

  constructor(
    code: ProjectHistoryError['code'],
    message: string,
    options?: { readonly cause?: unknown },
  ) {
    super(message, { cause: options?.cause });
    this.name = 'ProjectHistoryError';
    this.code = code;
  }
}

const ajv = new Ajv2020({ allErrors: true, strict: true });
ajv.addFormat('uuid', {
  type: 'string',
  validate: (value: string) =>
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      value,
    ),
});
ajv.addFormat('date-time', {
  type: 'string',
  validate: (value: string) =>
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/.test(value) &&
    !Number.isNaN(Date.parse(value)),
});
const validateHistoryEvent = ajv.compile<ProjectHistoryEvent>(schema);

export function createIssueObservedHistoryEvent(input: {
  readonly projectId: string;
  readonly issueId: string;
  readonly runId: string;
  readonly findingId: string;
  readonly fingerprint: FindingFingerprint;
  readonly actor?: ProjectHistoryActor;
  readonly reason: string;
  readonly occurredAt?: string;
  readonly eventId?: string;
}): IssueObservedHistoryEvent {
  return parseProjectHistoryEvent({
    ...baseEvent(input),
    type: 'issue_observed',
    finding_id: input.findingId,
    fingerprint_version: input.fingerprint.version,
    fingerprint_value: input.fingerprint.value,
  }) as IssueObservedHistoryEvent;
}

export function createWorkflowTransitionHistoryEvent(input: {
  readonly projectId: string;
  readonly issueId: string;
  readonly runId: string;
  readonly from: IssueWorkflowStatus;
  readonly to: IssueWorkflowStatus;
  readonly actor: ProjectHistoryActor;
  readonly reason: string;
  readonly occurredAt?: string;
  readonly eventId?: string;
}): WorkflowTransitionHistoryEvent {
  if (input.from === input.to) {
    throw new ProjectHistoryError(
      'history_invalid',
      'A workflow transition must change the issue status',
    );
  }
  return parseProjectHistoryEvent({
    ...baseEvent(input),
    type: 'workflow_transition',
    from: input.from,
    to: input.to,
  }) as WorkflowTransitionHistoryEvent;
}

export function createEngineeringEffortChangedHistoryEvent(input: {
  readonly projectId: string;
  readonly issueId: string;
  readonly runId: string;
  readonly from?: 1 | 2 | 3 | 5 | 8 | 13 | 21;
  readonly to: 1 | 2 | 3 | 5 | 8 | 13 | 21;
  readonly actor: ProjectHistoryActor;
  readonly reason: string;
  readonly occurredAt?: string;
  readonly eventId?: string;
}): EngineeringEffortChangedHistoryEvent {
  if (input.from === input.to) {
    throw new ProjectHistoryError(
      'history_invalid',
      'Engineering effort must change before an event is recorded',
    );
  }
  return parseProjectHistoryEvent({
    ...baseEvent(input),
    type: 'engineering_effort_changed',
    from: input.from ?? null,
    to: input.to,
  }) as EngineeringEffortChangedHistoryEvent;
}

export function parseProjectHistoryEvent(value: unknown): ProjectHistoryEvent {
  if (!validateHistoryEvent(value)) {
    throw new ProjectHistoryError(
      'history_invalid',
      `Invalid project history event: ${ajv.errorsText(validateHistoryEvent.errors)}`,
    );
  }
  return structuredClone(value);
}

export async function readProjectHistory(
  projectDirectory: string,
): Promise<readonly ProjectHistoryEvent[]> {
  const project = await readProjectContract(projectDirectory);
  const target = join(projectDirectory, 'history.jsonl');
  let content: string;
  try {
    content = await readFile(target, 'utf8');
  } catch (cause) {
    if (isMissing(cause)) return [];
    throw new ProjectHistoryError(
      'history_invalid',
      'Unable to read project history',
      { cause },
    );
  }
  const events = content
    .split('\n')
    .filter((line) => line.length > 0)
    .map((line, index) => {
      try {
        return parseProjectHistoryEvent(JSON.parse(line));
      } catch (cause) {
        throw new ProjectHistoryError(
          'history_invalid',
          `Invalid project history event on line ${index + 1}`,
          { cause },
        );
      }
    });
  const eventIds = new Set<string>();
  for (const event of events) {
    if (event.project_id !== project.id) {
      throw new ProjectHistoryError(
        'history_project_mismatch',
        'History event does not belong to this project',
      );
    }
    if (eventIds.has(event.event_id)) {
      throw new ProjectHistoryError(
        'history_duplicate_event',
        `History contains duplicate event ${event.event_id}`,
      );
    }
    eventIds.add(event.event_id);
  }
  return events;
}

export async function appendProjectHistoryEvent(input: {
  readonly projectDirectory: string;
  readonly event: ProjectHistoryEvent;
}): Promise<void> {
  const event = parseProjectHistoryEvent(input.event);
  const project = await readProjectContract(input.projectDirectory);
  if (event.project_id !== project.id) {
    throw new ProjectHistoryError(
      'history_project_mismatch',
      'History event does not belong to this project',
    );
  }
  const existing = await readProjectHistory(input.projectDirectory);
  if (existing.some((candidate) => candidate.event_id === event.event_id)) {
    throw new ProjectHistoryError(
      'history_duplicate_event',
      `History event ${event.event_id} is already recorded`,
    );
  }

  const target = join(input.projectDirectory, 'history.jsonl');
  await rejectSymbolicLink(target);
  let handle;
  try {
    handle = await open(target, 'a', 0o600);
    await handle.appendFile(`${JSON.stringify(event)}\n`, 'utf8');
    await handle.sync();
  } catch (cause) {
    throw new ProjectHistoryError(
      'history_persistence_failed',
      'Unable to append project history event',
      { cause },
    );
  } finally {
    await handle?.close();
  }
}

function baseEvent(input: {
  readonly projectId: string;
  readonly issueId: string;
  readonly runId: string;
  readonly actor?: ProjectHistoryActor;
  readonly reason: string;
  readonly occurredAt?: string;
  readonly eventId?: string;
}): ProjectHistoryEventBase {
  return {
    schema_version: PROJECT_HISTORY_SCHEMA_VERSION,
    event_id: input.eventId ?? randomUUID(),
    project_id: input.projectId,
    issue_id: input.issueId,
    run_id: input.runId,
    occurred_at: input.occurredAt ?? new Date().toISOString(),
    actor: input.actor ?? { type: 'system', id: 'a11y-audit' },
    reason: input.reason.trim(),
  };
}

async function rejectSymbolicLink(path: string): Promise<void> {
  try {
    if ((await lstat(path)).isSymbolicLink()) {
      throw new ProjectHistoryError(
        'history_persistence_failed',
        'Project history cannot be a symbolic link',
      );
    }
  } catch (cause) {
    if (isMissing(cause)) return;
    if (cause instanceof ProjectHistoryError) throw cause;
    throw new ProjectHistoryError(
      'history_persistence_failed',
      'Unable to inspect project history',
      { cause },
    );
  }
}

function isMissing(value: unknown): boolean {
  return (
    typeof value === 'object' &&
    value !== null &&
    'code' in value &&
    value.code === 'ENOENT'
  );
}
