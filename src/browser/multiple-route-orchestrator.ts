import {
  MultipleRouteJourneyPlanner,
  type JourneyRouteCandidate,
  type PlannedJourneyScenario,
} from '../journey/route-planner.js';
import type { BrowserActionDefinition } from '../protocol/types.js';
import type { BrowserActionResult } from './browser-runner.js';
import type { ProductListingObservation } from './product-listing-observer.js';
import type {
  MultipleRouteJourneyResult,
  MultipleRouteScenarioResult,
  MultipleRouteTransitionResult,
} from './multiple-route-journey.js';

type RouteAction = Extract<
  BrowserActionDefinition,
  {
    type:
      | 'goto'
      | 'select_product_variants'
      | 'run_add_to_cart'
      | 'run_cart_test'
      | 'run_checkout_start_test';
  }
>;

export interface RouteDiscoverySession {
  execute(
    action: Extract<RouteAction, { type: 'goto' }>,
  ): Promise<BrowserActionResult>;
  discoverRoutes(): Promise<readonly JourneyRouteCandidate[]>;
  close(): Promise<void>;
}

export interface RouteScenarioSession {
  execute(action: RouteAction): Promise<BrowserActionResult>;
  currentUrl(): string;
  submitSearch(query: string): Promise<boolean>;
  observeProductListing(
    previous?: ProductListingObservation,
  ): Promise<ProductListingObservation>;
  close(): Promise<void>;
}

export interface MultipleRouteJourneyDependencies {
  readonly createDiscoverySession: () => Promise<RouteDiscoverySession>;
  readonly createScenarioSession: () => Promise<RouteScenarioSession>;
}

export async function orchestrateMultipleRouteJourney(
  input: { readonly authorizedUrl: string; readonly searchQuery?: string },
  dependencies: MultipleRouteJourneyDependencies,
): Promise<MultipleRouteJourneyResult> {
  const discoveryRunner = await dependencies.createDiscoverySession();
  let candidates: readonly JourneyRouteCandidate[];
  try {
    await discoveryRunner.execute({
      type: 'goto',
      target: input.authorizedUrl,
      risk: 'safe',
    });
    candidates = await discoveryRunner.discoverRoutes();
  } finally {
    await discoveryRunner.close();
  }

  const plan = new MultipleRouteJourneyPlanner().plan(candidates);
  const scenarios: MultipleRouteScenarioResult[] = [];
  const fallbackQuery = candidates.find(
    (candidate) => candidate.kind === 'direct_product',
  )?.entry?.accessibleName;
  for (const scenario of plan.scenarios) {
    const runner = await dependencies.createScenarioSession();
    try {
      scenarios.push(
        await runPlannedRouteScenario(
          runner,
          input.authorizedUrl,
          scenario,
          input.searchQuery ?? fallbackQuery,
        ),
      );
    } finally {
      await runner.close();
    }
  }
  return {
    discoveredRouteIds: candidates.map((candidate) => candidate.id),
    rejectedRouteIds: plan.rejectedRouteIds,
    scenarios,
  };
}

async function runPlannedRouteScenario(
  runner: RouteScenarioSession,
  authorizedUrl: string,
  scenario: PlannedJourneyScenario,
  searchQuery: string | undefined,
): Promise<MultipleRouteScenarioResult> {
  const transitions: MultipleRouteTransitionResult[] = [];
  const record = (
    state: MultipleRouteTransitionResult['state'],
    reached: boolean,
    detail?: string,
  ) => {
    transitions.push({
      state,
      reached,
      url: runner.currentUrl(),
      ...(detail === undefined ? {} : { detail }),
    });
  };
  try {
    await runner.execute({
      type: 'goto',
      target: authorizedUrl,
      risk: 'safe',
    });
    record('homepage', true);

    if (scenario.purpose === 'direct_probe') {
      const productUrl = scenario.route.entry?.url;
      if (productUrl === undefined) {
        record('product_detail', false, 'product_url_unavailable');
        return scenarioResult(scenario, transitions, false);
      }
      await runner.execute({ type: 'goto', target: productUrl, risk: 'safe' });
      const product = await runner.execute({
        type: 'select_product_variants',
        risk: 'safe',
      });
      const reached =
        product.type === 'select_product_variants' &&
        product.results.productSelected;
      record('product_detail', reached);
      return scenarioResult(scenario, transitions, reached);
    }

    const listingBefore = await runner.observeProductListing();
    if (scenario.route.kind === 'search') {
      if (searchQuery === undefined) {
        record('navigation_or_search', false, 'search_query_unavailable');
        return scenarioResult(scenario, transitions, false);
      }
      if (!(await runner.submitSearch(searchQuery))) {
        record('navigation_or_search', false, 'searchbox_unavailable');
        return scenarioResult(scenario, transitions, false);
      }
      record('navigation_or_search', true, `query:${searchQuery}`);
    } else {
      const url = scenario.route.entry?.url;
      if (url === undefined) {
        record('navigation_or_search', false, 'category_url_unavailable');
        return scenarioResult(scenario, transitions, false);
      }
      await runner.execute({ type: 'goto', target: url, risk: 'safe' });
      record('navigation_or_search', true, 'category');
    }
    const listing = await runner.observeProductListing(listingBefore);
    const listingReached =
      listing.reached && listing.signature !== listingBefore.signature;
    record(
      'product_listing',
      listingReached,
      listingReached
        ? `visible_product_links:${listing.productCount}`
        : listing.reached
          ? 'product_listing_unchanged'
          : 'product_listing_not_observed',
    );
    if (!listingReached) return scenarioResult(scenario, transitions, false);

    const product = await runner.execute({
      type: 'select_product_variants',
      risk: 'safe',
    });
    const productReached =
      product.type === 'select_product_variants' &&
      product.results.productSelected;
    record('product_detail', productReached);
    if (!productReached) return scenarioResult(scenario, transitions, false);

    const addition = await runner.execute({
      type: 'run_add_to_cart',
      risk: 'safe',
    });
    if (addition.type !== 'run_add_to_cart' || !addition.results.confirmed) {
      return scenarioResult(scenario, transitions, false, 'add_to_cart_failed');
    }
    const cart = await runner.execute({
      type: 'run_cart_test',
      risk: 'safe',
    });
    const cartReached =
      cart.type === 'run_cart_test' &&
      (cart.results.itemPresent || cart.results.checkout.present);
    record(
      'cart',
      cartReached,
      cart.type === 'run_cart_test'
        ? `item:${String(cart.results.itemPresent)},checkout:${String(cart.results.checkout.present)}`
        : 'cart_result_unavailable',
    );
    if (!cartReached) return scenarioResult(scenario, transitions, false);

    const checkout = await runner.execute({
      type: 'run_checkout_start_test',
      risk: 'safe',
    });
    const checkoutReached =
      checkout.type === 'run_checkout_start_test' && checkout.results.reached;
    record('checkout_start', checkoutReached);
    return scenarioResult(scenario, transitions, checkoutReached);
  } catch (cause) {
    return scenarioResult(
      scenario,
      transitions,
      false,
      cause instanceof Error ? cause.message : String(cause),
    );
  }
}

function scenarioResult(
  scenario: PlannedJourneyScenario,
  transitions: readonly MultipleRouteTransitionResult[],
  completed: boolean,
  failure?: string,
): MultipleRouteScenarioResult {
  const firstFailed = transitions.find((transition) => !transition.reached);
  const resolvedFailure = failure ?? firstFailed?.detail;
  return {
    purpose: scenario.purpose,
    routeKind: scenario.route.kind,
    routeId: scenario.route.id,
    completed,
    transitions,
    ...(!completed && resolvedFailure !== undefined
      ? { failure: resolvedFailure }
      : {}),
  };
}
