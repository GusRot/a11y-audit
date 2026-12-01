import { describe, expect, expectTypeOf, it } from 'vitest';

import type { BrowserActionResult } from '../../src/browser/browser-runner.js';
import { ACTION_PRIMITIVE_CATALOG } from '../../src/protocol/action-primitives.js';
import type { BrowserActionDefinition } from '../../src/protocol/types.js';
import {
  BrowserEvidenceCollector,
  isObservableBrowserValue,
} from '../../src/run/browser-evidence-collector.js';
import * as publicRun from '../../src/run/index.js';

// Independent characterization of the observation boundary before cleanup.
const observedTypes = [
  'press_repeatedly',
  'capture_focus',
  'capture_screen_reader_announcement',
  'capture_dom',
  'capture_accessibility_tree',
  'take_screenshot',
  'capture_dom_changes',
  'run_modal_focus_test',
  'run_keyboard_navigation_test',
  'run_visible_focus_test',
  'run_dynamic_content_test',
  'select_product_variants',
  'run_add_to_cart',
  'run_cart_test',
  'run_checkout_start_test',
  'run_transactional_components_test',
] as const;

describe('browser observation classification', () => {
  it.each(
    Object.entries(ACTION_PRIMITIVE_CATALOG)
      .filter(([, definition]) =>
        definition.executors.some(
          (executor) => executor === 'scripted_browser',
        ),
      )
      .map(([type]) => type),
  )('preserves observation eligibility for %s', (type) => {
    const expected = observedTypes.some((observed) => observed === type);
    expect(isObservableBrowserValue({ type })).toBe(expected);
    expect(isObservableBrowserValue({ type, risk: 'safe' })).toBe(expected);
    expect(
      isObservableBrowserValue({ type, url: 'https://store.example/' }),
    ).toBe(expected);
  });

  it.each(['unknown', '', 'CAPTURE_DOM'])(
    'does not classify unknown kinds: %s',
    (type) => {
      expect(isObservableBrowserValue({ type })).toBe(false);
    },
  );

  it('preserves action and result union narrowing without validating payloads', () => {
    assertObservationTypes(
      { type: 'capture_dom', target: 'main', risk: 'safe' },
      {
        type: 'capture_dom',
        html: '<main>Catalog</main>',
        url: 'https://store.example/',
      },
    );
  });

  it('preserves the public collector identity without exporting its classifier', () => {
    expect(publicRun.BrowserEvidenceCollector).toBe(BrowserEvidenceCollector);
    expect('isObservableBrowserValue' in publicRun).toBe(false);
  });
});

function assertObservationTypes(
  action: BrowserActionDefinition,
  result: BrowserActionResult,
) {
  type ObservedType = (typeof observedTypes)[number];
  expect(isObservableBrowserValue(action)).toBe(true);
  expect(isObservableBrowserValue(result)).toBe(true);
  if (isObservableBrowserValue(action)) {
    expectTypeOf(action).toEqualTypeOf<
      Extract<BrowserActionDefinition, { type: ObservedType }>
    >();
  }
  if (isObservableBrowserValue(result)) {
    expectTypeOf(result).toEqualTypeOf<
      Extract<BrowserActionResult, { type: ObservedType }>
    >();
  }
}
