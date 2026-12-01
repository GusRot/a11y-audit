import { Ajv2020 } from 'ajv/dist/2020.js';

import schema from './lhr.schema.json' with { type: 'json' };
import { LighthouseResultError } from './errors.js';
import type { LighthouseMetadata } from './types.js';
import { formatAjvValidationErrors } from '../contracts/index.js';

interface LighthouseResultInput {
  readonly lighthouseVersion: string;
  readonly fetchTime: string;
  readonly requestedUrl: string;
  readonly finalDisplayedUrl: string;
  readonly categories: {
    readonly accessibility: {
      readonly score: number | null;
      readonly auditRefs: readonly { readonly id: string }[];
    };
  };
  readonly audits: Readonly<
    Record<
      string,
      {
        readonly id: string;
        readonly title: string;
        readonly score: number | null;
        readonly scoreDisplayMode: string;
      }
    >
  >;
}

const ajv = new Ajv2020({ allErrors: true, strict: true });
const validate = ajv.compile<LighthouseResultInput>(schema);

export function importLighthouseResult(value: unknown): LighthouseMetadata {
  if (!validate(value)) {
    throw new LighthouseResultError(
      'Lighthouse result does not contain valid accessibility metadata',
      formatAjvValidationErrors(validate.errors ?? []).map(
        (error) => `${error.path}: ${error.message}`,
      ),
    );
  }
  assertHttpUrl(value.requestedUrl, 'requestedUrl');
  assertHttpUrl(value.finalDisplayedUrl, 'finalDisplayedUrl');
  if (!Number.isFinite(Date.parse(value.fetchTime))) {
    throw new LighthouseResultError('Lighthouse fetchTime is invalid', [
      '/fetchTime: must be an ISO-8601 timestamp',
    ]);
  }

  const audits = value.categories.accessibility.auditRefs.map(({ id }) => {
    const audit = value.audits[id];
    if (audit === undefined) {
      throw new LighthouseResultError(
        `Lighthouse accessibility audit ${id} is missing`,
        [`/audits/${id}: referenced audit is missing`],
      );
    }
    return {
      id: audit.id,
      title: audit.title,
      score: audit.score,
      scoreDisplayMode: audit.scoreDisplayMode,
    };
  });

  return {
    version: value.lighthouseVersion,
    fetchTime: new Date(value.fetchTime).toISOString(),
    requestedUrl: value.requestedUrl,
    finalUrl: value.finalDisplayedUrl,
    accessibilityScore: value.categories.accessibility.score,
    audits,
  };
}

function assertHttpUrl(value: string, field: string): void {
  try {
    const url = new URL(value);
    if (url.protocol === 'http:' || url.protocol === 'https:') return;
  } catch {
    // Report the same public validation error below.
  }
  throw new LighthouseResultError(`Lighthouse ${field} is invalid`, [
    `/${field}: must be an absolute HTTP(S) URL`,
  ]);
}
