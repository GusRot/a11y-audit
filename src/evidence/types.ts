import type { ActionPrimitive } from '../protocol/action-primitives.js';
import type {
  AccessibilityCategory,
  EvidenceKind,
  JourneyStage,
} from '../protocol/types.js';
import type { JourneyTransitionReference } from '../run/journey-trace.js';

export const EVIDENCE_SCHEMA_VERSION = '0.1' as const;

export const EVIDENCE_SOURCES = [
  'browser',
  'axe',
  'lighthouse',
  'deterministic_rule',
  'ai',
  'human',
] as const;

export type EvidenceSource = (typeof EVIDENCE_SOURCES)[number];

export const ARTIFACT_KINDS = ['json', 'html', 'image', 'text'] as const;

export type ArtifactKind = (typeof ARTIFACT_KINDS)[number];

export type JsonValue =
  | null
  | boolean
  | number
  | string
  | readonly JsonValue[]
  | { readonly [key: string]: JsonValue };

export interface EvidenceRecord {
  readonly schemaVersion: typeof EVIDENCE_SCHEMA_VERSION;
  readonly id: string;
  readonly kind: EvidenceKind;
  readonly source: EvidenceSourceReference;
  readonly capturedAt: string;
  readonly runId: string;
  readonly testId: string;
  readonly page: EvidencePageReference;
  readonly action: EvidenceActionReference;
  readonly transition?: JourneyTransitionReference;
  readonly categories?: readonly AccessibilityCategory[];
  readonly artifacts: readonly EvidenceArtifactReference[];
  readonly inlineData?: JsonValue;
  readonly redaction: EvidenceRedaction;
}

export interface EvidenceSourceReference {
  readonly type: EvidenceSource;
  readonly tool?: string;
  readonly version?: string;
}

export interface EvidencePageReference {
  readonly id: string;
  readonly url: string;
  readonly journeyStage: JourneyStage;
  readonly state?: string;
}

export interface EvidenceActionReference {
  readonly sequence: number;
  readonly type: ActionPrimitive;
  readonly id?: string;
}

export interface EvidenceArtifactReference {
  readonly id: string;
  readonly kind: ArtifactKind;
  readonly path: string;
  readonly mediaType: string;
  readonly sha256?: string;
  readonly bytes?: number;
}

export type EvidenceRedaction =
  | { readonly status: 'not_required' }
  | {
      readonly status: 'applied';
      readonly removedFields: readonly string[];
    };
