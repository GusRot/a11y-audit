import { EVIDENCE_SCHEMA_VERSION } from '../evidence/types.js';
import { FINDING_SCHEMA_VERSION } from '../findings/types.js';
import {
  PROTOCOL_SCHEMA_VERSION,
  type ProtocolDefinition,
} from '../protocol/types.js';

/** Reserved now so every run has an explicit report compatibility target. */
export const REPORT_FORMAT_VERSION = '0.1' as const;

export interface RunContractVersions {
  readonly protocol: {
    readonly id: string;
    readonly definitionVersion: string;
    readonly schemaVersion: typeof PROTOCOL_SCHEMA_VERSION;
  };
  readonly researchGuide: {
    readonly id: string;
    readonly version: string;
  };
  readonly evidenceSchemaVersion: typeof EVIDENCE_SCHEMA_VERSION;
  readonly findingSchemaVersion: typeof FINDING_SCHEMA_VERSION;
  readonly reportFormatVersion: typeof REPORT_FORMAT_VERSION;
}

export interface SerializedRunContractVersions {
  readonly protocol: {
    readonly id: string;
    readonly definition_version: string;
    readonly schema_version: typeof PROTOCOL_SCHEMA_VERSION;
  };
  readonly research_guide: {
    readonly id: string;
    readonly version: string;
  };
  readonly evidence_schema_version: typeof EVIDENCE_SCHEMA_VERSION;
  readonly finding_schema_version: typeof FINDING_SCHEMA_VERSION;
  readonly report_format_version: typeof REPORT_FORMAT_VERSION;
}

export function createRunContractVersions(
  protocol: ProtocolDefinition,
): RunContractVersions {
  return {
    protocol: {
      id: protocol.metadata.id,
      definitionVersion: protocol.metadata.version,
      schemaVersion: protocol.schemaVersion,
    },
    researchGuide: {
      id: protocol.researchBasis.artifact,
      version: protocol.researchBasis.version,
    },
    evidenceSchemaVersion: EVIDENCE_SCHEMA_VERSION,
    findingSchemaVersion: FINDING_SCHEMA_VERSION,
    reportFormatVersion: REPORT_FORMAT_VERSION,
  };
}

export function serializeRunContractVersions(
  versions: RunContractVersions,
): SerializedRunContractVersions {
  return {
    protocol: {
      id: versions.protocol.id,
      definition_version: versions.protocol.definitionVersion,
      schema_version: versions.protocol.schemaVersion,
    },
    research_guide: {
      id: versions.researchGuide.id,
      version: versions.researchGuide.version,
    },
    evidence_schema_version: versions.evidenceSchemaVersion,
    finding_schema_version: versions.findingSchemaVersion,
    report_format_version: versions.reportFormatVersion,
  };
}
