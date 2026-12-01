import { describe, expect, it } from 'vitest';

import {
  assertStructuredReproduction,
  FindingValidationError,
  type StructuredReproduction,
} from '../../src/findings/index.js';

describe('structured finding reproduction', () => {
  it('accepts URL, initial state, ordered actions, outcomes and evidence', () => {
    expect(() =>
      assertStructuredReproduction(validReproduction()),
    ).not.toThrow();
  });

  it.each([
    [
      'URL',
      { page: { id: 'page', url: '/cart', journeyStage: 'cart' } },
      '/page/url',
    ],
    [
      'initial state',
      {
        reproduction: {
          initialState: ' ',
          steps: validReproduction().reproduction.steps,
        },
      },
      '/reproduction/initial_state',
    ],
    [
      'ordered actions',
      {
        reproduction: {
          initialState: 'Cart open.',
          steps: [{ sequence: 2, instruction: 'Press checkout.' }],
        },
      },
      '/reproduction/steps/0/sequence',
    ],
    ['expected result', { expected: ' ' }, '/expected'],
    ['observed result', { observed: '' }, '/observed'],
    ['evidence', { evidenceIds: [] }, '/evidence_ids'],
  ] as const)('rejects an invalid %s', (_label, override, path) => {
    const reproduction = {
      ...validReproduction(),
      ...override,
    } as StructuredReproduction;

    expectDetails(() => assertStructuredReproduction(reproduction), path);
  });

  it('rejects duplicate evidence references', () => {
    expectDetails(
      () =>
        assertStructuredReproduction({
          ...validReproduction(),
          evidenceIds: ['evidence_cart', 'evidence_cart'],
        }),
      '/evidence_ids',
    );
  });
});

function validReproduction(): StructuredReproduction {
  return {
    page: {
      id: 'page_cart',
      url: 'https://shop.example/cart',
      journeyStage: 'cart',
    },
    reproduction: {
      initialState: 'Cart contains one product.',
      steps: [
        { sequence: 1, instruction: 'Focus the checkout button.' },
        { sequence: 2, instruction: 'Press Enter.' },
      ],
    },
    expected: 'Checkout starts.',
    observed: 'Focus remains in the cart.',
    evidenceIds: ['evidence_cart'],
  };
}

function expectDetails(action: () => void, path: string): void {
  try {
    action();
    throw new Error('Expected reproduction validation to fail');
  } catch (error) {
    expect(error).toBeInstanceOf(FindingValidationError);
    expect((error as FindingValidationError).details).toEqual(
      expect.arrayContaining([expect.objectContaining({ path })]),
    );
  }
}
