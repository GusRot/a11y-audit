import { describe, expect, it } from 'vitest';

import {
  isUniversalJourneyState,
  projectUniversalJourneyStates,
  UNIVERSAL_JOURNEY_STATE_IDS,
  UNIVERSAL_JOURNEY_STATES,
} from '../../src/journey/index.js';
import { JOURNEY_STAGES } from '../../src/protocol/index.js';

describe('universal ecommerce journey states', () => {
  it('represents every universal state with stable metadata', () => {
    expect(UNIVERSAL_JOURNEY_STATE_IDS).toEqual([
      'homepage',
      'navigation_or_search',
      'product_listing',
      'product_detail',
      'cart',
      'checkout_start',
    ]);
    expect(Object.keys(UNIVERSAL_JOURNEY_STATES)).toEqual(
      UNIVERSAL_JOURNEY_STATE_IDS,
    );
    expect(UNIVERSAL_JOURNEY_STATES.navigation_or_search.kind).toBe(
      'interaction',
    );
    expect(UNIVERSAL_JOURNEY_STATES.product_listing.label).toBe(
      'Product listing page',
    );
  });

  it('projects protocol stages while excluding action checkpoints', () => {
    expect(
      projectUniversalJourneyStates(JOURNEY_STAGES).map((state) => state.id),
    ).toEqual(UNIVERSAL_JOURNEY_STATE_IDS);
  });

  it('recognizes only universal states', () => {
    expect(isUniversalJourneyState('cart')).toBe(true);
    expect(isUniversalJourneyState('add_to_cart')).toBe(false);
    expect(isUniversalJourneyState('payment')).toBe(false);
  });
});
