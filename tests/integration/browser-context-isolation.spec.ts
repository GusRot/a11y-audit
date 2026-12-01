import { existsSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import { chromium } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { BrowserRunner } from '../../src/browser/index.js';

const chromiumInstalled = existsSync(chromium.executablePath());

describe.skipIf(!chromiumInstalled)('browser context isolation', () => {
  let server: Server;
  let origin: string;
  let cacheRequests = 0;

  beforeAll(async () => {
    server = createServer((request, response) => {
      response.setHeader('content-type', 'text/html; charset=utf-8');

      if (request.url === '/cache') {
        cacheRequests += 1;
        response.setHeader('cache-control', 'public, max-age=3600');
        response.end(`<main id="count">${cacheRequests}</main>`);
        return;
      }

      if (request.url === '/mutate') {
        response.end(`
          <button id="mutate" onclick="
            document.cookie = 'cart=one; path=/';
            localStorage.setItem('cart', 'one');
            sessionStorage.setItem('checkout', 'started');
            document.querySelector('#cart').textContent = '1 item';
          ">Add item</button>
          <output id="cart">empty</output>
          <output id="storage"></output>
          <script>
            document.querySelector('#storage').textContent = JSON.stringify({
              cookie: document.cookie,
              local: localStorage.getItem('cart'),
              session: sessionStorage.getItem('checkout')
            });
          </script>
        `);
        return;
      }

      response.end(`
        <main id="state"></main>
        <script>
          document.querySelector('#state').textContent = JSON.stringify({
            cookie: document.cookie,
            token: localStorage.getItem('token'),
            viewport: [window.innerWidth, window.innerHeight],
            timezone: Intl.DateTimeFormat().resolvedOptions().timeZone
          });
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

  it('isolates auth, storage and cookies between runs', async () => {
    const authenticated = await BrowserRunner.launch({
      ...baseOptions(),
      authentication: {
        type: 'storage_state',
        state: {
          cookies: [
            {
              name: 'session',
              value: 'run-one',
              domain: '127.0.0.1',
              path: '/',
              expires: -1,
              httpOnly: false,
              secure: false,
              sameSite: 'Lax',
            },
          ],
          origins: [
            {
              origin,
              localStorage: [{ name: 'token', value: 'run-one-token' }],
            },
          ],
        },
      },
    });

    try {
      await authenticated.execute({
        type: 'goto',
        target: `${origin}/state`,
        risk: 'safe',
      });
      const state = await authenticated.execute({
        type: 'capture_dom',
        target: '#state',
        risk: 'safe',
      });
      expect(state.type).toBe('capture_dom');
      if (state.type === 'capture_dom') {
        expect(state.html).toContain('session=run-one');
        expect(state.html).toContain('run-one-token');
        expect(state.html).toContain('[1024,768]');
        expect(state.html).toContain('UTC');
      }
    } finally {
      await authenticated.close();
    }

    const anonymous = await BrowserRunner.launch(baseOptions());
    try {
      await anonymous.execute({
        type: 'goto',
        target: `${origin}/state`,
        risk: 'safe',
      });
      const state = await anonymous.execute({
        type: 'capture_dom',
        target: '#state',
        risk: 'safe',
      });
      expect(state.type).toBe('capture_dom');
      if (state.type === 'capture_dom') {
        expect(state.html).not.toContain('run-one');
        expect(state.html).toContain('"cookie":""');
        expect(state.html).toContain('"token":null');
      }
    } finally {
      await anonymous.close();
    }
  });

  it('disables the HTTP cache by default', async () => {
    cacheRequests = 0;
    const runner = await BrowserRunner.launch(baseOptions());

    try {
      await runner.execute({
        type: 'goto',
        target: `${origin}/cache`,
        risk: 'safe',
      });
      await runner.execute({
        type: 'goto',
        target: `${origin}/cache`,
        risk: 'safe',
      });
      const count = await runner.execute({
        type: 'capture_dom',
        target: '#count',
        risk: 'safe',
      });

      expect(cacheRequests).toBe(2);
      expect(count).toEqual({
        type: 'capture_dom',
        html: '<main id="count">2</main>',
        url: `${origin}/cache`,
      });
    } finally {
      await runner.close();
    }
  });

  it('starts each route scenario without state mutated by a previous scenario', async () => {
    const firstScenario = await BrowserRunner.launch(baseOptions());
    let cleanScenario: BrowserRunner | undefined;

    try {
      await firstScenario.execute({
        type: 'goto',
        target: `${origin}/mutate`,
        risk: 'safe',
      });
      await firstScenario.execute({
        type: 'click',
        target: '#mutate',
        risk: 'safe',
      });

      cleanScenario = await firstScenario.createIsolatedScenarioRunner();
      await cleanScenario.execute({
        type: 'goto',
        target: `${origin}/mutate`,
        risk: 'safe',
      });
      const page = await cleanScenario.execute({
        type: 'capture_dom',
        target: 'body',
        risk: 'safe',
      });

      expect(page.type).toBe('capture_dom');
      if (page.type === 'capture_dom') {
        expect(page.html).toContain('<output id="cart">empty</output>');
        expect(page.html).toContain(
          '{"cookie":"","local":null,"session":null}',
        );
      }
    } finally {
      await cleanScenario?.close();
      await firstScenario.close();
    }
  });

  function baseOptions() {
    return {
      headless: true,
      timeoutMs: 5_000,
      viewport: { kind: 'desktop' as const, width: 1024, height: 768 },
      authorizedUrl: origin,
      journeyInputs: {},
    };
  }
});
