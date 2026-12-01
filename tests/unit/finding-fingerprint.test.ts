import { describe, expect, it } from 'vitest';

import type { FindingRecord } from '../../src/findings/index.js';
import {
  createFindingFingerprint,
  createFindingFingerprintAliases,
} from '../../src/project/index.js';

describe('versioned finding fingerprint', () => {
  it('keeps the same cause stable across ephemeral URLs, IDs, and finding UUIDs', () => {
    const first = createFindingFingerprint(
      finding({
        id: 'finding_first',
        url: 'https://shop.example/products/12345?campaign=one#details',
        selector: '#product-12345 button:nth-child(2)',
        title: 'Button has no accessible name',
      }),
    );
    const second = createFindingFingerprint(
      finding({
        id: 'finding_second',
        url: 'https://shop.example/products/98765?campaign=two#reviews',
        selector: '#product-98765   button:nth-child(8)',
        title: 'Updated presentation text',
      }),
    );

    expect(first.value).toBe(second.value);
    expect(first).toMatchObject({
      version: '0.1',
      signals: {
        origin: 'https://shop.example',
        normalized_route: '/products/:id',
        structural_selector: '#:id button:nth-child(*)',
      },
    });
    expect(first.value).toMatch(/^sha256:[a-f0-9]{64}$/);
    expect(createFindingFingerprintAliases(finding({}))).toHaveLength(1);
  });

  it('distinguishes rule, stage, stable route, and ownership changes', () => {
    const baseline = createFindingFingerprint(finding({})).value;

    expect(
      createFindingFingerprint(finding({ componentName: 'image-alt' })).value,
    ).not.toBe(baseline);
    expect(
      createFindingFingerprint(finding({ journeyStage: 'checkout_start' }))
        .value,
    ).not.toBe(baseline);
    expect(
      createFindingFingerprint(
        finding({ url: 'https://shop.example/category/shoes' }),
      ).value,
    ).not.toBe(baseline);
    expect(
      createFindingFingerprint(finding({ ownershipType: 'third_party' })).value,
    ).not.toBe(baseline);
  });

  it('normalizes detector ordering and Unicode-compatible text', () => {
    const first = finding({});
    const second: FindingRecord = {
      ...first,
      component: { ...first.component, name: '  BUTTON-NAME  ' },
      detectors: [...first.detectors].reverse(),
    };

    expect(createFindingFingerprint(first).value).toBe(
      createFindingFingerprint(second).value,
    );
  });
});

function finding(
  overrides: {
    readonly id?: string;
    readonly url?: string;
    readonly selector?: string;
    readonly title?: string;
    readonly componentName?: string;
    readonly journeyStage?: FindingRecord['page']['journeyStage'];
    readonly ownershipType?: FindingRecord['ownership']['type'];
  } = {},
): FindingRecord {
  return {
    schemaVersion: '0.1',
    id: overrides.id ?? 'finding_base',
    title: overrides.title ?? 'Button has no accessible name',
    scientificProvenance: {
      guide: { id: 'guide', version: '0.1' },
      empiricalPriority: 'high',
      category: 'semantic_labeling',
      wcagCriteria: ['4.1.2'],
    },
    finalPriority: 'medium',
    technicalImpact: 'moderate',
    journeyImpact: 'none',
    status: 'confirmed_automated',
    confidence: 1,
    page: {
      id: 'page_product',
      url: overrides.url ?? 'https://shop.example/products/shoe',
      journeyStage: overrides.journeyStage ?? 'product_detail',
      state: 'configured',
    },
    component: {
      name: overrides.componentName ?? 'button-name',
      role: 'button',
      selector: overrides.selector ?? '#buy button:nth-child(1)',
    },
    description: 'description',
    reproduction: {
      initialState: 'product',
      steps: [{ sequence: 1, instruction: 'inspect' }],
    },
    expected: 'named',
    observed: 'unnamed',
    evidenceIds: ['evidence_one'],
    recommendation: 'name it',
    detectors: [
      { type: 'axe', name: 'axe-core', version: '4.13.0' },
      { type: 'deterministic_rule', name: 'dom-rules', version: '0.1' },
    ],
    ownership: { type: overrides.ownershipType ?? 'first_party' },
  };
}
