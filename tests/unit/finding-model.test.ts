import { describe, expect, it } from 'vitest';

import {
  createFindingId,
  FindingValidationError,
  parseFinding,
  serializeFinding,
  type FindingRecord,
} from '../../src/findings/index.js';
import type { SerializedFindingRecord } from '../../src/findings/serialized-types.js';

describe('finding model', () => {
  it('parses and normalizes a complete finding', () => {
    const finding = parseFinding(serializedFinding());

    expect(finding).toMatchObject({
      schemaVersion: '0.1',
      id: 'finding_01',
      scientificProvenance: {
        guide: {
          id: 'priority_accessibility_verification_guide',
          version: '0.1',
        },
        category: 'keyboard_navigation',
        empiricalPriority: 'high',
        wcagCriteria: ['2.4.3'],
      },
      finalPriority: 'critical',
      technicalImpact: 'serious',
      journeyImpact: 'blocking',
      status: 'confirmed_behavioral',
      confidence: 1,
      evidenceIds: ['evidence_focus_01', 'evidence_modal_01'],
      ownership: { type: 'first_party' },
    });
  });

  it('round-trips between domain and serialized representations', () => {
    const serialized = serializedFinding();
    expect(serializeFinding(parseFinding(serialized))).toEqual(serialized);
  });

  it('round-trips assisted provenance independently from scientific provenance', () => {
    const serialized = serializedFinding();
    serialized.assisted_provenance = {
      version: '0.1',
      provider: 'openai',
      model: 'configured-model',
      response_id: 'resp_safe_01',
      prompt: { id: 'accessibility_evaluator', version: '0.2' },
      input: { type: 'evidence_pack', id: 'evaluation_navigation' },
      evidence_ids: ['evidence_focus_01', 'evidence_modal_01'],
      validated_output_sha256: 'a'.repeat(64),
    };

    const parsed = parseFinding(serialized);
    expect(parsed.assistedProvenance).toMatchObject({
      responseId: 'resp_safe_01',
      input: { type: 'evidence_pack', id: 'evaluation_navigation' },
      validatedOutputSha256: 'a'.repeat(64),
    });
    expect(serializeFinding(parsed)).toEqual(serialized);
  });

  it.each([-0.01, 1.01])(
    'rejects confidence outside 0..1: %s',
    (confidence) => {
      const finding = serializedFinding();
      finding.confidence = confidence;

      expectInvalidFinding(finding, '/confidence');
    },
  );

  it('requires at least one concrete evidence reference', () => {
    const finding = serializedFinding();
    finding.evidence_ids = [];

    expectInvalidFinding(finding, '/evidence_ids');
  });

  it('keeps scientific priority separate but requires deterministic final priority', () => {
    const finding = serializedFinding();
    finding.scientific_provenance.empirical_priority = 'medium';

    const parsed = parseFinding(finding);
    expect(parsed.scientificProvenance.empiricalPriority).toBe('medium');
    expect(parsed.finalPriority).toBe('critical');
  });

  it('rejects final priority inconsistent with declared factors', () => {
    const finding = serializedFinding();
    finding.final_priority = 'low';

    expectInvalidFinding(finding, '/final_priority');
  });

  it('rejects unknown statuses and ownership values', () => {
    const finding = serializedFinding() as unknown as Record<string, unknown>;
    finding['status'] = 'passed';
    finding['ownership'] = { type: 'vendor' };

    expectInvalidFinding(finding, '/status');
    expectInvalidFinding(finding, '/ownership/type');
  });

  it('refuses to serialize invalid domain data', () => {
    const finding = parseFinding(serializedFinding());
    const invalid: FindingRecord = { ...finding, evidenceIds: [] };

    expect(() => serializeFinding(invalid)).toThrow(FindingValidationError);
  });

  it('generates opaque finding IDs without priority semantics', () => {
    expect(createFindingId()).toMatch(
      /^finding_[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
  });
});

function serializedFinding(): MutableSerializedFinding {
  return {
    schema_version: '0.1',
    id: 'finding_01',
    title: 'Checkout modal does not receive focus',
    scientific_provenance: {
      guide: {
        id: 'priority_accessibility_verification_guide',
        version: '0.1',
      },
      category: 'keyboard_navigation',
      empirical_priority: 'high',
      wcag_criteria: ['2.4.3'],
    },
    final_priority: 'critical',
    technical_impact: 'serious',
    journey_impact: 'blocking',
    status: 'confirmed_behavioral',
    confidence: 1,
    page: {
      id: 'page_cart',
      url: 'https://store.example/cart',
      journey_stage: 'cart',
      state: 'checkout_modal_open',
    },
    component: {
      name: 'Checkout modal',
      selector: '#checkout-modal',
      role: 'dialog',
    },
    description: 'Focus remains behind the visible modal after it is opened.',
    reproduction: {
      initial_state: 'Cart contains one product and checkout is available.',
      steps: [
        { sequence: 1, instruction: 'Focus the checkout button.' },
        { sequence: 2, instruction: 'Press Enter.' },
        { sequence: 3, instruction: 'Inspect the active element.' },
      ],
    },
    expected: 'Focus moves into the modal.',
    observed: 'Focus remains on the checkout button behind the modal.',
    evidence_ids: ['evidence_focus_01', 'evidence_modal_01'],
    recommendation:
      'Move focus to a suitable element inside the modal when it opens.',
    detectors: [
      {
        type: 'deterministic_rule',
        name: 'modal_initial_focus',
        version: '0.1.0',
      },
    ],
    ownership: { type: 'first_party', detail: 'Checkout interface' },
  };
}

function expectInvalidFinding(value: unknown, path: string): void {
  try {
    parseFinding(value);
    throw new Error('Expected finding validation to fail');
  } catch (error) {
    expect(error).toBeInstanceOf(FindingValidationError);
    expect((error as FindingValidationError).details).toEqual(
      expect.arrayContaining([expect.objectContaining({ path })]),
    );
  }
}

type MutableSerializedFinding = {
  -readonly [Key in keyof SerializedFindingRecord]: Mutable<
    SerializedFindingRecord[Key]
  >;
};

type Mutable<Value> = Value extends readonly (infer Item)[]
  ? Mutable<Item>[]
  : Value extends object
    ? { -readonly [Key in keyof Value]: Mutable<Value[Key]> }
    : Value;
