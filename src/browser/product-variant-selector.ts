import type { Locator, Page } from 'playwright';

import {
  KeyboardOnlyOperator,
  type KeyboardOperationResult,
  type KeyboardOverlayOperationResult,
} from './keyboard-only-operator.js';
import {
  JourneyDiscoveryEngine,
  type JourneyCandidate,
} from '../journey/discovery.js';
import {
  locateJourneyCandidateLink,
  waitForJourneyCandidateNavigation,
} from './journey-candidate-link.js';

export interface ProductVariantSelection {
  readonly group: string;
  readonly option: string;
  readonly control: 'select' | 'radio' | 'listbox' | 'quantity';
}

export interface ProductVariantSelectionResult {
  readonly productName: string;
  readonly productSelected: boolean;
  readonly selections: readonly ProductVariantSelection[];
  readonly unresolvedRequiredGroups: readonly string[];
  readonly interactionMode: 'pointer' | 'keyboard';
  readonly keyboardOperations: readonly KeyboardOperationResult[];
  readonly keyboardOverlayChecks: readonly KeyboardOverlayOperationResult[];
}

export class ProductVariantSelector {
  readonly #page: Page;

  constructor(page: Page) {
    this.#page = page;
  }

  async run(
    productName?: string,
    interactionMode: 'pointer' | 'keyboard' = 'pointer',
  ): Promise<ProductVariantSelectionResult> {
    const keyboardOperations: KeyboardOperationResult[] = [];
    const keyboardOverlayChecks =
      interactionMode === 'keyboard'
        ? await new KeyboardOnlyOperator(this.#page).exerciseOverlays()
        : [];
    const selectedProduct =
      productName === undefined
        ? await this.#discoverProduct(interactionMode, keyboardOperations)
        : await this.#selectNamedProduct(
            productName,
            interactionMode,
            keyboardOperations,
          );
    if (selectedProduct.selected) await this.#waitForVariantControls();

    const selections: ProductVariantSelection[] = [];
    const unresolved = new Set<string>();
    await this.#selectRequiredNativeSelects(
      selections,
      unresolved,
      interactionMode,
      keyboardOperations,
    );
    await this.#selectRequiredListboxes(
      selections,
      unresolved,
      interactionMode,
      keyboardOperations,
    );
    await this.#selectGroupedProductQuantity(
      selections,
      unresolved,
      interactionMode,
      keyboardOperations,
    );
    await this.#selectRequiredRadioGroups(
      selections,
      unresolved,
      interactionMode,
      keyboardOperations,
    );
    return {
      productName: selectedProduct.name,
      productSelected: selectedProduct.selected,
      selections,
      unresolvedRequiredGroups: [...unresolved],
      interactionMode,
      keyboardOperations,
      keyboardOverlayChecks,
    };
  }

  async #selectGroupedProductQuantity(
    selections: ProductVariantSelection[],
    unresolved: Set<string>,
    interactionMode: 'pointer' | 'keyboard',
    keyboardOperations: KeyboardOperationResult[],
  ): Promise<void> {
    const quantities = this.#page
      .locator('input[type="number"][name^="super_group["]')
      .filter({ visible: true });
    if ((await quantities.count()) === 0) return;
    for (let index = 0; index < (await quantities.count()); index += 1) {
      const quantity = quantities.nth(index);
      if (!(await quantity.isEnabled())) continue;
      const group = await accessibleControlName(
        quantity,
        `grouped_product_${index + 1}`,
      );
      if (interactionMode === 'keyboard') {
        const reach = await new KeyboardOnlyOperator(this.#page).reach(
          quantity,
        );
        if (!reach.reached) {
          unresolved.add(group);
          keyboardOperations.push({
            reached: false,
            activated: false,
            keys: reach.keys,
          });
          continue;
        }
        await this.#page.keyboard.press('Control+A');
        await this.#page.keyboard.type('1');
        const activated = (await quantity.inputValue()) === '1';
        keyboardOperations.push({
          reached: true,
          activated,
          keys: [...reach.keys, 'Control+A', '1'],
        });
        if (!activated) {
          unresolved.add(group);
          continue;
        }
      } else await quantity.fill('1');
      selections.push({ group, option: '1', control: 'quantity' });
      return;
    }
    unresolved.add('grouped_product_quantity');
  }

  async #waitForVariantControls(): Promise<void> {
    await this.#page
      .locator(
        'select[required], input[type="radio"][required], [role="listbox"][aria-required="true"]',
      )
      .filter({ visible: true })
      .first()
      .waitFor({ state: 'visible', timeout: 2_000 })
      .catch(() => undefined);
  }

  async #selectNamedProduct(
    productName: string,
    interactionMode: 'pointer' | 'keyboard',
    keyboardOperations: KeyboardOperationResult[],
  ): Promise<{ readonly name: string; readonly selected: boolean }> {
    const product = this.#page
      .getByRole('link', { name: productName, exact: true })
      .filter({ visible: true })
      .first();
    const selected = (await product.count()) > 0;
    if (selected) {
      if (interactionMode === 'keyboard') {
        keyboardOperations.push(
          await new KeyboardOnlyOperator(this.#page).activate(product),
        );
      } else await product.click();
    }
    return { name: productName, selected };
  }

  async #discoverProduct(
    interactionMode: 'pointer' | 'keyboard',
    keyboardOperations: KeyboardOperationResult[],
  ): Promise<{
    readonly name: string;
    readonly selected: boolean;
  }> {
    if (await this.#isProductDetail()) {
      return { name: await this.#currentProductName(), selected: true };
    }

    const discovery = new JourneyDiscoveryEngine(this.#page);
    const directCandidates = (await discovery.discover('product_detail'))
      .candidates;
    if (directCandidates.length > 0) {
      return this.#probeProductCandidates(
        directCandidates,
        12,
        interactionMode,
        keyboardOperations,
      );
    }

    const homepageUrl = this.#page.url();
    const listings = (await discovery.discover('product_listing')).candidates;
    const route = await this.#probePurchasableListingRoute(listings);
    await this.#page.goto(homepageUrl, { waitUntil: 'domcontentloaded' });
    if (route === undefined) return { name: '', selected: false };

    const listingOpened = await this.#openCandidate(
      route.listing,
      interactionMode,
      keyboardOperations,
    );
    if (!listingOpened) return { name: '', selected: false };
    const productOpened = await this.#openCandidate(
      route.product,
      interactionMode,
      keyboardOperations,
    );
    return productOpened &&
      (await this.#isProductDetail(this.#isFragmentProduct(route.product)))
      ? {
          name:
            (await this.#currentProductName()) || route.product.accessibleName,
          selected: true,
        }
      : { name: '', selected: false };
  }

  /** Read-only GET probes choose a viable route before the keyboard journey. */
  async #probePurchasableListingRoute(
    listings: readonly JourneyCandidate[],
  ): Promise<
    | {
        readonly listing: JourneyCandidate;
        readonly product: JourneyCandidate;
      }
    | undefined
  > {
    for (const listing of listings.slice(0, 8)) {
      if (listing.url === undefined) continue;
      try {
        await this.#page.goto(listing.url, { waitUntil: 'domcontentloaded' });
        const products = (
          await new JourneyDiscoveryEngine(this.#page).discover(
            'product_detail',
          )
        ).candidates;
        for (const product of products.slice(0, 2)) {
          if (product.url === undefined) continue;
          await this.#page.goto(product.url, {
            waitUntil: 'domcontentloaded',
          });
          if (await this.#isPurchasableProductDetail()) {
            return { listing, product };
          }
          await this.#page.goto(listing.url, {
            waitUntil: 'domcontentloaded',
          });
        }
      } catch {
        // A failed candidate is abandoned; destination policy remains enforced.
      }
    }
    return undefined;
  }

  async #probeProductCandidates(
    candidates: readonly JourneyCandidate[],
    maximumCandidates: number,
    interactionMode: 'pointer' | 'keyboard',
    keyboardOperations: KeyboardOperationResult[],
  ): Promise<{ readonly name: string; readonly selected: boolean }> {
    const startingUrl = this.#page.url();
    for (const candidate of candidates.slice(0, maximumCandidates)) {
      const opened = await this.#openCandidate(
        candidate,
        interactionMode,
        keyboardOperations,
      );
      if (!opened) continue;
      if (await this.#isProductDetail(this.#isFragmentProduct(candidate))) {
        return {
          name: (await this.#currentProductName()) || candidate.accessibleName,
          selected: true,
        };
      }
      await this.#restorePage(startingUrl, interactionMode, keyboardOperations);
    }
    return { name: '', selected: false };
  }

  async #restorePage(
    url: string,
    interactionMode: 'pointer' | 'keyboard',
    keyboardOperations: KeyboardOperationResult[],
  ): Promise<void> {
    if (this.#page.url() === url) return;
    if (interactionMode === 'keyboard') {
      await this.#page.keyboard.press('Alt+ArrowLeft');
      keyboardOperations.push({
        reached: true,
        activated: true,
        keys: ['Alt+ArrowLeft'],
      });
      await this.#page
        .waitForURL(url, { waitUntil: 'domcontentloaded', timeout: 5_000 })
        .catch(() => undefined);
    }
    if (this.#page.url() !== url) {
      await this.#page.goto(url, { waitUntil: 'domcontentloaded' });
    }
  }

  async #openCandidate(
    candidate: JourneyCandidate,
    interactionMode: 'pointer' | 'keyboard',
    keyboardOperations: KeyboardOperationResult[],
  ): Promise<boolean> {
    const startingUrl = this.#page.url();
    if (interactionMode === 'keyboard') {
      const link = await locateJourneyCandidateLink(this.#page, candidate);
      if (link === undefined) return false;
      const operation = await new KeyboardOnlyOperator(this.#page).activate(
        link,
      );
      keyboardOperations.push(operation);
      if (!operation.activated) return false;
      if (candidate.url !== undefined) {
        await waitForJourneyCandidateNavigation(
          this.#page,
          candidate.url,
          startingUrl,
        );
      }
    } else if (candidate.url !== undefined) {
      await this.#page.goto(candidate.url, { waitUntil: 'domcontentloaded' });
    } else {
      return false;
    }
    await this.#page
      .waitForLoadState('domcontentloaded')
      .catch(() => undefined);
    return true;
  }

  async #isProductDetail(allowHomepageFragment = false): Promise<boolean> {
    const url = new URL(this.#page.url());
    const productUrl = /\/p\/?$/i.test(url.pathname);
    const heading = this.#page
      .getByRole('heading', { level: 1 })
      .filter({ visible: true });
    if ((await heading.count()) === 0) return false;
    if (productUrl) return true;
    const outsideHomepage =
      url.pathname !== '/' || url.hash !== '' || allowHomepageFragment;
    return outsideHomepage && (await this.#isPurchasableProductDetail());
  }

  #isFragmentProduct(candidate: JourneyCandidate): boolean {
    if (candidate.url === undefined) return false;
    return new URL(candidate.url, this.#page.url()).hash !== '';
  }

  async #isPurchasableProductDetail(): Promise<boolean> {
    const addToCart = this.#page
      .getByRole('button', {
        name: /add to (?:cart|basket|bag)|adicionar ao carrinho|^comprar$/i,
      })
      .filter({ visible: true });
    const productForm = this.#page.locator(
      'form[action*="cart" i]:visible, [itemtype$="/Product"]:visible',
    );
    return (await addToCart.count()) > 0 || (await productForm.count()) > 0;
  }

  async #currentProductName(): Promise<string> {
    return (
      (await this.#page
        .getByRole('heading', { level: 1 })
        .filter({ visible: true })
        .first()
        .textContent()
        .catch(() => '')) ?? ''
    )
      .replace(/\s+/g, ' ')
      .trim();
  }

  async #selectRequiredNativeSelects(
    selections: ProductVariantSelection[],
    unresolved: Set<string>,
    interactionMode: 'pointer' | 'keyboard',
    keyboardOperations: KeyboardOperationResult[],
  ): Promise<void> {
    const selects = this.#page.locator('select[required]:visible');
    for (let index = 0; index < (await selects.count()); index += 1) {
      const select = selects.nth(index);
      const group = await accessibleControlName(select, `select_${index + 1}`);
      const option = select.locator('option:not([disabled])');
      const values = await option.evaluateAll((items) =>
        items
          .map((item) => item as HTMLOptionElement)
          .filter((item) => item.value !== '')
          .map((item) => ({
            value: item.value,
            label: item.textContent ?? '',
          })),
      );
      const selected = values[0];
      if (selected === undefined) {
        unresolved.add(group);
        continue;
      }
      if (interactionMode === 'keyboard') {
        const reach = await new KeyboardOnlyOperator(this.#page).reach(select);
        if (!reach.reached) {
          unresolved.add(group);
          keyboardOperations.push({
            reached: false,
            activated: false,
            keys: reach.keys,
          });
          continue;
        }
        const keys = [...reach.keys, 'Home', 'ArrowDown', 'Enter'];
        await this.#page.keyboard.press('Home');
        await this.#page.keyboard.press('ArrowDown');
        await this.#page.keyboard.press('Enter');
        keyboardOperations.push({ reached: true, activated: true, keys });
      } else await select.selectOption(selected.value);
      selections.push({
        group,
        option: selected.label.trim(),
        control: 'select',
      });
    }
  }

  async #selectRequiredRadioGroups(
    selections: ProductVariantSelection[],
    unresolved: Set<string>,
    interactionMode: 'pointer' | 'keyboard',
    keyboardOperations: KeyboardOperationResult[],
  ): Promise<void> {
    const groups = this.#page.locator(
      '[role="radiogroup"][aria-required="true"]:visible',
    );
    for (let index = 0; index < (await groups.count()); index += 1) {
      const groupLocator = groups.nth(index);
      const group =
        (await groupLocator.getAttribute('aria-label')) ??
        `radiogroup_${index + 1}`;
      const radios = groupLocator.getByRole('radio').filter({ visible: true });
      const chosen = await chooseRadio(
        radios,
        this.#page,
        interactionMode,
        keyboardOperations,
      );
      if (chosen === undefined) unresolved.add(group);
      else selections.push({ group, option: chosen, control: 'radio' });
    }

    const nativeNames = await this.#page
      .locator('input[type="radio"][required]:visible')
      .evaluateAll((items) => [
        ...new Set(items.map((item) => (item as HTMLInputElement).name)),
      ]);
    for (const name of nativeNames.filter(Boolean)) {
      const radios = this.#page
        .locator(`input[type="radio"][name=${JSON.stringify(name)}]`)
        .filter({ visible: true });
      const chosen = await chooseRadio(
        radios,
        this.#page,
        interactionMode,
        keyboardOperations,
      );
      if (chosen === undefined) unresolved.add(name);
      else selections.push({ group: name, option: chosen, control: 'radio' });
    }
  }

  async #selectRequiredListboxes(
    selections: ProductVariantSelection[],
    unresolved: Set<string>,
    interactionMode: 'pointer' | 'keyboard',
    keyboardOperations: KeyboardOperationResult[],
  ): Promise<void> {
    const listboxes = this.#page
      .getByRole('listbox')
      .filter({ visible: true })
      .and(this.#page.locator('[aria-required="true"]'));
    for (let index = 0; index < (await listboxes.count()); index += 1) {
      const listbox = listboxes.nth(index);
      const group =
        (await listbox.getAttribute('aria-label')) ??
        (await labelledByText(listbox)) ??
        `listbox_${index + 1}`;
      const nativeSelect = listbox.locator('select:visible').first();
      if ((await nativeSelect.count()) > 0) {
        const options = await nativeSelect
          .locator('option:not([disabled])')
          .evaluateAll((items) =>
            items
              .map((item) => item as HTMLOptionElement)
              .filter((item) => item.value !== '' && item.value !== '0')
              .map((item) => ({
                value: item.value,
                label: item.textContent ?? '',
              })),
          );
        const option = options[0];
        if (option === undefined) unresolved.add(group);
        else {
          if (interactionMode === 'keyboard') {
            const reach = await new KeyboardOnlyOperator(this.#page).reach(
              nativeSelect,
            );
            if (!reach.reached) {
              unresolved.add(group);
              keyboardOperations.push({
                reached: false,
                activated: false,
                keys: reach.keys,
              });
              continue;
            }
            const keys = [...reach.keys, 'Home', 'ArrowDown', 'Enter'];
            await this.#page.keyboard.press('Home');
            await this.#page.keyboard.press('ArrowDown');
            await this.#page.keyboard.press('Enter');
            const activated =
              (await nativeSelect.inputValue()) === option.value;
            keyboardOperations.push({ reached: true, activated, keys });
            if (!activated) {
              unresolved.add(group);
              await nativeSelect.selectOption(option.value);
            }
          } else await nativeSelect.selectOption(option.value);
          selections.push({
            group,
            option: option.label.trim(),
            control: 'listbox',
          });
        }
        continue;
      }
      const options = listbox.getByRole('option').filter({ visible: true });
      let selected: Locator | undefined;
      for (
        let optionIndex = 0;
        optionIndex < (await options.count());
        optionIndex += 1
      ) {
        const candidate = options.nth(optionIndex);
        if (
          (await candidate.isEnabled()) &&
          (await candidate.getAttribute('aria-disabled')) !== 'true'
        ) {
          selected = candidate;
          break;
        }
      }
      if (selected === undefined) unresolved.add(group);
      else {
        const optionName =
          (await selected.getAttribute('aria-label')) ??
          (await selected.textContent())?.trim() ??
          'selected';
        if (interactionMode === 'keyboard') {
          const operator = new KeyboardOnlyOperator(this.#page);
          const operation = await operator.activate(selected);
          if (!operation.reached) {
            unresolved.add(group);
            keyboardOperations.push(operation);
            continue;
          }
          const activated = await hasSelectedOption(listbox);
          keyboardOperations.push({
            reached: true,
            activated,
            keys: operation.keys,
            ...(operation.activationKey === undefined
              ? {}
              : { activationKey: operation.activationKey }),
          });
          if (!activated) {
            unresolved.add(group);
          }
        } else await selected.click();
        if (!unresolved.has(group)) {
          selections.push({
            group,
            option: optionName,
            control: 'listbox',
          });
        }
      }
    }
  }
}

async function hasSelectedOption(listbox: Locator): Promise<boolean> {
  return listbox.evaluate((element) => {
    const selected = element.querySelector(
      '[role="option"][aria-selected="true"], [role="option"][aria-checked="true"], [role="option"].selected, [role="option"].active, [role="option"][data-selected="true"]',
    );
    return selected !== null;
  });
}

async function labelledByText(locator: Locator): Promise<string | undefined> {
  return locator.evaluate((element) => {
    const labelledBy = element.getAttribute('aria-labelledby');
    if (labelledBy === null) return undefined;
    return (
      labelledBy
        .split(/\s+/)
        .map((id) => document.getElementById(id)?.textContent?.trim() ?? '')
        .filter(Boolean)
        .join(' ') || undefined
    );
  });
}

async function chooseRadio(
  radios: Locator,
  page: Page,
  interactionMode: 'pointer' | 'keyboard',
  keyboardOperations: KeyboardOperationResult[],
): Promise<string | undefined> {
  let radio: Locator | undefined;
  for (let index = 0; index < (await radios.count()); index += 1) {
    const candidate = radios.nth(index);
    if (
      (await candidate.isEnabled()) &&
      (await candidate.getAttribute('aria-disabled')) !== 'true'
    ) {
      radio = candidate;
      break;
    }
  }
  if (radio === undefined) return undefined;
  if (!(await radio.isChecked())) {
    if (interactionMode === 'keyboard') {
      const operation = await new KeyboardOnlyOperator(page).activate(radio);
      keyboardOperations.push(operation);
      if (!operation.activated) return undefined;
    } else await radio.check();
  }
  return (
    (await radio.getAttribute('aria-label')) ??
    (await radio.getAttribute('value')) ??
    (await radio.textContent())?.trim() ??
    'selected'
  );
}

async function accessibleControlName(
  locator: Locator,
  fallback: string,
): Promise<string> {
  return locator.evaluate((element, defaultName) => {
    const label = (
      element as HTMLSelectElement
    ).labels?.[0]?.textContent?.trim();
    return (
      element.getAttribute('aria-label') ??
      label ??
      element.getAttribute('name') ??
      defaultName
    );
  }, fallback);
}
