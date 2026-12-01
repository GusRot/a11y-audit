import { randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { copyFile, cp, readdir, readFile, stat } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';

import {
  appendProjectHistoryEvent,
  applyComparableAbsence,
  createFindingFingerprint,
  createEngineeringEffortChangedHistoryEvent,
  createIssueObservedHistoryEvent,
  createProjectBacklog,
  createProjectContract,
  createWorkflowTransitionHistoryEvent,
  finalizeProjectRunSnapshot,
  persistProjectBacklog,
  persistProjectContract,
  readProjectBacklog,
  readProjectContract,
  reconcileProjectFindings,
  reserveProjectRunDirectory,
  type ProjectContract,
  type ProjectRunSnapshot,
  type CoverageRequirement,
  type EngineeringEffort,
  type RunCoverageProfile,
} from '../project/index.js';
import type { AIProviderConfiguration } from '../evaluation/index.js';
import type { FindingRecord } from '../findings/index.js';

export interface ProjectSummary {
  readonly id: string;
  readonly name: string;
  readonly authorizedOrigin: string;
  readonly runCount: number;
}

export interface ProjectDetails extends ProjectSummary {
  readonly directory: string;
  readonly protocol: ProjectContract['protocol'];
  readonly createdAt: string;
}

export class ProjectCommandError extends Error {
  readonly code = 'project_command_invalid';

  constructor(message: string, options?: { readonly cause?: unknown }) {
    super(message, { cause: options?.cause });
    this.name = 'ProjectCommandError';
  }
}

export async function createCliProject(input: {
  readonly projectsDirectory: string;
  readonly id: string;
  readonly name: string;
  readonly targetUrl: string;
  readonly protocolPath: string;
  readonly protocolId: string;
  readonly protocolVersion: string;
  readonly headless: boolean;
  readonly browserTimeoutMs: number;
  readonly lighthouseEnabled: boolean;
  readonly ai?: AIProviderConfiguration;
}): Promise<{ readonly directory: string; readonly contractPath: string }> {
  const directory = projectPath(input.projectsDirectory, input.id);
  const project = createProjectContract({
    id: input.id,
    name: input.name,
    targetUrl: input.targetUrl,
    protocol: {
      id: input.protocolId,
      definition_version: input.protocolVersion,
      path: 'protocol.yaml',
    },
    configuration: {
      headless: input.headless,
      browser_timeout_ms: input.browserTimeoutMs,
      lighthouse_enabled: input.lighthouseEnabled,
      ai: input.ai ?? { version: '0.1', provider: 'none' },
    },
  });
  const contractPath = await persistProjectContract(directory, project);
  try {
    await copyFile(
      resolve(input.protocolPath),
      join(directory, 'protocol.yaml'),
      constants.COPYFILE_EXCL,
    );
  } catch (cause) {
    throw new ProjectCommandError(
      'Project was created but its protocol snapshot could not be persisted',
      { cause },
    );
  }
  await persistProjectBacklog(
    directory,
    createProjectBacklog(project.id, project.created_at),
  );
  return { directory, contractPath };
}

export async function listCliProjects(
  projectsDirectory: string,
): Promise<readonly ProjectSummary[]> {
  let entries;
  try {
    entries = await readdir(resolve(projectsDirectory), {
      withFileTypes: true,
    });
  } catch (cause) {
    if (isMissing(cause)) return [];
    throw new ProjectCommandError('Unable to list projects', { cause });
  }
  const projects: ProjectSummary[] = [];
  for (const entry of entries.filter((candidate) => candidate.isDirectory())) {
    const directory = join(resolve(projectsDirectory), entry.name);
    try {
      const project = await readProjectContract(directory);
      projects.push({
        id: project.id,
        name: project.name,
        authorizedOrigin: project.target.authorized_origin,
        runCount: await countRuns(directory),
      });
    } catch {
      // Directories without a valid project contract are not projects.
    }
  }
  return projects.sort((left, right) => left.id.localeCompare(right.id));
}

export async function showCliProject(
  projectsDirectory: string,
  projectId: string,
): Promise<ProjectDetails> {
  const directory = projectPath(projectsDirectory, projectId);
  const project = await readProjectContract(directory);
  return {
    id: project.id,
    name: project.name,
    authorizedOrigin: project.target.authorized_origin,
    runCount: await countRuns(directory),
    directory,
    protocol: project.protocol,
    createdAt: project.created_at,
  };
}

export async function reserveCliProjectRun(
  projectsDirectory: string,
  projectId: string,
): Promise<{
  readonly project: ProjectContract;
  readonly directory: string;
  readonly runId: string;
}> {
  const projectDirectory = projectPath(projectsDirectory, projectId);
  const project = await readProjectContract(projectDirectory);
  const runId = `run_${randomUUID()}`;
  const directory = await reserveProjectRunDirectory(projectDirectory, runId);
  return { project, directory, runId };
}

export async function importLegacyProjectRun(input: {
  readonly projectsDirectory: string;
  readonly projectId: string;
  readonly sourceDirectory: string;
  readonly finalizedAt?: string;
}): Promise<ProjectRunSnapshot> {
  const source = resolve(input.sourceDirectory);
  const manifest = parseLegacyManifest(
    JSON.parse(await readFile(join(source, 'run.json'), 'utf8')),
  );
  await stat(join(source, 'report.json')).catch((cause) => {
    throw new ProjectCommandError('Legacy run requires report.json', { cause });
  });
  const projectDirectory = projectPath(
    input.projectsDirectory,
    input.projectId,
  );
  const destination = await reserveProjectRunDirectory(
    projectDirectory,
    manifest.run_id,
  );
  for (const entry of await readdir(source)) {
    await cp(join(source, entry), join(destination, entry), {
      recursive: true,
      errorOnExist: true,
      force: false,
    });
  }
  return finalizeProjectRunSnapshot({
    projectDirectory,
    runId: manifest.run_id,
    ...(input.finalizedAt === undefined
      ? {}
      : { finalizedAt: input.finalizedAt }),
  });
}

export async function reconcileCliProjectRun(input: {
  readonly projectDirectory: string;
  readonly runId: string;
  readonly observedAt: string;
  readonly findings: readonly FindingRecord[];
}): Promise<{ readonly issueCount: number; readonly decisionCount: number }> {
  const project = await readProjectContract(input.projectDirectory);
  const backlog = await readProjectBacklog(input.projectDirectory);
  const previousStatuses = new Map(
    backlog.issues.map((issue) => [issue.issue_id, issue.workflow_status]),
  );
  const reconciled = reconcileProjectFindings({
    project,
    issues: backlog.issues,
    runId: input.runId,
    observedAt: input.observedAt,
    findings: input.findings,
  });
  await persistProjectBacklog(input.projectDirectory, {
    schema_version: '0.1',
    project_id: project.id,
    updated_at: input.observedAt,
    issues: reconciled.issues,
  });

  const findingsById = new Map(
    input.findings.map((finding) => [finding.id, finding]),
  );
  const issuesById = new Map(
    reconciled.issues.map((issue) => [issue.issue_id, issue]),
  );
  for (const decision of reconciled.decisions) {
    if (decision.issueId === undefined) continue;
    const finding = findingsById.get(decision.findingId);
    const issue = issuesById.get(decision.issueId);
    if (finding === undefined || issue === undefined) continue;
    await appendProjectHistoryEvent({
      projectDirectory: input.projectDirectory,
      event: createIssueObservedHistoryEvent({
        projectId: project.id,
        issueId: issue.issue_id,
        runId: input.runId,
        findingId: finding.id,
        fingerprint: createFindingFingerprint(finding),
        reason: `Reconciled as ${decision.classification} (${decision.matchKind})`,
        occurredAt: input.observedAt,
      }),
    });
    const previous = previousStatuses.get(issue.issue_id);
    if (previous !== undefined && previous !== issue.workflow_status) {
      await appendProjectHistoryEvent({
        projectDirectory: input.projectDirectory,
        event: createWorkflowTransitionHistoryEvent({
          projectId: project.id,
          issueId: issue.issue_id,
          runId: input.runId,
          from: previous,
          to: issue.workflow_status,
          actor: { type: 'system', id: 'finding-reconciler' },
          reason: `Finding reconciled as ${decision.classification}`,
          occurredAt: input.observedAt,
        }),
      });
    }
  }
  return {
    issueCount: reconciled.issues.length,
    decisionCount: reconciled.decisions.length,
  };
}

export async function resolveCliProjectAbsence(input: {
  readonly projectDirectory: string;
  readonly issueId: string;
  readonly runId: string;
  readonly occurredAt: string;
  readonly referenceCoverage: RunCoverageProfile;
  readonly candidateCoverage: RunCoverageProfile;
  readonly requirement: CoverageRequirement;
}): Promise<ReturnType<typeof applyComparableAbsence>> {
  if (input.runId !== input.candidateCoverage.runId) {
    throw new ProjectCommandError(
      'Absence run ID must match the candidate coverage profile',
    );
  }
  const project = await readProjectContract(input.projectDirectory);
  const backlog = await readProjectBacklog(input.projectDirectory);
  const index = backlog.issues.findIndex(
    (issue) => issue.issue_id === input.issueId,
  );
  if (index < 0) {
    throw new ProjectCommandError(`Issue ${input.issueId} was not found`);
  }
  const previous = backlog.issues[index]!;
  const resolution = applyComparableAbsence({
    project,
    issue: previous,
    referenceCoverage: input.referenceCoverage,
    candidateCoverage: input.candidateCoverage,
    requirement: input.requirement,
  });
  if (resolution.issue === previous || !resolution.absenceCounted) {
    return resolution;
  }
  const issues = [...backlog.issues];
  issues[index] = resolution.issue;
  await persistProjectBacklog(input.projectDirectory, {
    ...backlog,
    updated_at: input.occurredAt,
    issues,
  });
  if (previous.workflow_status !== resolution.issue.workflow_status) {
    await appendProjectHistoryEvent({
      projectDirectory: input.projectDirectory,
      event: createWorkflowTransitionHistoryEvent({
        projectId: project.id,
        issueId: previous.issue_id,
        runId: input.runId,
        from: previous.workflow_status,
        to: resolution.issue.workflow_status,
        actor: { type: 'system', id: 'resolution-policy' },
        reason:
          resolution.outcome === 'resolved'
            ? `${resolution.comparableAbsenceCount} comparable absences confirmed resolution`
            : 'Barrier was not observed in a comparable run',
        occurredAt: input.occurredAt,
      }),
    });
  }
  return resolution;
}

export async function updateCliProjectEngineeringEffort(input: {
  readonly projectDirectory: string;
  readonly issueId: string;
  readonly effort: EngineeringEffort;
  readonly actorId: string;
  readonly reason?: string;
  readonly occurredAt?: string;
}): Promise<{ readonly changed: boolean; readonly effort: EngineeringEffort }> {
  if (![1, 2, 3, 5, 8, 13, 21].includes(input.effort)) {
    throw new ProjectCommandError(
      'Engineering effort must be one of 1, 2, 3, 5, 8, 13, or 21',
    );
  }
  const actorId = input.actorId.trim();
  if (actorId.length === 0) {
    throw new ProjectCommandError('Engineering effort requires an actor');
  }
  const [project, backlog] = await Promise.all([
    readProjectContract(input.projectDirectory),
    readProjectBacklog(input.projectDirectory),
  ]);
  const index = backlog.issues.findIndex(
    (issue) => issue.issue_id === input.issueId,
  );
  if (index < 0) {
    throw new ProjectCommandError(`Issue ${input.issueId} was not found`);
  }
  const previous = backlog.issues[index]!;
  if (previous.engineering_effort === input.effort) {
    return { changed: false, effort: input.effort };
  }
  const issues = [...backlog.issues];
  issues[index] = { ...previous, engineering_effort: input.effort };
  const occurredAt = input.occurredAt ?? new Date().toISOString();
  await persistProjectBacklog(input.projectDirectory, {
    ...backlog,
    updated_at: occurredAt,
    issues,
  });
  await appendProjectHistoryEvent({
    projectDirectory: input.projectDirectory,
    event: createEngineeringEffortChangedHistoryEvent({
      projectId: project.id,
      issueId: previous.issue_id,
      runId: previous.last_seen_run_id,
      ...(previous.engineering_effort === undefined
        ? {}
        : { from: previous.engineering_effort }),
      to: input.effort,
      actor: { type: 'user', id: actorId },
      reason: input.reason?.trim() || 'Engineering effort estimated by user',
      occurredAt,
    }),
  });
  return { changed: true, effort: input.effort };
}

export function resolveProjectProtocolPath(
  projectDirectory: string,
  project: ProjectContract,
): string {
  return resolve(projectDirectory, project.protocol.path);
}

function projectPath(projectsDirectory: string, projectId: string): string {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(projectId)) {
    throw new ProjectCommandError('Project ID must be a safe lowercase slug');
  }
  const root = resolve(projectsDirectory);
  const target = resolve(root, projectId);
  if (basename(target) !== projectId) {
    throw new ProjectCommandError(
      'Project path escapes the projects directory',
    );
  }
  return target;
}

async function countRuns(projectDirectory: string): Promise<number> {
  try {
    return (
      await readdir(join(projectDirectory, 'runs'), { withFileTypes: true })
    ).filter((entry) => entry.isDirectory()).length;
  } catch (cause) {
    if (isMissing(cause)) return 0;
    throw cause;
  }
}

function parseLegacyManifest(value: unknown): { readonly run_id: string } {
  if (
    typeof value !== 'object' ||
    value === null ||
    !('run_id' in value) ||
    typeof value.run_id !== 'string' ||
    !/^run_[A-Za-z0-9][A-Za-z0-9_-]{0,119}$/.test(value.run_id)
  ) {
    throw new ProjectCommandError('Legacy run has an invalid run_id');
  }
  return { run_id: value.run_id };
}

function isMissing(value: unknown): boolean {
  return (
    typeof value === 'object' &&
    value !== null &&
    'code' in value &&
    value.code === 'ENOENT'
  );
}
