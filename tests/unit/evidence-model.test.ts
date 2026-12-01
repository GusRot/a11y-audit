import { describe, expect, it } from 'vitest';

import {
  createEvidenceId,
  EvidenceValidationError,
  parseEvidence,
  serializeEvidence,
  type EvidenceRecord,
} from '../../src/evidence/index.js';
import type { SerializedEvidenceRecord } from '../../src/evidence/serialized-types.js';

describe('evidence model', () => {
  it('parses and normalizes a valid serialized record', () => {
    const evidence = parseEvidence(serializedEvidence());

    expect(evidence).toMatchObject({
      schemaVersion: '0.1',
      id: 'evidence_01',
      kind: 'screenshot',
      capturedAt: '2026-08-21T21:00:00.000Z',
      runId: 'run_01',
      testId: 'keyboard-main-navigation',
      page: {
        id: 'page_home',
        journeyStage: 'homepage',
      },
      action: { id: 'capture-menu', sequence: 3, type: 'take_screenshot' },
      artifacts: [
        expect.objectContaining({
          path: 'tests/keyboard-main-navigation/step-03.png',
          mediaType: 'image/png',
        }),
      ],
    });
  });

  it('round-trips between domain and serialized representations', () => {
    const serialized = serializedEvidence();
    const domain = parseEvidence(serialized);

    expect(serializeEvidence(domain)).toEqual(serialized);
  });

  it('round-trips multicategory journey transition correlation', () => {
    const serialized = serializedEvidence();
    serialized.transition = {
      id: 'full-flow:transition:2',
      sequence: 2,
      from_stage: 'product_listing',
      to_stage: 'product_detail',
    };
    serialized.categories = [
      'keyboard_navigation',
      'focus_visible',
      'semantic_labeling',
    ];

    const domain = parseEvidence(serialized);

    expect(domain.transition).toEqual({
      id: 'full-flow:transition:2',
      sequence: 2,
      fromStage: 'product_listing',
      toStage: 'product_detail',
    });
    expect(domain.categories).toEqual(serialized.categories);
    expect(serializeEvidence(domain)).toEqual(serialized);
  });

  it('requires inline data or at least one artifact', () => {
    const serialized = serializedEvidence();
    serialized.artifacts = [];

    expectInvalidEvidence(serialized, '/');
  });

  it.each([
    '/absolute/file.png',
    '../outside.png',
    'pages/../secret.txt',
    'C:/secrets/data.png',
    'file:///secrets/data.png',
  ])('rejects unsafe artifact path %s', (path) => {
    const serialized = serializedEvidence();
    serialized.artifacts[0]!.path = path;

    expectInvalidEvidence(serialized, '/artifacts/0/path');
  });

  it('requires a canonical ISO 8601 UTC timestamp', () => {
    const serialized = serializedEvidence();
    serialized.captured_at = '2026-08-21T18:00:00-03:00';

    expectInvalidEvidence(serialized, '/captured_at');
  });

  it('accepts a valid UTC timestamp without milliseconds', () => {
    const serialized = serializedEvidence();
    serialized.captured_at = '2026-08-21T21:00:00Z';

    expect(parseEvidence(serialized).capturedAt).toBe('2026-08-21T21:00:00Z');
  });

  it('rejects calendar rollover in an ISO-shaped timestamp', () => {
    const serialized = serializedEvidence();
    serialized.captured_at = '2026-02-30T21:00:00Z';

    expectInvalidEvidence(serialized, '/captured_at');
  });

  it('requires redaction details when redaction was applied', () => {
    const serialized = serializedEvidence();
    delete (serialized.redaction as { removed_fields?: string[] })
      .removed_fields;

    expectInvalidEvidence(serialized, '/redaction');
  });

  it('refuses to serialize invalid domain data', () => {
    const evidence = parseEvidence(serializedEvidence());
    const unsafe: EvidenceRecord = {
      ...evidence,
      artifacts: [{ ...evidence.artifacts[0]!, path: '../../secret' }],
    };

    expect(() => serializeEvidence(unsafe)).toThrow(EvidenceValidationError);
  });

  it('generates opaque IDs that do not depend on audited content', () => {
    expect(createEvidenceId()).toMatch(
      /^evidence_[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
  });
});

function serializedEvidence(): MutableSerializedEvidence {
  return {
    schema_version: '0.1',
    id: 'evidence_01',
    kind: 'screenshot',
    source: { type: 'browser', tool: 'chromium', version: '140.0.0' },
    captured_at: '2026-08-21T21:00:00.000Z',
    run_id: 'run_01',
    test_id: 'keyboard-main-navigation',
    page: {
      id: 'page_home',
      url: 'https://store.example/',
      journey_stage: 'homepage',
      state: 'main_menu_open',
    },
    action: {
      id: 'capture-menu',
      sequence: 3,
      type: 'take_screenshot',
    },
    artifacts: [
      {
        id: 'artifact_01',
        kind: 'image',
        path: 'tests/keyboard-main-navigation/step-03.png',
        media_type: 'image/png',
        sha256: 'a'.repeat(64),
        bytes: 1200,
      },
    ],
    redaction: {
      status: 'applied',
      removed_fields: ['query.email'],
    },
  };
}

function expectInvalidEvidence(value: unknown, path: string): void {
  try {
    parseEvidence(value);
    throw new Error('Expected evidence validation to fail');
  } catch (error) {
    expect(error).toBeInstanceOf(EvidenceValidationError);
    expect((error as EvidenceValidationError).details).toEqual(
      expect.arrayContaining([expect.objectContaining({ path })]),
    );
  }
}

type MutableSerializedEvidence = {
  -readonly [Key in keyof SerializedEvidenceRecord]: Mutable<
    SerializedEvidenceRecord[Key]
  >;
};

type Mutable<Value> = Value extends readonly (infer Item)[]
  ? Mutable<Item>[]
  : Value extends object
    ? { -readonly [Key in keyof Value]: Mutable<Value[Key]> }
    : Value;
