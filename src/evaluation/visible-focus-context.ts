import type { VisibleFocusTestResult } from '../browser/index.js';
import type { EvidenceStoreWrite } from '../evidence/index.js';
import type {
  AuditTestDefinition,
  EvaluationResult as ResultValue,
} from '../protocol/index.js';
import { createEvidencePack } from './evidence-pack.js';
import { EvaluationRouter, type RoutedEvaluation } from './router.js';
import type { AccessibilityEvaluator, EvaluationResult } from './types.js';

export async function evaluateVisibleFocusContext(input: {
  readonly evaluator?: AccessibilityEvaluator;
  readonly test: AuditTestDefinition;
  readonly results: VisibleFocusTestResult;
  readonly evidence: EvidenceStoreWrite;
}): Promise<RoutedEvaluation> {
  const evidenceId = input.evidence.evidence.id;
  const evaluation = createEvidencePack({
    id: `evaluation_${input.test.id}`,
    test: input.test,
    question: evaluatorQuestion(input.test),
    allowedResults: evaluatorAllowedResults(input.test),
    evidence: [input.evidence],
    relevantEvidenceIds: [evidenceId],
  });
  return new EvaluationRouter(input.evaluator).route({
    evaluation,
    deterministic: deterministicResult(input.results, evidenceId),
    evaluatorUse: {
      type: 'declared_contextual_ambiguity',
      reason: 'focus_indicator_perceptibility_requires_context',
    },
  });
}

function deterministicResult(
  results: VisibleFocusTestResult,
  evidenceId: string,
): EvaluationResult {
  if (results.indicatorDetected) {
    return {
      schemaVersion: '0.1',
      result: 'inconclusive',
      confidence: 0,
      evidenceIds: [evidenceId],
      requiresHumanReview: true,
    };
  }
  return {
    schemaVersion: '0.1',
    result: 'fail',
    confidence: 1,
    finding: {
      title: 'Focused element has no observable visual change',
      summary:
        'Computed styles remained unchanged between unfocused and focused states.',
      category: 'focus_visible',
      wcag: ['2.4.7'],
    },
    evidenceIds: [evidenceId],
    requiresHumanReview: false,
  };
}

function evaluatorQuestion(test: AuditTestDefinition): string {
  if (test.evaluator.type === 'llm') return test.evaluator.question;
  if (test.evaluator.type === 'hybrid') return test.evaluator.llm.question;
  return 'Is the observed focus indicator visually perceptible in the supplied before and after evidence?';
}

function evaluatorAllowedResults(
  test: AuditTestDefinition,
): readonly ResultValue[] {
  if (test.evaluator.type === 'llm') return test.evaluator.allowedResults;
  if (test.evaluator.type === 'hybrid') {
    return test.evaluator.llm.allowedResults;
  }
  return ['pass', 'fail', 'inconclusive'];
}
