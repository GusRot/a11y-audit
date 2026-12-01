import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { parseProtocolYaml } from '../../src/protocol/index.js';
import {
  createScientificProvenance,
  normalizeScientificProvenance,
  serializeScientificProvenance,
} from '../../src/research/index.js';

const protocolPath = fileURLToPath(
  new URL('../../protocols/ecommerce-desktop.yaml', import.meta.url),
);

describe('scientific provenance', () => {
  it('derives provenance from the guide and selected protocol test', () => {
    const protocol = parseProtocolYaml(readFileSync(protocolPath, 'utf8'), {
      environment: { AUDIT_BASE_URL: 'https://store.example' },
    });
    const test = protocol.tests[0]!;

    expect(createScientificProvenance(protocol, test)).toEqual({
      guide: {
        id: 'priority_accessibility_verification_guide',
        version: '0.1',
      },
      category: 'semantic_labeling',
      empiricalPriority: 'high',
      wcagCriteria: ['1.1.1', '1.3.1', '4.1.2'],
    });
  });

  it('round-trips the public provenance representation', () => {
    const provenance = {
      guide: { id: 'guide', version: '0.1' },
      category: 'focus_visible',
      empiricalPriority: 'medium',
      wcagCriteria: ['2.4.7'],
    } as const;

    expect(
      normalizeScientificProvenance(serializeScientificProvenance(provenance)),
    ).toEqual(provenance);
  });
});
