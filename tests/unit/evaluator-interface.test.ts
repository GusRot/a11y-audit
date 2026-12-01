import { describe, expect, it } from 'vitest';

import type {
  AccessibilityEvaluator,
  EvaluationInput,
  EvaluationResult,
} from '../../src/evaluation/index.js';

describe('AccessibilityEvaluator interface', () => {
  it('allows a provider-independent evaluator implementation', async () => {
    const evaluator = new DeterministicFakeEvaluator({
      schemaVersion: '0.1',
      result: 'inconclusive',
      confidence: 0.4,
      evidenceIds: ['evidence_focus'],
      requiresHumanReview: true,
    });
    const input: EvaluationInput = {
      id: 'evaluation_keyboard_navigation',
      test: {
        id: 'keyboard-main-navigation',
        objective: 'Evaluate keyboard access to the main navigation.',
        category: 'keyboard_navigation',
        wcag: ['2.1.1', '2.4.3'],
      },
      question: 'Were all visible submenu items reachable by keyboard?',
      allowedResults: ['pass', 'fail', 'inconclusive'],
      evidence: [evidenceReference('evidence_focus', 'focus_sequence')],
    };

    await expect(evaluator.evaluate(input)).resolves.toEqual({
      schemaVersion: '0.1',
      result: 'inconclusive',
      confidence: 0.4,
      evidenceIds: ['evidence_focus'],
      requiresHumanReview: true,
    });
    expect(evaluator.metadata).toEqual({ id: 'fake', version: '1.0' });
    expect(evaluator.received).toEqual([input]);
  });

  it('supports a structured finding draft without provider fields', async () => {
    const output: EvaluationResult = {
      schemaVersion: '0.1',
      result: 'fail',
      confidence: 0.9,
      finding: {
        title: 'Submenu items are not keyboard reachable',
        summary: 'Focus skipped the visible submenu items.',
        category: 'keyboard_navigation',
        wcag: ['2.1.1'],
      },
      evidenceIds: ['evidence_focus'],
      requiresHumanReview: false,
    };
    const evaluator = new DeterministicFakeEvaluator(output);

    await expect(evaluator.evaluate(minimalInput())).resolves.toEqual(output);
    expect(JSON.stringify(output)).not.toMatch(/provider|model|apiKey/i);
  });
});

class DeterministicFakeEvaluator implements AccessibilityEvaluator {
  readonly metadata = { id: 'fake', version: '1.0' };
  readonly received: EvaluationInput[] = [];
  readonly #output: EvaluationResult;

  constructor(output: EvaluationResult) {
    this.#output = output;
  }

  async evaluate(input: EvaluationInput): Promise<EvaluationResult> {
    this.received.push(input);
    return this.#output;
  }
}

function minimalInput(): EvaluationInput {
  return {
    id: 'evaluation_focus',
    test: {
      id: 'focus-visible',
      objective: 'Evaluate focus visibility.',
      category: 'focus_visible',
      wcag: ['2.4.7'],
    },
    question: 'Is the focus indicator perceptible?',
    allowedResults: ['pass', 'fail', 'inconclusive'],
    evidence: [evidenceReference('evidence_styles', 'computed_styles')],
  };
}

function evidenceReference(
  id: string,
  kind: 'focus_sequence' | 'computed_styles',
): EvaluationInput['evidence'][number] {
  return {
    id,
    kind,
    page: { url: 'https://shop.example/', journeyStage: 'homepage' },
    action: { sequence: 1, type: 'capture_focus' },
    artifacts: [],
    truncated: false,
  };
}
