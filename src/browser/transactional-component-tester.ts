import type { Locator, Page } from 'playwright';

import { KeyboardOnlyOperator } from './keyboard-only-operator.js';
import { waitForObservableState } from './observable-state-wait.js';

export type TransactionalComponentKind =
  | 'filter'
  | 'sort'
  | 'carousel'
  | 'pagination'
  | 'product_selector'
  | 'quantity';

export interface TransactionalComponentResult {
  readonly kind: TransactionalComponentKind;
  readonly name: string;
  readonly reached: boolean;
  readonly focusVisible: boolean;
  readonly operated: boolean;
  readonly stateChanged: boolean;
  readonly accessibleStatePresent: boolean;
  readonly dynamicallyAnnounced: boolean;
  readonly keys: readonly string[];
  readonly inconclusive?: boolean;
}

export interface TransactionalComponentsTestResult {
  readonly components: readonly TransactionalComponentResult[];
  readonly discoveredKinds: readonly TransactionalComponentKind[];
  /** Kinds for which this state exposed no candidate; not an automatic pass. */
  readonly notObservedKinds: readonly TransactionalComponentKind[];
  readonly failedKinds: readonly TransactionalComponentKind[];
}

const TRANSACTIONAL_COMPONENT_KINDS: readonly TransactionalComponentKind[] = [
  'filter',
  'sort',
  'carousel',
  'pagination',
  'product_selector',
  'quantity',
];

export class TransactionalComponentTester {
  readonly #page: Page;
  readonly #timeoutMs: number;

  constructor(page: Page, timeoutMs: number) {
    this.#page = page;
    this.#timeoutMs = timeoutMs;
  }

  async run(
    maximumComponents = 12,
  ): Promise<TransactionalComponentsTestResult> {
    const candidates = await discoverCandidates(this.#page);
    const components: TransactionalComponentResult[] = [];
    for (const candidate of candidates.slice(0, maximumComponents)) {
      components.push(await this.#exercise(candidate));
      if (
        candidate.kind === 'pagination' &&
        this.#page.url() !== candidate.url
      ) {
        break;
      }
    }
    const discoveredKinds = [...new Set(components.map((item) => item.kind))];
    return {
      components,
      discoveredKinds,
      notObservedKinds: TRANSACTIONAL_COMPONENT_KINDS.filter(
        (kind) => !discoveredKinds.includes(kind),
      ),
      failedKinds: [
        ...new Set(
          components
            .filter(
              (item) =>
                item.inconclusive !== true &&
                (!item.reached ||
                  !item.focusVisible ||
                  !item.operated ||
                  !item.accessibleStatePresent),
            )
            .map((item) => item.kind),
        ),
      ],
    };
  }

  async #exercise(candidate: Candidate): Promise<TransactionalComponentResult> {
    const before = await snapshot(this.#page, candidate.locator);
    const liveBefore = await liveRegionText(this.#page);
    const reach = await new KeyboardOnlyOperator(this.#page).reach(
      candidate.locator,
    );
    const focusVisible =
      reach.reached &&
      (await candidate.locator.evaluate((element) =>
        element.matches(':focus-visible'),
      ));
    const keys = [...reach.keys];
    if (reach.reached) {
      for (const key of operationKeys(candidate.kind, candidate.locator)) {
        const resolvedKey = await key;
        await this.#page.keyboard.press(resolvedKey);
        keys.push(resolvedKey);
      }
    }
    await waitForObservableState(
      this.#page,
      async () =>
        candidate.kind === 'pagination'
          ? this.#page.url() !== before.url
          : changed(before, await snapshot(this.#page, candidate.locator)),
      this.#timeoutMs,
    );
    const after =
      candidate.kind === 'pagination' && this.#page.url() !== before.url
        ? { ...before, url: this.#page.url() }
        : await snapshot(this.#page, candidate.locator);
    if (before.nativeSelect && before.value !== after.value) {
      // Restore the option chosen earlier in the journey.
      await candidate.locator.selectOption(before.value);
    }
    const liveAfter = await liveRegionText(this.#page);
    return {
      kind: candidate.kind,
      name: candidate.name,
      reached: reach.reached,
      focusVisible,
      operated: reach.reached && changed(before, after),
      stateChanged: changed(before, after),
      accessibleStatePresent: hasAccessibleState(candidate.kind, after),
      dynamicallyAnnounced: liveBefore !== liveAfter,
      keys,
      ...(reach.terminationReason === 'maximum_steps_exhausted'
        ? { inconclusive: true }
        : {}),
    };
  }
}

interface Candidate {
  readonly kind: TransactionalComponentKind;
  readonly name: string;
  readonly locator: Locator;
  readonly url: string;
}

interface ComponentSnapshot {
  readonly url: string;
  readonly value: string;
  readonly expanded: string;
  readonly pressed: string;
  readonly selected: string;
  readonly current: string;
  readonly text: string;
  readonly nativeSelect: boolean;
}

async function discoverCandidates(page: Page): Promise<Candidate[]> {
  const definitions: readonly [TransactionalComponentKind, Locator][] = [
    [
      'filter',
      page
        .getByRole('button', { name: /filter|filtrar|filtro/i })
        .filter({ visible: true }),
    ],
    [
      'sort',
      page
        .getByRole('combobox', { name: /sort|ordenar|ordenação/i })
        .filter({ visible: true }),
    ],
    [
      'carousel',
      page
        .getByRole('button', {
          name: /next slide|previous slide|próximo slide|slide anterior/i,
        })
        .filter({ visible: true }),
    ],
    [
      'product_selector',
      page
        .locator(
          'select[required]:visible, [role="listbox"][aria-required="true"]:visible, input[type="radio"][required]:visible',
        )
        .first(),
    ],
    [
      'quantity',
      page
        .getByRole('spinbutton', { name: /quantity|quantidade|qty/i })
        .filter({ visible: true }),
    ],
    [
      'pagination',
      page
        .getByRole('link', {
          name: /next(?: page)?|próxima(?: página)?|page \d+|página \d+/i,
        })
        .filter({ visible: true }),
    ],
  ];
  const candidates: Candidate[] = [];
  for (const [kind, locator] of definitions) {
    if ((await locator.count()) === 0) continue;
    const target = locator.first();
    candidates.push({
      kind,
      name: await accessibleName(target, kind),
      locator: target,
      url: page.url(),
    });
  }
  return candidates;
}

function operationKeys(
  kind: TransactionalComponentKind,
  locator: Locator,
): readonly Promise<string>[] {
  if (kind === 'sort' || kind === 'product_selector') {
    // A native select already on its last option (e.g. chosen earlier in
    // the journey) cannot move down; ArrowUp proves operability instead.
    return [
      locator.evaluate((element) =>
        element instanceof HTMLSelectElement &&
        element.options.length > 1 &&
        element.selectedIndex === element.options.length - 1
          ? 'ArrowUp'
          : 'ArrowDown',
      ),
    ];
  }
  if (kind === 'quantity') return [Promise.resolve('ArrowUp')];
  return [
    locator.evaluate((element) =>
      element instanceof HTMLInputElement &&
      (element.type === 'radio' || element.type === 'checkbox')
        ? 'Space'
        : 'Enter',
    ),
  ];
}

async function snapshot(
  page: Page,
  locator: Locator,
): Promise<ComponentSnapshot> {
  return locator.evaluate(
    (element, url) => ({
      url,
      value:
        element instanceof HTMLInputElement ||
        element instanceof HTMLSelectElement
          ? element.value
          : (element.getAttribute('aria-valuenow') ?? ''),
      expanded: element.getAttribute('aria-expanded') ?? '',
      pressed: element.getAttribute('aria-pressed') ?? '',
      selected: element.getAttribute('aria-selected') ?? '',
      current: element.getAttribute('aria-current') ?? '',
      text: element.textContent?.replace(/\s+/g, ' ').trim() ?? '',
      nativeSelect: element instanceof HTMLSelectElement,
    }),
    page.url(),
  );
}

function changed(before: ComponentSnapshot, after: ComponentSnapshot): boolean {
  return JSON.stringify(before) !== JSON.stringify(after);
}

function hasAccessibleState(
  kind: TransactionalComponentKind,
  snapshot: ComponentSnapshot,
): boolean {
  if (kind === 'filter') return snapshot.expanded !== '';
  if (kind === 'carousel' || kind === 'pagination') return true;
  // Native selects always expose their selected option to assistive tech.
  if (snapshot.nativeSelect) return true;
  return (
    snapshot.value !== '' || snapshot.selected !== '' || snapshot.current !== ''
  );
}

async function liveRegionText(page: Page): Promise<string> {
  return page
    .locator('[aria-live], [role="status"], [role="alert"]')
    .evaluateAll((elements) =>
      elements
        .map(
          (element) => element.textContent?.replace(/\s+/g, ' ').trim() ?? '',
        )
        .join('\n'),
    );
}

async function accessibleName(
  locator: Locator,
  fallback: string,
): Promise<string> {
  return locator.evaluate(
    (element, defaultName) =>
      element.getAttribute('aria-label') ??
      (element instanceof HTMLInputElement ||
      element instanceof HTMLSelectElement
        ? element.labels?.[0]?.textContent?.trim()
        : undefined) ??
      element.textContent?.replace(/\s+/g, ' ').trim() ??
      defaultName,
    fallback,
  );
}
