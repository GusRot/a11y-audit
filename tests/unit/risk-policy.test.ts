import { describe, expect, it } from 'vitest';

import {
  assertProtocolRiskPolicy,
  classifyProtocolActions,
  ProtocolError,
  type ProtocolDefinition,
} from '../../src/protocol/index.js';

describe('protocol action risk policy', () => {
  it('classifies every action with a stable source path', () => {
    const actions = classifyProtocolActions(protocolWithRisk('safe'));

    expect(actions).toEqual([
      expect.objectContaining({
        testId: 'keyboard-navigation',
        actionId: 'activate-menu',
        type: 'click',
        risk: 'safe',
        path: '/tests/0/executor/actions/0',
      }),
    ]);
  });

  it('allows safe actions by default', () => {
    expect(() =>
      assertProtocolRiskPolicy(protocolWithRisk('safe')),
    ).not.toThrow();
  });

  it('blocks destructive actions by default with an actionable path', () => {
    try {
      assertProtocolRiskPolicy(protocolWithRisk('destructive'));
      throw new Error('Expected risk policy to block the protocol');
    } catch (error) {
      expect(error).toBeInstanceOf(ProtocolError);
      expect(error).toMatchObject({ code: 'protocol_action_blocked' });
      expect((error as ProtocolError).details).toContainEqual({
        path: '/tests/0/executor/actions/0/risk',
        message:
          'Action activate-menu in test keyboard-navigation is destructive and is not allowed',
      });
    }
  });

  it('requires an explicit policy override to allow destructive actions', () => {
    expect(() =>
      assertProtocolRiskPolicy(protocolWithRisk('destructive'), {
        allowDestructiveActions: true,
      }),
    ).not.toThrow();
  });

  it('reports every blocked action without exposing its target', () => {
    try {
      assertProtocolRiskPolicy(protocolWithRisk('destructive', 'destructive'));
      throw new Error('Expected risk policy to block the protocol');
    } catch (error) {
      expect(error).toBeInstanceOf(ProtocolError);
      expect((error as ProtocolError).details).toHaveLength(2);
      expect(JSON.stringify(error)).not.toContain('#sensitive-target');
    }
  });
});

function protocolWithRisk(
  risk: 'safe' | 'destructive',
  additionalRisk?: 'safe' | 'destructive',
): ProtocolDefinition {
  return {
    schemaVersion: '0.1',
    metadata: { id: 'risk-policy', version: '0.1', name: 'Risk policy' },
    scope: {
      platform: 'web',
      viewport: { kind: 'desktop', width: 1440, height: 900 },
      domain: 'ecommerce',
    },
    standard: { name: 'WCAG', version: '2.1', targetLevel: 'AA' },
    researchBasis: {
      artifact: 'priority_accessibility_verification_guide',
      version: '0.1',
    },
    journey: {
      id: 'journey',
      inputs: {},
      stages: ['homepage'],
      stopBefore: ['place_order', 'confirm_purchase', 'submit_payment'],
    },
    tests: [
      {
        id: 'keyboard-navigation',
        category: 'keyboard_navigation',
        researchPriority: 'high',
        wcag: ['2.1.1'],
        objective: 'Open the menu.',
        executor: {
          type: 'scripted_browser',
          actions: [
            {
              id: 'activate-menu',
              type: 'click',
              target: '#menu',
              risk,
            },
            ...(additionalRisk === undefined
              ? []
              : [
                  {
                    id: 'second-action',
                    type: 'click' as const,
                    target: '#sensitive-target',
                    risk: additionalRisk,
                  },
                ]),
          ],
        },
        evidence: { collect: ['action'] },
        evaluator: {
          type: 'rule',
          assertion: { type: 'menu_opened' },
        },
      },
    ],
  };
}
