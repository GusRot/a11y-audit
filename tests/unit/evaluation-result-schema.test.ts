import { describe, expect, it } from 'vitest';

import {
  EvaluationValidationError,
  parseEvaluationResult,
  serializeEvaluationResult,
} from '../../src/evaluation/index.js';

describe('evaluation result schema', () => {
  it('parses a valid fail response with a structured finding', () => {
    expect(parseEvaluationResult(validFail())).toEqual({
      schemaVersion: '0.1',
      result: 'fail',
      confidence: 0.9,
      finding: {
        title: 'Submenu is unreachable',
        summary: 'Focus skipped the visible submenu.',
        category: 'keyboard_navigation',
        wcag: ['2.1.1'],
      },
      evidenceIds: ['evidence_focus'],
      requiresHumanReview: false,
    });
  });

  it.each([
    ['unknown result', { ...validFail(), result: 'maybe' }],
    ['confidence above one', { ...validFail(), confidence: 1.1 }],
    ['fail without finding', without(validFail(), 'finding')],
    [
      'inconclusive without review',
      {
        ...without(validFail(), 'finding'),
        result: 'inconclusive',
        requires_human_review: false,
      },
    ],
    [
      'pass with finding',
      { ...validFail(), result: 'pass', requires_human_review: false },
    ],
    ['unknown property', { ...validFail(), explanation: 'free text' }],
    [
      'duplicate evidence IDs',
      {
        ...validFail(),
        evidence_ids: ['evidence_focus', 'evidence_focus'],
      },
    ],
  ])('rejects %s', (_name, value) => {
    expect(() => parseEvaluationResult(value)).toThrowError(
      EvaluationValidationError,
    );
  });

  it('allows evidence-free inconclusive responses and serializes snake case', () => {
    expect(
      serializeEvaluationResult({
        schemaVersion: '0.1',
        result: 'inconclusive',
        confidence: 0.2,
        evidenceIds: [],
        requiresHumanReview: true,
      }),
    ).toEqual({
      schema_version: '0.1',
      result: 'inconclusive',
      confidence: 0.2,
      evidence_ids: [],
      requires_human_review: true,
    });
  });
});

function validFail(): Record<string, unknown> {
  return {
    schema_version: '0.1',
    result: 'fail',
    confidence: 0.9,
    finding: {
      title: 'Submenu is unreachable',
      summary: 'Focus skipped the visible submenu.',
      category: 'keyboard_navigation',
      wcag: ['2.1.1'],
    },
    evidence_ids: ['evidence_focus'],
    requires_human_review: false,
  };
}

function without(
  value: Record<string, unknown>,
  key: string,
): Record<string, unknown> {
  const copy = { ...value };
  delete copy[key];
  return copy;
}
