import { describe, expect, it } from 'vitest';

import {
  ConfigurableJourneyAdapter,
  JourneyAdapterError,
  type JourneyAdapter,
} from '../../src/journey/index.js';

describe('ConfigurableJourneyAdapter', () => {
  it('normalizes configured URLs and selectors', () => {
    const adapter = new ConfigurableJourneyAdapter({
      id: 'storefront_fixture',
      version: '1.0',
      baseUrl: 'https://shop.example/base/',
      urls: {
        homepage: '/',
        product_detail: 'products/example',
      },
      selectors: { add_to_cart: ' [data-action="add-to-cart"] ' },
    });

    expect(adapter.metadata).toEqual({
      id: 'storefront_fixture',
      version: '1.0',
    });
    expect(adapter.resolveUrl('homepage')).toBe('https://shop.example/');
    expect(adapter.resolveUrl('product_detail')).toBe(
      'https://shop.example/base/products/example',
    );
    expect(adapter.resolveSelector('add_to_cart')).toBe(
      '[data-action="add-to-cart"]',
    );
    expect(adapter.resolveSelector('unknown')).toBeUndefined();
    expect(adapter.resolveUrl('https://shop.example/direct')).toBeUndefined();
    expect(adapter.resolveSelector('#direct')).toBeUndefined();
  });

  it('accepts deterministic journey inputs and optional site landmarks', () => {
    const adapter = new ConfigurableJourneyAdapter({
      id: 'configured_store',
      version: '1.0',
      baseUrl: 'https://shop.example',
      inputs: {
        product: ' Trail shoe ',
        category: ' Running ',
        search: ' waterproof shoes ',
      },
      landmarks: {
        main_navigation: ' nav[aria-label="Main"] ',
        site_search: ' form[role="search"] ',
        product_detail: ' main[data-page="product"] ',
      },
      selectors: {
        product_detail: '#configured-product',
      },
    });

    expect(adapter.resolveInput('product')).toBe('Trail shoe');
    expect(adapter.resolveInput('category')).toBe('Running');
    expect(adapter.resolveInput('search')).toBe('waterproof shoes');
    expect(adapter.resolveLandmark('main_navigation')).toBe(
      'nav[aria-label="Main"]',
    );
    expect(adapter.resolveSelector('site_search')).toBe('form[role="search"]');
    expect(adapter.resolveSelector('product_detail')).toBe(
      '#configured-product',
    );
  });

  it('delegates missing values to an optional generic fallback', () => {
    const fallback: JourneyAdapter = {
      metadata: { id: 'semantic_fallback', version: '1.0' },
      resolveUrl: (name) =>
        name === 'cart' ? 'https://shop.example/cart' : undefined,
      resolveSelector: (name) =>
        name === 'main_navigation' ? 'nav[aria-label]' : undefined,
    };
    const adapter = new ConfigurableJourneyAdapter({
      id: 'site_configuration',
      version: '1.0',
      baseUrl: 'https://shop.example',
      fallback,
    });

    expect(adapter.resolveUrl('cart')).toBe('https://shop.example/cart');
    expect(adapter.resolveSelector('main_navigation')).toBe('nav[aria-label]');
  });

  it.each([
    {
      options: {
        id: 'invalid-id',
        version: '1.0',
        baseUrl: 'https://shop.example',
      },
      code: 'adapter_invalid_metadata',
    },
    {
      options: {
        id: 'adapter',
        version: '1.0',
        baseUrl: 'file:///tmp/store',
      },
      code: 'adapter_invalid_url',
    },
    {
      options: {
        id: 'adapter',
        version: '1.0',
        baseUrl: 'https://shop.example',
        urls: { product: 'javascript:alert(1)' },
      },
      code: 'adapter_invalid_url',
    },
    {
      options: {
        id: 'adapter',
        version: '1.0',
        baseUrl: 'https://shop.example',
        selectors: { add_to_cart: '  ' },
      },
      code: 'adapter_invalid_selector',
    },
    {
      options: {
        id: 'adapter',
        version: '1.0',
        baseUrl: 'https://shop.example',
        inputs: { search: '  ' },
      },
      code: 'adapter_invalid_input',
    },
    {
      options: {
        id: 'adapter',
        version: '1.0',
        baseUrl: 'https://shop.example',
        landmarks: { footer: 'footer' } as never,
      },
      code: 'adapter_invalid_key',
    },
  ])('rejects invalid configuration with $code', ({ options, code }) => {
    expect(() => new ConfigurableJourneyAdapter(options)).toThrowError(
      expect.objectContaining<Partial<JourneyAdapterError>>({
        code: code as JourneyAdapterError['code'],
      }),
    );
  });
});
