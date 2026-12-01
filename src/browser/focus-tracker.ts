import type { Page } from 'playwright';

export interface FocusSnapshot {
  readonly selector: string;
  readonly tagName: string;
  readonly id?: string;
  readonly role: string;
  readonly accessibleName: string;
  readonly accessibleNameSource: AccessibleNameSource;
  readonly accessibleDescription?: string;
  readonly text?: string;
  readonly tabIndex: number;
  readonly states: Readonly<Record<string, string | boolean>>;
  readonly visible: boolean;
  readonly boundingBox: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
  };
  readonly computedStyles: {
    readonly outlineColor: string;
    readonly outlineStyle: string;
    readonly outlineWidth: string;
    readonly boxShadow: string;
    readonly borderColor: string;
    readonly backgroundColor: string;
    readonly color: string;
  };
}

export type AccessibleNameSource =
  | 'aria-labelledby'
  | 'aria-label'
  | 'label'
  | 'alt'
  | 'title'
  | 'text'
  | 'heuristic_iframe_cross_origin'
  | 'none';

export interface FocusSequenceStep {
  readonly sequence: number;
  readonly key: string;
  readonly activeElement: FocusSnapshot | null;
}

export class FocusTracker {
  readonly #page: Page;

  constructor(page: Page) {
    this.#page = page;
  }

  capture(): Promise<FocusSnapshot | null> {
    return this.#page.evaluate(() => {
      const element = document.activeElement;
      if (!(element instanceof HTMLElement) || element === document.body) {
        return null;
      }

      const normalize = (value: string | null | undefined): string =>
        value?.replace(/\s+/g, ' ').trim() ?? '';
      const referencedText = (attribute: string): string =>
        normalize(
          (element.getAttribute(attribute) ?? '')
            .split(/\s+/)
            .filter(Boolean)
            .map((id) => document.getElementById(id)?.textContent ?? '')
            .join(' '),
        );
      const labelText =
        element instanceof HTMLInputElement ||
        element instanceof HTMLSelectElement ||
        element instanceof HTMLTextAreaElement
          ? normalize(
              [...(element.labels ?? [])]
                .map((label) => label.textContent)
                .join(' '),
            )
          : element instanceof HTMLIFrameElement
            ? normalize(
                [
                  element.closest('label')?.textContent,
                  element.id === ''
                    ? undefined
                    : document.querySelector(
                        `label[for="${CSS.escape(element.id)}"]`,
                      )?.textContent,
                ]
                  .filter(Boolean)
                  .join(' '),
              )
            : '';
      const nameCandidates = [
        {
          source: 'aria-labelledby' as const,
          value: referencedText('aria-labelledby'),
        },
        {
          source: 'aria-label' as const,
          value: normalize(element.getAttribute('aria-label')),
        },
        { source: 'label' as const, value: labelText },
        {
          source: 'alt' as const,
          value:
            element instanceof HTMLImageElement ||
            element instanceof HTMLAreaElement ||
            (element instanceof HTMLInputElement && element.type === 'image') ||
            element instanceof HTMLIFrameElement
              ? normalize(element.getAttribute('alt'))
              : '',
        },
        {
          source: 'title' as const,
          value: normalize(element.getAttribute('title')),
        },
        { source: 'text' as const, value: normalize(element.textContent) },
      ];
      const resolvedName = nameCandidates.find(
        (candidate) => candidate.value !== '',
      );
      const crossOriginIframe = (() => {
        if (!(element instanceof HTMLIFrameElement)) return false;
        try {
          const source = new URL(
            element.getAttribute('src') ?? 'about:blank',
            document.baseURI,
          );
          return (
            (source.protocol === 'http:' || source.protocol === 'https:') &&
            source.origin !== location.origin
          );
        } catch {
          return false;
        }
      })();
      const accessibleName = resolvedName?.value ?? '';
      const accessibleNameSource: AccessibleNameSource = crossOriginIframe
        ? 'heuristic_iframe_cross_origin'
        : (resolvedName?.source ?? 'none');
      const accessibleDescription = referencedText('aria-describedby');
      const implicitRole = (): string => {
        if (element instanceof HTMLButtonElement) return 'button';
        if (
          element instanceof HTMLAnchorElement &&
          element.hasAttribute('href')
        ) {
          return 'link';
        }
        if (element instanceof HTMLSelectElement) return 'combobox';
        if (element instanceof HTMLTextAreaElement) return 'textbox';
        if (element instanceof HTMLInputElement) {
          if (element.type === 'checkbox') return 'checkbox';
          if (element.type === 'radio') return 'radio';
          if (element.type === 'range') return 'slider';
          if (element.type === 'button' || element.type === 'submit') {
            return 'button';
          }
          return 'textbox';
        }
        return 'generic';
      };
      const selector = (): string => {
        if (element.id.length > 0) return `#${CSS.escape(element.id)}`;
        const testId = element.getAttribute('data-testid');
        if (testId !== null) {
          return `[data-testid="${CSS.escape(testId)}"]`;
        }
        const parts: string[] = [];
        let current: Element | null = element;
        while (current !== null && current !== document.body) {
          const siblings = current.parentElement
            ? [...current.parentElement.children].filter(
                (candidate) => candidate.tagName === current!.tagName,
              )
            : [];
          const position = siblings.indexOf(current) + 1;
          parts.unshift(
            `${current.tagName.toLowerCase()}${siblings.length > 1 ? `:nth-of-type(${position})` : ''}`,
          );
          current = current.parentElement;
        }
        return parts.join(' > ');
      };
      const rectangle = element.getBoundingClientRect();
      const styles = getComputedStyle(element);
      const visible =
        styles.display !== 'none' &&
        styles.visibility !== 'hidden' &&
        Number.parseFloat(styles.opacity) > 0 &&
        rectangle.width > 0 &&
        rectangle.height > 0 &&
        rectangle.bottom > 0 &&
        rectangle.right > 0 &&
        rectangle.top < window.innerHeight &&
        rectangle.left < window.innerWidth;
      const states: Record<string, string | boolean> = {};
      for (const attribute of [
        'aria-expanded',
        'aria-pressed',
        'aria-selected',
        'aria-checked',
        'aria-disabled',
        'aria-hidden',
        'aria-current',
        'aria-invalid',
      ]) {
        const value = element.getAttribute(attribute);
        if (value !== null) states[attribute] = value;
      }
      if ('disabled' in element && typeof element.disabled === 'boolean') {
        states.disabled = element.disabled;
      }

      return {
        selector: selector(),
        tagName: element.tagName.toLowerCase(),
        ...(element.id.length === 0 ? {} : { id: element.id }),
        role: element.getAttribute('role') ?? implicitRole(),
        accessibleName,
        accessibleNameSource,
        ...(accessibleDescription.length === 0
          ? {}
          : { accessibleDescription }),
        ...(normalize(element.textContent).length === 0
          ? {}
          : { text: normalize(element.textContent) }),
        tabIndex: element.tabIndex,
        states,
        visible,
        boundingBox: {
          x: rectangle.x,
          y: rectangle.y,
          width: rectangle.width,
          height: rectangle.height,
        },
        computedStyles: {
          outlineColor: styles.outlineColor,
          outlineStyle: styles.outlineStyle,
          outlineWidth: styles.outlineWidth,
          boxShadow: styles.boxShadow,
          borderColor: styles.borderColor,
          backgroundColor: styles.backgroundColor,
          color: styles.color,
        },
      };
    });
  }
}
