import type { JourneyStage } from '../protocol/index.js';

export const UNIVERSAL_JOURNEY_STATE_IDS = [
  'homepage',
  'navigation_or_search',
  'product_listing',
  'product_detail',
  'cart',
  'checkout_start',
] as const satisfies readonly JourneyStage[];

export type UniversalJourneyStateId =
  (typeof UNIVERSAL_JOURNEY_STATE_IDS)[number];

export type UniversalJourneyStateKind = 'page' | 'interaction';

export interface UniversalJourneyStateDefinition {
  readonly id: UniversalJourneyStateId;
  readonly kind: UniversalJourneyStateKind;
  readonly label: string;
}

export const UNIVERSAL_JOURNEY_STATES: Readonly<
  Record<UniversalJourneyStateId, UniversalJourneyStateDefinition>
> = {
  homepage: {
    id: 'homepage',
    kind: 'page',
    label: 'Homepage',
  },
  navigation_or_search: {
    id: 'navigation_or_search',
    kind: 'interaction',
    label: 'Navigation or search',
  },
  product_listing: {
    id: 'product_listing',
    kind: 'page',
    label: 'Product listing page',
  },
  product_detail: {
    id: 'product_detail',
    kind: 'page',
    label: 'Product detail page',
  },
  cart: {
    id: 'cart',
    kind: 'page',
    label: 'Cart',
  },
  checkout_start: {
    id: 'checkout_start',
    kind: 'page',
    label: 'Checkout start',
  },
};

export function isUniversalJourneyState(
  value: string,
): value is UniversalJourneyStateId {
  return (UNIVERSAL_JOURNEY_STATE_IDS as readonly string[]).includes(value);
}

export function projectUniversalJourneyStates(
  stages: readonly JourneyStage[],
): readonly UniversalJourneyStateDefinition[] {
  return stages
    .filter(isUniversalJourneyState)
    .map((stage) => UNIVERSAL_JOURNEY_STATES[stage]);
}
