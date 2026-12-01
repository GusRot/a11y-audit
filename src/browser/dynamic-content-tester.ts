import type { Page } from 'playwright';

export interface DynamicContentTestResult {
  readonly trigger: string;
  readonly content: string;
  readonly before: DynamicContentSnapshot;
  readonly after: DynamicContentSnapshot;
  readonly changed: boolean;
  readonly communicated: boolean;
  readonly communicationMethod: 'live_region' | 'focus' | 'none';
}

interface DynamicContentSnapshot {
  readonly text: string;
  readonly role?: string;
  readonly ariaLive?: string;
  readonly ariaBusy?: string;
  readonly focusedWithin: boolean;
}

export class DynamicContentTester {
  readonly #page: Page;

  constructor(page: Page) {
    this.#page = page;
  }

  async run(
    trigger: string,
    content: string,
  ): Promise<DynamicContentTestResult> {
    const before = await snapshot(this.#page, content);
    await this.#page.locator(trigger).click();
    await this.#page.waitForTimeout(50);
    const after = await snapshot(this.#page, content);
    const changed = before.text !== after.text;
    const liveRegion =
      after.ariaLive === 'polite' ||
      after.ariaLive === 'assertive' ||
      after.role === 'status' ||
      after.role === 'alert';
    const communicationMethod = liveRegion
      ? 'live_region'
      : after.focusedWithin
        ? 'focus'
        : 'none';
    return {
      trigger,
      content,
      before,
      after,
      changed,
      communicated: changed && communicationMethod !== 'none',
      communicationMethod,
    };
  }
}

function snapshot(
  page: Page,
  content: string,
): Promise<DynamicContentSnapshot> {
  return page.locator(content).evaluate((element) => ({
    text: element.textContent?.replace(/\s+/g, ' ').trim() ?? '',
    ...(element.getAttribute('role') === null
      ? {}
      : { role: element.getAttribute('role')! }),
    ...(element.getAttribute('aria-live') === null
      ? {}
      : { ariaLive: element.getAttribute('aria-live')! }),
    ...(element.getAttribute('aria-busy') === null
      ? {}
      : { ariaBusy: element.getAttribute('aria-busy')! }),
    focusedWithin:
      document.activeElement !== null &&
      element.contains(document.activeElement),
  }));
}
