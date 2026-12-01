import { describe, expect, it, vi } from 'vitest';

import type { KeyboardNavigationTestResult } from '../../src/browser/index.js';
import type { EvidenceStoreWrite } from '../../src/evidence/index.js';
import {
  evaluateMainNavigationContext,
  type AccessibilityEvaluator,
  type EvaluationResult,
} from '../../src/evaluation/index.js';
import type { AuditTestDefinition } from '../../src/protocol/index.js';

describe('main navigation contextual evaluation', () => {
  it('keeps objective navigation failures deterministic', async () => {
    const evaluator = fakeEvaluator(passResult());

    const routed = await evaluateMainNavigationContext({
      evaluator,
      test: TEST,
      results: navigationResult({ missingTargets: ['#category'] }),
      evidence: evidenceWrite(),
    });

    expect(routed.route).toBe('deterministic');
    expect(routed.result).toMatchObject({ result: 'fail', confidence: 1 });
    expect(evaluator.evaluate).not.toHaveBeenCalled();
  });

  it('sends a complete focus history for contextual progression analysis', async () => {
    const evaluator = fakeEvaluator(passResult());

    const routed = await evaluateMainNavigationContext({
      evaluator,
      test: TEST,
      results: navigationResult(),
      evidence: evidenceWrite(),
    });

    expect(routed).toEqual({ route: 'evaluator', result: passResult() });
    expect(evaluator.evaluate).toHaveBeenCalledOnce();
    const received = evaluator.evaluate.mock.calls[0]?.[0];
    expect(received?.question).toContain('logical progression');
    expect(received?.evidence[0]).toMatchObject({
      id: 'evidence_navigation',
      kind: 'focus_sequence',
      truncated: false,
    });
    expect(received?.evidence[0]?.artifacts[0]?.content).toContain(
      'activeElement',
    );
  });
});

const TEST: AuditTestDefinition = {
  id: 'main-navigation-context',
  category: 'keyboard_navigation',
  researchPriority: 'high',
  wcag: ['2.1.1', '2.4.3'],
  objective: 'Evaluate reachability and logical focus progression.',
  executor: { type: 'scripted_browser', actions: [] },
  evidence: { collect: ['focus_sequence'] },
  evaluator: {
    type: 'llm',
    question: 'Does the focus history show logical progression?',
    allowedResults: ['pass', 'fail', 'inconclusive'],
  },
};

function navigationResult(
  overrides: Partial<KeyboardNavigationTestResult> = {},
): KeyboardNavigationTestResult {
  return {
    start: '#start',
    navigation: '#navigation',
    requiredTargets: ['#products', '#category'],
    steps: [
      {
        sequence: 1,
        activeElement: null,
        insideNavigation: true,
        matchedTargets: ['#products'],
      },
      {
        sequence: 2,
        activeElement: null,
        insideNavigation: true,
        matchedTargets: ['#category'],
      },
    ],
    submenuOperations: [],
    reachedTargets: ['#products', '#category'],
    missingTargets: [],
    cycleDetected: false,
    terminationReason: 'targets_reached',
    ...overrides,
  };
}

function evidenceWrite(): EvidenceStoreWrite {
  const result = navigationResult();
  return {
    evidence: {
      schemaVersion: '0.1',
      id: 'evidence_navigation',
      kind: 'focus_sequence',
      source: { type: 'browser', tool: 'playwright' },
      capturedAt: '2026-08-23T12:00:00.000Z',
      runId: 'run_navigation',
      testId: TEST.id,
      page: {
        id: 'page_homepage',
        url: 'https://shop.example/',
        journeyStage: 'homepage',
      },
      action: { sequence: 1, type: 'run_keyboard_navigation_test' },
      artifacts: [
        {
          id: 'artifact_navigation',
          kind: 'json',
          path: 'navigation.json',
          mediaType: 'application/json',
        },
      ],
      redaction: { status: 'not_required' },
    },
    artifacts: new Map([
      ['artifact_navigation', JSON.stringify(result, null, 2)],
    ]),
  };
}

function fakeEvaluator(output: EvaluationResult): AccessibilityEvaluator & {
  evaluate: ReturnType<typeof vi.fn<AccessibilityEvaluator['evaluate']>>;
} {
  return {
    metadata: { id: 'fake', version: '1.0' },
    evaluate: vi.fn(async () => output),
  };
}

function passResult(): EvaluationResult {
  return {
    schemaVersion: '0.1',
    result: 'pass',
    confidence: 0.85,
    evidenceIds: ['evidence_navigation'],
    requiresHumanReview: false,
  };
}
