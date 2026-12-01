import type {
  AccessibilityCategory,
  EvaluationResult as ResultValue,
} from '../protocol/index.js';

export interface SerializedEvaluationResult {
  readonly schema_version: '0.1';
  readonly result: ResultValue;
  readonly confidence: number;
  readonly finding?: SerializedEvaluationFindingDraft;
  readonly evidence_ids: readonly string[];
  readonly requires_human_review: boolean;
}

export interface SerializedEvaluationFindingDraft {
  readonly title: string;
  readonly summary: string;
  readonly category: AccessibilityCategory;
  readonly wcag: readonly string[];
}
