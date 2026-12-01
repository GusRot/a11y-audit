import {
  isConfirmedFindingStatus,
  type FindingRecord,
} from '../findings/index.js';
import type { ProjectContract } from './project-contract.js';
import {
  createFindingFingerprint,
  type FindingFingerprint,
  type FindingFingerprintSignals,
} from './fingerprint.js';
import {
  createProjectIssue,
  createProjectIssueId,
  observeProjectIssue,
  parseProjectIssue,
  type ProjectIssue,
} from './issue.js';

export type ReconciliationClassification =
  'new' | 'persistent' | 'ambiguous' | 'regression';

export interface ReconciliationDecision {
  readonly findingId: string;
  readonly classification: ReconciliationClassification;
  readonly issueId?: string;
  readonly matchKind: 'none' | 'exact' | 'approximate';
  readonly score: number;
  readonly matchedSignals: readonly string[];
  readonly candidateIssueIds: readonly string[];
}

export interface ReconciliationResult {
  readonly issues: readonly ProjectIssue[];
  readonly decisions: readonly ReconciliationDecision[];
}

export function reconcileProjectFindings(input: {
  readonly project: ProjectContract;
  readonly issues: readonly ProjectIssue[];
  readonly runId: string;
  readonly observedAt: string;
  readonly findings: readonly FindingRecord[];
}): ReconciliationResult {
  const issues = input.issues.map(parseProjectIssue);
  const decisions: ReconciliationDecision[] = [];
  let nextSequence = nextIssueSequence(input.project.id, issues);

  for (const finding of input.findings.filter((candidate) =>
    isConfirmedFindingStatus(candidate.status),
  )) {
    const fingerprint = createFindingFingerprint(finding);
    const exact = issues.filter((issue) =>
      issue.fingerprints.some(
        (known) =>
          known.version === fingerprint.version &&
          known.value === fingerprint.value,
      ),
    );
    if (exact.length === 1) {
      const index = issues.indexOf(exact[0]!);
      const reconciled = observedIssue(
        exact[0]!,
        input.runId,
        input.observedAt,
        finding,
      );
      issues[index] = reconciled.issue;
      decisions.push({
        findingId: finding.id,
        classification: reconciled.regression ? 'regression' : 'persistent',
        issueId: reconciled.issue.issue_id,
        matchKind: 'exact',
        score: 1,
        matchedSignals: Object.keys(fingerprint.signals),
        candidateIssueIds: [reconciled.issue.issue_id],
      });
      continue;
    }
    if (exact.length > 1) {
      decisions.push(
        ambiguousDecision(
          finding.id,
          1,
          exact.map((issue) => issue.issue_id),
          ['fingerprint'],
          'exact',
        ),
      );
      continue;
    }

    const candidates = issues
      .map((issue) => ({
        issue,
        match: bestApproximateMatch(fingerprint, issue.fingerprints),
      }))
      .filter((candidate) => candidate.match.score > 0)
      .sort(
        (left, right) =>
          right.match.score - left.match.score ||
          left.issue.issue_id.localeCompare(right.issue.issue_id),
      );
    const best = candidates[0];
    const second = candidates[1];
    if (
      best !== undefined &&
      best.match.score >=
        input.project.reconciliation_policy.approximate_match_threshold &&
      (second === undefined || best.match.score - second.match.score >= 0.05)
    ) {
      const withAlias = parseProjectIssue({
        ...best.issue,
        fingerprints: [...best.issue.fingerprints, fingerprint],
      });
      const reconciled = observedIssue(
        withAlias,
        input.runId,
        input.observedAt,
        finding,
      );
      issues[issues.indexOf(best.issue)] = reconciled.issue;
      decisions.push({
        findingId: finding.id,
        classification: reconciled.regression ? 'regression' : 'persistent',
        issueId: reconciled.issue.issue_id,
        matchKind: 'approximate',
        score: best.match.score,
        matchedSignals: best.match.matchedSignals,
        candidateIssueIds: candidates
          .filter(
            (candidate) =>
              candidate.match.score >=
              input.project.reconciliation_policy.ambiguous_match_threshold,
          )
          .map((candidate) => candidate.issue.issue_id),
      });
      continue;
    }
    if (
      best !== undefined &&
      best.match.score >=
        input.project.reconciliation_policy.ambiguous_match_threshold
    ) {
      decisions.push(
        ambiguousDecision(
          finding.id,
          best.match.score,
          candidates
            .filter(
              (candidate) =>
                candidate.match.score >=
                input.project.reconciliation_policy.ambiguous_match_threshold,
            )
            .map((candidate) => candidate.issue.issue_id),
          best.match.matchedSignals,
        ),
      );
      continue;
    }

    const issueId = createProjectIssueId(input.project.id, nextSequence);
    nextSequence += 1;
    const issue = createProjectIssue({
      projectId: input.project.id,
      issueId,
      runId: input.runId,
      finding,
      observedAt: input.observedAt,
    });
    issues.push(issue);
    decisions.push({
      findingId: finding.id,
      classification: 'new',
      issueId,
      matchKind: 'none',
      score: 0,
      matchedSignals: [],
      candidateIssueIds: [],
    });
  }
  return { issues, decisions };
}

function observedIssue(
  issue: ProjectIssue,
  runId: string,
  observedAt: string,
  finding: FindingRecord,
): { readonly issue: ProjectIssue; readonly regression: boolean } {
  const regression = issue.workflow_status === 'resolved';
  const workflow = regression
    ? 'regressed'
    : issue.workflow_status === 'not_observed'
      ? 'open'
      : issue.workflow_status;
  return {
    issue: observeProjectIssue({
      issue: parseProjectIssue({ ...issue, workflow_status: workflow }),
      runId,
      finding,
      observedAt,
    }),
    regression,
  };
}

function bestApproximateMatch(
  fingerprint: FindingFingerprint,
  known: readonly FindingFingerprint[],
): { readonly score: number; readonly matchedSignals: readonly string[] } {
  return (
    known
      .map((candidate) => scoreSignals(fingerprint.signals, candidate.signals))
      .sort((left, right) => right.score - left.score)[0] ?? {
      score: 0,
      matchedSignals: [],
    }
  );
}

function scoreSignals(
  incoming: FindingFingerprintSignals,
  known: FindingFingerprintSignals,
): { readonly score: number; readonly matchedSignals: readonly string[] } {
  if (
    incoming.origin !== known.origin ||
    incoming.journey_stage !== known.journey_stage ||
    incoming.component_name !== known.component_name
  ) {
    return { score: 0, matchedSignals: [] };
  }
  const parts = [
    signal('component_name', 0.25, true),
    signal(
      'detector_rules',
      0.25,
      jaccard(incoming.detector_rules, known.detector_rules),
    ),
    signal(
      'normalized_route',
      0.25,
      incoming.normalized_route === known.normalized_route,
    ),
    signal(
      'structural_selector',
      0.15,
      jaccard(
        selectorTokens(incoming.structural_selector),
        selectorTokens(known.structural_selector),
      ),
    ),
    signal(
      'component_role',
      0.05,
      incoming.component_role === known.component_role,
    ),
    signal('ownership', 0.05, incoming.ownership === known.ownership),
  ];
  return {
    score: round(parts.reduce((total, part) => total + part.score, 0)),
    matchedSignals: parts
      .filter((part) => part.score > 0)
      .map((part) => part.name),
  };
}

function signal(name: string, weight: number, match: boolean | number) {
  return {
    name,
    score: weight * (typeof match === 'number' ? match : match ? 1 : 0),
  };
}

function jaccard(left: readonly string[], right: readonly string[]): number {
  const a = new Set(left);
  const b = new Set(right);
  const union = new Set([...a, ...b]);
  if (union.size === 0) return 1;
  return [...a].filter((value) => b.has(value)).length / union.size;
}

function selectorTokens(value: string): readonly string[] {
  return value.split(/[^a-z0-9_:-]+/).filter((token) => token !== '');
}

function ambiguousDecision(
  findingId: string,
  score: number,
  candidateIssueIds: readonly string[],
  matchedSignals: readonly string[],
  matchKind: ReconciliationDecision['matchKind'] = 'approximate',
): ReconciliationDecision {
  return {
    findingId,
    classification: 'ambiguous',
    matchKind,
    score,
    matchedSignals,
    candidateIssueIds,
  };
}

function nextIssueSequence(
  projectId: string,
  issues: readonly ProjectIssue[],
): number {
  const prefix = `${projectId.toUpperCase()}-A11Y-`;
  return (
    Math.max(
      0,
      ...issues.map((issue) =>
        issue.issue_id.startsWith(prefix)
          ? Number(issue.issue_id.slice(prefix.length))
          : 0,
      ),
    ) + 1
  );
}

function round(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
}
