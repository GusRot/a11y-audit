import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  importLighthouseResult,
  LocalLighthouseProvider,
} from '../../src/lighthouse/index.js';

describe('local Lighthouse provider integration', () => {
  let server: Server;
  let origin: string;

  beforeAll(async () => {
    server = createServer((_request, response) => {
      response.setHeader('content-type', 'text/html; charset=utf-8');
      response.end(
        '<!doctype html><html lang="en"><title>Fixture</title><main><h1>Store</h1><button>Buy</button></main></html>',
      );
    });
    await new Promise<void>((resolve) =>
      server.listen(0, '127.0.0.1', resolve),
    );
    origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) =>
      server.close((error) =>
        error === undefined ? resolve() : reject(error),
      ),
    );
  });

  it('collects a real accessibility LHR using the installed Chromium', async () => {
    const raw = await new LocalLighthouseProvider().collect({
      url: origin,
      mode: 'snapshot',
      category: 'accessibility',
    });
    const metadata = importLighthouseResult(raw);

    expect(metadata.version).toMatch(/^13\./);
    expect(metadata.requestedUrl).toBe(`${origin}/`);
    expect(metadata.accessibilityScore).toEqual(expect.any(Number));
    expect(metadata.audits.length).toBeGreaterThan(0);
  }, 30_000);
});
