import type { Locator, Page } from 'playwright';

import {
  JOURNEY_LANDMARKS,
  type JourneyLandmark,
} from './configurable-adapter.js';

export interface SemanticTargetResolution {
  readonly locator: Locator;
  readonly strategy: 'role' | 'role_and_name';
}

export class SemanticTargetResolver {
  readonly #page: Page;

  constructor(page: Page) {
    this.#page = page;
  }

  async resolve(target: string): Promise<SemanticTargetResolution | undefined> {
    if (!isJourneyLandmark(target)) return undefined;
    for (const candidate of candidates(this.#page, target)) {
      if (target === 'cart_feedback' && (await candidate.locator.count()) > 0) {
        return {
          locator: candidate.locator.first(),
          strategy: candidate.strategy,
        };
      }
      const visible = candidate.locator.filter({ visible: true }).first();
      if ((await visible.count()) > 0) {
        return { locator: visible, strategy: candidate.strategy };
      }
    }
    return undefined;
  }
}

function candidates(
  page: Page,
  target: JourneyLandmark,
): readonly SemanticTargetResolution[] {
  switch (target) {
    case 'main_navigation':
      return [
        named(page.getByRole('navigation', { name: MAIN_NAME })),
        role(page.getByRole('navigation')),
      ];
    case 'site_search':
      return [
        named(page.getByRole('search', { name: SEARCH_NAME })),
        role(page.getByRole('search')),
        named(page.getByRole('searchbox', { name: SEARCH_NAME })),
      ];
    case 'main_content':
      return [role(page.getByRole('main'))];
    case 'product_listing':
      return [
        named(page.getByRole('main', { name: PRODUCT_LIST_NAME })),
        named(page.getByRole('region', { name: PRODUCT_LIST_NAME })),
      ];
    case 'product_detail':
      return [
        named(page.getByRole('main', { name: PRODUCT_DETAIL_NAME })),
        named(page.getByRole('region', { name: PRODUCT_DETAIL_NAME })),
      ];
    case 'add_to_cart':
      return [named(page.getByRole('button', { name: ADD_TO_CART_NAME }))];
    case 'cart':
      return [
        named(page.getByRole('link', { name: CART_NAME })),
        named(page.getByRole('button', { name: CART_NAME })),
        named(page.getByRole('region', { name: CART_NAME })),
      ];
    case 'cart_content':
      return [
        named(page.getByRole('main', { name: CART_NAME })),
        named(page.getByRole('region', { name: CART_NAME })),
      ];
    case 'cart_feedback':
      return [
        role(page.getByRole('status')),
        role(page.getByRole('alert')),
        role(page.locator('[aria-live="polite"], [aria-live="assertive"]')),
      ];
    case 'checkout':
      return [
        named(page.getByRole('link', { name: CHECKOUT_NAME })),
        named(page.getByRole('button', { name: CHECKOUT_NAME })),
      ];
    case 'checkout_content':
      return [
        named(page.getByRole('main', { name: CHECKOUT_NAME })),
        named(page.getByRole('region', { name: CHECKOUT_NAME })),
        named(page.getByRole('form', { name: CHECKOUT_NAME })),
      ];
  }
}

const MAIN_NAME = /main|primary|principal/i;
const SEARCH_NAME = /search|buscar|pesquisar/i;
const PRODUCT_LIST_NAME = /products|results|produtos|resultados/i;
const PRODUCT_DETAIL_NAME = /product|produto/i;
const ADD_TO_CART_NAME = /add to (cart|basket|bag)|adicionar ao carrinho/i;
const CART_NAME = /cart|basket|bag|carrinho|sacola/i;
const CHECKOUT_NAME = /checkout|finalizar|fechar pedido/i;

function role(locator: Locator): SemanticTargetResolution {
  return { locator, strategy: 'role' };
}

function named(locator: Locator): SemanticTargetResolution {
  return { locator, strategy: 'role_and_name' };
}

function isJourneyLandmark(value: string): value is JourneyLandmark {
  return JOURNEY_LANDMARKS.includes(value as JourneyLandmark);
}
