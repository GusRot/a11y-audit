import type { ClassifiedEvaluationCase } from './evaluation-set.js';
import type { EvaluationInput } from './types.js';

export const CLASSIFIED_EVALUATION_SET_VERSION = '0.1' as const;

export const CLASSIFIED_EVALUATION_SET: readonly ClassifiedEvaluationCase[] = [
  contextualCase(
    'navigation-logical',
    'keyboard_navigation',
    'focus_sequence',
    'Is the focus progression logical?',
    '{"sequence":["menu","category","product"]}',
    'pass',
    false,
  ),
  contextualCase(
    'navigation-context-loss',
    'keyboard_navigation',
    'focus_sequence',
    'Is the focus progression logical?',
    '{"sequence":["menu","footer","category"],"hierarchy":"menu > category"}',
    'fail',
    false,
  ),
  contextualCase(
    'navigation-ambiguous',
    'keyboard_navigation',
    'focus_sequence',
    'Is the focus progression logical?',
    '{"sequence":["menu"],"truncated":true}',
    'inconclusive',
    true,
  ),
  contextualCase(
    'focus-imperceptible',
    'focus_visible',
    'computed_styles',
    'Is the focus indicator perceptible?',
    '{"before":{"outline":"none"},"after":{"outline":"1px solid #ddd"}}',
    'fail',
    false,
  ),
  contextualCase(
    'focus-perceptible',
    'focus_visible',
    'computed_styles',
    'Is the focus indicator perceptible?',
    '{"before":{"outline":"none"},"after":{"outline":"3px solid #005fcc"}}',
    'pass',
    false,
  ),
];

function contextualCase(
  id: string,
  category: EvaluationInput['test']['category'],
  kind: EvaluationInput['evidence'][number]['kind'],
  question: string,
  content: string,
  expectedResult: ClassifiedEvaluationCase['expectedResult'],
  expectedHumanReview: boolean,
): ClassifiedEvaluationCase {
  return {
    id,
    expectedResult,
    expectedHumanReview,
    classification: {
      source: 'expert_review',
      reviewerId: 'internal-accessibility-review',
      rationale: `${category} reference case classified from its controlled evidence and expected WCAG behavior.`,
    },
    input: {
      id: `evaluation_${id}`,
      evidencePack: { version: '0.1', redaction: 'applied' },
      test: {
        id: `test_${id}`,
        objective: question,
        category,
        wcag: category === 'focus_visible' ? ['2.4.7'] : ['2.1.1'],
      },
      question,
      allowedResults: ['pass', 'fail', 'inconclusive'],
      evidence: [
        {
          id: `evidence_${id}`,
          kind,
          page: { url: 'https://shop.example/', journeyStage: 'homepage' },
          action: { sequence: 1, type: 'classified_fixture' },
          artifacts: [
            {
              id: `artifact_${id}`,
              kind: 'json',
              mediaType: 'application/json',
              content,
            },
          ],
          truncated: false,
        },
      ],
    },
  };
}
