import type { ArtifactKind, EvidenceSource, JsonValue } from './types.js';
import type { ActionPrimitive } from '../protocol/action-primitives.js';
import type {
  AccessibilityCategory,
  EvidenceKind,
  JourneyStage,
} from '../protocol/types.js';

export interface SerializedEvidenceRecord {
  readonly schema_version: '0.1';
  readonly id: string;
  readonly kind: EvidenceKind;
  readonly source: {
    readonly type: EvidenceSource;
    readonly tool?: string;
    readonly version?: string;
  };
  readonly captured_at: string;
  readonly run_id: string;
  readonly test_id: string;
  readonly page: {
    readonly id: string;
    readonly url: string;
    readonly journey_stage: JourneyStage;
    readonly state?: string;
  };
  readonly action: {
    readonly sequence: number;
    readonly type: ActionPrimitive;
    readonly id?: string;
  };
  readonly transition?: {
    readonly id: string;
    readonly sequence: number;
    readonly from_stage: JourneyStage;
    readonly to_stage: JourneyStage;
  };
  readonly categories?: readonly AccessibilityCategory[];
  readonly artifacts: readonly {
    readonly id: string;
    readonly kind: ArtifactKind;
    readonly path: string;
    readonly media_type: string;
    readonly sha256?: string;
    readonly bytes?: number;
  }[];
  readonly inline_data?: JsonValue;
  readonly redaction:
    | { readonly status: 'not_required' }
    | {
        readonly status: 'applied';
        readonly removed_fields: readonly string[];
      };
}
