import { launch, type LaunchedChrome } from 'chrome-launcher';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import lighthouse from 'lighthouse';
import { chromium } from 'playwright';

import { LighthouseResultError } from './errors.js';
import type {
  LighthouseCollectionRequest,
  LighthouseProvider,
} from './types.js';

interface LighthouseRunResult {
  readonly lhr: unknown;
}

export interface LocalLighthouseProviderDependencies {
  readonly launchChrome: (options: {
    readonly chromePath: string;
    readonly chromeFlags: string[];
    readonly logLevel: 'silent';
    readonly userDataDir: false;
  }) => Promise<Pick<LaunchedChrome, 'port' | 'kill'>>;
  readonly runLighthouse: (
    url: string,
    flags: {
      readonly port: number;
      readonly output: 'json';
      readonly logLevel: 'silent';
      readonly onlyCategories: ['accessibility'];
    },
  ) => Promise<LighthouseRunResult | undefined>;
  readonly chromePath: string;
}

export interface LocalLighthouseProviderOptions {
  readonly trustedCertificateSpki?: string;
}

export class LocalLighthouseProvider implements LighthouseProvider {
  readonly id = 'lighthouse-local';
  readonly #dependencies: LocalLighthouseProviderDependencies;
  readonly #options: LocalLighthouseProviderOptions;

  constructor(
    dependencies: LocalLighthouseProviderDependencies = defaults(),
    options: LocalLighthouseProviderOptions = {},
  ) {
    this.#dependencies = dependencies;
    this.#options = options;
  }

  async collect(request: LighthouseCollectionRequest): Promise<unknown> {
    if (request.mode !== 'snapshot' || request.category !== 'accessibility') {
      throw new LighthouseResultError(
        'Local Lighthouse provider only supports accessibility snapshots',
        [],
      );
    }
    const userDataDir = await mkdtemp(join(tmpdir(), 'a11y-lighthouse-'));
    let chrome: Pick<LaunchedChrome, 'port' | 'kill'> | undefined;
    try {
      chrome = await this.#dependencies.launchChrome({
        chromePath: this.#dependencies.chromePath,
        chromeFlags: [
          '--headless=new',
          '--disable-gpu',
          '--disable-dev-shm-usage',
          '--no-first-run',
          `--user-data-dir=${userDataDir}`,
          ...(this.#options.trustedCertificateSpki === undefined
            ? []
            : [
                `--ignore-certificate-errors-spki-list=${this.#options.trustedCertificateSpki}`,
              ]),
        ],
        logLevel: 'silent',
        userDataDir: false,
      });
      const result = await this.#dependencies.runLighthouse(request.url, {
        port: chrome.port,
        output: 'json',
        logLevel: 'silent',
        onlyCategories: ['accessibility'],
      });
      if (result === undefined) {
        throw new LighthouseResultError(
          'Local Lighthouse execution returned no result',
          [],
        );
      }
      return result.lhr;
    } finally {
      chrome?.kill();
      await rm(userDataDir, { recursive: true, force: true });
    }
  }
}

function defaults(): LocalLighthouseProviderDependencies {
  return {
    launchChrome: launch,
    runLighthouse: async (url, flags) => lighthouse(url, flags),
    chromePath: chromium.executablePath(),
  };
}
