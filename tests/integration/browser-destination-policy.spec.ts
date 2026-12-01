import { existsSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import { chromium } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { BrowserRunner } from '../../src/browser/index.js';

const chromiumInstalled = existsSync(chromium.executablePath());

describe.skipIf(!chromiumInstalled)('browser destination enforcement', () => {
  let authorizedServer: Server;
  let externalServer: Server;
  let authorizedOrigin: string;
  let externalOrigin: string;
  let externalDocumentRequests = 0;
  let externalResourceRequests = 0;

  beforeAll(async () => {
    externalServer = createServer((request, response) => {
      if (request.url === '/asset.js') {
        externalResourceRequests += 1;
        response.setHeader('content-type', 'application/javascript');
        response.end('document.body.dataset.externalResource = "loaded";');
        return;
      }
      externalDocumentRequests += 1;
      response.setHeader('content-type', 'text/html');
      response.end('<main>external</main>');
    });
    externalOrigin = await listen(externalServer);

    authorizedServer = createServer((request, response) => {
      if (request.url === '/redirect-same') {
        response.writeHead(302, { location: '/final' });
        response.end();
        return;
      }
      if (request.url === '/redirect-external') {
        response.writeHead(302, { location: `${externalOrigin}/external` });
        response.end();
        return;
      }
      if (request.url === '/with-external-resource') {
        response.setHeader('content-type', 'text/html');
        response.end(
          `<body><script src="${externalOrigin}/asset.js"></script></body>`,
        );
        return;
      }
      if (request.url === '/with-external-iframe') {
        response.setHeader('content-type', 'text/html');
        response.end(`<iframe src="${externalOrigin}/frame"></iframe>`);
        return;
      }
      if (request.url === '/with-external-popup') {
        response.setHeader('content-type', 'text/html');
        response.end(
          `<button id="open" onclick="window.open('${externalOrigin}/popup')">Open</button>`,
        );
        return;
      }
      if (request.url === '/with-external-link') {
        response.setHeader('content-type', 'text/html');
        response.end(
          `<a id="leave" href="${externalOrigin}/linked">Continue</a>`,
        );
        return;
      }
      response.setHeader('content-type', 'text/html');
      response.end('<main id="final">authorized</main>');
    });
    authorizedOrigin = await listen(authorizedServer);
  });

  afterAll(async () => {
    await Promise.all([close(authorizedServer), close(externalServer)]);
  });

  it('allows same-origin redirects and external subresources', async () => {
    externalResourceRequests = 0;
    const runner = await createRunner();
    try {
      const redirected = await runner.execute({
        type: 'goto',
        target: `${authorizedOrigin}/redirect-same`,
        risk: 'safe',
      });
      expect(redirected).toEqual({
        type: 'goto',
        url: `${authorizedOrigin}/final`,
      });

      const resourcePage = await runner.execute({
        type: 'goto',
        target: `${authorizedOrigin}/with-external-resource`,
        waitUntil: 'load',
        risk: 'safe',
      });
      expect(resourcePage).toEqual({
        type: 'goto',
        url: `${authorizedOrigin}/with-external-resource`,
      });
      const body = await runner.execute({
        type: 'capture_dom',
        target: 'body',
        risk: 'safe',
      });
      expect(body.type).toBe('capture_dom');
      if (body.type === 'capture_dom') {
        expect(body.html).toContain('/asset.js');
      }
      expect(externalResourceRequests).toBe(1);
    } finally {
      await runner.close();
    }
  });

  it('blocks direct and redirected cross-origin navigation before contact', async () => {
    externalDocumentRequests = 0;
    const runner = await createRunner();
    try {
      await expect(
        runner.execute({
          type: 'goto',
          target: `${externalOrigin}/direct`,
          risk: 'safe',
        }),
      ).rejects.toMatchObject({ code: 'browser_destination_blocked' });

      await expect(
        runner.execute({
          type: 'goto',
          target: `${authorizedOrigin}/redirect-external`,
          risk: 'safe',
        }),
      ).rejects.toMatchObject({ code: 'browser_destination_blocked' });

      expect(externalDocumentRequests).toBe(0);
    } finally {
      await runner.close();
    }
  });

  it('isolates passive cross-origin iframes but blocks popup documents', async () => {
    externalDocumentRequests = 0;
    const runner = await createRunner();
    try {
      await expect(
        runner.execute({
          type: 'goto',
          target: `${authorizedOrigin}/with-external-iframe`,
          waitUntil: 'load',
          risk: 'safe',
        }),
      ).resolves.toMatchObject({
        type: 'goto',
        url: `${authorizedOrigin}/with-external-iframe`,
      });
      expect(externalDocumentRequests).toBe(0);

      await runner.execute({
        type: 'goto',
        target: `${authorizedOrigin}/with-external-popup`,
        waitUntil: 'load',
        risk: 'safe',
      });
      await expect(
        runner.execute({ type: 'click', target: '#open', risk: 'safe' }),
      ).rejects.toMatchObject({ code: 'browser_destination_blocked' });
      // Optional evidence must not swallow a latched policy block or reset it.
      await expect(
        runner.captureFindingScreenshot('#open'),
      ).rejects.toMatchObject({
        code: 'browser_destination_blocked',
      });
      expect(externalDocumentRequests).toBe(0);

      // The next controlled action resets the latch, just as before extraction.
      await runner.execute({
        type: 'goto',
        target: `${authorizedOrigin}/final`,
        risk: 'safe',
      });
      const screenshot = await runner.captureFindingScreenshot('#final');
      expect(screenshot?.subarray(1, 4).toString()).toBe('PNG');
      await expect(
        runner.captureFindingScreenshot('#missing'),
      ).resolves.toBeUndefined();
    } finally {
      await runner.close();
    }
  });

  it('blocks click navigation and navigation waits outside the allowed origins', async () => {
    externalDocumentRequests = 0;
    const runner = await createRunner();
    try {
      await runner.execute({
        type: 'goto',
        target: `${authorizedOrigin}/with-external-link`,
        risk: 'safe',
      });
      await expect(
        runner.waitFor({
          kind: 'navigation',
          url: `${externalOrigin}/linked`,
          waitUntil: 'load',
        }),
      ).rejects.toMatchObject({
        code: 'browser_destination_blocked',
      });
      await expect(
        runner.execute({ type: 'click', target: '#leave', risk: 'safe' }),
      ).rejects.toMatchObject({
        code: 'browser_destination_blocked',
      });
      expect(externalDocumentRequests).toBe(0);
    } finally {
      await runner.close();
    }
  });

  it('allows redirects only when the additional origin is explicitly authorized', async () => {
    externalDocumentRequests = 0;
    const runner = await createRunner([externalOrigin]);
    try {
      await expect(
        runner.execute({
          type: 'goto',
          target: `${authorizedOrigin}/redirect-external`,
          waitUntil: 'load',
          risk: 'safe',
        }),
      ).resolves.toEqual({ type: 'goto', url: `${externalOrigin}/external` });
      expect(externalDocumentRequests).toBeGreaterThan(0);
    } finally {
      await runner.close();
    }
  });

  async function createRunner(
    additionalAllowedOrigins: readonly string[] = [],
  ): Promise<BrowserRunner> {
    return BrowserRunner.launch({
      headless: true,
      timeoutMs: 5_000,
      viewport: { kind: 'desktop', width: 1024, height: 768 },
      authorizedUrl: authorizedOrigin,
      additionalAllowedOrigins,
      journeyInputs: {},
    });
  }
});

async function listen(server: Server): Promise<string> {
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address() as AddressInfo;
  return `http://127.0.0.1:${address.port}`;
}

async function close(server: Server): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    server.close((error) => (error === undefined ? resolve() : reject(error)));
  });
}
