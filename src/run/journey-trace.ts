import type {
  BrowserActionDefinition,
  JourneyStage,
} from '../protocol/types.js';

export interface JourneyTransitionReference {
  readonly id: string;
  readonly sequence: number;
  readonly fromStage: JourneyStage;
  readonly toStage: JourneyStage;
}

/**
 * Assigns every observation made after a state-changing action to one stable
 * journey transition. The reference correlates evidence; it never duplicates
 * the underlying artifacts.
 */
export class JourneyTraceTracker {
  readonly #testId: string;
  #stage: JourneyStage;
  #sequence = 0;
  #current: JourneyTransitionReference | undefined;

  constructor(testId: string, initialStage: JourneyStage) {
    this.#testId = testId;
    this.#stage = initialStage;
  }

  observe(
    action: BrowserActionDefinition,
    transitionObserved = true,
  ): JourneyTransitionReference {
    const nextStage = stageAfter(action, this.#stage, transitionObserved);
    if (
      this.#current === undefined ||
      nextStage !== this.#stage ||
      beginsExplicitTransition(action)
    ) {
      this.#sequence += 1;
      this.#current = {
        id: `${this.#testId}:transition:${this.#sequence}`,
        sequence: this.#sequence,
        fromStage: this.#stage,
        toStage: nextStage,
      };
    }
    this.#stage = nextStage;
    return this.#current;
  }

  get stage(): JourneyStage {
    return this.#stage;
  }
}

function beginsExplicitTransition(action: BrowserActionDefinition): boolean {
  return (
    action.type === 'goto' ||
    action.type === 'select_product_variants' ||
    action.type === 'run_add_to_cart' ||
    action.type === 'run_cart_test' ||
    action.type === 'run_checkout_start_test'
  );
}

function stageAfter(
  action: BrowserActionDefinition,
  currentStage: JourneyStage,
  transitionObserved: boolean,
): JourneyStage {
  if (action.type === 'goto' && isJourneyStage(action.target)) {
    return action.target;
  }
  if (!transitionObserved) return currentStage;
  switch (action.type) {
    case 'select_product_variants':
      return 'product_detail';
    case 'run_add_to_cart':
      return 'add_to_cart';
    case 'run_cart_test':
      return 'cart';
    case 'run_checkout_start_test':
      return 'checkout_start';
    default:
      return currentStage;
  }
}

function isJourneyStage(value: string): value is JourneyStage {
  return [
    'homepage',
    'navigation_or_search',
    'product_listing',
    'product_detail',
    'add_to_cart',
    'cart',
    'checkout_start',
  ].includes(value);
}
