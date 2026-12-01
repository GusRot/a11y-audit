import type { NodeResult } from 'axe-core';
import type { Page } from 'playwright';

import type { FindingOwnership } from '../findings/index.js';

export interface FrameOwnershipContext {
  readonly selector: string;
  readonly origin: string;
  readonly relation: 'first_party' | 'third_party';
}

export async function collectFrameOwnershipContexts(
  page: Page,
): Promise<readonly FrameOwnershipContext[]> {
  const pageOrigin = new URL(page.url()).origin;
  return Promise.all(
    page
      .frames()
      .filter((frame) => frame.parentFrame() !== null)
      .map(async (frame) => {
        const element = await frame.frameElement();
        const selector = await element.evaluate((iframe) => {
          const frameElement = iframe as HTMLIFrameElement;
          if (frameElement.id !== '') {
            return `#${CSS.escape(frameElement.id)}`;
          }
          const sameTagSiblings = frameElement.parentElement
            ? [...frameElement.parentElement.children].filter(
                (sibling) => sibling.tagName === frameElement.tagName,
              )
            : [];
          return sameTagSiblings.length <= 1
            ? 'iframe'
            : `iframe:nth-of-type(${sameTagSiblings.indexOf(frameElement) + 1})`;
        });
        const frameUrl = frame.url();
        const origin =
          frameUrl === '' || frameUrl.startsWith('about:')
            ? pageOrigin
            : new URL(frameUrl).origin;
        return {
          selector,
          origin,
          relation:
            origin === pageOrigin
              ? ('first_party' as const)
              : ('third_party' as const),
        };
      }),
  );
}

export function classifyAxeNodeOwnership(
  node: NodeResult,
  contexts: readonly FrameOwnershipContext[],
): FindingOwnership {
  const targetParts = node.target.flatMap((segment) =>
    Array.isArray(segment) ? segment : [String(segment)],
  );
  const context = contexts.find((candidate) =>
    targetParts.includes(candidate.selector),
  );
  if (context === undefined) return { type: 'unknown' };
  return {
    type: context.relation,
    detail: `${context.relation === 'third_party' ? 'Cross-origin' : 'Same-origin'} iframe: ${context.origin}`,
  };
}
