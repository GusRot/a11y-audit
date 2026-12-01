import type { UniversalJourneyStateId } from '../journey/index.js';

export interface MultipleRouteTransitionResult {
  readonly state: UniversalJourneyStateId;
  readonly reached: boolean;
  readonly url: string;
  readonly detail?: string;
}

export interface MultipleRouteScenarioResult {
  readonly purpose: 'direct_probe' | 'long_route';
  readonly routeKind: 'direct_product' | 'search' | 'category';
  readonly routeId: string;
  readonly completed: boolean;
  readonly transitions: readonly MultipleRouteTransitionResult[];
  readonly failure?: string;
}

export interface MultipleRouteJourneyResult {
  readonly discoveredRouteIds: readonly string[];
  readonly rejectedRouteIds: readonly string[];
  readonly scenarios: readonly MultipleRouteScenarioResult[];
}
