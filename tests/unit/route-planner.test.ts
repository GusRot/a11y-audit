import { describe, expect, it } from 'vitest';

import {
  JourneyCycleGuard,
  MultipleRouteJourneyPlanner,
  coverageScore,
  type JourneyRouteCandidate,
} from '../../src/journey/index.js';

const completeStates = [
  'homepage',
  'navigation_or_search',
  'product_listing',
  'product_detail',
  'cart',
  'checkout_start',
] as const;

describe('multiple route journey planner', () => {
  it('always plans the direct probe before the highest-coverage long route', () => {
    const routes: JourneyRouteCandidate[] = [
      {
        id: 'direct',
        kind: 'direct_product',
        states: ['homepage', 'product_detail'],
        confidence: 0.95,
      },
      {
        id: 'category',
        kind: 'category',
        states: completeStates,
        confidence: 0.9,
      },
      {
        id: 'search-with-repeat',
        kind: 'search',
        states: [...completeStates, 'product_listing'],
        confidence: 0.99,
      },
    ];

    const plan = new MultipleRouteJourneyPlanner().plan(routes);

    expect(plan.scenarios.map((item) => item.route.id)).toEqual([
      'direct',
      'category',
    ]);
    expect(plan.scenarios.map((item) => item.purpose)).toEqual([
      'direct_probe',
      'long_route',
    ]);
    expect(plan.scenarios.every((item) => item.requiresCleanContext)).toBe(
      true,
    );
    expect(plan.rejectedRouteIds).toEqual(['search-with-repeat']);
    expect(coverageScore(routes[1]!)).toBeGreaterThan(
      coverageScore(routes[2]!),
    );
  });

  it('does not accept an incomplete route as the mandatory long route', () => {
    const plan = new MultipleRouteJourneyPlanner().plan([
      {
        id: 'direct',
        kind: 'direct_product',
        states: ['homepage', 'product_detail'],
        confidence: 1,
      },
      {
        id: 'short-search',
        kind: 'search',
        states: ['homepage', 'navigation_or_search', 'product_detail'],
        confidence: 1,
      },
    ]);

    expect(plan.scenarios).toHaveLength(1);
    expect(plan.scenarios[0]?.purpose).toBe('direct_probe');
    expect(plan.rejectedRouteIds).toContain('short-search');
  });
});

describe('journey cycle guard', () => {
  it('rejects cycles using canonical URL and universal state', () => {
    const guard = new JourneyCycleGuard(
      { maximumStates: 5, maximumActions: 10, maximumDurationMs: 1_000 },
      100,
    );

    expect(
      guard.visit({
        url: 'https://shop.example/products#first',
        state: 'product_listing',
        now: 200,
      }),
    ).toEqual({ accepted: true });
    expect(
      guard.visit({
        url: 'https://shop.example/products#second',
        state: 'product_listing',
        now: 300,
      }),
    ).toEqual({ accepted: false, reason: 'cycle_detected' });
  });

  it('enforces action and duration limits independently', () => {
    const actionGuard = new JourneyCycleGuard(
      { maximumStates: 5, maximumActions: 1, maximumDurationMs: 1_000 },
      0,
    );
    expect(
      actionGuard.visit({
        url: 'https://shop.example/',
        state: 'homepage',
        now: 1,
      }),
    ).toEqual({ accepted: true });
    expect(
      actionGuard.visit({
        url: 'https://shop.example/products',
        state: 'product_listing',
        now: 2,
      }),
    ).toEqual({ accepted: false, reason: 'action_limit_reached' });

    const timeGuard = new JourneyCycleGuard(
      { maximumStates: 5, maximumActions: 5, maximumDurationMs: 10 },
      0,
    );
    expect(
      timeGuard.visit({
        url: 'https://shop.example/',
        state: 'homepage',
        now: 11,
      }),
    ).toEqual({ accepted: false, reason: 'time_limit_reached' });
  });
});
