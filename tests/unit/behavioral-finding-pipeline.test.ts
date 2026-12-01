import { readFileSync } from 'node:fs';

import { describe, expect, it, vi } from 'vitest';

import type { BrowserActionResult } from '../../src/browser/browser-runner.js';
import type { EvidenceRecord } from '../../src/evidence/types.js';
import { parseProtocolYaml } from '../../src/protocol/index.js';
import type { BrowserActionDefinition } from '../../src/protocol/types.js';
import {
  buildBehavioralFindings,
  type BehavioralFindingPipelineInput,
} from '../../src/run/behavioral-finding-pipeline.js';

const protocol = parseProtocolYaml(
  readFileSync(
    new URL('../../protocols/ecommerce-desktop.yaml', import.meta.url),
    'utf8',
  ),
  { environment: { AUDIT_BASE_URL: 'https://store.example/' } },
);
const url = 'https://store.example/product';
const failedOperation = { reached: false, activated: false, keys: ['Tab'] };

function inputFor(observation: {
  action: BrowserActionDefinition;
  result: BrowserActionResult;
}): BehavioralFindingPipelineInput {
  let sequence = 0;
  const evidence: EvidenceRecord = {
    schemaVersion: '0.1',
    id: 'evidence_behavior',
    kind: 'action',
    capturedAt: '2026-10-22T01:00:00.000Z',
    runId: 'run_behavior',
    testId: protocol.tests[0]!.id,
    source: { type: 'browser', tool: 'playwright' },
    page: { id: 'page_product_detail', url, journeyStage: 'product_detail' },
    action: { sequence: 1, type: observation.action.type },
    inlineData: {},
    artifacts: [],
    redaction: { status: 'not_required' },
  };
  return {
    ...observation,
    protocol,
    test: protocol.tests[0]!,
    evidence,
    stageBefore: 'product_detail',
    createFindingId: vi.fn(() => `finding_behavior_${++sequence}`),
  };
}

describe('behavioral finding pipeline', () => {
  it.each([
    { name: 'modal', component: 'modal_focus_management' },
    { name: 'navigation', component: 'main_navigation_keyboard' },
    { name: 'focus', component: 'visible_focus_indicator' },
    { name: 'dynamic', component: 'dynamic_content_communication' },
    { name: 'product', component: 'keyboard_journey_product_and_variants' },
    { name: 'checkout', component: 'checkout_step_communication' },
  ] as const)(
    'selects the $name converter and preserves IDs, evidence and disposition',
    ({ name, component }) => {
      const input = inputFor(observations()[name]);
      const output = buildBehavioralFindings(input);
      expect(output.contextualFallback).toBeUndefined();
      expect(output.findings).toHaveLength(1);
      expect(output.findings[0]).toMatchObject({
        id: 'finding_behavior_1',
        component: { name: component },
        status: 'confirmed_behavioral',
        confidence: 1,
        evidenceIds: [input.evidence.id],
        page: input.evidence.page,
      });
      expect(input.createFindingId).toHaveBeenCalledOnce();
    },
  );

  it('preserves keyboard-before-announcement ordering for a single add-to-cart observation', () => {
    const input = inputFor(observations().addition);
    const output = buildBehavioralFindings(input);
    expect(
      output.findings.map((f) => [f.id, f.component.name, f.status]),
    ).toEqual([
      [
        'finding_behavior_1',
        'keyboard_journey_add_to_cart',
        'confirmed_behavioral',
      ],
      ['finding_behavior_2', 'add_to_cart_feedback', 'confirmed_behavioral'],
    ]);
    expect(output.findings[0]?.journeyImpact).toBe('blocking');
    expect(output.findings[1]?.scientificProvenance.wcagCriteria).toEqual([
      '4.1.3',
    ]);
  });

  it('preserves missing prerequisites as environment-blocked evidence, not a confirmed keyboard defect', () => {
    const input = {
      ...inputFor(observations().addition),
      stageBefore: 'homepage' as const,
    };
    const output = buildBehavioralFindings(input);
    expect(output.findings[0]).toMatchObject({
      status: 'environment_blocked',
      confidence: 0,
      journeyImpact: 'none',
    });
    expect(output.findings[0]?.observed).toContain(
      'prerequisite_stage_not_observed:homepage',
    );
    // Independent announcement evidence still produces its original finding.
    expect(output.findings[1]?.component.name).toBe('add_to_cart_feedback');
  });

  it('keeps exhausted cart traversal inconclusive even when a fallback reached the cart', () => {
    const observation = observations().cart;
    const input = inputFor({
      ...observation,
      result: {
        ...observation.result,
        results: {
          ...observation.result.results,
          keyboardOperation: {
            ...failedOperation,
            terminationReason: 'maximum_steps_exhausted',
          },
          navigationFallbackUsed: true,
        },
      },
    });
    const output = buildBehavioralFindings({
      ...input,
      stageBefore: 'add_to_cart',
    });
    expect(output.findings).toHaveLength(1);
    expect(output.findings[0]).toMatchObject({
      status: 'requires_human_review',
      confidence: 0.5,
      journeyImpact: 'none',
      component: { name: 'keyboard_journey_cart' },
    });
    expect(output.contextualFallback).toBeUndefined();
  });

  it('does not invent a keyboard failure when a configured cart was already reached', () => {
    const input = inputFor(observations().cart);
    expect(buildBehavioralFindings({ ...input, stageBefore: 'cart' })).toEqual({
      findings: [],
      contextualFallback: undefined,
    });
    expect(input.createFindingId).not.toHaveBeenCalled();
  });

  it('preserves transactional component order, review status and omission of passing controls', () => {
    const output = buildBehavioralFindings(
      inputFor(observations().transactional),
    );
    expect(
      output.findings.map((f) => [f.id, f.component.name, f.status]),
    ).toEqual([
      ['finding_behavior_1', 'Filter', 'confirmed_behavioral'],
      ['finding_behavior_2', 'Sort', 'requires_human_review'],
    ]);
    expect(
      output.findings.every((f) => f.evidenceIds[0] === 'evidence_behavior'),
    ).toBe(true);
    expect(output.contextualFallback).toBeUndefined();
  });

  it('only requests navigation fallback when the matching deterministic navigation test has no finding', () => {
    const observation = observations().navigation;
    const input = inputFor({
      ...observation,
      result: {
        ...observation.result,
        results: {
          ...observation.result.results,
          missingTargets: [],
          reachedTargets: ['#link'],
          cycleDetected: false,
          terminationReason: 'targets_reached',
        },
      },
    });
    expect(buildBehavioralFindings(input)).toEqual({
      findings: [],
      contextualFallback: 'navigation',
    });
    expect(input.createFindingId).not.toHaveBeenCalled();
  });

  it('requests focus perceptibility review without interpreting a detected indicator as a pass', () => {
    const observation = observations().focus;
    const input = inputFor({
      ...observation,
      result: {
        ...observation.result,
        results: { ...observation.result.results, indicatorDetected: true },
      },
    });
    expect(buildBehavioralFindings(input)).toEqual({
      findings: [],
      contextualFallback: 'visible_focus',
    });
    expect(input.createFindingId).not.toHaveBeenCalled();
  });

  it('does not require a cart announcement when add-to-cart navigated', () => {
    const observation = observations().addition;
    const input = inputFor({
      ...observation,
      action: { ...observation.action, interactionMode: 'pointer' },
      result: {
        ...observation.result,
        results: {
          ...observation.result.results,
          beforeUrl: url,
          afterUrl: 'https://store.example/cart',
        },
      },
    });
    expect(buildBehavioralFindings(input)).toEqual({
      findings: [],
      contextualFallback: undefined,
    });
    expect(input.createFindingId).not.toHaveBeenCalled();
  });

  it('does not interpret unchanged or communicated dynamic content as a defect', () => {
    const observation = observations().dynamic;
    for (const results of [
      { ...observation.result.results, changed: false },
      { ...observation.result.results, communicated: true },
    ]) {
      const input = inputFor({
        ...observation,
        result: { ...observation.result, results },
      });
      expect(buildBehavioralFindings(input)).toEqual({
        findings: [],
        contextualFallback: undefined,
      });
      expect(input.createFindingId).not.toHaveBeenCalled();
    }
  });

  const names = Object.keys(observations()) as (keyof ReturnType<
    typeof observations
  >)[];
  it.each(
    names.flatMap((action) =>
      names
        .filter((result) => result !== action)
        .map((result) => ({ action, result })),
    ),
  )(
    'ignores mismatched $action actions and $result results without requesting contextual fallback',
    ({ action, result }) => {
      const fixtures = observations();
      const input = inputFor({
        action: fixtures[action].action,
        result: fixtures[result].result,
      });
      expect(buildBehavioralFindings(input)).toEqual({
        findings: [],
        contextualFallback: undefined,
      });
      expect(input.createFindingId).not.toHaveBeenCalled();
    },
  );

  it('does not turn an unsupported observation into a finding or a contextual candidate', () => {
    const input = inputFor({
      action: { type: 'capture_focus', risk: 'safe' },
      result: { type: 'capture_focus', activeElement: null, url },
    });
    expect(buildBehavioralFindings(input)).toEqual({
      findings: [],
      contextualFallback: undefined,
    });
    expect(input.createFindingId).not.toHaveBeenCalled();
  });

  it('preserves the ID-factory error without reclassifying it', () => {
    const error = new Error('ID generation failed');
    const input = {
      ...inputFor(observations().modal),
      createFindingId: () => {
        throw error;
      },
    };
    expect(() => buildBehavioralFindings(input)).toThrow(error);
  });

  it('does not mutate the observed results, protocol or persisted evidence', () => {
    const input = inputFor(observations().addition);
    const before = JSON.stringify(input);
    deepFreeze(input);
    buildBehavioralFindings(input);
    expect(JSON.stringify(input)).toBe(before);
  });
});

function observations() {
  const snapshot = {
    boundingBox: { x: 0, y: 0, width: 20, height: 20 },
    visible: true,
    styles: {
      outlineColor: 'black',
      outlineStyle: 'none',
      outlineWidth: '0px',
      boxShadow: 'none',
      borderColor: 'black',
      borderWidth: '0px',
      backgroundColor: 'white',
      color: 'black',
    },
  };
  const component = {
    kind: 'filter' as const,
    name: 'Filter',
    reached: true,
    focusVisible: false,
    operated: true,
    stateChanged: true,
    accessibleStatePresent: true,
    dynamicallyAnnounced: false,
    keys: ['Tab', 'Enter'],
  };
  return {
    modal: {
      action: {
        type: 'run_modal_focus_test',
        risk: 'safe',
        trigger: '#open',
        modal: '#dialog',
        close: '#close',
        maxTabSteps: 5,
      },
      result: {
        type: 'run_modal_focus_test',
        url,
        results: {
          trigger: '#open',
          modal: '#dialog',
          close: '#close',
          modalSnapshot: {
            role: 'dialog',
            accessibleName: 'Cart',
            visible: true,
          },
          triggerBeforeOpen: null,
          initialFocus: null,
          containmentSequence: [],
          focusAfterClose: null,
          assertions: {
            initialFocusInside: false,
            focusContained: true,
            focusRestored: true,
          },
          repetitions: 1,
          attempts: [{ sequence: 1, failed: true }],
          reproductionRate: 1,
        },
      },
    },
    navigation: {
      action: {
        type: 'run_keyboard_navigation_test',
        risk: 'safe',
        start: '#start',
        navigation: '#nav',
        requiredTargets: ['#link'],
        maxTabSteps: 5,
      },
      result: {
        type: 'run_keyboard_navigation_test',
        url,
        results: {
          start: '#start',
          navigation: '#nav',
          requiredTargets: ['#link'],
          steps: [],
          submenuOperations: [],
          reachedTargets: [],
          missingTargets: ['#link'],
          cycleDetected: true,
          terminationReason: 'cycle_detected',
        },
      },
    },
    focus: {
      action: {
        type: 'run_visible_focus_test',
        risk: 'safe',
        target: '#control',
      },
      result: {
        type: 'run_visible_focus_test',
        url,
        results: {
          target: '#control',
          before: snapshot,
          after: snapshot,
          beforeScreenshot: Buffer.from('before'),
          afterScreenshot: Buffer.from('after'),
          styleIndicatorDetected: false,
          pixelIndicatorDetected: false,
          pixelDifference: {
            before: { width: 20, height: 20 },
            after: { width: 20, height: 20 },
            changedPixels: 0,
            totalPixels: 400,
            changedRatio: 0,
            channelThreshold: 8,
            dimensionsChanged: false,
          },
          colorOnlyContrast: {
            applicable: false,
            minimumRequired: 3,
            passes: null,
          },
          indicatorType: 'undefined',
          indicatorDetected: false,
        },
      },
    },
    dynamic: {
      action: {
        type: 'run_dynamic_content_test',
        risk: 'safe',
        trigger: '#load',
        content: '#products',
      },
      result: {
        type: 'run_dynamic_content_test',
        url,
        results: {
          trigger: '#load',
          content: '#products',
          before: { text: '', focusedWithin: false },
          after: { text: 'Loaded', focusedWithin: false },
          changed: true,
          communicated: false,
          communicationMethod: 'none',
        },
      },
    },
    product: {
      action: {
        type: 'select_product_variants',
        risk: 'safe',
        interactionMode: 'keyboard',
      },
      result: {
        type: 'select_product_variants',
        url,
        results: {
          productName: 'Poster',
          productSelected: false,
          selections: [],
          unresolvedRequiredGroups: [],
          interactionMode: 'keyboard',
          keyboardOperations: [failedOperation],
          keyboardOverlayChecks: [],
        },
      },
    },
    addition: {
      action: {
        type: 'run_add_to_cart',
        risk: 'safe',
        interactionMode: 'keyboard',
      },
      result: {
        type: 'run_add_to_cart',
        url,
        results: {
          interactionMode: 'keyboard',
          confirmed: true,
          feedbackCommunicated: false,
          keyboardOperation: failedOperation,
          before: {
            cart: { present: true, text: '0' },
            feedback: { present: false, text: '' },
          },
          after: {
            cart: { present: true, text: '1' },
            feedback: { present: false, text: '' },
          },
        },
      },
    },
    cart: {
      action: {
        type: 'run_cart_test',
        risk: 'safe',
        interactionMode: 'keyboard',
      },
      result: {
        type: 'run_cart_test',
        url,
        results: {
          productName: 'Poster',
          itemPresent: true,
          quantity: { present: true },
          price: { present: true },
          actions: [],
          checkout: { present: true },
          complete: true,
          interactionMode: 'keyboard',
          keyboardOperation: failedOperation,
        },
      },
    },
    checkout: {
      action: {
        type: 'run_checkout_start_test',
        risk: 'safe',
        interactionMode: 'pointer',
      },
      result: {
        type: 'run_checkout_start_test',
        url,
        results: {
          interactionMode: 'pointer',
          beforeUrl: url,
          afterUrl: url,
          reached: true,
          contentPresent: true,
          heading: 'Checkout',
          formPresent: true,
          interactiveControlCount: 2,
          communicated: false,
          communicationMethod: 'none',
        },
      },
    },
    transactional: {
      action: { type: 'run_transactional_components_test', risk: 'safe' },
      result: {
        type: 'run_transactional_components_test',
        url,
        results: {
          components: [
            component,
            {
              ...component,
              kind: 'sort',
              name: 'Sort',
              reached: false,
              inconclusive: true,
            },
            { ...component, name: 'Passing filter', focusVisible: true },
          ],
          discoveredKinds: ['filter', 'sort'],
          notObservedKinds: ['quantity'],
          failedKinds: ['filter'],
        },
      },
    },
  } satisfies Record<
    string,
    { action: BrowserActionDefinition; result: BrowserActionResult }
  >;
}

function deepFreeze(value: unknown): void {
  if (value !== null && typeof value === 'object') {
    Object.values(value).forEach(deepFreeze);
    Object.freeze(value);
  }
}
