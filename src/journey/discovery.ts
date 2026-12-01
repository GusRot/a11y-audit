import type { Page } from 'playwright';

import type { UniversalJourneyStateId } from './universal-states.js';
import type { JourneyRouteCandidate } from './route-planner.js';
import { OpenAIReviewRequiredError } from '../evaluation/index.js';
import type { OpenAIAssistedProvenance } from '../evaluation/index.js';

export type JourneyDiscoveryStrategy =
  | 'configured_override'
  | 'accessible_semantics'
  | 'structured_data'
  | 'structural_heuristic'
  | 'ai_fallback';

export interface JourneyCandidate {
  readonly id: string;
  readonly targetState: UniversalJourneyStateId;
  readonly kind: 'link' | 'button' | 'searchbox';
  readonly accessibleName: string;
  readonly url?: string;
  readonly selector?: string;
  readonly confidence: number;
  readonly strategy: Exclude<JourneyDiscoveryStrategy, 'ai_fallback'>;
  readonly signals: readonly string[];
}

export interface JourneyDecisionContext {
  readonly currentUrl: string;
  readonly targetState: UniversalJourneyStateId;
  readonly candidates: readonly JourneyCandidate[];
}

export interface JourneyDecision {
  readonly candidateId: string;
  readonly confidence: number;
  readonly rationale: string;
  readonly assistedProvenance?: OpenAIAssistedProvenance;
}

/**
 * An AI fallback may only choose one pre-approved candidate. It cannot invent
 * selectors, URLs, actions, or bypass browser destination and stop policies.
 */
export interface JourneyDecisionProvider {
  readonly metadata: { readonly id: string; readonly version: string };
  choose(context: JourneyDecisionContext): Promise<JourneyDecision>;
}

export interface JourneyDiscoveryResult {
  readonly decision?: JourneyCandidate;
  readonly candidates: readonly JourneyCandidate[];
  readonly usedAiFallback: boolean;
  readonly assistedProvenance?: OpenAIAssistedProvenance;
  readonly providerFailure?: {
    readonly provider: 'openai';
    readonly reason: OpenAIReviewRequiredError['reason'];
  };
}

export const DETERMINISTIC_JOURNEY_CONFIDENCE_THRESHOLD = 0.8;

export class JourneyDiscoveryEngine {
  readonly #page: Page;
  readonly #decisionProvider: JourneyDecisionProvider | undefined;

  constructor(page: Page, decisionProvider?: JourneyDecisionProvider) {
    this.#page = page;
    this.#decisionProvider = decisionProvider;
  }

  async discover(
    targetState: UniversalJourneyStateId,
  ): Promise<JourneyDiscoveryResult> {
    const candidates = await deterministicCandidates(this.#page, targetState);
    const confident = candidates.find(
      (candidate) =>
        candidate.confidence >= DETERMINISTIC_JOURNEY_CONFIDENCE_THRESHOLD,
    );
    if (confident !== undefined) {
      return { decision: confident, candidates, usedAiFallback: false };
    }
    if (this.#decisionProvider === undefined || candidates.length === 0) {
      return { candidates, usedAiFallback: false };
    }
    let selected: JourneyDecision;
    try {
      const providerCandidates = structuredClone(candidates);
      selected = await this.#decisionProvider.choose({
        currentUrl: this.#page.url(),
        targetState,
        candidates: providerCandidates,
      });
    } catch (cause) {
      if (cause instanceof OpenAIReviewRequiredError) {
        return {
          candidates,
          usedAiFallback: false,
          providerFailure: { provider: 'openai', reason: cause.reason },
        };
      }
      throw cause;
    }
    if (!isConfinedDecision(selected)) {
      return { candidates, usedAiFallback: false };
    }
    const decision = candidates.find(
      (candidate) =>
        candidate.id === selected.candidateId &&
        candidate.targetState === targetState &&
        isLocallyAllowedCandidate(candidate, this.#page.url()),
    );
    return decision === undefined
      ? { candidates, usedAiFallback: false }
      : {
          decision,
          candidates,
          usedAiFallback: true,
          ...(selected.assistedProvenance === undefined
            ? {}
            : { assistedProvenance: selected.assistedProvenance }),
        };
  }
}

function isConfinedDecision(value: JourneyDecision): boolean {
  const allowedKeys = new Set([
    'candidateId',
    'confidence',
    'rationale',
    'assistedProvenance',
  ]);
  return (
    typeof value === 'object' &&
    value !== null &&
    Object.keys(value).every((key) => allowedKeys.has(key)) &&
    typeof value.candidateId === 'string' &&
    value.candidateId.length > 0 &&
    typeof value.confidence === 'number' &&
    Number.isFinite(value.confidence) &&
    value.confidence >= 0 &&
    value.confidence <= 1 &&
    typeof value.rationale === 'string' &&
    value.rationale.trim().length > 0 &&
    value.rationale.length <= 2_000
  );
}

function isLocallyAllowedCandidate(
  candidate: JourneyCandidate,
  currentUrl: string,
): boolean {
  if (candidate.url === undefined) return candidate.selector !== undefined;
  try {
    const current = new URL(currentUrl);
    const destination = new URL(candidate.url, current);
    return (
      (destination.protocol === 'http:' || destination.protocol === 'https:') &&
      destination.origin === current.origin &&
      destination.username.length === 0 &&
      destination.password.length === 0
    );
  } catch {
    return false;
  }
}

/**
 * Discovers safe, same-origin entry points for the two route shapes used by the
 * multiple-route planner. These are proposals only: every state is confirmed
 * later while the route is executed in an isolated browser context.
 */
export async function discoverJourneyRouteCandidates(
  page: Page,
): Promise<readonly JourneyRouteCandidate[]> {
  const [search, categories, products] = await Promise.all([
    deterministicCandidates(page, 'navigation_or_search'),
    deterministicCandidates(page, 'product_listing'),
    directProductCandidates(page),
  ]);
  const completeStates = [
    'homepage',
    'navigation_or_search',
    'product_listing',
    'product_detail',
    'cart',
    'checkout_start',
  ] as const;
  const productUrls = new Set(
    products
      .map((candidate) => candidate.url)
      .filter((url): url is string => url !== undefined),
  );
  const categoryEntries = categories.filter(
    (candidate) =>
      candidate.url === undefined || !productUrls.has(candidate.url),
  );

  return [
    ...products.map((entry) => ({
      id: `direct:${entry.id}`,
      kind: 'direct_product' as const,
      states: ['homepage', 'product_detail'] as const,
      confidence: entry.confidence,
      entry,
    })),
    ...search.map((entry) => ({
      id: `search:${entry.id}`,
      kind: 'search' as const,
      states: completeStates,
      confidence: entry.confidence,
      entry,
    })),
    ...categoryEntries.map((entry) => ({
      id: `category:${entry.id}`,
      kind: 'category' as const,
      states: completeStates,
      confidence: entry.confidence,
      entry,
    })),
  ];
}

async function directProductCandidates(
  page: Page,
): Promise<readonly JourneyCandidate[]> {
  return page.locator('a[href]:visible').evaluateAll((links) => {
    const maximumCandidates = 24;
    const origin = window.location.origin;
    const productPath =
      /(?:\/(?:products?|produto|produto[s]?|p|item)\/|\/p\/?$)/i;
    return links
      .flatMap((element, index) => {
        const anchor = element as HTMLAnchorElement;
        let url: URL;
        try {
          url = new URL(anchor.href, window.location.href);
        } catch {
          return [];
        }
        if (url.origin !== origin) return [];
        const sameDocumentFragment =
          url.pathname === window.location.pathname &&
          url.search === window.location.search &&
          url.hash !== '';
        const controlledTarget = sameDocumentFragment
          ? document.querySelector(url.hash)
          : null;
        const controlsProduct =
          controlledTarget !== null &&
          ([
            ...controlledTarget.querySelectorAll(
              'button, input[type="submit"]',
            ),
          ].some((control) =>
            /add to (?:cart|basket|bag)|adicionar ao carrinho/i.test(
              control.getAttribute('aria-label') ??
                control.textContent ??
                (control as HTMLInputElement).value ??
                '',
            ),
          ) ||
            controlledTarget.matches(
              '[itemtype*="Product"], [data-product-id]',
            ));
        if (sameDocumentFragment && !controlsProduct) return [];
        const name = (
          anchor.getAttribute('aria-label') ??
          anchor.querySelector(
            '[data-fs-product-card-title], h2, h3, [class*="productName" i]',
          )?.textContent ??
          anchor.querySelector('img')?.getAttribute('alt') ??
          anchor.textContent ??
          ''
        )
          .replace(/\s+/g, ' ')
          .trim();
        if (name === '' || name.length > 160) return [];
        const productContainer = anchor.closest(
          'article, [itemtype*="Product"], [itemprop="itemListElement"], [data-product-id], [data-product-categories], [data-fs-custom-product-card], [class*="product-card" i], [class~="product-item"], [class*="product-item-info" i], [class*="product-item-details" i]',
        );
        const purchasableContainer =
          productContainer !== null &&
          productContainer.querySelector(
            'form[action*="checkout/cart/add" i], form[action*="cart/add" i]',
          ) !== null;
        const secondaryProductLink =
          /(?:reviews?|ratings?|compare|wishlist)/i.test(name) ||
          /#(?:reviews?|ratings?)$/i.test(url.href);
        const keyboardReachable = anchor.tabIndex >= 0;
        const pathSignal = productPath.test(url.pathname);
        if (
          secondaryProductLink ||
          (productContainer === null && !pathSignal && !controlsProduct)
        ) {
          return [];
        }
        const signals = [
          ...(productContainer === null ? [] : ['product-container']),
          ...(purchasableContainer ? ['cart-add-form'] : []),
          ...(keyboardReachable ? ['keyboard-reachable'] : []),
          ...(pathSignal ? ['product-url-pattern'] : []),
          ...(controlsProduct ? ['controlled-product-target'] : []),
        ];
        return [
          {
            id: `product-${index + 1}`,
            targetState: 'product_detail' as const,
            kind: 'link' as const,
            accessibleName: name,
            url: url.href,
            confidence:
              purchasableContainer && keyboardReachable
                ? 0.97
                : purchasableContainer ||
                    (productContainer !== null && pathSignal) ||
                    controlsProduct
                  ? 0.95
                  : 0.84,
            strategy: 'structural_heuristic' as const,
            signals,
          },
        ];
      })
      .sort((left, right) => right.confidence - left.confidence)
      .filter(
        (candidate, index, all) =>
          all.findIndex((item) => item.url === candidate.url) === index,
      )
      .slice(0, maximumCandidates);
  });
}

async function deterministicCandidates(
  page: Page,
  targetState: UniversalJourneyStateId,
): Promise<readonly JourneyCandidate[]> {
  if (targetState === 'product_detail') {
    return directProductCandidates(page);
  }
  if (targetState === 'navigation_or_search') {
    const search = page
      .getByRole('searchbox')
      .filter({ visible: true })
      .first();
    if ((await search.count()) > 0) {
      return [
        {
          id: 'semantic-searchbox',
          targetState,
          kind: 'searchbox',
          accessibleName:
            (await search.getAttribute('aria-label')) ??
            (await search.getAttribute('placeholder')) ??
            'search',
          selector: 'role=searchbox',
          confidence: 0.95,
          strategy: 'accessible_semantics',
          signals: ['role=searchbox', 'visible'],
        },
      ];
    }
  }
  const patterns = statePatterns(targetState);
  if (patterns.length === 0) return [];
  return page.locator('a[href]:visible').evaluateAll(
    (links, input) => {
      const origin = window.location.origin;
      return links
        .flatMap((element, index) => {
          const anchor = element as HTMLAnchorElement;
          const name = (
            anchor.getAttribute('aria-label') ??
            anchor.textContent ??
            anchor.querySelector('img')?.getAttribute('alt') ??
            ''
          )
            .replace(/\s+/g, ' ')
            .trim();
          let url: URL;
          try {
            url = new URL(anchor.href, window.location.href);
          } catch {
            return [];
          }
          const sameDocumentFragment =
            input.targetState === 'product_listing' &&
            url.pathname === window.location.pathname &&
            url.search === window.location.search &&
            url.hash !== '';
          if (
            url.origin !== origin ||
            name === '' ||
            name.length > 160 ||
            sameDocumentFragment
          ) {
            return [];
          }
          const haystack = `${name} ${url.pathname}`.toLowerCase();
          const matches = input.patterns.filter((pattern) => {
            const escaped = pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            return new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`, 'i').test(
              haystack,
            );
          });
          const navigationContainer = anchor.closest(
            'nav, [role="navigation"], header, [class*="navigation" i], [class*="menu" i]',
          );
          const utilityName =
            /(?:^|\b)(?:home|account|sign[ -]?in|log[ -]?in|register|cart|basket|bag|checkout|contact|about|search|wishlist|privacy|terms|conditions|returns?|faq|service|repair|warranty|manuals?|resources?|dealers?|podcast|blog|careers?|jobs?)(?:\b|$)/i.test(
              name,
            );
          const utilityPath =
            /^\/(?:checkout|customer|account|login|register|contact|about|search|wishlist|privacy|terms?|conditions|returns?|faq|service|repair|warranty|manuals?|resources?|dealers?|podcast|blog|careers?|jobs?)(?:-|\/|$)/i.test(
              url.pathname,
            );
          const utility = utilityName || utilityPath;
          const categoryNavigation =
            input.targetState === 'product_listing' &&
            navigationContainer !== null &&
            !utility &&
            url.pathname !== '/';
          if (matches.length === 0 && !categoryNavigation) return [];
          const semantic = matches.some((match) =>
            name.toLowerCase().includes(match),
          );
          return [
            {
              id: `candidate-${index + 1}`,
              targetState: input.targetState,
              kind: 'link' as const,
              accessibleName: name,
              url: url.href,
              confidence: semantic ? 0.9 : categoryNavigation ? 0.82 : 0.72,
              strategy: semantic
                ? ('accessible_semantics' as const)
                : ('structural_heuristic' as const),
              signals:
                matches.length > 0
                  ? matches.map((match) =>
                      semantic ? `accessible-name:${match}` : `url:${match}`,
                    )
                  : ['navigation-container', 'same-origin'],
            },
          ];
        })
        .sort((left, right) => right.confidence - left.confidence);
    },
    { targetState, patterns },
  );
}

function statePatterns(state: UniversalJourneyStateId): readonly string[] {
  switch (state) {
    case 'product_listing':
      return ['products', 'shop', 'catalog', 'category', 'produtos'];
    case 'cart':
      return ['cart', 'basket', 'bag', 'carrinho', 'sacola'];
    case 'checkout_start':
      return ['checkout', 'finalizar', 'fechar pedido'];
    default:
      return [];
  }
}
