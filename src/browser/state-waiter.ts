import type { Page } from 'playwright';

import type { NavigationWaitCondition } from '../protocol/types.js';

export const MIN_WAIT_TIMEOUT_MS = 1;
export const MAX_WAIT_TIMEOUT_MS = 120_000;
export const MIN_STABILITY_WINDOW_MS = 50;
export const MAX_STABILITY_WINDOW_MS = 5_000;

export type BrowserWaitRequest =
  | {
      readonly kind: 'navigation';
      readonly url: string;
      readonly waitUntil: NavigationWaitCondition;
      readonly timeoutMs?: number;
    }
  | {
      readonly kind: 'selector';
      readonly target: string;
      readonly state: 'attached' | 'detached' | 'visible' | 'hidden';
      readonly timeoutMs?: number;
    }
  | {
      readonly kind: 'visibility';
      readonly target: string;
      readonly visible: boolean;
      readonly timeoutMs?: number;
    }
  | {
      readonly kind: 'stability';
      readonly quietWindowMs: number;
      readonly timeoutMs?: number;
    };

export interface BrowserWaitResult {
  readonly kind: BrowserWaitRequest['kind'];
  readonly elapsedMs: number;
}

export type BrowserWaitErrorCode =
  'wait_invalid' | 'wait_timeout' | 'wait_failed';

export class BrowserWaitError extends Error {
  readonly code: BrowserWaitErrorCode;

  constructor(
    code: BrowserWaitErrorCode,
    message: string,
    options?: { readonly cause?: unknown },
  ) {
    super(message, { cause: options?.cause });
    this.name = 'BrowserWaitError';
    this.code = code;
  }
}

export class BrowserStateWaiter {
  readonly #page: Page;
  readonly #defaultTimeoutMs: number;

  constructor(page: Page, defaultTimeoutMs: number) {
    this.#page = page;
    this.#defaultTimeoutMs = validateTimeout(defaultTimeoutMs);
  }

  async waitFor(request: BrowserWaitRequest): Promise<BrowserWaitResult> {
    const timeoutMs = validateTimeout(
      request.timeoutMs ?? this.#defaultTimeoutMs,
    );
    const startedAt = performance.now();

    try {
      switch (request.kind) {
        case 'navigation':
          await this.#page.waitForURL(request.url, {
            waitUntil: mapNavigationWaitCondition(request.waitUntil),
            timeout: timeoutMs,
          });
          break;
        case 'selector':
          await this.#page.locator(request.target).waitFor({
            state: request.state,
            timeout: timeoutMs,
          });
          break;
        case 'visibility':
          await this.#page.locator(request.target).waitFor({
            state: request.visible ? 'visible' : 'hidden',
            timeout: timeoutMs,
          });
          break;
        case 'stability': {
          validateStabilityWindow(request.quietWindowMs, timeoutMs);
          const stable = await waitForDomStability(
            this.#page,
            request.quietWindowMs,
            timeoutMs,
          );
          if (!stable) {
            throw new BrowserWaitError(
              'wait_timeout',
              'DOM did not reach the requested stability window',
            );
          }
          break;
        }
      }
    } catch (cause) {
      if (cause instanceof BrowserWaitError) throw cause;
      if (isPlaywrightTimeout(cause)) {
        throw new BrowserWaitError('wait_timeout', 'Browser wait timed out', {
          cause,
        });
      }
      throw new BrowserWaitError('wait_failed', 'Browser wait failed', {
        cause,
      });
    }

    return {
      kind: request.kind,
      elapsedMs: Math.max(0, Math.round(performance.now() - startedAt)),
    };
  }
}

function validateTimeout(value: number): number {
  if (
    !Number.isSafeInteger(value) ||
    value < MIN_WAIT_TIMEOUT_MS ||
    value > MAX_WAIT_TIMEOUT_MS
  ) {
    throw new BrowserWaitError(
      'wait_invalid',
      `Wait timeout must be between ${MIN_WAIT_TIMEOUT_MS} and ${MAX_WAIT_TIMEOUT_MS} milliseconds`,
    );
  }
  return value;
}

function validateStabilityWindow(
  quietWindowMs: number,
  timeoutMs: number,
): void {
  if (
    !Number.isSafeInteger(quietWindowMs) ||
    quietWindowMs < MIN_STABILITY_WINDOW_MS ||
    quietWindowMs > MAX_STABILITY_WINDOW_MS ||
    quietWindowMs > timeoutMs
  ) {
    throw new BrowserWaitError(
      'wait_invalid',
      `Stability window must be between ${MIN_STABILITY_WINDOW_MS} and ${MAX_STABILITY_WINDOW_MS} milliseconds and not exceed timeout`,
    );
  }
}

function mapNavigationWaitCondition(
  condition: NavigationWaitCondition,
): 'commit' | 'domcontentloaded' | 'load' | 'networkidle' {
  if (condition === 'dom_content_loaded') return 'domcontentloaded';
  if (condition === 'network_idle') return 'networkidle';
  return condition;
}

async function waitForDomStability(
  page: Page,
  quietWindowMs: number,
  timeoutMs: number,
): Promise<boolean> {
  return page.evaluate(
    ({ quietWindow, timeout }) =>
      new Promise<boolean>((resolve) => {
        let finished = false;
        let quietTimer: ReturnType<typeof setTimeout>;

        const finish = (stable: boolean) => {
          if (finished) return;
          finished = true;
          observer.disconnect();
          clearTimeout(quietTimer);
          clearTimeout(timeoutTimer);
          resolve(stable);
        };
        const scheduleQuietWindow = () => {
          clearTimeout(quietTimer);
          quietTimer = setTimeout(() => finish(true), quietWindow);
        };
        const observer = new MutationObserver(scheduleQuietWindow);
        const timeoutTimer = setTimeout(() => finish(false), timeout);

        observer.observe(document.documentElement, {
          attributes: true,
          childList: true,
          characterData: true,
          subtree: true,
        });
        scheduleQuietWindow();
      }),
    { quietWindow: quietWindowMs, timeout: timeoutMs },
  );
}

function isPlaywrightTimeout(value: unknown): boolean {
  return (
    value instanceof Error &&
    (value.name === 'TimeoutError' || value.message.includes('Timeout'))
  );
}
