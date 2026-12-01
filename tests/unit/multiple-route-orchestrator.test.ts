import { describe, expect, it, vi } from 'vitest';

import type { BrowserActionResult } from '../../src/browser/browser-runner.js';
import { BrowserRunnerError } from '../../src/browser/browser-runner.js';
import {
  orchestrateMultipleRouteJourney,
  type RouteDiscoverySession,
  type RouteScenarioSession,
} from '../../src/browser/multiple-route-orchestrator.js';
import type { JourneyRouteCandidate } from '../../src/journey/route-planner.js';
import type { ProductListingObservation } from '../../src/browser/product-listing-observer.js';

const authorizedUrl = 'https://store.example/';
const completeStates = [
  'homepage',
  'navigation_or_search',
  'product_listing',
  'product_detail',
  'cart',
  'checkout_start',
] as const;
type RouteAction = Parameters<RouteScenarioSession['execute']>[0];
interface ScenarioOptions {
  readonly overrides?: Partial<
    Record<RouteAction['type'], BrowserActionResult>
  >;
  readonly failure?: {
    readonly at: RouteAction['type'];
    readonly cause: unknown;
  };
  readonly searchAvailable?: boolean;
  readonly searchFailure?: unknown;
  readonly listing?: ProductListingObservation;
  readonly listingFailure?: unknown;
}

describe('multiple-route orchestration', () => {
  it('closes discovery before creating distinct sequential scenarios and preserves route order', async () => {
    const candidates = [
      category(),
      direct(),
      { ...category(), id: 'rejected', confidence: 0.1 },
    ];
    const harness = createHarness(candidates);
    const output = await orchestrateMultipleRouteJourney(
      { authorizedUrl },
      harness.dependencies,
    );
    expect(output.discoveredRouteIds).toEqual([
      'category',
      'direct',
      'rejected',
    ]);
    expect(output.rejectedRouteIds).toEqual(['rejected']);
    expect(
      output.scenarios.map((s) => [s.purpose, s.routeId, s.completed]),
    ).toEqual([
      ['direct_probe', 'direct', true],
      ['long_route', 'category', true],
    ]);
    expect(harness.events.filter((e) => /create|close/.test(e))).toEqual([
      'discovery:create',
      'discovery:close',
      'scenario-1:create',
      'scenario-1:close',
      'scenario-2:create',
      'scenario-2:close',
    ]);
    expect(harness.discovery.execute).toHaveBeenCalledWith({
      type: 'goto',
      target: authorizedUrl,
      risk: 'safe',
    });
    expect(harness.sessions[0]).not.toBe(harness.sessions[1]);
    expect(
      harness.sessions[0]?.execute.mock.calls.map(([a]) => a.type),
    ).toEqual(['goto', 'goto', 'select_product_variants']);
    expect(
      harness.sessions[1]?.execute.mock.calls.map(([a]) => a.type),
    ).toEqual([
      'goto',
      'goto',
      'select_product_variants',
      'run_add_to_cart',
      'run_cart_test',
      'run_checkout_start_test',
    ]);
    expect(
      output.scenarios[0]?.transitions.map((t) => [t.state, t.url]),
    ).toEqual([
      ['homepage', authorizedUrl],
      ['product_detail', `${authorizedUrl}products/poster`],
    ]);
    expect(
      output.scenarios[1]?.transitions.map((t) => [t.state, t.reached]),
    ).toEqual(completeStates.map((state) => [state, true]));
    expect(harness.sessions[0]?.observeProductListing).not.toHaveBeenCalled();
    expect(harness.sessions[1]?.observeProductListing.mock.calls).toEqual([
      [],
      [{ reached: false, productCount: 0, signature: 'homepage' }],
    ]);
    expect(harness.events.indexOf('scenario-2:listing:verify')).toBeLessThan(
      harness.events.indexOf('scenario-2:select_product_variants'),
    );
    for (const session of harness.sessions) {
      expect(session.execute.mock.calls[0]?.[0]).toEqual({
        type: 'goto',
        target: authorizedUrl,
        risk: 'safe',
      });
      expect(session.execute.mock.calls.every(([a]) => a.risk === 'safe')).toBe(
        true,
      );
    }
  });

  it('preserves search fallback from the first discovered direct candidate, not the selected direct route', async () => {
    const first = { ...direct(), id: 'first', confidence: 0.1 };
    const selected = direct('Selected poster');
    const harness = createHarness([first, selected, search()]);
    const output = await orchestrateMultipleRouteJourney(
      { authorizedUrl },
      harness.dependencies,
    );
    expect(output.scenarios[0]?.routeId).toBe('direct');
    expect(harness.sessions[1]?.submitSearch).toHaveBeenCalledWith('Poster');
    expect(output.scenarios[1]?.transitions[1]).toMatchObject({
      state: 'navigation_or_search',
      reached: true,
      detail: 'query:Poster',
    });
  });

  it.each(['Explicit query', ''])(
    'honors an explicit search query %j without replacing it',
    async (searchQuery) => {
      const harness = createHarness([direct(), search()]);
      await orchestrateMultipleRouteJourney(
        { authorizedUrl, searchQuery },
        harness.dependencies,
      );
      expect(harness.sessions[1]?.submitSearch).toHaveBeenCalledWith(
        searchQuery,
      );
    },
  );

  it('does not launch a scenario when discovery produced no acceptable routes', async () => {
    const harness = createHarness([
      { ...category(), states: ['homepage', 'product_detail'] },
    ]);
    expect(
      await orchestrateMultipleRouteJourney(
        { authorizedUrl },
        harness.dependencies,
      ),
    ).toEqual({
      discoveredRouteIds: ['category'],
      rejectedRouteIds: ['category'],
      scenarios: [],
    });
    expect(harness.dependencies.createScenarioSession).not.toHaveBeenCalled();
    expect(harness.discovery.close).toHaveBeenCalledOnce();
  });

  it('keeps empty discovery empty without claiming route coverage', async () => {
    const harness = createHarness([]);
    expect(
      await orchestrateMultipleRouteJourney(
        { authorizedUrl },
        harness.dependencies,
      ),
    ).toEqual({ discoveredRouteIds: [], rejectedRouteIds: [], scenarios: [] });
    expect(harness.dependencies.createScenarioSession).not.toHaveBeenCalled();
  });

  it.each([
    {
      name: 'direct product URL',
      candidate: { ...direct(), entry: undefined },
      failure: 'product_url_unavailable',
      state: 'product_detail',
    },
    {
      name: 'category URL',
      candidate: { ...category(), entry: undefined },
      failure: 'category_url_unavailable',
      state: 'navigation_or_search',
    },
    {
      name: 'search query',
      candidate: search(),
      failure: 'search_query_unavailable',
      state: 'navigation_or_search',
    },
  ])(
    'records an unavailable $name without running downstream actions',
    async ({ candidate, failure, state }) => {
      const { entry, ...rest } = candidate;
      const harness = createHarness([
        { ...rest, ...(entry === undefined ? {} : { entry }) },
      ]);
      const output = await orchestrateMultipleRouteJourney(
        { authorizedUrl },
        harness.dependencies,
      );
      expect(output.scenarios[0]).toMatchObject({
        completed: false,
        failure,
        transitions: [
          { state: 'homepage', reached: true },
          { state, reached: false, detail: failure },
        ],
      });
      expect(harness.sessions[0]?.execute).toHaveBeenCalledOnce();
      expect(harness.sessions[0]?.submitSearch).not.toHaveBeenCalled();
      expect(harness.sessions[0]?.close).toHaveBeenCalledOnce();
    },
  );

  it('records an absent searchbox and stops the route', async () => {
    const harness = createHarness([search()], [{ searchAvailable: false }]);
    const output = await orchestrateMultipleRouteJourney(
      { authorizedUrl, searchQuery: 'Poster' },
      harness.dependencies,
    );
    expect(output.scenarios[0]).toMatchObject({
      completed: false,
      failure: 'searchbox_unavailable',
    });
    expect(harness.sessions[0]?.execute).toHaveBeenCalledOnce();
    expect(harness.sessions[0]?.close).toHaveBeenCalledOnce();
  });

  it.each([
    {
      reached: false,
      productCount: 0,
      signature: 'empty',
      failure: 'product_listing_not_observed',
    },
    {
      reached: true,
      productCount: 2,
      signature: 'homepage',
      failure: 'product_listing_unchanged',
    },
  ])(
    'does not claim a listing or select a product for $failure',
    async ({ failure, ...listing }) => {
      const harness = createHarness([category()], [{ listing }]);
      const output = await orchestrateMultipleRouteJourney(
        { authorizedUrl },
        harness.dependencies,
      );
      expect(output.scenarios[0]).toMatchObject({
        completed: false,
        failure,
        transitions: [
          { state: 'homepage', reached: true },
          { state: 'navigation_or_search', reached: true },
          { state: 'product_listing', reached: false, detail: failure },
        ],
      });
      expect(
        harness.sessions[0]?.execute.mock.calls.map(([action]) => action.type),
      ).toEqual(['goto', 'goto']);
      expect(harness.sessions[0]?.close).toHaveBeenCalledOnce();
    },
  );

  it('preserves a listing-observation failure without claiming coverage or continuing', async () => {
    const harness = createHarness(
      [search()],
      [
        {
          listingFailure: new BrowserRunnerError(
            'browser_destination_blocked',
            'destination blocked',
          ),
        },
      ],
    );
    const output = await orchestrateMultipleRouteJourney(
      { authorizedUrl, searchQuery: 'Poster' },
      harness.dependencies,
    );
    expect(output.scenarios[0]).toMatchObject({
      completed: false,
      failure: 'destination blocked',
    });
    expect(output.scenarios[0]?.transitions.map((t) => t.state)).toEqual([
      'homepage',
      'navigation_or_search',
    ]);
    expect(harness.sessions[0]?.execute).toHaveBeenCalledOnce();
    expect(harness.sessions[0]?.close).toHaveBeenCalledOnce();
  });

  it.each([
    { type: 'select_product_variants', count: 3, failure: undefined },
    { type: 'run_add_to_cart', count: 4, failure: 'add_to_cart_failed' },
    { type: 'run_cart_test', count: 5, failure: 'cart_result_unavailable' },
    { type: 'run_checkout_start_test', count: 6, failure: undefined },
  ] as const)(
    'short-circuits mismatched $type results without inventing success',
    async ({ type, count, failure }) => {
      const harness = createHarness(
        [category()],
        [{ overrides: { [type]: { type: 'capture', requestedEvidence: [] } } }],
      );
      const output = await orchestrateMultipleRouteJourney(
        { authorizedUrl },
        harness.dependencies,
      );
      expect(output.scenarios[0]?.completed).toBe(false);
      expect(output.scenarios[0]?.failure).toBe(failure);
      expect(harness.sessions[0]?.execute).toHaveBeenCalledTimes(count);
      expect(harness.sessions[0]?.close).toHaveBeenCalledOnce();
    },
  );

  it.each([
    { type: 'select_product_variants', result: product(false), count: 3 },
    { type: 'run_add_to_cart', result: addition(false), count: 4 },
    { type: 'run_cart_test', result: cart(false, false), count: 5 },
    { type: 'run_checkout_start_test', result: checkout(false), count: 6 },
  ] as const)(
    'preserves a failed $type observation and does not continue',
    async ({ type, result, count }) => {
      const harness = createHarness(
        [category()],
        [{ overrides: { [type]: result } }],
      );
      const output = await orchestrateMultipleRouteJourney(
        { authorizedUrl },
        harness.dependencies,
      );
      expect(output.scenarios[0]?.completed).toBe(false);
      expect(harness.sessions[0]?.execute).toHaveBeenCalledTimes(count);
    },
  );

  it.each([
    [true, false],
    [false, true],
  ])(
    'preserves cart reachability when item=%s and checkout=%s',
    async (item, control) => {
      const harness = createHarness(
        [category()],
        [{ overrides: { run_cart_test: cart(item, control) } }],
      );
      const output = await orchestrateMultipleRouteJourney(
        { authorizedUrl },
        harness.dependencies,
      );
      expect(output.scenarios[0]?.completed).toBe(true);
      expect(
        output.scenarios[0]?.transitions.find((t) => t.state === 'cart')
          ?.detail,
      ).toBe(`item:${String(item)},checkout:${String(control)}`);
    },
  );

  it.each([
    new BrowserRunnerError(
      'browser_destination_blocked',
      'destination blocked',
    ),
    new BrowserRunnerError('browser_action_blocked', 'stop point blocked'),
    new BrowserRunnerError(
      'browser_environment_blocked',
      'authentication required',
      { environmentReason: 'authentication_required' },
    ),
    Object.assign(new Error('timed out'), { name: 'TimeoutError' }),
    'non-error failure',
  ])(
    'records an action failure, closes its scenario, and continues with a clean route',
    async (cause) => {
      const harness = createHarness(
        [direct(), category()],
        [{ failure: { at: 'select_product_variants', cause } }],
      );
      const output = await orchestrateMultipleRouteJourney(
        { authorizedUrl },
        harness.dependencies,
      );
      expect(output.scenarios[0]).toMatchObject({
        completed: false,
        failure: cause instanceof Error ? cause.message : String(cause),
      });
      expect(output.scenarios[1]?.completed).toBe(true);
      expect(
        harness.sessions.every((s) => s.close.mock.calls.length === 1),
      ).toBe(true);
      expect(harness.events.indexOf('scenario-1:close')).toBeLessThan(
        harness.events.indexOf('scenario-2:create'),
      );
    },
  );

  it('preserves a search-submission destination failure and does not select a product afterward', async () => {
    const harness = createHarness(
      [search()],
      [{ searchFailure: new Error('destination blocked') }],
    );
    const output = await orchestrateMultipleRouteJourney(
      { authorizedUrl, searchQuery: 'Poster' },
      harness.dependencies,
    );
    expect(output.scenarios[0]).toMatchObject({
      completed: false,
      failure: 'destination blocked',
    });
    expect(harness.sessions[0]?.execute).toHaveBeenCalledOnce();
    expect(harness.sessions[0]?.close).toHaveBeenCalledOnce();
  });

  it.each(['navigation', 'discovery'] as const)(
    'propagates %s failure after closing discovery, without starting a scenario',
    async (phase) => {
      const harness = createHarness([direct()]);
      const cause = new Error('discovery failed');
      if (phase === 'navigation')
        harness.discovery.execute.mockRejectedValueOnce(cause);
      else harness.discovery.discoverRoutes.mockRejectedValueOnce(cause);
      await expect(
        orchestrateMultipleRouteJourney(
          { authorizedUrl },
          harness.dependencies,
        ),
      ).rejects.toBe(cause);
      expect(harness.discovery.close).toHaveBeenCalledOnce();
      expect(harness.dependencies.createScenarioSession).not.toHaveBeenCalled();
    },
  );

  it.each(['discovery', 'scenario'] as const)(
    'propagates a %s launch failure without pretending an uncreated session can close',
    async (phase) => {
      const harness = createHarness([direct()]);
      const cause = new Error('launch failed');
      if (phase === 'discovery')
        harness.dependencies.createDiscoverySession.mockRejectedValueOnce(
          cause,
        );
      else
        harness.dependencies.createScenarioSession.mockRejectedValueOnce(cause);
      await expect(
        orchestrateMultipleRouteJourney(
          { authorizedUrl },
          harness.dependencies,
        ),
      ).rejects.toBe(cause);
      expect(harness.sessions).toHaveLength(0);
      expect(harness.discovery.close).toHaveBeenCalledTimes(
        phase === 'discovery' ? 0 : 1,
      );
    },
  );

  it('preserves close failures instead of silently returning an incomplete run', async () => {
    const harness = createHarness([direct(), category()]);
    const cause = new Error('close failed');
    harness.dependencies.createScenarioSession.mockImplementationOnce(
      async () => {
        const session = fakeScenario([], 'failed-close');
        session.close.mockRejectedValueOnce(cause);
        return session;
      },
    );
    await expect(
      orchestrateMultipleRouteJourney({ authorizedUrl }, harness.dependencies),
    ).rejects.toBe(cause);
    expect(harness.dependencies.createScenarioSession).toHaveBeenCalledOnce();
  });

  it('does not mutate discovered candidates', async () => {
    const candidates = [direct(), category()];
    const before = JSON.stringify(candidates);
    deepFreeze(candidates);
    await orchestrateMultipleRouteJourney(
      { authorizedUrl },
      createHarness(candidates).dependencies,
    );
    expect(JSON.stringify(candidates)).toBe(before);
  });
});

function direct(name = 'Poster'): JourneyRouteCandidate {
  return {
    id: 'direct',
    kind: 'direct_product',
    states: ['homepage', 'product_detail'],
    confidence: 1,
    entry: {
      id: 'product',
      targetState: 'product_detail',
      kind: 'link',
      accessibleName: name,
      url: `${authorizedUrl}products/poster`,
      confidence: 1,
      strategy: 'accessible_semantics',
      signals: [],
    },
  };
}

function category(): JourneyRouteCandidate {
  return {
    id: 'category',
    kind: 'category',
    states: completeStates,
    confidence: 1,
    entry: {
      id: 'category-link',
      targetState: 'product_listing',
      kind: 'link',
      accessibleName: 'Catalog',
      url: `${authorizedUrl}catalog`,
      confidence: 1,
      strategy: 'accessible_semantics',
      signals: [],
    },
  };
}

function search(): JourneyRouteCandidate {
  return {
    id: 'search',
    kind: 'search',
    states: completeStates,
    confidence: 1,
  };
}

function createHarness(
  candidates: readonly JourneyRouteCandidate[],
  options: readonly ScenarioOptions[] = [],
) {
  const events: string[] = [];
  const sessions: ReturnType<typeof fakeScenario>[] = [];
  const discovery = {
    execute: vi.fn<RouteDiscoverySession['execute']>(async () => {
      events.push('discovery:goto');
      return { type: 'goto', url: authorizedUrl };
    }),
    discoverRoutes: vi.fn(async () => candidates),
    close: vi.fn(async () => {
      events.push('discovery:close');
    }),
  };
  const dependencies = {
    createDiscoverySession: vi.fn(async () => {
      events.push('discovery:create');
      return discovery;
    }),
    createScenarioSession: vi.fn(async () => {
      const index = sessions.length;
      const name = `scenario-${index + 1}`;
      events.push(`${name}:create`);
      const session = fakeScenario(events, name, options[index]);
      sessions.push(session);
      return session;
    }),
  };
  return { dependencies, discovery, sessions, events };
}

function fakeScenario(
  events: string[],
  name: string,
  options: ScenarioOptions = {},
) {
  let url = 'about:blank';
  let added = false;
  return {
    execute: vi.fn<RouteScenarioSession['execute']>(async (action) => {
      events.push(`${name}:${action.type}`);
      if (options.failure?.at === action.type) throw options.failure.cause;
      let result = options.overrides?.[action.type];
      if (result === undefined) {
        switch (action.type) {
          case 'goto':
            result = { type: 'goto', url: action.target };
            break;
          case 'select_product_variants':
            result = product(true);
            break;
          case 'run_add_to_cart':
            added = true;
            result = addition(true);
            break;
          case 'run_cart_test':
            result = cart(added, true);
            break;
          case 'run_checkout_start_test':
            result = checkout(added);
            break;
        }
      }
      if ('url' in result) url = result.url;
      return result;
    }),
    currentUrl: () => url,
    submitSearch: vi.fn(async (query: string) => {
      events.push(`${name}:search:${query}`);
      if (options.searchFailure !== undefined) throw options.searchFailure;
      if (options.searchAvailable === false) return false;
      url = `${authorizedUrl}catalog`;
      return true;
    }),
    observeProductListing: vi.fn(
      async (previous?: ProductListingObservation) => {
        events.push(
          `${name}:listing:${previous === undefined ? 'baseline' : 'verify'}`,
        );
        if (previous === undefined)
          return { reached: false, productCount: 0, signature: 'homepage' };
        if (options.listingFailure !== undefined) throw options.listingFailure;
        return (
          options.listing ?? {
            reached: true,
            productCount: 1,
            signature: 'catalog',
          }
        );
      },
    ),
    close: vi.fn(async () => {
      events.push(`${name}:close`);
    }),
  };
}

function product(
  selected: boolean,
): Extract<BrowserActionResult, { type: 'select_product_variants' }> {
  return {
    type: 'select_product_variants',
    url: `${authorizedUrl}products/poster`,
    results: {
      productName: 'Poster',
      productSelected: selected,
      selections: [],
      unresolvedRequiredGroups: [],
      interactionMode: 'pointer',
      keyboardOperations: [],
      keyboardOverlayChecks: [],
    },
  };
}
function addition(
  confirmed: boolean,
): Extract<BrowserActionResult, { type: 'run_add_to_cart' }> {
  const snapshot = {
    cart: { present: true, text: 'Cart' },
    feedback: { present: true, text: 'Added' },
  };
  return {
    type: 'run_add_to_cart',
    url: `${authorizedUrl}products/poster`,
    results: {
      confirmed,
      feedbackCommunicated: true,
      interactionMode: 'pointer',
      before: snapshot,
      after: snapshot,
    },
  };
}
function cart(
  itemPresent: boolean,
  controlPresent: boolean,
): Extract<BrowserActionResult, { type: 'run_cart_test' }> {
  return {
    type: 'run_cart_test',
    url: `${authorizedUrl}cart`,
    results: {
      productName: 'Poster',
      itemPresent,
      quantity: { present: true },
      price: { present: true },
      actions: [],
      checkout: { present: controlPresent },
      complete: true,
      interactionMode: 'pointer',
    },
  };
}
function checkout(
  reached: boolean,
): Extract<BrowserActionResult, { type: 'run_checkout_start_test' }> {
  return {
    type: 'run_checkout_start_test',
    url: `${authorizedUrl}checkout`,
    results: {
      beforeUrl: `${authorizedUrl}cart`,
      afterUrl: `${authorizedUrl}checkout`,
      reached,
      contentPresent: reached,
      heading: 'Checkout',
      formPresent: true,
      interactiveControlCount: 2,
      communicated: true,
      communicationMethod: 'navigation',
      interactionMode: 'pointer',
    },
  };
}
function deepFreeze(value: unknown): void {
  if (value !== null && typeof value === 'object') {
    Object.values(value).forEach(deepFreeze);
    Object.freeze(value);
  }
}
