import type {
  AccessibilityCategory,
  AuditTestDefinition,
  ProtocolDefinition,
  ResearchPriority,
} from '../protocol/types.js';

export interface ScientificProvenance {
  readonly guide: {
    readonly id: string;
    readonly version: string;
  };
  readonly category: AccessibilityCategory;
  readonly empiricalPriority: ResearchPriority;
  readonly wcagCriteria: readonly string[];
}

export interface SerializedScientificProvenance {
  readonly guide: {
    readonly id: string;
    readonly version: string;
  };
  readonly category: AccessibilityCategory;
  readonly empirical_priority: ResearchPriority;
  readonly wcag_criteria: readonly string[];
}

export function createScientificProvenance(
  protocol: ProtocolDefinition,
  test: AuditTestDefinition,
): ScientificProvenance {
  return {
    guide: {
      id: protocol.researchBasis.artifact,
      version: protocol.researchBasis.version,
    },
    category: test.category,
    empiricalPriority: test.researchPriority,
    wcagCriteria: test.wcag,
  };
}

export function serializeScientificProvenance(
  provenance: ScientificProvenance,
): SerializedScientificProvenance {
  return {
    guide: provenance.guide,
    category: provenance.category,
    empirical_priority: provenance.empiricalPriority,
    wcag_criteria: provenance.wcagCriteria,
  };
}

export function normalizeScientificProvenance(
  provenance: SerializedScientificProvenance,
): ScientificProvenance {
  return {
    guide: provenance.guide,
    category: provenance.category,
    empiricalPriority: provenance.empirical_priority,
    wcagCriteria: provenance.wcag_criteria,
  };
}
