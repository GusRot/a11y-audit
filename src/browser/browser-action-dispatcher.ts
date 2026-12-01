import type { BrowserActionDefinition } from '../protocol/types.js';
import type { BrowserActionResult } from './browser-runner.js';
import type { BrowserActionCapabilities } from './browser-action-capabilities.js';
import { executeNavigationInteraction } from './navigation-interaction-handler.js';
import { executeObservationAction } from './observation-action-handler.js';
import { executeAuditAction } from './audit-action-handler.js';
import { executePurchaseJourneyAction } from './purchase-journey-handler.js';

export async function dispatchBrowserAction(
  action: BrowserActionDefinition,
  capabilities: BrowserActionCapabilities,
): Promise<BrowserActionResult> {
  switch (action.type) {
    case 'goto':
    case 'focus':
    case 'press':
    case 'press_repeatedly':
    case 'click':
    case 'type':
    case 'wait':
    case 'wait_for_selector':
      return executeNavigationInteraction(action, capabilities.interaction);
    case 'capture':
    case 'capture_focus':
    case 'capture_screen_reader_announcement':
    case 'capture_dom':
    case 'capture_accessibility_tree':
    case 'take_screenshot':
    case 'start_dom_observation':
    case 'capture_dom_changes':
      return executeObservationAction(action, capabilities.observation);
    case 'run_axe':
    case 'run_dom_rules':
    case 'run_modal_focus_test':
    case 'run_keyboard_navigation_test':
    case 'run_visible_focus_test':
    case 'run_dynamic_content_test':
    case 'run_transactional_components_test':
      return executeAuditAction(action, capabilities.audit);
    case 'select_product_variants':
    case 'run_add_to_cart':
    case 'run_cart_test':
    case 'run_checkout_start_test':
      return executePurchaseJourneyAction(action, capabilities.purchase);
  }
}
