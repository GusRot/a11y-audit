import type { ProjectContract } from './project-contract.js';
import {
  assessCoverageComparability,
  type CoverageComparabilityResult,
  type CoverageRequirement,
  type RunCoverageProfile,
} from './coverage-comparability.js';
import { parseProjectIssue, type ProjectIssue } from './issue.js';

export type AbsenceResolutionOutcome =
  'verification_blocked' | 'not_observed' | 'resolved' | 'unchanged';

export interface AbsenceResolutionResult {
  readonly issue: ProjectIssue;
  readonly outcome: AbsenceResolutionOutcome;
  readonly comparability: CoverageComparabilityResult;
  readonly absenceCounted: boolean;
  readonly comparableAbsenceCount: number;
  readonly requiredComparableAbsences: number;
}

export function applyComparableAbsence(input: {
  readonly project: ProjectContract;
  readonly issue: ProjectIssue;
  readonly referenceCoverage: RunCoverageProfile;
  readonly candidateCoverage: RunCoverageProfile;
  readonly requirement: CoverageRequirement;
}): AbsenceResolutionResult {
  const issue = parseProjectIssue(input.issue);
  const required =
    input.project.reconciliation_policy.comparable_absences_required;
  const comparability = assessCoverageComparability({
    reference: input.referenceCoverage,
    candidate: input.candidateCoverage,
    requirement: input.requirement,
  });
  if (!comparability.comparable) {
    return result(
      issue,
      'verification_blocked',
      comparability,
      false,
      required,
    );
  }
  if (
    issue.workflow_status === 'accepted_risk' ||
    issue.workflow_status === 'false_positive' ||
    issue.workflow_status === 'needs_review' ||
    issue.workflow_status === 'resolved'
  ) {
    return result(issue, 'unchanged', comparability, false, required);
  }

  const alreadyCounted = issue.comparable_absence_run_ids.includes(
    input.candidateCoverage.runId,
  );
  const absenceRunIds = alreadyCounted
    ? issue.comparable_absence_run_ids
    : [...issue.comparable_absence_run_ids, input.candidateCoverage.runId];
  const resolved = absenceRunIds.length >= required;
  const updated = parseProjectIssue({
    ...issue,
    workflow_status: resolved ? 'resolved' : 'not_observed',
    comparable_absence_run_ids: absenceRunIds,
  });
  return result(
    updated,
    resolved ? 'resolved' : 'not_observed',
    comparability,
    !alreadyCounted,
    required,
  );
}

function result(
  issue: ProjectIssue,
  outcome: AbsenceResolutionOutcome,
  comparability: CoverageComparabilityResult,
  absenceCounted: boolean,
  requiredComparableAbsences: number,
): AbsenceResolutionResult {
  return {
    issue,
    outcome,
    comparability,
    absenceCounted,
    comparableAbsenceCount: issue.comparable_absence_run_ids.length,
    requiredComparableAbsences,
  };
}
