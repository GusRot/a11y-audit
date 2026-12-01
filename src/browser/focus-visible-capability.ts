import type { Page } from 'playwright';

const PROBE_ID = '__a11y_focus_visible_probe';
const SENTINEL_ID = '__a11y_focus_visible_sentinel';

export interface FocusVisibleCapabilityResult {
  readonly focusMoved: boolean;
  readonly focusVisibleMatched: boolean;
  readonly supported: boolean;
}

/** Validates the exact synthetic Tab path used by the browser runner. */
export async function validateSyntheticFocusVisible(
  page: Page,
): Promise<FocusVisibleCapabilityResult> {
  await page.evaluate(
    ([probeId, sentinelId]) => {
      document.getElementById(probeId)?.remove();
      document.getElementById(sentinelId)?.remove();
      const sentinel = document.createElement('button');
      sentinel.id = sentinelId;
      sentinel.type = 'button';
      sentinel.textContent = 'Focus visibility sentinel';
      const probe = document.createElement('button');
      probe.id = probeId;
      probe.type = 'button';
      probe.textContent = 'Focus visibility probe';
      document.body.prepend(sentinel, probe);
      sentinel.focus();
    },
    [PROBE_ID, SENTINEL_ID] as const,
  );
  await page.keyboard.press('Tab');
  return page.evaluate(
    ([probeId, sentinelId]) => {
      const probe = document.getElementById(probeId);
      const focusMoved = document.activeElement === probe;
      const focusVisibleMatched = probe?.matches(':focus-visible') ?? false;
      probe?.remove();
      document.getElementById(sentinelId)?.remove();
      return {
        focusMoved,
        focusVisibleMatched,
        supported: focusMoved && focusVisibleMatched,
      };
    },
    [PROBE_ID, SENTINEL_ID] as const,
  );
}
