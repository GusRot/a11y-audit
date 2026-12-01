import type { Locator, Page } from 'playwright';

import type { JourneyCandidate } from '../journey/index.js';

/** Resolves a pre-approved candidate without inventing a selector or URL. */
export async function locateJourneyCandidateLink(
  page: Page,
  candidate: JourneyCandidate,
): Promise<Locator | undefined> {
  const semantic = page
    .getByRole('link', { name: candidate.accessibleName, exact: true })
    .filter({ visible: true })
    .first();
  if ((await semantic.count()) > 0) return semantic;
  if (candidate.url === undefined) return undefined;

  const links = page.getByRole('link').filter({ visible: true });
  const matchingIndex = await links.evaluateAll((elements, expectedUrl) => {
    const keyboardReachable = elements.findIndex(
      (element) => (element as HTMLAnchorElement).href === expectedUrl,
    );
    const preferred = elements.findIndex(
      (element) =>
        (element as HTMLAnchorElement).href === expectedUrl &&
        (element as HTMLAnchorElement).tabIndex >= 0,
    );
    return preferred >= 0 ? preferred : keyboardReachable;
  }, candidate.url);
  return matchingIndex < 0 ? undefined : links.nth(matchingIndex);
}

export async function waitForJourneyCandidateNavigation(
  page: Page,
  destination: string,
  startingUrl: string,
  timeoutMs?: number,
): Promise<void> {
  const before = new URL(startingUrl);
  const after = new URL(destination, before);
  if (
    before.origin === after.origin &&
    before.pathname === after.pathname &&
    before.search === after.search
  ) {
    return;
  }
  await page.waitForURL(destination, {
    waitUntil: 'domcontentloaded',
    ...(timeoutMs === undefined ? {} : { timeout: timeoutMs }),
  });
}
