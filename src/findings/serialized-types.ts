import type {
  DetectorType,
  FinalPriority,
  FindingStatus,
  JourneyImpact,
  OwnershipType,
  TechnicalImpact,
} from './types.js';
import type { JourneyStage } from '../protocol/types.js';
import type { SerializedScientificProvenance } from '../research/provenance.js';
import type { SerializedOpenAIAssistedProvenance } from '../evaluation/openai-provenance.js';

export interface SerializedFindingRecord {
  readonly schema_version: '0.1';
  readonly id: string;
  readonly title: string;
  readonly scientific_provenance: SerializedScientificProvenance;
  readonly assisted_provenance?: SerializedOpenAIAssistedProvenance;
  readonly final_priority: FinalPriority;
  readonly technical_impact: TechnicalImpact;
  readonly journey_impact: JourneyImpact;
  readonly status: FindingStatus;
  readonly confidence: number;
  readonly page: {
    readonly id: string;
    readonly url: string;
    readonly journey_stage: JourneyStage;
    readonly state?: string;
  };
  readonly component: {
    readonly name: string;
    readonly selector?: string;
    readonly role?: string;
  };
  readonly occurrences?: readonly {
    readonly selector: string;
    readonly html: string;
    readonly impact?: TechnicalImpact;
    readonly failure_summary?: string;
    readonly page?: SerializedFindingRecord['page'];
    readonly evidence_ids?: readonly string[];
  }[];
  readonly source_finding_ids?: readonly string[];
  readonly description: string;
  readonly reproduction: {
    readonly initial_state: string;
    readonly steps: readonly {
      readonly sequence: number;
      readonly instruction: string;
    }[];
  };
  readonly expected: string;
  readonly observed: string;
  readonly evidence_ids: readonly string[];
  readonly recommendation: string;
  readonly detectors: readonly {
    readonly type: DetectorType;
    readonly name: string;
    readonly version?: string;
  }[];
  readonly ownership: {
    readonly type: OwnershipType;
    readonly detail?: string;
  };
}
