import type { KeyboardNavigationTestResult } from '../browser/index.js';
import type { EvidenceStoreWrite } from '../evidence/index.js';
import type {
  AuditTestDefinition,
  EvaluationResult as ResultValue,
} from '../protocol/index.js';
import { createEvidencePack } from './evidence-pack.js';
import { EvaluationRouter, type RoutedEvaluation } from './router.js';
import type { AccessibilityEvaluator, EvaluationResult } from './types.js';

export async function evaluateMainNavigationContext(input: {
  readonly evaluator?: AccessibilityEvaluator;
  readonly test: AuditTestDefinition;
  readonly results: KeyboardNavigationTestResult;
  readonly evidence: EvidenceStoreWrite;
}): Promise<RoutedEvaluation> {
  const evaluation = createEvidencePack({
    id: `evaluation_${input.test.id}`,
    test: input.test,
    question: evaluatorQuestion(input.test),
    allowedResults: evaluatorAllowedResults(input.test),
    evidence: [input.evidence],
    relevantEvidenceIds: [input.evidence.evidence.id],
  });
  return new EvaluationRouter(input.evaluator).route({
    evaluation,
    deterministic: deterministicResult(
      input.results,
      input.evidence.evidence.id,
    ),
    evaluatorUse: {
      type: 'declared_contextual_ambiguity',
      reason: 'logical_sequence_requires_context',
    },
  });
}

function deterministicResult(
  results: KeyboardNavigationTestResult,
  evidenceId: string,
): EvaluationResult {
  const failures: string[] = [];
  if (results.missingTargets.length > 0) failures.push('unreachable targets');
  if (results.submenuOperations.some((operation) => !operation.operated)) {
    failures.push('inoperable submenu');
  }
  if (results.cycleDetected) failures.push('focus cycle without progress');
  if (failures.length === 0) {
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
      title: 'Main navigation failed deterministic keyboard checks',
      summary: `Observed ${failures.join(', ')}.`,
      category: 'keyboard_navigation',
      wcag: ['2.1.1', '2.1.2', '2.4.3'],
    },
    evidenceIds: [evidenceId],
    requiresHumanReview: false,
  };
}

function evaluatorQuestion(test: AuditTestDefinition): string {
  if (test.evaluator.type === 'llm') return test.evaluator.question;
  if (test.evaluator.type === 'hybrid') return test.evaluator.llm.question;
  return 'Did focus progress logically through the main navigation based only on the recorded sequence?';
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
