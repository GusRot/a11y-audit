import type {
  AccessibilityCategory,
  EvidenceKind,
  EvaluationResult as ResultValue,
  JourneyStage,
} from '../protocol/index.js';
import type { ArtifactKind, JsonValue } from '../evidence/index.js';
import type { OpenAIAssistedProvenance } from './openai-provenance.js';

export const EVALUATION_SCHEMA_VERSION = '0.1' as const;

export interface AccessibilityEvaluator {
  readonly metadata: EvaluatorMetadata;
  evaluate(
    input: EvaluationInput,
    context?: EvaluationRequestContext,
  ): Promise<EvaluationResult>;
}

export interface EvaluationRequestContext {
  readonly signal: AbortSignal;
}

export interface EvaluatorMetadata {
  readonly id: string;
  readonly version: string;
}

export interface EvaluationInput {
  readonly id: string;
  readonly evidencePack?: {
    readonly version: '0.1';
    readonly redaction: 'applied';
  };
  readonly test: EvaluationTestContext;
  readonly question: string;
  readonly allowedResults: readonly ResultValue[];
  readonly evidence: readonly EvaluationEvidenceReference[];
}

export interface EvaluationTestContext {
  readonly id: string;
  readonly objective: string;
  readonly category: AccessibilityCategory;
  readonly wcag: readonly string[];
}

export interface EvaluationEvidenceReference {
  readonly id: string;
  readonly kind: EvidenceKind;
  readonly page: {
    readonly url: string;
    readonly journeyStage: JourneyStage;
  };
  readonly action: {
    readonly sequence: number;
    readonly type: string;
  };
  readonly inlineData?: JsonValue;
  readonly artifacts: readonly EvaluationArtifact[];
  readonly truncated: boolean;
}

export interface EvaluationArtifact {
  readonly id: string;
  readonly kind: ArtifactKind;
  readonly mediaType: string;
  readonly content: string | Uint8Array;
}

export interface EvaluationResult {
  readonly schemaVersion: typeof EVALUATION_SCHEMA_VERSION;
  readonly result: ResultValue;
  readonly confidence: number;
  readonly finding?: EvaluationFindingDraft;
  readonly evidenceIds: readonly string[];
  readonly requiresHumanReview: boolean;
  readonly assistedProvenance?: OpenAIAssistedProvenance;
}

export interface EvaluationFindingDraft {
  readonly title: string;
  readonly summary: string;
  readonly category: AccessibilityCategory;
  readonly wcag: readonly string[];
}
