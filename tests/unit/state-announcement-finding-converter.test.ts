import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import {
  convertAddToCartAnnouncementFailureToFinding,
  convertCheckoutStartAnnouncementFailureToFinding,
} from '../../src/audit/index.js';
import type { EvidenceRecord } from '../../src/evidence/index.js';
import { parseProtocolYaml } from '../../src/protocol/index.js';

const protocolPath = fileURLToPath(
  new URL('../../protocols/ecommerce-desktop.yaml', import.meta.url),
);
const protocol = parseProtocolYaml(readFileSync(protocolPath, 'utf8'), {
  environment: { AUDIT_BASE_URL: 'https://shop.example/' },
});
const test = protocol.tests[0]!;

describe('relevant state announcement findings', () => {
  it('reports a confirmed cart change without live feedback', () => {
    const finding = convertAddToCartAnnouncementFailureToFinding({
      protocol,
      test,
      evidence: evidence('run_add_to_cart'),
      results: {
        interactionMode: 'pointer',
        confirmed: true,
        feedbackCommunicated: false,
        before: {
          cart: { present: true, text: 'Cart 0' },
          feedback: { present: true, text: '' },
        },
        after: {
          cart: { present: true, text: 'Cart 1' },
          feedback: { present: true, text: 'Added' },
        },
      },
      createId: () => 'finding_cart_announcement',
    });

    expect(finding).toMatchObject({
      id: 'finding_cart_announcement',
      status: 'confirmed_behavioral',
      technicalImpact: 'serious',
      journeyImpact: 'major',
      scientificProvenance: {
        category: 'dynamic_content',
        wcagCriteria: ['4.1.3'],
      },
      detectors: [{ name: 'relevant-state-announcement' }],
      evidenceIds: ['evidence_state'],
    });
  });

  it('does not report cart changes with communicated feedback', () => {
    expect(
      convertAddToCartAnnouncementFailureToFinding({
        protocol,
        test,
        evidence: evidence('run_add_to_cart'),
        results: {
          interactionMode: 'pointer',
          confirmed: true,
          feedbackCommunicated: true,
          before: {
            cart: { present: true, text: 'Cart 0' },
            feedback: { present: true, text: '' },
          },
          after: {
            cart: { present: true, text: 'Cart 1' },
            feedback: { present: true, text: 'Added' },
          },
        },
      }),
    ).toBeUndefined();
  });

  it('does not require a live region when adding to cart navigates', () => {
    expect(
      convertAddToCartAnnouncementFailureToFinding({
        protocol,
        test,
        evidence: evidence('run_add_to_cart'),
        results: {
          interactionMode: 'keyboard',
          confirmed: true,
          feedbackCommunicated: false,
          beforeUrl: 'https://shop.example/product',
          afterUrl: 'https://shop.example/cart',
          before: {
            cart: { present: true, text: 'Cart 0' },
            feedback: { present: false, text: '' },
          },
          after: {
            cart: { present: false, text: '' },
            feedback: { present: false, text: '' },
          },
        },
      }),
    ).toBeUndefined();
  });

  it('reports an SPA checkout step without navigation, focus, or live semantics', () => {
    const finding = convertCheckoutStartAnnouncementFailureToFinding({
      protocol,
      test,
      evidence: evidence('run_checkout_start_test'),
      results: {
        interactionMode: 'pointer',
        beforeUrl: 'https://shop.example/cart',
        afterUrl: 'https://shop.example/cart',
        reached: true,
        contentPresent: true,
        heading: 'Checkout',
        formPresent: true,
        interactiveControlCount: 2,
        communicated: false,
        communicationMethod: 'none',
      },
      createId: () => 'finding_checkout_announcement',
    });

    expect(finding).toMatchObject({
      id: 'finding_checkout_announcement',
      status: 'confirmed_behavioral',
      component: { name: 'checkout_step_communication' },
    });
  });
});

function evidence(
  action: 'run_add_to_cart' | 'run_checkout_start_test',
): EvidenceRecord {
  return {
    schemaVersion: '0.1',
    id: 'evidence_state',
    kind: 'dom_changes',
    source: { type: 'browser', tool: 'playwright' },
    capturedAt: '2026-08-24T12:00:00.000Z',
    runId: 'run_1',
    testId: test.id,
    page: {
      id: 'page_cart',
      url: 'https://shop.example/cart',
      journeyStage: 'cart',
    },
    action: { sequence: 1, type: action },
    artifacts: [],
    redaction: { status: 'not_required' },
  };
}
