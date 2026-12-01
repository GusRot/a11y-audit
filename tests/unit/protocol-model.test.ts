import { describe, expect, expectTypeOf, it } from 'vitest';

import {
  ACCESSIBILITY_CATEGORIES,
  ACTION_RISKS,
  DESTRUCTIVE_STOP_POINTS,
  EVALUATION_RESULTS,
  EVIDENCE_KINDS,
  JOURNEY_STAGES,
  RESEARCH_PRIORITIES,
  type CaptureAccessibilityTreeAction,
  type CaptureDomAction,
  type CaptureFocusAction,
  type CaptureDomChangesAction,
  type ProtocolDefinition,
  type RunAxeAction,
  type TakeScreenshotAction,
  type StartDomObservationAction,
} from '../../src/protocol/index.js';

describe('protocol model vocabularies', () => {
  it.each([
    ['accessibility categories', ACCESSIBILITY_CATEGORIES],
    ['action risks', ACTION_RISKS],
    ['destructive stop points', DESTRUCTIVE_STOP_POINTS],
    ['evaluation results', EVALUATION_RESULTS],
    ['evidence kinds', EVIDENCE_KINDS],
    ['journey stages', JOURNEY_STAGES],
    ['research priorities', RESEARCH_PRIORITIES],
  ])('%s contains unique serialized values', (_name, values) => {
    expect(new Set(values).size).toBe(values.length);
  });

  it('represents a normalized executable protocol', () => {
    const protocol = {
      schemaVersion: '0.1',
      metadata: {
        id: 'ecommerce-priority-a11y',
        version: '0.1',
        name: 'Priority accessibility audit',
      },
      scope: {
        platform: 'web',
        viewport: { kind: 'desktop', width: 1440, height: 900 },
        domain: 'ecommerce',
      },
      standard: {
        name: 'WCAG',
        version: '2.1',
        targetLevel: 'AA',
      },
      researchBasis: {
        artifact: 'priority_accessibility_verification_guide',
        version: '0.1',
      },
      journey: {
        id: 'basic-purchase',
        inputs: {
          homepage: {
            source: 'environment',
            variable: 'AUDIT_BASE_URL',
            required: true,
          },
        },
        stages: ['homepage', 'navigation_or_search', 'checkout_start'],
        stopBefore: ['place_order', 'submit_payment'],
      },
      tests: [
        {
          id: 'keyboard-main-navigation',
          category: 'keyboard_navigation',
          researchPriority: 'high',
          wcag: ['2.1.1', '2.1.2', '2.4.3'],
          objective: 'Operate the main navigation using only the keyboard.',
          executor: {
            type: 'scripted_browser',
            actions: [
              { type: 'goto', target: 'homepage', risk: 'safe' },
              {
                type: 'press_repeatedly',
                key: 'Tab',
                max: 30,
                risk: 'safe',
              },
            ],
          },
          evidence: {
            collect: ['focus_sequence', 'accessibility_tree'],
          },
          evaluator: {
            type: 'llm',
            question: 'Were all relevant controls reachable by keyboard?',
            allowedResults: ['pass', 'fail', 'inconclusive'],
          },
        },
      ],
    } as const satisfies ProtocolDefinition;

    expect(protocol.tests[0].executor.type).toBe('scripted_browser');
    expect(protocol.journey.stopBefore).toContain('place_order');
  });

  it('restricts observational and automated actions to safe risk', () => {
    expectTypeOf<RunAxeAction['risk']>().toEqualTypeOf<'safe'>();
    expectTypeOf<CaptureFocusAction['risk']>().toEqualTypeOf<'safe'>();
    expectTypeOf<CaptureDomAction['risk']>().toEqualTypeOf<'safe'>();
    expectTypeOf<
      CaptureAccessibilityTreeAction['risk']
    >().toEqualTypeOf<'safe'>();
    expectTypeOf<TakeScreenshotAction['risk']>().toEqualTypeOf<'safe'>();
    expectTypeOf<StartDomObservationAction['risk']>().toEqualTypeOf<'safe'>();
    expectTypeOf<CaptureDomChangesAction['risk']>().toEqualTypeOf<'safe'>();
  });
});
