import { existsSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import { chromium } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { BrowserRunner, BrowserWaitError } from '../../src/browser/index.js';

const chromiumInstalled = existsSync(chromium.executablePath());

describe.skipIf(!chromiumInstalled)('browser state waits', () => {
  let server: Server;
  let origin: string;

  beforeAll(async () => {
    server = createServer((request, response) => {
      response.setHeader('content-type', 'text/html; charset=utf-8');
      if (request.url === '/destination') {
        response.end('<!doctype html><title>Destination</title><h1>Ready</h1>');
        return;
      }
      response.end(`
        <!doctype html>
        <title>State fixture</title>
        <a id="next" href="/destination">Next</a>
        <div id="revealed" hidden>Visible later</div>
        <main id="changing">0</main>
        <script>
          setTimeout(() => {
            const element = document.createElement('p');
            element.id = 'inserted';
            document.body.append(element);
          }, 50);
          setTimeout(() => { document.querySelector('#revealed').hidden = false; }, 70);
          let mutation = 0;
          const interval = setInterval(() => {
            document.querySelector('#changing').textContent = String(++mutation);
            if (mutation === 5) clearInterval(interval);
          }, 30);
        </script>
      `);
    });
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    const address = server.address() as AddressInfo;
    origin = `http://127.0.0.1:${address.port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((error) =>
        error === undefined ? resolve() : reject(error),
      );
    });
  });

  async function launchRunner(): Promise<BrowserRunner> {
    const runner = await BrowserRunner.launch({
      headless: true,
      timeoutMs: 2_000,
      viewport: { kind: 'desktop', width: 1280, height: 720 },
      authorizedUrl: origin,
      journeyInputs: { homepage: { source: 'static', value: origin } },
    });
    await runner.execute({
      type: 'goto',
      target: 'homepage',
      waitUntil: 'load',
      risk: 'safe',
    });
    return runner;
  }

  it('waits for selector, visibility and DOM stability without framework knowledge', async () => {
    const runner = await launchRunner();
    try {
      await expect(
        runner.waitFor({
          kind: 'selector',
          target: '#inserted',
          state: 'attached',
        }),
      ).resolves.toMatchObject({ kind: 'selector' });
      await expect(
        runner.waitFor({
          kind: 'visibility',
          target: '#revealed',
          visible: true,
        }),
      ).resolves.toMatchObject({ kind: 'visibility' });
      await expect(
        runner.waitFor({ kind: 'stability', quietWindowMs: 100 }),
      ).resolves.toMatchObject({ kind: 'stability' });
    } finally {
      await runner.close();
    }
  });

  it('waits for a navigation to an authorized absolute URL', async () => {
    const runner = await launchRunner();
    try {
      const navigation = runner.waitFor({
        kind: 'navigation',
        url: `${origin}/destination`,
        waitUntil: 'load',
      });
      await runner.execute({
        type: 'click',
        target: '#next',
        risk: 'safe',
      });
      await expect(navigation).resolves.toMatchObject({ kind: 'navigation' });
    } finally {
      await runner.close();
    }
  });

  it('reports stable error codes for timeout, invalid input and blocked origin', async () => {
    const runner = await launchRunner();
    try {
      await expect(
        runner.waitFor({
          kind: 'selector',
          target: '#missing',
          state: 'attached',
          timeoutMs: 20,
        }),
      ).rejects.toMatchObject({ code: 'wait_timeout' });
      await expect(
        runner.waitFor({
          kind: 'stability',
          quietWindowMs: 10,
          timeoutMs: 100,
        }),
      ).rejects.toBeInstanceOf(BrowserWaitError);
      await expect(
        runner.waitFor({
          kind: 'navigation',
          url: 'https://example.com/',
          waitUntil: 'load',
        }),
      ).rejects.toMatchObject({ code: 'browser_destination_blocked' });
    } finally {
      await runner.close();
    }
  });
});
