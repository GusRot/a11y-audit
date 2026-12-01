import { describe, expect, it } from 'vitest';

import {
  redactEvidenceWrite,
  redactJson,
  redactSensitiveText,
  redactUrl,
} from '../../src/privacy/index.js';

describe('sensitive data redaction', () => {
  it('removes credentials, query, fragment and PII from URLs', () => {
    const result = redactUrl(
      'https://user:password@store.example/customer@example.com?token=secret#account',
    );

    expect(result.value).not.toMatch(
      /user|password|token|secret|account|customer@/,
    );
    expect(result.value).toContain('store.example');
    expect(result.removedFields).toEqual([
      'credentials',
      'query',
      'fragment',
      'path_pii',
    ]);
  });

  it('redacts sensitive JSON keys and PII inside otherwise safe fields', () => {
    const result = redactJson({
      token: 'secret-token',
      profile: {
        email: 'person@example.com',
        note: 'Contact backup@example.com',
      },
    });

    expect(JSON.stringify(result.value)).not.toMatch(
      /secret-token|person@example|backup@example/,
    );
    expect(result.removedFields).toEqual([
      '$.profile.email',
      '$.profile.note',
      '$.token',
    ]);
  });

  it('redacts auth headers, cookies, payment numbers and form values', () => {
    const result = redactSensitiveText(
      [
        'Authorization: Bearer abcdefghijklmnop',
        'Cookie: session=private',
        'Card 4111 1111 1111 1111',
        '<input value="Personal name">',
      ].join('\n'),
    );

    expect(result.value).not.toMatch(
      /abcdefghijklmnop|session=private|4111|Personal name/,
    );
    expect(result.removedFields).toEqual([
      'authorization',
      'cookie',
      'html_attribute',
      'payment_card',
    ]);
  });

  it('keeps long numbers that fail the Luhn checksum, such as timestamps', () => {
    const result = redactSensitiveText('runs/demo-1796148147793/run.json');

    expect(result.value).toBe('runs/demo-1796148147793/run.json');
    expect(result.removedFields).toEqual([]);
  });

  it('sanitizes nested result URLs in JSON without changing safe URLs or rule identifiers', () => {
    const input = {
      url: 'https://store.example/?token=private-token#account',
      nested: [
        { URL: 'https://user:secret@store.example/path?session=private' },
      ],
      safe: { url: 'https://store.example/products' },
      invalid: { url: 'Contact buyer@example.com' },
      numeric: { url: 123 },
      rule: 'url?pattern',
    };
    const result = redactJson(input);

    expect(result.value).toEqual({
      url: 'https://store.example/',
      nested: [{ URL: 'https://store.example/path' }],
      safe: input.safe,
      invalid: { url: 'Contact [REDACTED]' },
      numeric: input.numeric,
      rule: input.rule,
    });
    expect(result.removedFields).toEqual([
      '$.invalid.url',
      '$.nested[0].URL',
      '$.url',
    ]);
    expect(input.url).toContain('private-token');
    expect(redactJson(result.value).removedFields).toEqual([]);
  });

  it('prefixes redacted inline JSON paths without leaking the JSON root marker', () => {
    const result = redactEvidenceWrite({
      evidence: {
        schemaVersion: '0.1',
        id: 'evidence_redaction',
        kind: 'action',
        source: { type: 'browser' },
        capturedAt: '2026-08-22T12:00:00.000Z',
        runId: 'run_redaction',
        testId: 'test_redaction',
        page: {
          id: 'page_homepage',
          url: 'https://store.example/',
          journeyStage: 'homepage',
        },
        action: { sequence: 1, type: 'capture_dom' },
        artifacts: [],
        inlineData: { profile: { email: 'person@example.com' } },
        redaction: { status: 'not_required' },
      },
      artifacts: new Map(),
    });

    expect(result.evidence.inlineData).toEqual({
      profile: { email: '[REDACTED]' },
    });
    expect(result.evidence.redaction).toEqual({
      status: 'applied',
      removedFields: ['inline_data.profile.email'],
    });
  });
});
