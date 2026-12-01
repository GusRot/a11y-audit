import { describe, expect, it } from 'vitest';

import {
  importLighthouseResult,
  LighthouseResultError,
} from '../../src/lighthouse/index.js';

describe('Lighthouse result importer', () => {
  it('normalizes only accessibility score and referenced audit metadata', () => {
    expect(importLighthouseResult(lhr())).toEqual({
      version: '12.6.1',
      fetchTime: '2026-08-22T12:00:00.000Z',
      requestedUrl: 'https://shop.example/',
      finalUrl: 'https://shop.example/',
      accessibilityScore: 0.82,
      audits: [
        {
          id: 'button-name',
          title: 'Buttons have accessible names',
          score: 0,
          scoreDisplayMode: 'binary',
        },
      ],
    });
  });

  it('rejects a category reference without its audit result', () => {
    const value = lhr();
    value.audits = {};

    expect(() => importLighthouseResult(value)).toThrow(LighthouseResultError);
  });

  it('rejects scores outside the Lighthouse 0..1 range', () => {
    const value = lhr();
    value.categories.accessibility.score = 92;

    expect(() => importLighthouseResult(value)).toThrow(LighthouseResultError);
  });
});

function lhr() {
  return {
    lighthouseVersion: '12.6.1',
    fetchTime: '2026-08-22T12:00:00Z',
    requestedUrl: 'https://shop.example/',
    finalDisplayedUrl: 'https://shop.example/',
    categories: {
      accessibility: {
        score: 0.82,
        auditRefs: [{ id: 'button-name', weight: 10 }],
      },
    },
    audits: {
      'button-name': {
        id: 'button-name',
        title: 'Buttons have accessible names',
        score: 0,
        scoreDisplayMode: 'binary',
        details: { type: 'table', items: [] },
      },
      performance: {
        id: 'performance',
        title: 'Ignored non-accessibility audit',
        score: 1,
        scoreDisplayMode: 'binary',
      },
    } as Record<
      string,
      {
        id: string;
        title: string;
        score: number | null;
        scoreDisplayMode: string;
        details?: unknown;
      }
    >,
  };
}
