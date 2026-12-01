import type { UniversalJourneyStateId } from './universal-states.js';
import type { JourneyCandidate } from './discovery.js';

export type JourneyRouteKind = 'direct_product' | 'search' | 'category';

export interface JourneyRouteCandidate {
  readonly id: string;
  readonly kind: JourneyRouteKind;
  readonly states: readonly UniversalJourneyStateId[];
  readonly confidence: number;
  /** Browser element that starts this proposed route. */
  readonly entry?: JourneyCandidate;
}

export interface PlannedJourneyScenario {
  readonly sequence: number;
  readonly purpose: 'direct_probe' | 'long_route';
  readonly route: JourneyRouteCandidate;
  readonly coverageScore: number;
  readonly requiresCleanContext: boolean;
}

export interface MultipleRouteJourneyPlan {
  readonly scenarios: readonly PlannedJourneyScenario[];
  readonly rejectedRouteIds: readonly string[];
}

export interface JourneyExplorationLimits {
  readonly maximumStates: number;
  readonly maximumActions: number;
  readonly maximumDurationMs: number;
}

export class MultipleRouteJourneyPlanner {
  plan(candidates: readonly JourneyRouteCandidate[]): MultipleRouteJourneyPlan {
    const direct = candidates
      .filter((candidate) => candidate.kind === 'direct_product')
      .sort(compareRoutes)[0];
    const longCandidates = candidates
      .filter(isCompleteLongRoute)
      .sort(compareRoutes);
    const long = longCandidates[0];
    const scenarios: PlannedJourneyScenario[] = [];
    if (direct !== undefined) {
      scenarios.push({
        sequence: 1,
        purpose: 'direct_probe',
        route: direct,
        coverageScore: coverageScore(direct),
        requiresCleanContext: true,
      });
    }
    if (long !== undefined) {
      scenarios.push({
        sequence: scenarios.length + 1,
        purpose: 'long_route',
        route: long,
        coverageScore: coverageScore(long),
        requiresCleanContext: true,
      });
    }
    const selectedIds = new Set(scenarios.map((item) => item.route.id));
    return {
      scenarios,
      rejectedRouteIds: candidates
        .filter((candidate) => !selectedIds.has(candidate.id))
        .map((candidate) => candidate.id),
    };
  }
}

export class JourneyCycleGuard {
  readonly #limits: JourneyExplorationLimits;
  readonly #startedAt: number;
  readonly #visited = new Set<string>();
  #actions = 0;

  constructor(limits: JourneyExplorationLimits, startedAt = Date.now()) {
    this.#limits = limits;
    this.#startedAt = startedAt;
  }

  visit(input: {
    readonly url: string;
    readonly state: UniversalJourneyStateId;
    readonly now?: number;
  }):
    | { readonly accepted: true }
    | {
        readonly accepted: false;
        readonly reason:
          | 'cycle_detected'
          | 'state_limit_reached'
          | 'action_limit_reached'
          | 'time_limit_reached';
      } {
    this.#actions += 1;
    if (this.#actions > this.#limits.maximumActions) {
      return { accepted: false, reason: 'action_limit_reached' };
    }
    if (
      (input.now ?? Date.now()) - this.#startedAt >
      this.#limits.maximumDurationMs
    ) {
      return { accepted: false, reason: 'time_limit_reached' };
    }
    const signature = `${canonicalUrl(input.url)}::${input.state}`;
    if (this.#visited.has(signature)) {
      return { accepted: false, reason: 'cycle_detected' };
    }
    if (this.#visited.size >= this.#limits.maximumStates) {
      return { accepted: false, reason: 'state_limit_reached' };
    }
    this.#visited.add(signature);
    return { accepted: true };
  }
}

export function coverageScore(route: JourneyRouteCandidate): number {
  const uniqueStates = new Set(route.states).size;
  const repeatedStates = route.states.length - uniqueStates;
  return uniqueStates * 100 + route.confidence * 10 - repeatedStates * 50;
}

function compareRoutes(
  left: JourneyRouteCandidate,
  right: JourneyRouteCandidate,
): number {
  return (
    coverageScore(right) - coverageScore(left) ||
    right.confidence - left.confidence ||
    left.id.localeCompare(right.id)
  );
}

function isCompleteLongRoute(candidate: JourneyRouteCandidate): boolean {
  if (candidate.kind === 'direct_product') return false;
  const required: readonly UniversalJourneyStateId[] = [
    'homepage',
    'navigation_or_search',
    'product_listing',
    'product_detail',
    'cart',
    'checkout_start',
  ];
  return required.every((state) => candidate.states.includes(state));
}

function canonicalUrl(value: string): string {
  const url = new URL(value);
  url.hash = '';
  return url.href;
}
