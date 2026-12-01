import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { convertKeyboardJourneyFailureToFinding } from '../../src/audit/index.js';
import type { EvidenceRecord } from '../../src/evidence/index.js';
import { parseProtocolYaml } from '../../src/protocol/index.js';
import { cartKeyboardTransitionFailures } from '../../src/run/browser-audit-executor.js';

const protocol = parseProtocolYaml(
  readFileSync(
    fileURLToPath(
      new URL('../../protocols/ecommerce-desktop.yaml', import.meta.url),
    ),
    'utf8',
  ),
  { environment: { AUDIT_BASE_URL: 'https://shop.example/' } },
);
const test = protocol.tests[0]!;

describe('keyboard-only purchase journey finding', () => {
  it('does not treat optional minicart details as a keyboard failure', () => {
    expect(
      cartKeyboardTransitionFailures({
        productName: 'Catalog item',
        itemPresent: true,
        quantity: { present: false },
        price: { present: false },
        actions: [],
        checkout: { present: true, name: 'Checkout' },
        complete: false,
        interactionMode: 'keyboard',
        keyboardOperation: {
          reached: true,
          activated: true,
          keys: ['Tab', 'Enter'],
          activationKey: 'Enter',
        },
      }),
    ).toEqual([]);
  });

  it('reports missing required cart transition signals separately', () => {
    expect(
      cartKeyboardTransitionFailures({
        productName: 'Catalog item',
        itemPresent: false,
        quantity: { present: false },
        price: { present: false },
        actions: [],
        checkout: { present: false },
        complete: false,
        interactionMode: 'keyboard',
      }),
    ).toEqual(['cart_item_not_present', 'checkout_control_not_present']);
  });

  it('reports a blocking transition with behavioral evidence', () => {
    const finding = convertKeyboardJourneyFailureToFinding({
      protocol,
      test,
      evidence: evidence(),
      transition: 'checkout_start',
      failures: ['checkout_control_unreachable', 'checkout_not_reached'],
      createId: () => 'finding_keyboard_checkout',
    });

    expect(finding).toMatchObject({
      id: 'finding_keyboard_checkout',
      finalPriority: 'critical',
      technicalImpact: 'serious',
      journeyImpact: 'blocking',
      status: 'confirmed_behavioral',
      scientificProvenance: {
        category: 'keyboard_navigation',
        wcagCriteria: ['2.1.1', '2.4.3'],
      },
      evidenceIds: ['evidence_keyboard'],
      detectors: [{ name: 'keyboard-only-purchase-journey' }],
    });
  });

  it('does not report a successful transition', () => {
    expect(
      convertKeyboardJourneyFailureToFinding({
        protocol,
        test,
        evidence: evidence(),
        transition: 'cart',
        failures: [],
      }),
    ).toBeUndefined();
  });

  it('keeps exhausted traversal as review instead of a confirmed barrier', () => {
    const finding = convertKeyboardJourneyFailureToFinding({
      protocol,
      test,
      evidence: evidence(),
      transition: 'cart',
      failures: ['cart_link_unreachable', 'cart_link_not_activated'],
      disposition: 'requires_human_review',
      createId: () => 'finding_keyboard_cart_review',
    });

    expect(finding).toMatchObject({
      status: 'requires_human_review',
      finalPriority: 'medium',
      technicalImpact: 'moderate',
      journeyImpact: 'none',
      confidence: 0.5,
    });
    expect(finding?.title).toContain('requires review');
    expect(finding?.observed).toContain('traversal budget ended');
  });

  it('records an unobserved prerequisite as coverage blocked, not a critical defect', () => {
    const finding = convertKeyboardJourneyFailureToFinding({
      protocol,
      test,
      evidence: evidence(),
      transition: 'product_and_variants',
      failures: ['prerequisite_stage_not_observed:homepage'],
      disposition: 'environment_blocked',
      createId: () => 'finding_unobserved_transition',
    });

    expect(finding).toMatchObject({
      status: 'environment_blocked',
      finalPriority: 'low',
      technicalImpact: 'minor',
      journeyImpact: 'none',
      confidence: 0,
    });
    expect(finding?.title).toContain('could not be evaluated');
  });
});

function evidence(): EvidenceRecord {
  return {
    schemaVersion: '0.1',
    id: 'evidence_keyboard',
    kind: 'visible_interactive_elements',
    source: { type: 'browser', tool: 'playwright' },
    capturedAt: '2026-08-25T12:00:00.000Z',
    runId: 'run_keyboard',
    testId: test.id,
    page: {
      id: 'page_cart',
      url: 'https://shop.example/cart',
      journeyStage: 'cart',
    },
    action: { sequence: 1, type: 'run_checkout_start_test' },
    artifacts: [],
    redaction: { status: 'not_required' },
  };
}
