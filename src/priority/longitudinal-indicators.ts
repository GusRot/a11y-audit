import type { ProjectHistoryEvent, ProjectIssue } from '../project/index.js';
import type { FindingRecord } from '../findings/index.js';
import type {
  FindingDimensionContext,
  OperationalPriorityDimensions,
  PersistenceLevel,
  PriorityDimension,
  RegressionState,
} from './operational-dimensions.js';
import { deriveFindingPriorityDimensions } from './operational-dimensions.js';

export interface LongitudinalPriorityIndicators {
  readonly issueId: string;
  readonly workflowStatus: ProjectIssue['workflow_status'];
  readonly firstSeenAt: string;
  readonly lastSeenAt: string;
  readonly observationCount: number;
  readonly observedRunCount: number;
  readonly observedRunIds: readonly string[];
  readonly comparableAbsenceCount: number;
  readonly persistence: PriorityDimension<PersistenceLevel>;
  readonly regression: PriorityDimension<RegressionState>;
}

export interface LongitudinalOperationalPriorityInput {
  readonly finding: FindingRecord;
  readonly issue: ProjectIssue;
  readonly history?: readonly ProjectHistoryEvent[];
  readonly context?: Omit<
    FindingDimensionContext,
    'persistence' | 'persistenceReason' | 'regression' | 'regressionReason'
  >;
}

export function deriveLongitudinalOperationalPriority(
  input: LongitudinalOperationalPriorityInput,
): {
  readonly dimensions: OperationalPriorityDimensions;
  readonly longitudinal: LongitudinalPriorityIndicators;
} {
  const longitudinal = deriveLongitudinalPriorityIndicators(input);
  const dimensions = deriveFindingPriorityDimensions(
    input.finding,
    input.context,
  );
  return {
    dimensions: {
      ...dimensions,
      persistence: longitudinal.persistence,
      regression: longitudinal.regression,
    },
    longitudinal,
  };
}

export function deriveLongitudinalPriorityIndicators(input: {
  readonly issue: ProjectIssue;
  readonly history?: readonly ProjectHistoryEvent[];
}): LongitudinalPriorityIndicators {
  const observedRunIds = [
    ...new Set(
      input.issue.observations.map((observation) => observation.run_id),
    ),
  ];
  const issueHistory = input.history?.filter(
    (event) =>
      event.project_id === input.issue.project_id &&
      event.issue_id === input.issue.issue_id,
  );
  const regressed =
    input.issue.workflow_status === 'regressed' ||
    issueHistory?.some(
      (event) =>
        event.type === 'workflow_transition' && event.to === 'regressed',
    ) === true;
  const hadComparableGap =
    input.issue.comparable_absence_run_ids.length > 0 ||
    input.issue.workflow_status === 'not_observed' ||
    input.issue.workflow_status === 'resolved' ||
    issueHistory?.some(
      (event) =>
        event.type === 'workflow_transition' &&
        (event.to === 'not_observed' || event.to === 'resolved'),
    ) === true;

  return {
    issueId: input.issue.issue_id,
    workflowStatus: input.issue.workflow_status,
    firstSeenAt: input.issue.first_seen_at,
    lastSeenAt: input.issue.last_seen_at,
    observationCount: input.issue.observation_count,
    observedRunCount: observedRunIds.length,
    observedRunIds,
    comparableAbsenceCount: input.issue.comparable_absence_run_ids.length,
    persistence: persistenceIndicator(
      input.issue.observation_count,
      hadComparableGap,
    ),
    regression: regressed
      ? {
          value: 'yes',
          basis: 'observed',
          reason: 'Issue history records reappearance after resolution',
        }
      : issueHistory === undefined
        ? {
            value: 'unknown',
            basis: 'unknown',
            reason: 'Regression requires the append-only issue history',
          }
        : {
            value: 'no',
            basis: 'observed',
            reason:
              'No regression transition exists in the available issue history',
          },
  };
}

function persistenceIndicator(
  observationCount: number,
  hadComparableGap: boolean,
): PriorityDimension<PersistenceLevel> {
  if (hadComparableGap) {
    return {
      value: 'intermittent',
      basis: 'observed',
      reason:
        'The issue has at least one comparable absence or a resolution-candidate transition',
    };
  }
  if (observationCount >= 2) {
    return {
      value: 'persistent',
      basis: 'observed',
      reason: `The issue was observed ${observationCount} times without a recorded comparable gap`,
    };
  }
  return {
    value: 'first_observation',
    basis: 'observed',
    reason: 'The issue has one observation and no comparable absence',
  };
}
