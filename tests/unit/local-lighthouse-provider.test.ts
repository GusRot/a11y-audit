import { describe, expect, it, vi } from 'vitest';

import {
  LighthouseResultError,
  LocalLighthouseProvider,
} from '../../src/lighthouse/index.js';

describe('local Lighthouse provider', () => {
  it('runs only the accessibility category and always closes Chrome', async () => {
    const kill = vi.fn();
    const launchChrome = vi.fn(async () => ({ port: 9222, kill }));
    const lhr = { lighthouseVersion: '12.8.2' };
    const runLighthouse = vi.fn(async () => ({ lhr }));
    const provider = new LocalLighthouseProvider({
      launchChrome,
      runLighthouse,
      chromePath: '/chromium',
    });

    await expect(
      provider.collect({
        url: 'https://shop.example/products',
        mode: 'snapshot',
        category: 'accessibility',
      }),
    ).resolves.toBe(lhr);
    expect(launchChrome).toHaveBeenCalledWith(
      expect.objectContaining({ chromePath: '/chromium' }),
    );
    expect(runLighthouse).toHaveBeenCalledWith(
      'https://shop.example/products',
      expect.objectContaining({
        port: 9222,
        output: 'json',
        onlyCategories: ['accessibility'],
      }),
    );
    expect(kill).toHaveBeenCalledOnce();
  });

  it('closes Chrome when Lighthouse does not produce a result', async () => {
    const kill = vi.fn();
    const provider = new LocalLighthouseProvider({
      launchChrome: async () => ({ port: 9222, kill }),
      runLighthouse: async () => undefined,
      chromePath: '/chromium',
    });

    await expect(
      provider.collect({
        url: 'https://shop.example/',
        mode: 'snapshot',
        category: 'accessibility',
      }),
    ).rejects.toBeInstanceOf(LighthouseResultError);
    expect(kill).toHaveBeenCalledOnce();
  });

  it('confines a private-certificate exception to the configured SPKI', async () => {
    const launchChrome = vi.fn(
      async (options: { readonly chromeFlags: string[] }) => {
        void options;
        return {
          port: 9222,
          kill: vi.fn(),
        };
      },
    );
    const pin = '4O+fzdADsxjdxlZEE4ys04Ll9QNqHkp9e2xumCSaXTs=';
    const provider = new LocalLighthouseProvider(
      {
        launchChrome,
        runLighthouse: async () => ({ lhr: {} }),
        chromePath: '/chromium',
      },
      { trustedCertificateSpki: pin },
    );

    await provider.collect({
      url: 'https://private-store.example/',
      mode: 'snapshot',
      category: 'accessibility',
    });

    expect(launchChrome).toHaveBeenCalledWith(
      expect.objectContaining({
        chromeFlags: expect.arrayContaining([
          `--ignore-certificate-errors-spki-list=${pin}`,
        ]),
      }),
    );
    expect(
      launchChrome.mock.calls[0]?.[0].chromeFlags.includes(
        '--ignore-certificate-errors',
      ),
    ).toBe(false);
  });
});
