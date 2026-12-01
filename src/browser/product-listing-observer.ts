import { createHash } from 'node:crypto';

import type { Page } from 'playwright';

export interface ProductListingObservation {
  readonly reached: boolean;
  readonly productCount: number;
  readonly signature: string;
}

/** Read-only, main-document evidence; never navigates or selects a product. */
export async function observeProductListing(
  page: Page,
  timeoutMs: number,
  previous?: ProductListingObservation,
): Promise<ProductListingObservation> {
  const deadline = performance.now() + Math.min(timeoutMs, 2_000);
  for (;;) {
    const snapshot = await inspectListing(page);
    const observation = {
      reached: snapshot.reached,
      productCount: snapshot.productCount,
      signature: createHash('sha256').update(snapshot.signature).digest('hex'),
    };
    const remaining = deadline - performance.now();
    if (
      previous === undefined ||
      (observation.reached && observation.signature !== previous.signature) ||
      remaining <= 0
    )
      return observation;
    await page.waitForTimeout(Math.min(100, remaining));
  }
}

async function inspectListing(page: Page) {
  return page.evaluate(() => {
    const visible = (element: Element): boolean => {
      if (element.closest('[hidden], [inert], [aria-hidden="true"]') !== null)
        return false;
      for (
        let current: Element | null = element;
        current !== null;
        current = current.parentElement
      ) {
        const style = getComputedStyle(current);
        if (
          style.display === 'none' ||
          style.visibility === 'hidden' ||
          style.visibility === 'collapse'
        )
          return false;
      }
      const bounds = element.getBoundingClientRect();
      return bounds.width > 0 && bounds.height > 0;
    };
    const excluded =
      'nav, header, footer, aside, [role="navigation"], [role="banner"], [role="contentinfo"], [role="complementary"], [aria-roledescription="carousel"], [data-recommendations], [data-product-recommendations], [class*="recommend" i], [class*="related-products" i], [id*="recommend" i]';
    const productCard =
      '[itemtype$="/Product"], [data-product-id], [data-product-categories], [data-fs-custom-product-card], [class*="product-card" i], [class~="product-item"], [class*="product-item-info" i], [class*="product-item-details" i]';
    const listingContainer =
      '[itemtype$="/ItemList"], [itemtype$="/CollectionPage"], [data-product-list], [data-fs-product-listing], [data-fs-product-listing-results], [class~="products-grid" i], [class~="product-grid" i], [class~="productGrid" i], [class~="product-list" i], [class~="product-listing" i], [class~="products-list" i], [class~="search-results" i], [role="list"], ul, ol';
    const collectionName =
      /\b(?:products|produtos|search results|resultados|catalog|catálogo)\b/i;
    const roots = [...document.querySelectorAll('main, [role="main"]')]
      .filter(visible)
      .slice(0, 4);
    if (roots.length === 0) roots.push(document.body);
    const signatures: unknown[] = [];
    let productCount = 0;
    let reached = false;
    for (const root of roots) {
      const headingElement = [
        ...root.querySelectorAll('h1, [role="heading"][aria-level="1"]'),
      ].find(visible);
      const heading = headingElement?.textContent?.trim().slice(0, 160) ?? '';
      const label = (root.getAttribute('aria-label') ?? '').slice(0, 160);
      const isCard = (element: Element | null): element is Element =>
        element !== null &&
        element !== root &&
        root.contains(element) &&
        (headingElement === undefined || !element.contains(headingElement));
      const busy =
        [...root.querySelectorAll('[aria-busy="true"]')].some(visible) ||
        root.getAttribute('aria-busy') === 'true';
      const nonListing =
        /^(?:cart|shopping (?:cart|bag|basket)|basket|carrinho|sacola|checkout|sign in|log in|login|entrar|access denied|page not found|página não encontrada|404)(?:\s|$)/i.test(
          heading || label,
        );
      const products = new Map<string, string>();
      const cards = new Set<Element>();
      let explicitListing = false;
      for (const anchor of [
        ...root.querySelectorAll<HTMLAnchorElement>('a[href]'),
      ].slice(0, 250)) {
        if (!visible(anchor) || anchor.closest(excluded) !== null) continue;
        let url: URL;
        try {
          url = new URL(anchor.href, location.href);
        } catch {
          continue;
        }
        if (
          !['http:', 'https:'].includes(url.protocol) ||
          url.origin !== location.origin ||
          url.username !== '' ||
          url.password !== '' ||
          url.href.length > 2_048 ||
          (url.pathname === location.pathname && url.search === location.search)
        )
          continue;
        const name = (
          anchor.getAttribute('aria-label') ??
          anchor.querySelector('img')?.getAttribute('alt') ??
          anchor.textContent ??
          ''
        )
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 160);
        if (
          name === '' ||
          /(?:reviews?|ratings?|compare|wishlist)/i.test(name) ||
          /#(?:reviews?|ratings?)$/i.test(url.href)
        )
          continue;
        const metadata = anchor.closest(productCard);
        const container = anchor.closest(listingContainer);
        const localContainer = container !== null && root.contains(container);
        const card = anchor.closest(
          `article, li, [role="listitem"], ${productCard}`,
        );
        const productPath =
          /(?:\/(?:products?|produtos?|p|item)\/|\/p\/?$)/i.test(url.pathname);
        const image = [...anchor.querySelectorAll('img')].some(visible);
        if (!isCard(metadata) && !(productPath && image && localContainer))
          continue;
        url.hash = '';
        if (products.size < 24 || products.has(url.href))
          products.set(url.href, name);
        if (isCard(card) && !(localContainer && card.contains(container)))
          cards.add(card);
        explicitListing ||= localContainer;
      }
      // A PDP's recommendation grid must not be mistaken for its main content.
      const purchaseOutsideCards = [
        ...root.querySelectorAll('button, input[type="submit"]'),
      ].some((control) => {
        const card = control.closest(
          `article, li, [role="listitem"], ${productCard}`,
        );
        return (
          visible(control) &&
          (card === null || !cards.has(card)) &&
          /add to (?:cart|basket|bag)|adicionar ao carrinho|^comprar$/i.test(
            [
              control.getAttribute('aria-label'),
              control.textContent,
              (control as HTMLInputElement).value,
            ]
              .filter(Boolean)
              .join(' '),
          )
        );
      });
      const contextual =
        explicitListing ||
        collectionName.test(label) ||
        (root !== document.body && products.size >= 2);
      const observed =
        !busy &&
        !nonListing &&
        !purchaseOutsideCards &&
        contextual &&
        products.size > 0;
      reached ||= observed;
      if (observed) productCount += products.size;
      signatures.push([heading, label, [...products]]);
    }
    return { reached, productCount, signature: JSON.stringify(signatures) };
  });
}
