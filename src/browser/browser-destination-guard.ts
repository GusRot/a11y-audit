import type { BrowserContext, CDPSession, Page, Request } from 'playwright';

import { BrowserRunnerError } from './browser-runner-error.js';
import {
  DestinationPolicy,
  type DestinationBlockReason,
} from './destination-policy.js';

export class DestinationGuard {
  readonly #policy: DestinationPolicy;
  blockedReason: DestinationBlockReason | undefined;

  constructor(policy: DestinationPolicy) {
    this.#policy = policy;
  }

  assertAllowed(url: string): void {
    this.#policy.assertAllowed(url);
  }

  assertNotBlocked(): void {
    const reason = this.blockedReason;
    if (reason !== undefined) {
      throw new BrowserRunnerError(
        'browser_destination_blocked',
        `Navigation was blocked by destination policy (${reason})`,
      );
    }
  }

  reset(): void {
    this.blockedReason = undefined;
  }

  async install(
    context: BrowserContext,
    session: CDPSession,
    mainPage: Page,
  ): Promise<void> {
    const mainFrameId = (await session.send('Page.getFrameTree')).frameTree
      .frame.id;
    await context.route('**/*', async (route) => {
      const request = route.request();
      if (
        !request.isNavigationRequest() ||
        isMainPageNavigation(request, mainPage)
      ) {
        await route.continue();
        return;
      }
      const decision = this.#policy.evaluate(request.url());
      if (!decision.allowed) {
        if (!isMainPageSubframeNavigation(request, mainPage)) {
          this.blockedReason = decision.reason ?? 'invalid_url';
        }
        await route.abort('blockedbyclient');
        return;
      }
      await route.continue();
    });

    await session.send('Fetch.enable', {
      patterns: [{ resourceType: 'Document', requestStage: 'Request' }],
    });
    session.on('Fetch.requestPaused', (event) => {
      if (event.frameId !== mainFrameId) {
        void session
          .send('Fetch.continueRequest', { requestId: event.requestId })
          .catch(() => undefined);
        return;
      }
      const decision = this.#policy.evaluate(event.request.url);
      if (!decision.allowed) {
        this.blockedReason = decision.reason ?? 'invalid_url';
        void session
          .send('Fetch.failRequest', {
            requestId: event.requestId,
            errorReason: 'BlockedByClient',
          })
          .catch(() => undefined);
        return;
      }
      void session
        .send('Fetch.continueRequest', { requestId: event.requestId })
        .catch(() => undefined);
    });
  }
}

function isMainPageNavigation(request: Request, mainPage: Page): boolean {
  try {
    return request.frame() === mainPage.mainFrame();
  } catch {
    // Popup navigation can be emitted before Playwright creates its Frame.
    return false;
  }
}

function isMainPageSubframeNavigation(
  request: Request,
  mainPage: Page,
): boolean {
  try {
    return (
      request.frame().page() === mainPage &&
      request.frame() !== mainPage.mainFrame()
    );
  } catch {
    return false;
  }
}

export function destinationBlockedError(cause: unknown): BrowserRunnerError {
  return new BrowserRunnerError(
    'browser_destination_blocked',
    'Navigation destination is not allowed by the run policy',
    { cause },
  );
}

export async function configureNetwork(
  context: BrowserContext,
  page: Page,
  cacheEnabled: boolean,
  destinationGuard: DestinationGuard,
): Promise<CDPSession> {
  const session = await context.newCDPSession(page);
  if (!cacheEnabled) {
    await session.send('Network.enable');
    await session.send('Network.setCacheDisabled', { cacheDisabled: true });
  }
  await destinationGuard.install(context, session, page);
  return session;
}
