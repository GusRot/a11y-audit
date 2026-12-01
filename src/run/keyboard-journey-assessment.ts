import type { BrowserActionResult } from '../browser/browser-runner.js';
import type {
  BrowserActionDefinition,
  JourneyStage,
} from '../protocol/types.js';

export interface KeyboardJourneyAssessment {
  readonly transition: string;
  readonly failures: readonly string[];
  readonly disposition:
    'confirmed_behavioral' | 'environment_blocked' | 'requires_human_review';
}

/** Interprets recorded actions and observations without operating the browser. */
export function assessKeyboardJourney(
  action: BrowserActionDefinition,
  result: BrowserActionResult,
  stageBefore: JourneyStage,
): KeyboardJourneyAssessment | undefined {
  if (
    action.type === 'select_product_variants' &&
    action.interactionMode === 'keyboard' &&
    result.type === 'select_product_variants'
  ) {
    const exhausted = result.results.keyboardOperations.some(
      (operation) => operation.terminationReason === 'maximum_steps_exhausted',
    );
    return {
      transition: 'product_and_variants',
      disposition: exhausted ? 'requires_human_review' : 'confirmed_behavioral',
      failures: [
        ...(result.results.productSelected ? [] : ['product_not_opened']),
        ...result.results.unresolvedRequiredGroups.map(
          (group) => `variant_not_operated:${group}`,
        ),
        ...((!result.results.productSelected ||
          result.results.unresolvedRequiredGroups.length > 0) &&
        result.results.keyboardOperations.some(
          (operation) => !operation.reached || !operation.activated,
        )
          ? ['keyboard_target_unreachable']
          : []),
        ...result.results.keyboardOverlayChecks.flatMap((check) => [
          ...(check.opened ? [] : [`${check.kind}_not_opened`]),
          ...(check.kind !== 'menu' || check.arrowOperated
            ? []
            : [`${check.kind}_arrow_not_operated`]),
          ...(check.dismissed ? [] : [`${check.kind}_not_dismissed`]),
          ...(check.triggered === false || check.focusReturned
            ? []
            : [`${check.kind}_focus_not_returned`]),
        ]),
      ],
    };
  }
  if (
    action.type === 'run_add_to_cart' &&
    action.interactionMode === 'keyboard' &&
    result.type === 'run_add_to_cart'
  ) {
    if (stageBefore !== 'product_detail') {
      return unobservedJourneyTransition('add_to_cart', stageBefore);
    }
    return {
      transition: 'add_to_cart',
      disposition: 'confirmed_behavioral',
      failures: [
        ...(result.results.keyboardOperation?.reached === true
          ? []
          : ['control_unreachable']),
        ...(result.results.keyboardOperation?.activated === true
          ? []
          : ['control_not_activated']),
      ],
    };
  }
  if (
    action.type === 'run_cart_test' &&
    action.interactionMode === 'keyboard' &&
    result.type === 'run_cart_test'
  ) {
    if (stageBefore === 'cart') {
      // A configured goto already reached this state. Observe the cart without
      // claiming that its entry transition was traversed by keyboard.
      return undefined;
    }
    if (stageBefore !== 'add_to_cart') {
      return unobservedJourneyTransition('cart', stageBefore);
    }
    const exhausted =
      result.results.keyboardOperation?.terminationReason ===
      'maximum_steps_exhausted';
    return {
      transition: 'cart',
      disposition: exhausted ? 'requires_human_review' : 'confirmed_behavioral',
      failures: cartKeyboardTransitionFailures(result.results),
    };
  }
  if (
    action.type === 'run_checkout_start_test' &&
    action.interactionMode === 'keyboard' &&
    result.type === 'run_checkout_start_test'
  ) {
    if (stageBefore !== 'cart') {
      return unobservedJourneyTransition('checkout_start', stageBefore);
    }
    return {
      transition: 'checkout_start',
      disposition: 'confirmed_behavioral',
      failures: [
        ...(result.results.keyboardOperation?.reached === true
          ? []
          : ['checkout_control_unreachable']),
        ...(result.results.keyboardOperation?.activated === true
          ? []
          : ['checkout_control_not_activated']),
        ...(result.results.reached ? [] : ['checkout_not_reached']),
      ],
    };
  }
  return undefined;
}

export function cartKeyboardTransitionFailures(
  results: Extract<BrowserActionResult, { type: 'run_cart_test' }>['results'],
): readonly string[] {
  return [
    ...(results.keyboardOperation !== undefined &&
    !results.keyboardOperation.reached
      ? ['cart_link_unreachable']
      : []),
    ...(results.keyboardOperation !== undefined &&
    !results.keyboardOperation.activated
      ? ['cart_link_not_activated']
      : []),
    ...(results.itemPresent ? [] : ['cart_item_not_present']),
    ...(results.checkout.present ? [] : ['checkout_control_not_present']),
  ];
}

function unobservedJourneyTransition(
  transition: string,
  stageBefore: JourneyStage,
) {
  return {
    transition,
    disposition: 'environment_blocked' as const,
    failures: [`prerequisite_stage_not_observed:${stageBefore}`],
  };
}

export function journeyTransitionObserved(
  action: BrowserActionDefinition,
  result: BrowserActionResult,
): boolean {
  if (
    action.type === 'select_product_variants' &&
    result.type === 'select_product_variants'
  ) {
    return result.results.productSelected;
  }
  if (action.type === 'run_add_to_cart' && result.type === 'run_add_to_cart') {
    return (
      result.results.confirmed ||
      result.results.keyboardOperation?.activated === true
    );
  }
  if (action.type === 'run_cart_test' && result.type === 'run_cart_test') {
    return (
      result.results.complete ||
      result.results.keyboardOperation?.activated === true
    );
  }
  if (
    action.type === 'run_checkout_start_test' &&
    result.type === 'run_checkout_start_test'
  ) {
    return result.results.reached;
  }
  return true;
}
