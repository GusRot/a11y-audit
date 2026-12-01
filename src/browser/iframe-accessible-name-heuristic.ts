import type { Page } from 'playwright';

export type HeuristicIframeNameSource =
  | 'aria-labelledby'
  | 'aria-label'
  | 'label'
  | 'alt'
  | 'title'
  | 'text'
  | 'none';

export interface HeuristicIframeAccessibleName {
  readonly selector: string;
  readonly frameOrigin: string;
  readonly relation: 'cross_origin';
  readonly accessibleName: string | null;
  readonly nameSource: HeuristicIframeNameSource;
  readonly resolution: 'heuristic';
}

/**
 * Resolves only the host-page iframe element. It never reads the framed
 * document and therefore remains safe across an origin boundary.
 */
export function collectCrossOriginIframeAccessibleNames(
  page: Page,
): Promise<readonly HeuristicIframeAccessibleName[]> {
  return page.evaluate(() => {
    const normalize = (value: string | null | undefined): string =>
      value?.replace(/\s+/g, ' ').trim() ?? '';
    const selector = (iframe: HTMLIFrameElement): string => {
      if (iframe.id !== '') return `#${CSS.escape(iframe.id)}`;
      const siblings = iframe.parentElement
        ? [...iframe.parentElement.children].filter(
            (candidate) => candidate.tagName === iframe.tagName,
          )
        : [];
      return siblings.length <= 1
        ? 'iframe'
        : `iframe:nth-of-type(${siblings.indexOf(iframe) + 1})`;
    };
    const labelText = (iframe: HTMLIFrameElement): string => {
      const wrappingLabel = iframe.closest('label');
      const explicitLabel =
        iframe.id === ''
          ? null
          : document.querySelector(`label[for="${CSS.escape(iframe.id)}"]`);
      return normalize(
        [wrappingLabel?.textContent, explicitLabel?.textContent]
          .filter(Boolean)
          .join(' '),
      );
    };
    const candidates = (iframe: HTMLIFrameElement) =>
      [
        {
          source: 'aria-labelledby' as const,
          value: normalize(
            (iframe.getAttribute('aria-labelledby') ?? '')
              .split(/\s+/)
              .filter(Boolean)
              .map((id) => document.getElementById(id)?.textContent ?? '')
              .join(' '),
          ),
        },
        {
          source: 'aria-label' as const,
          value: normalize(iframe.getAttribute('aria-label')),
        },
        { source: 'label' as const, value: labelText(iframe) },
        {
          source: 'alt' as const,
          value: normalize(iframe.getAttribute('alt')),
        },
        {
          source: 'title' as const,
          value: normalize(iframe.getAttribute('title')),
        },
        { source: 'text' as const, value: normalize(iframe.textContent) },
      ] as const;

    return [...document.querySelectorAll('iframe')].flatMap((element) => {
      const iframe = element as HTMLIFrameElement;
      let frameUrl: URL;
      try {
        frameUrl = new URL(
          iframe.getAttribute('src') ?? 'about:blank',
          document.baseURI,
        );
      } catch {
        return [];
      }
      if (!['http:', 'https:'].includes(frameUrl.protocol)) return [];
      if (frameUrl.origin === location.origin) return [];
      const resolved = candidates(iframe).find(
        (candidate) => candidate.value !== '',
      );
      return [
        {
          selector: selector(iframe),
          frameOrigin: frameUrl.origin,
          relation: 'cross_origin' as const,
          accessibleName: resolved?.value ?? null,
          nameSource: resolved?.source ?? ('none' as const),
          resolution: 'heuristic' as const,
        },
      ];
    });
  });
}
