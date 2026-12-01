import type { EngineeringEffort } from '../project/index.js';
import type { BasePriorityDecision } from './base-priority-score.js';
import type { OperationalSeverity } from './operational-dimensions.js';

export interface BacklogRankingInput {
  readonly issueId: string;
  readonly severity: OperationalSeverity;
  readonly basePriority: BasePriorityDecision;
  readonly engineeringEffort?: EngineeringEffort;
}

export interface RankedBacklogItem extends BacklogRankingInput {
  readonly rank: number;
  readonly view: BacklogRankingView;
  readonly policyVersion: typeof BACKLOG_RANKING_POLICY_VERSION;
  readonly effortStatus: 'not_estimated' | 'estimated';
  readonly deliveryScore: number | null;
  readonly rankingReasons: readonly string[];
}

export type BacklogRankingView = 'impact-first' | 'delivery';
export const BACKLOG_RANKING_POLICY_VERSION = '0.1' as const;

const SEVERITY_RANK: Readonly<Record<OperationalSeverity, number>> = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3,
};

export function rankOperationalBacklog(
  items: readonly BacklogRankingInput[],
  options: {
    readonly view?: BacklogRankingView;
    readonly policyVersion?: typeof BACKLOG_RANKING_POLICY_VERSION;
  } = {},
): readonly RankedBacklogItem[] {
  assertUniqueIssueIds(items);
  const view = options.view ?? 'delivery';
  const policyVersion = options.policyVersion ?? BACKLOG_RANKING_POLICY_VERSION;
  if (policyVersion !== BACKLOG_RANKING_POLICY_VERSION) {
    throw new RangeError('Unsupported backlog ranking policy version');
  }
  const prepared = items.map((item) => {
    const effortStatus =
      item.engineeringEffort === undefined ? 'not_estimated' : 'estimated';
    const deliveryScore =
      item.engineeringEffort === undefined
        ? null
        : round(item.basePriority.score / item.engineeringEffort);
    return {
      ...item,
      effortStatus,
      deliveryScore,
      rankingReasons: [
        `severity floor: ${item.severity}`,
        view === 'impact-first'
          ? 'impact-first view orders this severity band by base priority without using effort'
          : effortStatus === 'not_estimated'
            ? 'engineering effort is not estimated; refinement is requested before estimated items in this severity band'
            : `delivery score: ${item.basePriority.score} / ${item.engineeringEffort} = ${deliveryScore}`,
        `base priority: ${item.basePriority.score} with ${(item.basePriority.dataCoverage * 100).toFixed(0)}% data coverage`,
      ],
    } satisfies Omit<RankedBacklogItem, 'rank' | 'view' | 'policyVersion'>;
  });
  prepared.sort((left, right) => {
    const severity =
      SEVERITY_RANK[left.severity] - SEVERITY_RANK[right.severity];
    if (severity !== 0) return severity;
    if (view === 'impact-first') {
      if (left.basePriority.score !== right.basePriority.score) {
        return right.basePriority.score - left.basePriority.score;
      }
      if (left.basePriority.dataCoverage !== right.basePriority.dataCoverage) {
        return right.basePriority.dataCoverage - left.basePriority.dataCoverage;
      }
      return left.issueId.localeCompare(right.issueId);
    }
    if (left.effortStatus !== right.effortStatus) {
      return left.effortStatus === 'not_estimated' ? -1 : 1;
    }
    if (
      left.deliveryScore !== null &&
      right.deliveryScore !== null &&
      left.deliveryScore !== right.deliveryScore
    ) {
      return right.deliveryScore - left.deliveryScore;
    }
    if (left.basePriority.score !== right.basePriority.score) {
      return right.basePriority.score - left.basePriority.score;
    }
    if (left.basePriority.dataCoverage !== right.basePriority.dataCoverage) {
      return right.basePriority.dataCoverage - left.basePriority.dataCoverage;
    }
    return left.issueId.localeCompare(right.issueId);
  });
  return prepared.map((item, index) => ({
    ...item,
    rank: index + 1,
    view,
    policyVersion,
  }));
}

function assertUniqueIssueIds(items: readonly BacklogRankingInput[]): void {
  const ids = new Set<string>();
  for (const item of items) {
    if (
      item.issueId.trim().length === 0 ||
      SEVERITY_RANK[item.severity] === undefined ||
      !Number.isFinite(item.basePriority.score) ||
      item.basePriority.score < 0 ||
      item.basePriority.score > 100 ||
      !Number.isFinite(item.basePriority.dataCoverage) ||
      item.basePriority.dataCoverage < 0 ||
      item.basePriority.dataCoverage > 1 ||
      (item.engineeringEffort !== undefined &&
        ![1, 2, 3, 5, 8, 13, 21].includes(item.engineeringEffort))
    ) {
      throw new RangeError(`Invalid backlog ranking input: ${item.issueId}`);
    }
    if (ids.has(item.issueId)) {
      throw new RangeError(
        `Duplicate issue in backlog ranking: ${item.issueId}`,
      );
    }
    ids.add(item.issueId);
  }
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}
