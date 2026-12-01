import { Ajv2020 } from 'ajv/dist/2020.js';

import type {
  FinalPriority,
  FindingRecord,
  FindingStatus,
} from '../findings/index.js';
import {
  createFindingFingerprint,
  createFindingFingerprintAliases,
  type FindingFingerprint,
} from './fingerprint.js';
import schema from './issue.schema.json' with { type: 'json' };

export const PROJECT_ISSUE_SCHEMA_VERSION = '0.1' as const;
export const ISSUE_WORKFLOW_STATUSES = [
  'open',
  'needs_review',
  'not_observed',
  'resolved',
  'regressed',
  'accepted_risk',
  'false_positive',
] as const;
export const ENGINEERING_EFFORT_POINTS = [1, 2, 3, 5, 8, 13, 21] as const;
export type EngineeringEffort = (typeof ENGINEERING_EFFORT_POINTS)[number];
export type IssueWorkflowStatus = (typeof ISSUE_WORKFLOW_STATUSES)[number];

export interface ProjectIssueObservation {
  readonly run_id: string;
  readonly finding_id: string;
  readonly observed_at: string;
  readonly scientific_status: FindingStatus;
  readonly final_priority: FinalPriority;
  readonly evidence_ids: readonly string[];
  readonly fingerprint_version: FindingFingerprint['version'];
  readonly fingerprint_value: FindingFingerprint['value'];
}

export interface ProjectIssue {
  readonly schema_version: typeof PROJECT_ISSUE_SCHEMA_VERSION;
  readonly issue_id: string;
  readonly project_id: string;
  readonly workflow_status: IssueWorkflowStatus;
  readonly fingerprints: readonly FindingFingerprint[];
  readonly first_seen_at: string;
  readonly last_seen_at: string;
  readonly first_seen_run_id: string;
  readonly last_seen_run_id: string;
  readonly observation_count: number;
  readonly highest_observed_priority: FinalPriority;
  readonly latest_scientific_status: FindingStatus;
  readonly observations: readonly ProjectIssueObservation[];
  readonly comparable_absence_run_ids: readonly string[];
  readonly engineering_effort?: EngineeringEffort;
}

export class ProjectIssueError extends Error {
  readonly code:
    | 'issue_invalid'
    | 'issue_duplicate_observation'
    | 'issue_fingerprint_mismatch';

  constructor(code: ProjectIssueError['code'], message: string) {
    super(message);
    this.name = 'ProjectIssueError';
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
const validateIssue = ajv.compile<ProjectIssue>(schema);

export function createProjectIssueId(
  projectId: string,
  sequence: number,
): string {
  if (
    !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(projectId) ||
    !Number.isSafeInteger(sequence) ||
    sequence < 1
  ) {
    throw new ProjectIssueError(
      'issue_invalid',
      'Issue ID requires a valid project ID and positive sequence',
    );
  }
  return `${projectId.toUpperCase()}-A11Y-${String(sequence).padStart(4, '0')}`;
}

export function createProjectIssue(input: {
  readonly projectId: string;
  readonly issueId: string;
  readonly runId: string;
  readonly finding: FindingRecord;
  readonly observedAt: string;
}): ProjectIssue {
  const fingerprint = createFindingFingerprint(input.finding);
  const observation = createObservation(
    input.runId,
    input.finding,
    input.observedAt,
    fingerprint,
  );
  const issue: ProjectIssue = {
    schema_version: PROJECT_ISSUE_SCHEMA_VERSION,
    issue_id: input.issueId,
    project_id: input.projectId,
    workflow_status: 'open',
    fingerprints: createFindingFingerprintAliases(input.finding),
    first_seen_at: input.observedAt,
    last_seen_at: input.observedAt,
    first_seen_run_id: input.runId,
    last_seen_run_id: input.runId,
    observation_count: 1,
    highest_observed_priority: input.finding.finalPriority,
    latest_scientific_status: input.finding.status,
    observations: [observation],
    comparable_absence_run_ids: [],
  };
  return parseProjectIssue(issue);
}

export function observeProjectIssue(input: {
  readonly issue: ProjectIssue;
  readonly runId: string;
  readonly finding: FindingRecord;
  readonly observedAt: string;
}): ProjectIssue {
  const fingerprint = createFindingFingerprint(input.finding);
  if (
    !input.issue.fingerprints.some(
      (known) =>
        known.version === fingerprint.version &&
        known.value === fingerprint.value,
    )
  ) {
    throw new ProjectIssueError(
      'issue_fingerprint_mismatch',
      'Finding fingerprint does not belong to this issue',
    );
  }
  if (
    input.issue.observations.some(
      (observation) =>
        observation.run_id === input.runId &&
        observation.finding_id === input.finding.id,
    )
  ) {
    throw new ProjectIssueError(
      'issue_duplicate_observation',
      'The finding is already recorded for this issue and run',
    );
  }
  const observation = createObservation(
    input.runId,
    input.finding,
    input.observedAt,
    fingerprint,
  );
  return parseProjectIssue({
    ...input.issue,
    last_seen_at: input.observedAt,
    last_seen_run_id: input.runId,
    observation_count: input.issue.observation_count + 1,
    highest_observed_priority: higherPriority(
      input.issue.highest_observed_priority,
      input.finding.finalPriority,
    ),
    latest_scientific_status: input.finding.status,
    observations: [...input.issue.observations, observation],
    comparable_absence_run_ids: [],
  });
}

export function parseProjectIssue(value: unknown): ProjectIssue {
  if (!validateIssue(value)) {
    throw new ProjectIssueError(
      'issue_invalid',
      'Project issue does not match schema version 0.1',
    );
  }
  const first = value.observations[0];
  const latest = value.observations.at(-1);
  const expectedIssuePrefix = `${value.project_id.toUpperCase()}-A11Y-`;
  const uniqueObservations = new Set(
    value.observations.map(
      (observation) => `${observation.run_id}:${observation.finding_id}`,
    ),
  );
  const chronological = value.observations.every(
    (observation, index, observations) =>
      index === 0 ||
      observation.observed_at >= observations[index - 1]!.observed_at,
  );
  const knownFingerprints = new Set(
    value.fingerprints.map(
      (fingerprint) => `${fingerprint.version}:${fingerprint.value}`,
    ),
  );
  const observationsUseKnownFingerprints = value.observations.every(
    (observation) =>
      knownFingerprints.has(
        `${observation.fingerprint_version}:${observation.fingerprint_value}`,
      ),
  );
  const highest = value.observations
    .map((observation) => observation.final_priority)
    .reduce(higherPriority);
  if (
    value.observation_count !== value.observations.length ||
    first?.run_id !== value.first_seen_run_id ||
    first.observed_at !== value.first_seen_at ||
    latest?.run_id !== value.last_seen_run_id ||
    latest.observed_at !== value.last_seen_at ||
    latest.scientific_status !== value.latest_scientific_status ||
    highest !== value.highest_observed_priority ||
    !value.issue_id.startsWith(expectedIssuePrefix) ||
    uniqueObservations.size !== value.observations.length ||
    !chronological ||
    !observationsUseKnownFingerprints
  ) {
    throw new ProjectIssueError(
      'issue_invalid',
      'Project issue summary does not match its observations',
    );
  }
  return structuredClone(value);
}

function createObservation(
  runId: string,
  finding: FindingRecord,
  observedAt: string,
  fingerprint: FindingFingerprint,
): ProjectIssueObservation {
  return {
    run_id: runId,
    finding_id: finding.id,
    observed_at: observedAt,
    scientific_status: finding.status,
    final_priority: finding.finalPriority,
    evidence_ids: [...new Set(finding.evidenceIds)].sort(),
    fingerprint_version: fingerprint.version,
    fingerprint_value: fingerprint.value,
  };
}

function higherPriority(
  left: FinalPriority,
  right: FinalPriority,
): FinalPriority {
  const order: readonly FinalPriority[] = ['critical', 'high', 'medium', 'low'];
  return order.indexOf(left) <= order.indexOf(right) ? left : right;
}
