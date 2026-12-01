import { convertContextualNavigationEvaluationToFinding } from '../audit/contextual-navigation-finding-converter.js';
import { convertContextualVisibleFocusEvaluationToFinding } from '../audit/contextual-visible-focus-finding-converter.js';
import type { BrowserActionResult } from '../browser/browser-runner.js';
import type {
  EvidenceArtifactContent,
  EvidenceStoreWrite,
} from '../evidence/store.js';
import type { EvidenceRecord } from '../evidence/types.js';
import { evaluateMainNavigationContext } from '../evaluation/main-navigation-context.js';
import { evaluateVisibleFocusContext } from '../evaluation/visible-focus-context.js';
import type { AccessibilityEvaluator } from '../evaluation/types.js';
import type { FindingRecord } from '../findings/types.js';
import type {
  AuditTestDefinition,
  BrowserActionDefinition,
  ProtocolDefinition,
} from '../protocol/types.js';
import type { BehavioralFindingPipelineResult } from './behavioral-finding-pipeline.js';

export interface ContextualFindingInput {
  readonly protocol: ProtocolDefinition;
  readonly test: AuditTestDefinition;
  readonly action: BrowserActionDefinition;
  readonly result: BrowserActionResult;
  readonly evidence: EvidenceRecord;
  readonly contextualFallback: BehavioralFindingPipelineResult['contextualFallback'];
  readonly evaluator?: AccessibilityEvaluator;
  readonly createFindingId: () => string;
}

/** Evaluates persisted observations; has no browser or evidence-store capability. */
export async function evaluateContextualFinding(
  input: ContextualFindingInput,
): Promise<FindingRecord | undefined> {
  const {
    protocol,
    test,
    action,
    result,
    evidence,
    evaluator,
    createFindingId,
  } = input;
  if (
    action.type === 'run_keyboard_navigation_test' &&
    result.type === 'run_keyboard_navigation_test' &&
    input.contextualFallback === 'navigation' &&
    contextualEvaluatorEnabled(test) &&
    evaluator !== undefined
  ) {
    const artifact = evidence.artifacts[0];
    if (artifact !== undefined) {
      const evidenceWrite: EvidenceStoreWrite = {
        evidence,
        artifacts: new Map<string, EvidenceArtifactContent>([
          [artifact.id, JSON.stringify(result.results, null, 2)],
        ]),
      };
      const evaluation = await evaluateMainNavigationContext({
        evaluator,
        test,
        results: result.results,
        evidence: evidenceWrite,
      });
      return convertContextualNavigationEvaluationToFinding({
        protocol,
        test,
        results: result.results,
        evidence,
        evaluation,
        evaluator,
        createId: createFindingId,
      });
    }
  }
  if (
    action.type === 'run_visible_focus_test' &&
    result.type === 'run_visible_focus_test' &&
    input.contextualFallback === 'visible_focus'
  ) {
    const [details, before, after] = evidence.artifacts;
    if (details !== undefined && before !== undefined && after !== undefined) {
      const {
        target,
        styleIndicatorDetected,
        pixelIndicatorDetected,
        pixelDifference,
        colorOnlyContrast,
        indicatorType,
        indicatorDetected,
      } = result.results;
      const evidenceWrite: EvidenceStoreWrite = {
        evidence,
        artifacts: new Map<string, EvidenceArtifactContent>([
          [
            details.id,
            JSON.stringify(
              {
                target,
                before: result.results.before,
                after: result.results.after,
                styleIndicatorDetected,
                pixelIndicatorDetected,
                pixelDifference,
                colorOnlyContrast,
                indicatorType,
                indicatorDetected,
              },
              null,
              2,
            ),
          ],
          [before.id, result.results.beforeScreenshot],
          [after.id, result.results.afterScreenshot],
        ]),
      };
      const evaluation = await evaluateVisibleFocusContext({
        test,
        results: result.results,
        evidence: evidenceWrite,
        ...(contextualEvaluatorEnabled(test) && evaluator !== undefined
          ? { evaluator }
          : {}),
      });
      return convertContextualVisibleFocusEvaluationToFinding({
        protocol,
        test,
        results: result.results,
        evidence,
        evaluation,
        ...(evaluator === undefined ? {} : { evaluator }),
        createId: createFindingId,
      });
    }
  }
  return undefined;
}

function contextualEvaluatorEnabled(test: AuditTestDefinition): boolean {
  return (
    test.evaluator.type === 'llm' ||
    (test.evaluator.type === 'hybrid' && test.evaluator.llm.enabled)
  );
}
