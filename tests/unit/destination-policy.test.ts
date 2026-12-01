import { describe, expect, it } from 'vitest';

import {
  DestinationPolicy,
  DestinationPolicyError,
} from '../../src/browser/index.js';

describe('destination policy', () => {
  const policy = new DestinationPolicy({
    authorizedUrl: 'https://store.example/catalog',
    additionalAllowedOrigins: ['https://checkout.example/path'],
  });

  it.each([
    'https://store.example/',
    'https://store.example/product?id=1',
    'https://checkout.example/start',
  ])('allows an explicitly authorized origin: %s', (url) => {
    expect(policy.evaluate(url)).toEqual({ allowed: true });
  });

  it.each([
    ['origin_not_allowed', 'https://other.example/'],
    ['unsupported_protocol', 'file:///tmp/store.html'],
    ['embedded_credentials', 'https://user:secret@store.example/'],
    ['invalid_url', '/relative'],
  ] as const)('blocks %s destinations', (reason, url) => {
    expect(policy.evaluate(url)).toEqual({ allowed: false, reason });
    expect(() => policy.assertAllowed(url)).toThrow(DestinationPolicyError);
  });
});
