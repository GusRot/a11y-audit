import { describe, expect, it } from 'vitest';

import {
  createTechnicalRecommendation,
  formatTechnicalRecommendation,
} from '../../src/findings/index.js';
import { ACCESSIBILITY_CATEGORIES } from '../../src/protocol/index.js';

describe('technical recommendations', () => {
  it.each(ACCESSIBILITY_CATEGORIES)(
    'provides implementation and verification guidance for %s',
    (category) => {
      const recommendation = createTechnicalRecommendation(category);
      const formatted = formatTechnicalRecommendation(recommendation);

      expect(recommendation).toMatchObject({
        kind: 'implementation_guidance',
        category,
      });
      expect(recommendation.approach.length).toBeGreaterThan(20);
      expect(recommendation.verification.length).toBeGreaterThan(20);
      expect(formatted).toContain('Verification:');
      expect(formatted).not.toMatch(/```|@@|diff --git|<script/i);
    },
  );

  it('keeps an authoritative HTTP reference without generating a patch', () => {
    const recommendation = createTechnicalRecommendation('semantic_labeling', {
      reference: 'https://example.com/accessibility/names',
    });

    expect(formatTechnicalRecommendation(recommendation)).toContain(
      'Reference: https://example.com/accessibility/names',
    );
  });

  it('rejects non-HTTP references', () => {
    expect(() =>
      createTechnicalRecommendation('focus_visible', {
        reference: 'javascript:alert(1)',
      }),
    ).toThrow(RangeError);
  });
});
