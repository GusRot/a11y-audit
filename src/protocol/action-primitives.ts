import type {
  AutomatedActionDefinition,
  BrowserActionDefinition,
} from './types.js';

export type ActionPrimitive =
  AutomatedActionDefinition['type'] | BrowserActionDefinition['type'];

export type ActionPrimitiveKind =
  'navigation' | 'interaction' | 'synchronization' | 'observation' | 'audit';

export type ActionPrimitiveExecutor = 'automated' | 'scripted_browser';

export interface ActionPrimitiveDefinition {
  readonly executors: readonly ActionPrimitiveExecutor[];
  readonly kind: ActionPrimitiveKind;
  readonly description: string;
}

/**
 * Closed runtime catalog of operations that a protocol may request.
 *
 * Entries describe capabilities, not implementations. The browser runner must
 * dispatch by primitive name and must never evaluate code supplied by a YAML
 * protocol. `satisfies` makes additions to the action union fail typechecking
 * until this catalog is deliberately reviewed and updated.
 */
export const ACTION_PRIMITIVE_CATALOG = {
  goto: {
    executors: ['scripted_browser'],
    kind: 'navigation',
    description: 'Navigate to a configured journey input or approved URL.',
  },
  focus: {
    executors: ['scripted_browser'],
    kind: 'interaction',
    description: 'Move focus to a selected element.',
  },
  press: {
    executors: ['scripted_browser'],
    kind: 'interaction',
    description: 'Press one keyboard key, optionally on a selected element.',
  },
  press_repeatedly: {
    executors: ['scripted_browser'],
    kind: 'interaction',
    description: 'Press a key up to a bounded number of times.',
  },
  click: {
    executors: ['scripted_browser'],
    kind: 'interaction',
    description: 'Activate a selected element with a pointer click.',
  },
  type: {
    executors: ['scripted_browser'],
    kind: 'interaction',
    description: 'Type a value obtained from a resolved journey input.',
  },
  wait: {
    executors: ['scripted_browser'],
    kind: 'synchronization',
    description: 'Wait for a bounded duration.',
  },
  wait_for_selector: {
    executors: ['scripted_browser'],
    kind: 'synchronization',
    description: 'Wait for a selected element to reach an expected state.',
  },
  capture: {
    executors: ['scripted_browser'],
    kind: 'observation',
    description: 'Request one or more supported evidence kinds.',
  },
  run_axe: {
    executors: ['automated', 'scripted_browser'],
    kind: 'audit',
    description: 'Run axe using declared tags, rules, and exclusions.',
  },
  run_dom_rules: {
    executors: ['scripted_browser'],
    kind: 'audit',
    description: 'Run the closed catalog of deterministic DOM and ARIA rules.',
  },
  capture_focus: {
    executors: ['scripted_browser'],
    kind: 'observation',
    description: 'Capture the currently focused element.',
  },
  capture_screen_reader_announcement: {
    executors: ['scripted_browser'],
    kind: 'observation',
    description:
      'Capture the current virtual screen reader item and spoken logs.',
  },
  capture_dom: {
    executors: ['scripted_browser'],
    kind: 'observation',
    description: 'Capture a bounded DOM fragment for a selected element.',
  },
  capture_accessibility_tree: {
    executors: ['scripted_browser'],
    kind: 'observation',
    description: 'Capture an accessibility snapshot for the page or target.',
  },
  take_screenshot: {
    executors: ['scripted_browser'],
    kind: 'observation',
    description: 'Capture a page or selected-element screenshot.',
  },
  start_dom_observation: {
    executors: ['scripted_browser'],
    kind: 'observation',
    description: 'Start a bounded observation window for DOM and ARIA changes.',
  },
  capture_dom_changes: {
    executors: ['scripted_browser'],
    kind: 'observation',
    description: 'Stop the active observation window and capture its changes.',
  },
  run_modal_focus_test: {
    executors: ['scripted_browser'],
    kind: 'audit',
    description:
      'Verify initial focus, containment, and restoration for a declared modal.',
  },
  run_keyboard_navigation_test: {
    executors: ['scripted_browser'],
    kind: 'audit',
    description:
      'Verify declared main-navigation targets, submenu operation, and focus progress.',
  },
  run_visible_focus_test: {
    executors: ['scripted_browser'],
    kind: 'audit',
    description:
      'Capture a declared element before and after focus for conservative visual checks.',
  },
  run_dynamic_content_test: {
    executors: ['scripted_browser'],
    kind: 'audit',
    description:
      'Activate a declared control and verify semantic communication of changed content.',
  },
  select_product_variants: {
    executors: ['scripted_browser'],
    kind: 'interaction',
    description:
      'Select a configured product and required native or ARIA variants.',
  },
  run_add_to_cart: {
    executors: ['scripted_browser'],
    kind: 'interaction',
    description:
      'Activate add to cart and confirm a cart or feedback state change.',
  },
  run_cart_test: {
    executors: ['scripted_browser'],
    kind: 'audit',
    description:
      'Observe the configured item, quantity, price, cart actions, and checkout control.',
  },
  run_checkout_start_test: {
    executors: ['scripted_browser'],
    kind: 'audit',
    description:
      'Reach and observe the first checkout step without filling or submitting it.',
  },
  run_transactional_components_test: {
    executors: ['scripted_browser'],
    kind: 'audit',
    description:
      'Exercise discovered filters, sorting, carousel, pagination, product selectors, and quantity controls.',
  },
} as const satisfies Readonly<
  Record<ActionPrimitive, ActionPrimitiveDefinition>
>;

export const ACTION_PRIMITIVES = Object.freeze(
  Object.keys(ACTION_PRIMITIVE_CATALOG) as ActionPrimitive[],
);

export function isActionPrimitive(value: string): value is ActionPrimitive {
  return Object.hasOwn(ACTION_PRIMITIVE_CATALOG, value);
}

export function getActionPrimitiveDefinition(
  primitive: ActionPrimitive,
): ActionPrimitiveDefinition {
  return ACTION_PRIMITIVE_CATALOG[primitive];
}
