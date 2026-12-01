import type {
  BrowserContext,
  CDPSession,
  Page,
  Request,
  Route,
} from 'playwright';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  configureNetwork,
  DestinationGuard,
  destinationBlockedError,
} from '../../src/browser/browser-destination-guard.js';
import { BrowserRunnerError } from '../../src/browser/browser-runner.js';
import {
  DestinationPolicy,
  DestinationPolicyError,
} from '../../src/browser/destination-policy.js';

afterEach(() => vi.restoreAllMocks());

describe('destination guard', () => {
  it.each([
    ['origin_not_allowed', 'https://outside.example/?token=private'],
    ['unsupported_protocol', 'file:///private/file'],
    ['embedded_credentials', 'https://user:private@store.example/'],
    ['invalid_url', '/private'],
  ] as const)('preserves policy rejection: %s', (reason, url) => {
    const { guard } = harness();
    expect(() => guard.assertAllowed(url)).toThrow(DestinationPolicyError);
    try {
      guard.assertAllowed(url);
    } catch (cause) {
      expect(cause).toMatchObject({ reason });
      const error = destinationBlockedError(cause);
      expect(error).toBeInstanceOf(BrowserRunnerError);
      expect(error).toMatchObject({
        code: 'browser_destination_blocked',
        cause,
      });
      expect(error.message).toBe(
        'Navigation destination is not allowed by the run policy',
      );
      expect(error.message).not.toContain('private');
    }
  });

  it('allows authorized URLs without changing blocked-navigation state', () => {
    const { guard } = harness();
    guard.blockedReason = 'origin_not_allowed';
    expect(() =>
      guard.assertAllowed('https://store.example/catalog'),
    ).not.toThrow();
    expect(() => guard.assertNotBlocked()).toThrow(BrowserRunnerError);
    expect(() => guard.assertNotBlocked()).toThrow(
      'Navigation was blocked by destination policy (origin_not_allowed)',
    );
    guard.reset();
    expect(guard.blockedReason).toBeUndefined();
    expect(() => guard.assertNotBlocked()).not.toThrow();
  });

  it.each([false, true])(
    'configures document interception, cacheEnabled=%s',
    async (cacheEnabled) => {
      const fixture = harness();
      await expect(
        configureNetwork(
          fixture.context,
          fixture.page,
          cacheEnabled,
          fixture.guard,
        ),
      ).resolves.toBe(fixture.session);
      expect(fixture.newCDPSession).toHaveBeenCalledWith(fixture.page);
      expect(fixture.send.mock.calls).toEqual([
        ...(cacheEnabled
          ? []
          : [
              ['Network.enable'],
              ['Network.setCacheDisabled', { cacheDisabled: true }],
            ]),
        ['Page.getFrameTree'],
        [
          'Fetch.enable',
          { patterns: [{ resourceType: 'Document', requestStage: 'Request' }] },
        ],
      ]);
      expect(fixture.registerRoute).toHaveBeenCalledWith(
        '**/*',
        expect.any(Function),
      );
      expect(fixture.on).toHaveBeenCalledWith(
        'Fetch.requestPaused',
        expect.any(Function),
      );
    },
  );

  it.each([
    [
      'external subresource',
      false,
      'main',
      'https://outside.example/asset.js',
      false,
      false,
    ],
    [
      'main document delegated to CDP',
      true,
      'main',
      'https://outside.example/',
      false,
      false,
    ],
    ['authorized popup', true, 'popup', 'https://store.example/', false, false],
    [
      'authorized subframe',
      true,
      'subframe',
      'https://store.example/',
      false,
      false,
    ],
    [
      'passive external iframe',
      true,
      'subframe',
      'https://outside.example/',
      true,
      false,
    ],
    ['external popup', true, 'popup', 'https://outside.example/', true, true],
    [
      'popup before frame exists',
      true,
      'missing',
      'https://outside.example/',
      true,
      true,
    ],
  ] as const)(
    '%s',
    async (_label, navigation, frame, url, aborted, blocked) => {
      const fixture = harness();
      await fixture.guard.install(
        fixture.context,
        fixture.session,
        fixture.page,
      );
      const route = fixture.requestRoute(navigation, frame, url);
      await fixture.route(route.value);
      expect(route.abort.mock.calls).toEqual(
        aborted ? [['blockedbyclient']] : [],
      );
      expect(route.proceed).toHaveBeenCalledTimes(aborted ? 0 : 1);
      expect(fixture.guard.blockedReason).toBe(
        blocked ? 'origin_not_allowed' : undefined,
      );
    },
  );

  it.each([
    [
      'main',
      'https://outside.example/?secret=private',
      'Fetch.failRequest',
      'origin_not_allowed',
    ],
    ['main', 'https://store.example/', 'Fetch.continueRequest', undefined],
    [
      'subframe',
      'https://outside.example/',
      'Fetch.continueRequest',
      undefined,
    ],
  ] as const)(
    'handles paused %s document %s',
    async (frameId, url, command, reason) => {
      const fixture = harness();
      await fixture.guard.install(
        fixture.context,
        fixture.session,
        fixture.page,
      );
      fixture.send.mockClear();
      fixture.pause({ frameId, requestId: 'request-1', request: { url } });
      expect(fixture.send.mock.calls).toEqual([
        [
          command,
          {
            requestId: 'request-1',
            ...(reason === undefined ? {} : { errorReason: 'BlockedByClient' }),
          },
        ],
      ]);
      expect(fixture.guard.blockedReason).toBe(reason);
    },
  );

  it.each(['context', 'cdp'] as const)(
    'uses a fail-closed default reason for %s',
    async (channel) => {
      const fixture = harness();
      vi.spyOn(fixture.policy, 'evaluate').mockReturnValue({ allowed: false });
      await fixture.guard.install(
        fixture.context,
        fixture.session,
        fixture.page,
      );
      if (channel === 'context') {
        const route = fixture.requestRoute(
          true,
          'missing',
          'https://store.example/',
        );
        await fixture.route(route.value);
        expect(route.abort).toHaveBeenCalledWith('blockedbyclient');
      } else {
        fixture.pause({
          frameId: 'main',
          requestId: '1',
          request: { url: 'https://store.example/' },
        });
        expect(fixture.send).toHaveBeenLastCalledWith('Fetch.failRequest', {
          requestId: '1',
          errorReason: 'BlockedByClient',
        });
      }
      expect(fixture.guard.blockedReason).toBe('invalid_url');
    },
  );

  it.each([
    ['main', 'https://store.example/'],
    ['main', 'https://outside.example/'],
    ['subframe', 'https://outside.example/'],
  ])(
    'tolerates CDP completion after a target detaches: %s %s',
    async (frameId, url) => {
      const fixture = harness();
      await fixture.guard.install(
        fixture.context,
        fixture.session,
        fixture.page,
      );
      fixture.send.mockRejectedValue(new Error('Target closed'));
      expect(() =>
        fixture.pause({ frameId, requestId: '1', request: { url } }),
      ).not.toThrow();
      // Let the fire-and-forget rejection handler run; Vitest also checks unhandled errors.
      await Promise.resolve();
      expect(fixture.guard.blockedReason).toBe(
        frameId === 'main' && url.includes('outside')
          ? 'origin_not_allowed'
          : undefined,
      );
    },
  );

  it('propagates setup failures to the resource owner', async () => {
    const fixture = harness();
    const error = new Error('CDP unavailable');
    fixture.send.mockRejectedValue(error);
    await expect(
      configureNetwork(fixture.context, fixture.page, false, fixture.guard),
    ).rejects.toBe(error);
    expect(fixture.registerRoute).not.toHaveBeenCalled();
  });
});

interface PausedRequest {
  readonly frameId: string;
  readonly requestId: string;
  readonly request: { readonly url: string };
}

function harness() {
  const policy = new DestinationPolicy({
    authorizedUrl: 'https://store.example/',
  });
  const guard = new DestinationGuard(policy);
  let routeHandler: ((route: Route) => Promise<void>) | undefined;
  let pausedHandler: ((event: PausedRequest) => void) | undefined;
  const mainFrame = {};
  const page = { mainFrame: () => mainFrame } as Page;
  const send = vi.fn<(method: string, params?: unknown) => Promise<unknown>>(
    async () => ({
      frameTree: { frame: { id: 'main' } },
    }),
  );
  const on = vi.fn(
    (_event: string, handler: (event: PausedRequest) => void) => {
      pausedHandler = handler;
    },
  );
  const session = { send, on } as unknown as CDPSession;
  const newCDPSession = vi.fn(async () => session);
  const registerRoute = vi.fn(
    async (_pattern: string, handler: (route: Route) => Promise<void>) => {
      routeHandler = handler;
    },
  );
  const context = {
    newCDPSession,
    route: registerRoute,
  } as unknown as BrowserContext;
  return {
    policy,
    guard,
    context,
    session,
    page,
    send,
    on,
    newCDPSession,
    registerRoute,
    route: async (route: Route) => {
      if (routeHandler === undefined)
        throw new Error('Route was not installed');
      await routeHandler(route);
    },
    pause: (event: PausedRequest) => {
      if (pausedHandler === undefined)
        throw new Error('CDP listener was not installed');
      pausedHandler(event);
    },
    requestRoute: (
      navigation: boolean,
      frame: 'main' | 'subframe' | 'popup' | 'missing',
      url: string,
    ) => {
      const request = {
        isNavigationRequest: () => navigation,
        url: () => url,
        frame: () => {
          if (frame === 'missing') throw new Error('Frame not created');
          return frame === 'main'
            ? mainFrame
            : { page: () => (frame === 'subframe' ? page : {}) };
        },
      } as Request;
      const abort = vi.fn(async () => undefined);
      const proceed = vi.fn(async () => undefined);
      return {
        abort,
        proceed,
        value: {
          request: () => request,
          abort,
          continue: proceed,
        } as unknown as Route,
      };
    },
  };
}
