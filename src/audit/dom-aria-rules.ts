import type { Page } from 'playwright';

import type { TechnicalImpact } from '../findings/index.js';

export const DOM_RULE_ENGINE_NAME = 'a11y-audit-dom-rules';
export const DOM_RULE_ENGINE_VERSION = '0.1.0';

export interface DomRuleResults {
  readonly engine: { readonly name: string; readonly version: string };
  readonly url: string;
  readonly violations: readonly DomRuleViolation[];
}

export interface DomRuleViolation {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly impact: TechnicalImpact;
  readonly wcag: readonly string[];
  readonly recommendation: string;
  readonly nodes: readonly DomRuleNode[];
}

export interface DomRuleNode {
  readonly selector: string;
  readonly html: string;
  readonly failureSummary: string;
}

export async function runDomAriaRules(page: Page): Promise<DomRuleResults> {
  const violations = await page.evaluate(() => {
    const definitions = [
      {
        attribute: 'aria-labelledby',
        id: 'aria-labelledby-reference-exists',
        title: 'ARIA labelled-by references must exist',
        description:
          'Elements using aria-labelledby must reference elements present in the document.',
        impact: 'serious' as const,
        wcag: ['1.3.1', '4.1.2'],
        recommendation:
          'Correct or remove missing aria-labelledby ID references.',
      },
      {
        attribute: 'aria-describedby',
        id: 'aria-describedby-reference-exists',
        title: 'ARIA described-by references must exist',
        description:
          'Elements using aria-describedby must reference elements present in the document.',
        impact: 'moderate' as const,
        wcag: ['1.3.1'],
        recommendation:
          'Correct or remove missing aria-describedby ID references.',
      },
      {
        attribute: 'aria-controls',
        id: 'aria-controls-reference-exists',
        title: 'ARIA controls references must exist',
        description:
          'Elements using aria-controls must reference controlled elements present in the document.',
        impact: 'serious' as const,
        wcag: ['4.1.2'],
        recommendation:
          'Correct or remove missing aria-controls ID references.',
      },
    ];

    function selectorFor(element: Element): string {
      if (element.id !== '') return `#${CSS.escape(element.id)}`;
      function unique(selector: string): boolean {
        try {
          return document.querySelectorAll(selector).length === 1;
        } catch {
          return false;
        }
      }
      function stableSelector(candidate: Element): string | undefined {
        if (candidate.id !== '') return `#${CSS.escape(candidate.id)}`;
        const tag = candidate.tagName.toLowerCase();
        for (const attribute of [
          'data-testid',
          'data-test',
          'data-qa',
          'data-content-type',
          'name',
          'aria-label',
          ...(candidate instanceof HTMLAnchorElement ? ['href'] : []),
        ]) {
          const value = candidate.getAttribute(attribute);
          if (value === null || value === '' || value.length > 160) continue;
          const selector = `${tag}[${attribute}=${JSON.stringify(value)}]`;
          if (unique(selector)) return selector;
        }
        const classes = [...candidate.classList]
          .filter((name) => name.length <= 64 && !/[a-f0-9]{8,}/i.test(name))
          .slice(0, 3);
        for (const name of classes) {
          const selector = `${tag}.${CSS.escape(name)}`;
          if (unique(selector)) return selector;
        }
        return undefined;
      }
      const ownSelector = stableSelector(element);
      if (ownSelector !== undefined) return ownSelector;
      const relativeParts: string[] = [];
      let ancestor = element;
      while (
        ancestor.parentElement !== null &&
        ancestor.parentElement !== document.documentElement
      ) {
        const parent = ancestor.parentElement;
        const tag = ancestor.tagName.toLowerCase();
        const sameTag = [...parent.children].filter(
          (sibling) => sibling.tagName === ancestor.tagName,
        );
        relativeParts.unshift(
          sameTag.length > 1
            ? `${tag}:nth-of-type(${sameTag.indexOf(ancestor) + 1})`
            : tag,
        );
        const anchor = stableSelector(parent);
        if (anchor !== undefined) {
          return `${anchor} > ${relativeParts.join(' > ')}`;
        }
        ancestor = parent;
      }
      const parts: string[] = [];
      let current: Element | null = element;
      while (current !== null && current !== document.documentElement) {
        const tag = current.tagName.toLowerCase();
        const siblings = current.parentElement
          ? [...current.parentElement.children].filter(
              (sibling) => sibling.tagName === current!.tagName,
            )
          : [];
        parts.unshift(
          siblings.length > 1
            ? `${tag}:nth-of-type(${siblings.indexOf(current) + 1})`
            : tag,
        );
        current = current.parentElement;
      }
      return parts.join(' > ') || 'html';
    }

    function included(element: Element): boolean {
      if (element.closest('[hidden], [aria-hidden="true"]') !== null) {
        return false;
      }
      let current: Element | null = element;
      while (current !== null) {
        const style = getComputedStyle(current);
        if (
          style.display === 'none' ||
          style.visibility === 'hidden' ||
          style.visibility === 'collapse'
        ) {
          return false;
        }
        current = current.parentElement;
      }
      return element.getClientRects().length > 0;
    }

    const referenceViolations = definitions.flatMap((definition) => {
      const nodes = [...document.querySelectorAll(`[${definition.attribute}]`)]
        .filter(included)
        .map((element) => {
          const references =
            element.getAttribute(definition.attribute)?.trim().split(/\s+/) ??
            [];
          const missing = references.filter(
            (reference) =>
              reference !== '' && document.getElementById(reference) === null,
          );
          return missing.length === 0
            ? undefined
            : {
                selector: selectorFor(element),
                html: element.outerHTML,
                failureSummary: `${definition.attribute} references missing ID(s): ${missing.join(', ')}`,
              };
        })
        .filter((node): node is NonNullable<typeof node> => node !== undefined);
      return nodes.length === 0 ? [] : [{ ...definition, nodes }];
    });

    function normalize(value: string | null | undefined): string {
      return value?.replace(/\s+/g, ' ').trim() ?? '';
    }
    function referencedText(element: Element, attribute: string): string {
      return normalize(
        (element.getAttribute(attribute) ?? '')
          .split(/\s+/)
          .filter(Boolean)
          .map((id) => document.getElementById(id)?.textContent ?? '')
          .join(' '),
      );
    }
    function accessibleName(element: Element): string {
      const label =
        element instanceof HTMLInputElement ||
        element instanceof HTMLSelectElement ||
        element instanceof HTMLTextAreaElement
          ? normalize(
              [...(element.labels ?? [])]
                .map((candidate) => candidate.textContent)
                .join(' '),
            )
          : normalize(
              element.closest('label')?.textContent ??
                (element.id === ''
                  ? ''
                  : document.querySelector(
                      `label[for="${CSS.escape(element.id)}"]`,
                    )?.textContent),
            );
      return (
        referencedText(element, 'aria-labelledby') ||
        normalize(element.getAttribute('aria-label')) ||
        label ||
        normalize(element.getAttribute('alt')) ||
        normalize(element.getAttribute('title')) ||
        normalize(element.textContent)
      );
    }
    function node(element: Element, failureSummary: string) {
      return {
        selector: selectorFor(element),
        html: element.outerHTML,
        failureSummary,
      };
    }

    const semanticViolations: Array<{
      id: string;
      title: string;
      description: string;
      impact: 'serious' | 'moderate';
      wcag: string[];
      recommendation: string;
      nodes: ReturnType<typeof node>[];
    }> = [];

    const nonTextNodes = [
      ...document.querySelectorAll(
        'img, input[type="image"], area[href], object, iframe',
      ),
    ]
      .filter(included)
      .filter(
        (element) =>
          element.getAttribute('role') !== 'presentation' &&
          element.getAttribute('role') !== 'none' &&
          !(
            element instanceof HTMLImageElement &&
            element.hasAttribute('alt') &&
            element.alt === ''
          ),
      )
      .filter((element) => accessibleName(element) === '')
      .map((element) =>
        node(element, 'Non-text content has no DOM-resolvable name.'),
      );
    if (nonTextNodes.length > 0) {
      semanticViolations.push({
        id: 'non-text-content-name',
        title: 'Non-text content must expose a name',
        description:
          'Images and embedded non-text content need a DOM-resolvable text alternative.',
        impact: 'serious',
        wcag: ['1.1.1'],
        recommendation:
          'Provide an appropriate text alternative or mark decorative content accordingly.',
        nodes: nonTextNodes,
      });
    }

    const headings = [...document.querySelectorAll('h1, h2, h3, h4, h5, h6')]
      .filter(included)
      .map((element) => ({
        element,
        level: Number(element.tagName.slice(1)),
      }));
    const headingOrderNodes = headings.flatMap((heading, index) => {
      const previous = headings[index - 1];
      return previous !== undefined && heading.level > previous.level + 1
        ? [
            node(
              heading.element,
              `Heading level ${heading.level} follows level ${previous.level}.`,
            ),
          ]
        : [];
    });
    if (headingOrderNodes.length > 0) {
      semanticViolations.push({
        id: 'heading-order',
        title: 'Heading levels must not skip hierarchy',
        description:
          'The observed heading sequence skips one or more structural levels.',
        impact: 'moderate',
        wcag: ['1.3.1'],
        recommendation:
          'Use heading levels that reflect the content hierarchy.',
        nodes: headingOrderNodes,
      });
    }

    const landmarkSelector =
      'main, nav, aside, header, footer, [role="main"], [role="navigation"], [role="complementary"], [role="banner"], [role="contentinfo"], [role="search"], [role="region"]';
    function landmarkRole(element: Element): string | null {
      const explicitRole = element.getAttribute('role');
      if (explicitRole !== null) {
        return [
          'main',
          'navigation',
          'complementary',
          'banner',
          'contentinfo',
          'search',
          'region',
        ].includes(explicitRole)
          ? explicitRole
          : null;
      }
      if (
        ['HEADER', 'FOOTER'].includes(element.tagName) &&
        element.parentElement?.closest('article, aside, main, nav, section') !==
          null
      ) {
        return null;
      }
      return (
        {
          MAIN: 'main',
          NAV: 'navigation',
          ASIDE: 'complementary',
          HEADER: 'banner',
          FOOTER: 'contentinfo',
        }[element.tagName] ?? 'region'
      );
    }
    function landmarkName(element: Element): string {
      return (
        referencedText(element, 'aria-labelledby') ||
        normalize(element.getAttribute('aria-label')) ||
        normalize(element.getAttribute('title'))
      );
    }
    const landmarks = [...document.querySelectorAll(landmarkSelector)]
      .filter(included)
      .filter((element) => landmarkRole(element) !== null);
    const duplicateLandmarksByRole = new Map<
      string,
      ReturnType<typeof node>[]
    >();
    for (const element of landmarks) {
      const role = landmarkRole(element);
      if (role === null) continue;
      const peers = landmarks.filter(
        (candidate) => landmarkRole(candidate) === role,
      );
      if (peers.length <= 1 || landmarkName(element) !== '') continue;
      const group = duplicateLandmarksByRole.get(role) ?? [];
      group.push(
        node(element, `Duplicate ${role} landmark has no unique label.`),
      );
      duplicateLandmarksByRole.set(role, group);
    }
    for (const [role, nodes] of duplicateLandmarksByRole) {
      semanticViolations.push({
        id: `duplicate-landmark-name-${role}`,
        title: `Repeated "${role}" landmarks must have distinct names`,
        description:
          'Multiple landmarks with the same role include an unnamed instance.',
        impact: 'moderate',
        wcag: ['1.3.1'],
        recommendation: `Give each repeated ${role} landmark a concise and distinct accessible name.`,
        nodes,
      });
    }

    const controlRoleSelector = [
      'button',
      'link',
      'checkbox',
      'combobox',
      'menuitem',
      'option',
      'radio',
      'slider',
      'spinbutton',
      'switch',
      'tab',
      'textbox',
    ]
      .map((role) => `[role="${role}"]`)
      .join(', ');
    const unnamedControlNodes = [
      ...document.querySelectorAll(controlRoleSelector),
    ]
      .filter(included)
      .filter((element) => accessibleName(element) === '')
      .map((element) =>
        node(element, `${element.getAttribute('role')} control has no name.`),
      );
    if (unnamedControlNodes.length > 0) {
      semanticViolations.push({
        id: 'role-control-name',
        title: 'ARIA controls must expose a name',
        description:
          'An element with an interactive ARIA role has no DOM-resolvable accessible name.',
        impact: 'serious',
        wcag: ['4.1.2'],
        recommendation:
          'Provide a visible label, aria-label, or valid aria-labelledby reference.',
        nodes: unnamedControlNodes,
      });
    }

    return [...referenceViolations, ...semanticViolations];
  });

  return {
    engine: { name: DOM_RULE_ENGINE_NAME, version: DOM_RULE_ENGINE_VERSION },
    url: page.url(),
    violations,
  };
}
