import type { Page } from 'playwright';

export async function waitForObservableState(
  page: Page,
  predicate: () => Promise<boolean>,
  timeoutMs: number,
): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await predicate()) return true;
    const remaining = deadline - Date.now();
    if (remaining <= 0) break;
    await waitForDomMutation(page, remaining).catch(() => undefined);
  }
  return predicate();
}

async function waitForDomMutation(
  page: Page,
  timeoutMs: number,
): Promise<void> {
  await page.evaluate(
    (timeout) =>
      new Promise<void>((resolve) => {
        const observer = new MutationObserver(() => {
          observer.disconnect();
          clearTimeout(timer);
          resolve();
        });
        observer.observe(document.documentElement, {
          attributes: true,
          characterData: true,
          childList: true,
          subtree: true,
        });
        const timer = window.setTimeout(() => {
          observer.disconnect();
          resolve();
        }, timeout);
      }),
    timeoutMs,
  );
}
