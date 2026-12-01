import type { Page } from 'playwright';

export const BROWSER_ENVIRONMENT_BLOCK_REASONS = [
  'captcha',
  'inventory_unavailable',
  'authentication_required',
  'external_service_unavailable',
  'focus_visible_unsupported',
] as const;

export type BrowserEnvironmentBlockReason =
  (typeof BROWSER_ENVIRONMENT_BLOCK_REASONS)[number];

export class EnvironmentBlockDetector {
  readonly #page: Page;

  constructor(page: Page) {
    this.#page = page;
  }

  async detect(): Promise<BrowserEnvironmentBlockReason | undefined> {
    if (await present(this.#page.locator(CAPTCHA_SELECTOR))) return 'captcha';

    const password = this.#page
      .locator('input[type="password"]')
      .filter({ visible: true });
    const authentication = this.#page
      .getByRole('button', { name: AUTHENTICATION_NAME })
      .filter({ visible: true });
    if ((await password.count()) > 0 && (await authentication.count()) > 0) {
      return 'authentication_required';
    }

    const unavailableProduct = this.#page
      .getByRole('button', { name: ADD_TO_CART_NAME, disabled: true })
      .filter({ visible: true });
    const inventoryMessage = this.#page
      .getByText(INVENTORY_MESSAGE)
      .filter({ visible: true });
    if (
      (await unavailableProduct.count()) > 0 &&
      (await inventoryMessage.count()) > 0
    ) {
      return 'inventory_unavailable';
    }

    const serviceAlert = this.#page
      .getByRole('alert')
      .filter({ hasText: SERVICE_MESSAGE, visible: true });
    if ((await serviceAlert.count()) > 0) {
      return 'external_service_unavailable';
    }
    return undefined;
  }
}

const CAPTCHA_SELECTOR =
  'iframe[title*="captcha" i], [aria-label*="captcha" i], [data-sitekey]';
const AUTHENTICATION_NAME = /sign in|log in|entrar|acessar/i;
const ADD_TO_CART_NAME = /add to (cart|basket|bag)|adicionar ao carrinho/i;
const INVENTORY_MESSAGE = /out of stock|sold out|indisponível|sem estoque/i;
const SERVICE_MESSAGE =
  /service unavailable|temporarily unavailable|serviço indisponível|tente novamente mais tarde/i;

async function present(locator: ReturnType<Page['locator']>): Promise<boolean> {
  return (await locator.filter({ visible: true }).count()) > 0;
}
