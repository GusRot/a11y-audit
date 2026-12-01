import { describe, expect, it } from 'vitest';

import type { FindingRecord } from '../../src/findings/index.js';
import {
  deriveFindingPriorityDimensions,
  OPERATIONAL_SEVERITIES,
} from '../../src/priority/index.js';

describe('operational priority dimensions', () => {
  it.each([
    ['blocking journey', 'moderate', 'blocking', 'critical'],
    ['critical technical impact', 'critical', 'none', 'high'],
    ['major journey impact', 'minor', 'major', 'high'],
    ['serious technical impact', 'serious', 'none', 'medium'],
    ['moderate journey impact', 'minor', 'moderate', 'medium'],
    ['limited impact', 'minor', 'minor', 'low'],
  ] as const)(
    'maps %s to observed severity %s',
    (_label, technicalImpact, journeyImpact, severity) => {
      expect(
        deriveFindingPriorityDimensions(
          finding({ technicalImpact, journeyImpact }),
        ).severity,
      ).toMatchObject({ value: severity, basis: 'observed' });
    },
  );

  it('keeps research recurrence as scientific provenance, not severity', () => {
    const dimensions = deriveFindingPriorityDimensions(
      finding({
        researchPriority: 'high',
        technicalImpact: 'minor',
        journeyImpact: 'none',
      }),
    );

    expect(dimensions.severity.value).toBe('low');
    expect(dimensions.researchRecurrence).toMatchObject({
      value: 'high',
      basis: 'scientific_provenance',
    });
    expect(dimensions.researchRecurrence.reason).toContain('guide@0.1');
  });

  it('does not invent exposure, criticality, persistence, or regression', () => {
    const dimensions = deriveFindingPriorityDimensions(finding({}));

    for (const dimension of [
      dimensions.journeyCriticality,
      dimensions.exposure,
      dimensions.persistence,
      dimensions.regression,
    ]) {
      expect(dimension).toMatchObject({ value: 'unknown', basis: 'unknown' });
    }
  });

  it('derives observed scope from occurrences without claiming global reach', () => {
    const repeated = deriveFindingPriorityDimensions(
      finding({ occurrenceUrls: ['/product/one', '/product/one'] }),
    );
    const multiPage = deriveFindingPriorityDimensions(
      finding({ occurrenceUrls: ['/product/one', '/product/two'] }),
    );

    expect(repeated.affectedScope).toMatchObject({
      value: 'repeated',
      basis: 'observed',
    });
    expect(multiPage.affectedScope).toMatchObject({
      value: 'multi_page',
      basis: 'observed',
    });
    expect(OPERATIONAL_SEVERITIES).toEqual([
      'critical',
      'high',
      'medium',
      'low',
    ]);
  });

  it('accepts explicit configured and observed context with reasons', () => {
    const dimensions = deriveFindingPriorityDimensions(finding({}), {
      journeyCriticality: 'essential',
      affectedScope: 'global',
      affectedScopeReason: 'Header component appears on every route',
      exposure: 'high',
      exposureReason: 'Analytics show the header in most sessions',
      persistence: 'persistent',
      regression: 'yes',
    });

    expect(dimensions).toMatchObject({
      journeyCriticality: { value: 'essential', basis: 'configured' },
      affectedScope: { value: 'global', basis: 'configured' },
      exposure: { value: 'high', basis: 'observed' },
      persistence: { value: 'persistent', basis: 'observed' },
      regression: { value: 'yes', basis: 'observed' },
    });
  });
});

function finding(options: {
  readonly researchPriority?: 'high' | 'medium';
  readonly technicalImpact?: FindingRecord['technicalImpact'];
  readonly journeyImpact?: FindingRecord['journeyImpact'];
  readonly occurrenceUrls?: readonly string[];
}): FindingRecord {
  const page = {
    id: 'page_product',
    url: 'https://shop.example/product/one',
    journeyStage: 'product_detail' as const,
    state: 'configured',
  };
  return {
    schemaVersion: '0.1',
    id: 'finding_one',
    title: 'Missing name',
    scientificProvenance: {
      guide: { id: 'guide', version: '0.1' },
      category: 'semantic_labeling',
      empiricalPriority: options.researchPriority ?? 'high',
      wcagCriteria: ['4.1.2'],
    },
    finalPriority: 'medium',
    technicalImpact: options.technicalImpact ?? 'moderate',
    journeyImpact: options.journeyImpact ?? 'none',
    status: 'confirmed_automated',
    confidence: 1,
    page,
    component: { name: 'button-name', role: 'button', selector: '#buy' },
    ...(options.occurrenceUrls === undefined
      ? {}
      : {
          occurrences: options.occurrenceUrls.map((url, index) => ({
            selector: `#buy-${index}`,
            html: '<button></button>',
            page: {
              ...page,
              id: `page_${index}`,
              url: `https://shop.example${url}`,
            },
          })),
        }),
    description: 'description',
    reproduction: {
      initialState: 'product',
      steps: [{ sequence: 1, instruction: 'inspect' }],
    },
    expected: 'named',
    observed: 'unnamed',
    evidenceIds: ['evidence_one'],
    recommendation: 'name it',
    detectors: [{ type: 'axe', name: 'axe-core', version: '4.13.0' }],
    ownership: { type: 'first_party' },
  };
}
