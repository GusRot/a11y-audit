import { execFile } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, parse as parsePath } from 'node:path';
import { promisify } from 'node:util';

import { chromium } from 'playwright';

export type InstrumentStatus = 'used' | 'available_not_used' | 'not_configured';

export interface RunInstrumentVersions {
  readonly runtime: {
    readonly name: 'node';
    readonly version: string;
  };
  readonly browser: {
    readonly automation: {
      readonly name: 'playwright';
      readonly version: string;
    };
    readonly engine: {
      readonly name: 'chromium';
      readonly version: string;
    };
  };
  readonly axe: VersionedInstrumentState;
  readonly lighthouse: InstrumentState;
  readonly journeyAdapters: readonly {
    readonly id: string;
    readonly version: string;
  }[];
  readonly aiEvaluator:
    | { readonly status: 'not_configured' }
    | {
        readonly status: 'used';
        readonly provider: string;
        readonly model: string;
        readonly promptVersion: string;
      };
}

export type VersionedInstrumentState =
  | { readonly status: 'used'; readonly version: string }
  | { readonly status: 'available_not_used'; readonly version: string };

export type InstrumentState =
  | { readonly status: 'not_configured' }
  | { readonly status: 'used'; readonly version: string };

export class InstrumentVersionError extends Error {
  readonly code = 'instrument_version_unavailable';

  constructor(message: string, options?: { readonly cause?: unknown }) {
    super(message, { cause: options?.cause });
    this.name = 'InstrumentVersionError';
  }
}

const executeFile = promisify(execFile);
const require = createRequire(import.meta.url);

export async function collectRunInstrumentVersions(): Promise<RunInstrumentVersions> {
  const playwrightVersion = readPackageVersion('playwright');
  const axeVersion = readPackageVersion('@axe-core/playwright');
  const chromiumVersion = await readChromiumVersion();

  return {
    runtime: { name: 'node', version: process.versions.node },
    browser: {
      automation: { name: 'playwright', version: playwrightVersion },
      engine: { name: 'chromium', version: chromiumVersion },
    },
    axe: { status: 'available_not_used', version: axeVersion },
    lighthouse: { status: 'not_configured' },
    journeyAdapters: [],
    aiEvaluator: { status: 'not_configured' },
  };
}

function readPackageVersion(packageName: string): string {
  try {
    let directory = dirname(require.resolve(packageName));
    const filesystemRoot = parsePath(directory).root;
    while (directory !== filesystemRoot) {
      const manifestPath = join(directory, 'package.json');
      if (existsSync(manifestPath)) {
        const packageJson = JSON.parse(
          readFileSync(manifestPath, 'utf8'),
        ) as unknown;
        if (
          typeof packageJson === 'object' &&
          packageJson !== null &&
          'name' in packageJson &&
          packageJson.name === packageName &&
          'version' in packageJson &&
          typeof packageJson.version === 'string' &&
          packageJson.version.length > 0
        ) {
          return packageJson.version;
        }
      }
      directory = dirname(directory);
    }
  } catch (cause) {
    throw new InstrumentVersionError(`Unable to read ${packageName} version`, {
      cause,
    });
  }
  throw new InstrumentVersionError(`Invalid ${packageName} package version`);
}

async function readChromiumVersion(): Promise<string> {
  try {
    const { stdout } = await executeFile(chromium.executablePath(), [
      '--version',
    ]);
    const version = /\d+(?:\.\d+)+/.exec(stdout)?.[0];
    if (version === undefined) {
      throw new Error('Unexpected Chromium version output');
    }
    return version;
  } catch (cause) {
    throw new InstrumentVersionError('Unable to read Chromium version', {
      cause,
    });
  }
}
