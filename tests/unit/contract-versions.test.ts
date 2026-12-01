import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import {
  createRunContractVersions,
  REPORT_FORMAT_VERSION,
  serializeRunContractVersions,
} from '../../src/contracts/index.js';
import { EVIDENCE_SCHEMA_VERSION } from '../../src/evidence/index.js';
import { FINDING_SCHEMA_VERSION } from '../../src/findings/index.js';
import {
  parseProtocolYaml,
  PROTOCOL_SCHEMA_VERSION,
} from '../../src/protocol/index.js';

const protocolPath = fileURLToPath(
  new URL('../../protocols/ecommerce-desktop.yaml', import.meta.url),
);

describe('contract versions', () => {
  it('distinguishes the protocol definition from its schema', () => {
    const protocol = loadCanonicalProtocol();

    expect(protocol.schemaVersion).toBe(PROTOCOL_SCHEMA_VERSION);
    expect(protocol.metadata.id).toBe('ecommerce-priority-a11y');
    expect(protocol.metadata.version).toBe('0.1');
  });

  it('creates the complete version snapshot required by a run', () => {
    const versions = createRunContractVersions(loadCanonicalProtocol());

    expect(versions).toEqual({
      protocol: {
        id: 'ecommerce-priority-a11y',
        definitionVersion: '0.1',
        schemaVersion: PROTOCOL_SCHEMA_VERSION,
      },
      researchGuide: {
        id: 'priority_accessibility_verification_guide',
        version: '0.1',
      },
      evidenceSchemaVersion: EVIDENCE_SCHEMA_VERSION,
      findingSchemaVersion: FINDING_SCHEMA_VERSION,
      reportFormatVersion: REPORT_FORMAT_VERSION,
    });
  });

  it('serializes the snapshot using stable public field names', () => {
    const serialized = serializeRunContractVersions(
      createRunContractVersions(loadCanonicalProtocol()),
    );

    expect(serialized).toEqual({
      protocol: {
        id: 'ecommerce-priority-a11y',
        definition_version: '0.1',
        schema_version: '0.1',
      },
      research_guide: {
        id: 'priority_accessibility_verification_guide',
        version: '0.1',
      },
      evidence_schema_version: '0.1',
      finding_schema_version: '0.1',
      report_format_version: '0.1',
    });
  });
});

function loadCanonicalProtocol() {
  return parseProtocolYaml(readFileSync(protocolPath, 'utf8'), {
    environment: { AUDIT_BASE_URL: 'https://store.example' },
  });
}
